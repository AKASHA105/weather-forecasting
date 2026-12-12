"""Weather forecasting web application backend using Python standard library.

Integrates with Open-Meteo Geocoding and Forecast APIs (no API key required)
and serves the HTML/CSS/JS frontend from ./static.
"""

from __future__ import annotations

import json
import mimetypes
import os
import posixpath
from datetime import datetime, timezone
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any
from urllib.error import HTTPError, URLError
from urllib.parse import parse_qs, urlencode, urlparse
from urllib.request import Request, urlopen

BASE_DIR = Path(__file__).resolve().parent
STATIC_DIR = BASE_DIR / "static"

GEOCODING_API_URL = "https://geocoding-api.open-meteo.com/v1/search"
FORECAST_API_URL = "https://api.open-meteo.com/v1/forecast"
REQUEST_TIMEOUT_SECONDS = 10

# WMO Weather interpretation codes mapped to label, category, and icon key.
WMO_WEATHER_CODES: dict[int, tuple[str, str, str]] = {
    0: ("Clear sky", "clear", "clear"),
    1: ("Mainly clear", "clear", "partly-cloudy"),
    2: ("Partly cloudy", "partly-cloudy", "partly-cloudy"),
    3: ("Overcast", "cloudy", "cloudy"),
    45: ("Fog", "fog", "fog"),
    48: ("Depositing rime fog", "fog", "fog"),
    51: ("Light drizzle", "drizzle", "drizzle"),
    53: ("Moderate drizzle", "drizzle", "drizzle"),
    55: ("Dense drizzle", "drizzle", "drizzle"),
    56: ("Light freezing drizzle", "drizzle", "sleet"),
    57: ("Dense freezing drizzle", "drizzle", "sleet"),
    61: ("Slight rain", "rain", "rain"),
    63: ("Moderate rain", "rain", "rain"),
    65: ("Heavy rain", "rain", "rain-heavy"),
    66: ("Light freezing rain", "rain", "sleet"),
    67: ("Heavy freezing rain", "rain", "sleet"),
    71: ("Slight snow fall", "snow", "snow"),
    73: ("Moderate snow fall", "snow", "snow"),
    75: ("Heavy snow fall", "snow", "snow"),
    77: ("Snow grains", "snow", "snow"),
    80: ("Slight rain showers", "rain", "rain"),
    81: ("Moderate rain showers", "rain", "rain"),
    82: ("Violent rain showers", "rain", "rain-heavy"),
    85: ("Slight snow showers", "snow", "snow"),
    86: ("Heavy snow showers", "snow", "snow"),
    95: ("Thunderstorm", "thunderstorm", "thunderstorm"),
    96: ("Thunderstorm with slight hail", "thunderstorm", "thunderstorm"),
    99: ("Thunderstorm with heavy hail", "thunderstorm", "thunderstorm"),
}


class WeatherAPIError(Exception):
    """Raised when an upstream weather API request fails or returns invalid data."""

    def __init__(self, message: str, status_code: int = HTTPStatus.BAD_GATEWAY) -> None:
        super().__init__(message)
        self.message = message
        self.status_code = status_code


def describe_weather_code(code: int | None) -> dict[str, str]:
    """Return human-readable label, visual theme category, and icon key for a WMO code."""
    if code is None or code not in WMO_WEATHER_CODES:
        return {"label": "Unknown", "category": "cloudy", "icon": "cloudy"}
    label, category, icon = WMO_WEATHER_CODES[code]
    return {"label": label, "category": category, "icon": icon}


def fetch_json(url: str, params: dict[str, Any], timeout: int = REQUEST_TIMEOUT_SECONDS) -> dict[str, Any]:
    """Perform a GET request and decode the JSON response."""
    query = urlencode(params)
    full_url = f"{url}?{query}"
    req = Request(
        full_url,
        headers={
            "Accept": "application/json",
            "User-Agent": "WeatherPulseApp/1.0 (+https://open-meteo.com)",
        },
    )
    try:
        with urlopen(req, timeout=timeout) as resp:
            raw = resp.read().decode("utf-8")
            return json.loads(raw)
    except HTTPError as exc:
        raise WeatherAPIError(
            f"Weather provider returned HTTP {exc.code}.",
            status_code=HTTPStatus.BAD_GATEWAY,
        ) from exc
    except (URLError, TimeoutError, json.JSONDecodeError) as exc:
        raise WeatherAPIError(
            f"Unable to reach weather provider: {exc}",
            status_code=HTTPStatus.BAD_GATEWAY,
        ) from exc


def search_cities(query: str, count: int = 6) -> list[dict[str, Any]]:
    """Search matching cities via Open-Meteo Geocoding API."""
    cleaned = query.strip()
    if len(cleaned) < 2:
        return []

    data = fetch_json(
        GEOCODING_API_URL,
        {
            "name": cleaned,
            "count": max(1, min(count, 10)),
            "language": "en",
            "format": "json",
        },
    )
    results = data.get("results") or []
    return [
        {
            "id": item.get("id"),
            "name": item.get("name"),
            "admin1": item.get("admin1") or "",
            "country": item.get("country") or "",
            "country_code": item.get("country_code") or "",
            "latitude": item.get("latitude"),
            "longitude": item.get("longitude"),
            "timezone": item.get("timezone") or "auto",
            "population": item.get("population"),
        }
        for item in results
        if item.get("latitude") is not None and item.get("longitude") is not None
    ]


def _slice_next_24_hours(hourly: dict[str, Any], current_time_str: str | None) -> list[dict[str, Any]]:
    """Extract up to 24 hourly points starting from the location's current hour."""
    times: list[str] = hourly.get("time") or []
    temps: list[Any] = hourly.get("temperature_2m") or []
    precip_probs: list[Any] = hourly.get("precipitation_probability") or []
    codes: list[Any] = hourly.get("weather_code") or []
    is_days: list[Any] = hourly.get("is_day") or []

    if not times:
        return []

    start_idx = 0
    if current_time_str:
        # Open-Meteo current.time may look like "2026-12-12T22:15"; match the hour prefix.
        current_hour_prefix = current_time_str[:13]
        for idx, t in enumerate(times):
            if t[:13] >= current_hour_prefix:
                start_idx = idx
                break

    entries: list[dict[str, Any]] = []
    for idx in range(start_idx, min(start_idx + 24, len(times))):
        code = codes[idx] if idx < len(codes) else None
        meta = describe_weather_code(code)
        entries.append(
            {
                "time": times[idx],
                "temperature": temps[idx] if idx < len(temps) else None,
                "precipitation_probability": precip_probs[idx] if idx < len(precip_probs) else 0,
                "weather_code": code,
                "is_day": bool(is_days[idx]) if idx < len(is_days) else True,
                **meta,
            }
        )
    return entries


def _build_daily_forecast(daily: dict[str, Any]) -> list[dict[str, Any]]:
    """Transform parallel daily arrays into a list of structured forecast objects."""
    dates: list[str] = daily.get("time") or []
    codes: list[Any] = daily.get("weather_code") or []
    t_max: list[Any] = daily.get("temperature_2m_max") or []
    t_min: list[Any] = daily.get("temperature_2m_min") or []
    sunrises: list[Any] = daily.get("sunrise") or []
    sunsets: list[Any] = daily.get("sunset") or []
    uv_max: list[Any] = daily.get("uv_index_max") or []
    precip_max: list[Any] = daily.get("precipitation_probability_max") or []
    wind_max: list[Any] = daily.get("wind_speed_10m_max") or []

    entries: list[dict[str, Any]] = []
    for idx, date_str in enumerate(dates):
        code = codes[idx] if idx < len(codes) else None
        meta = describe_weather_code(code)
        entries.append(
            {
                "date": date_str,
                "weather_code": code,
                "temp_max": t_max[idx] if idx < len(t_max) else None,
                "temp_min": t_min[idx] if idx < len(t_min) else None,
                "sunrise": sunrises[idx] if idx < len(sunrises) else None,
                "sunset": sunsets[idx] if idx < len(sunsets) else None,
                "uv_index_max": uv_max[idx] if idx < len(uv_max) else None,
                "precipitation_probability_max": precip_max[idx] if idx < len(precip_max) else 0,
                "wind_speed_max": wind_max[idx] if idx < len(wind_max) else None,
                **meta,
            }
        )
    return entries


def get_weather_by_coords(
    latitude: float,
    longitude: float,
    location_meta: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """Fetch live weather + hourly + 7-day forecast for coordinates."""
    forecast = fetch_json(
        FORECAST_API_URL,
        {
            "latitude": latitude,
            "longitude": longitude,
            "current": ",".join(
                [
                    "temperature_2m",
                    "relative_humidity_2m",
                    "apparent_temperature",
                    "is_day",
                    "precipitation",
                    "weather_code",
                    "cloud_cover",
                    "pressure_msl",
                    "wind_speed_10m",
                    "wind_direction_10m",
                    "wind_gusts_10m",
                ]
            ),
            "hourly": ",".join(
                [
                    "temperature_2m",
                    "precipitation_probability",
                    "weather_code",
                    "is_day",
                ]
            ),
            "daily": ",".join(
                [
                    "weather_code",
                    "temperature_2m_max",
                    "temperature_2m_min",
                    "sunrise",
                    "sunset",
                    "uv_index_max",
                    "precipitation_probability_max",
                    "wind_speed_10m_max",
                ]
            ),
            "timezone": "auto",
            "forecast_days": 7,
        },
    )

    current = forecast.get("current") or {}
    daily_raw = forecast.get("daily") or {}
    hourly_raw = forecast.get("hourly") or {}
    daily = _build_daily_forecast(daily_raw)
    hourly = _slice_next_24_hours(hourly_raw, current.get("time"))

    weather_code = current.get("weather_code")
    meta = describe_weather_code(weather_code)
    today_daily = daily[0] if daily else {}

    loc = location_meta or {}
    return {
        "location": {
            "name": loc.get("name") or f"{latitude:.2f}, {longitude:.2f}",
            "admin1": loc.get("admin1") or "",
            "country": loc.get("country") or "",
            "country_code": loc.get("country_code") or "",
            "latitude": forecast.get("latitude", latitude),
            "longitude": forecast.get("longitude", longitude),
            "timezone": forecast.get("timezone") or loc.get("timezone") or "UTC",
            "timezone_abbreviation": forecast.get("timezone_abbreviation") or "",
            "elevation": forecast.get("elevation"),
        },
        "current": {
            "time": current.get("time"),
            "temperature": current.get("temperature_2m"),
            "apparent_temperature": current.get("apparent_temperature"),
            "relative_humidity": current.get("relative_humidity_2m"),
            "is_day": bool(current.get("is_day", 1)),
            "precipitation": current.get("precipitation"),
            "cloud_cover": current.get("cloud_cover"),
            "pressure_msl": current.get("pressure_msl"),
            "wind_speed": current.get("wind_speed_10m"),
            "wind_direction": current.get("wind_direction_10m"),
            "wind_gusts": current.get("wind_gusts_10m"),
            "weather_code": weather_code,
            "uv_index": today_daily.get("uv_index_max"),
            "sunrise": today_daily.get("sunrise"),
            "sunset": today_daily.get("sunset"),
            "temp_max": today_daily.get("temp_max"),
            "temp_min": today_daily.get("temp_min"),
            **meta,
        },
        "hourly": hourly,
        "daily": daily,
        "fetched_at": datetime.now(timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z"),
    }


def get_weather_by_city(city: str) -> dict[str, Any]:
    """Resolve a city name to coordinates and return its weather data."""
    matches = search_cities(city, count=1)
    if not matches:
        raise WeatherAPIError(
            f"No matching city found for '{city.strip()}'.",
            status_code=HTTPStatus.NOT_FOUND,
        )
    best = matches[0]
    return get_weather_by_coords(best["latitude"], best["longitude"], location_meta=best)


class WeatherRequestHandler(BaseHTTPRequestHandler):
    """HTTP handler serving REST weather endpoints and static frontend assets."""

    server_version = "WeatherPulseHTTP/1.0"

    def log_message(self, format: str, *args: Any) -> None:
        """Emit concise server logs."""
        print(f"[{self.log_date_time_string()}] {self.address_string()} - {format % args}")

    def _send_json(self, payload: Any, status: int = HTTPStatus.OK) -> None:
        body = json.dumps(payload).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def _send_static_file(self, rel_path: str) -> None:
        normalized = posixpath.normpath(rel_path).lstrip("/")
        if normalized in ("", "."):
            normalized = "index.html"
        target = (STATIC_DIR / normalized).resolve()

        try:
            target.relative_to(STATIC_DIR.resolve())
        except ValueError:
            self._send_json({"error": "Forbidden"}, HTTPStatus.FORBIDDEN)
            return

        if not target.is_file():
            self._send_json({"error": "Not found"}, HTTPStatus.NOT_FOUND)
            return

        content_type, _ = mimetypes.guess_type(str(target))
        if not content_type:
            content_type = "application/octet-stream"
        if content_type.startswith("text/") or content_type == "application/javascript":
            content_type = f"{content_type}; charset=utf-8"

        data = target.read_bytes()
        self.send_response(HTTPStatus.OK)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self) -> None:
        parsed = urlparse(self.path)
        path = parsed.path
        params = parse_qs(parsed.query)

        if path == "/api/health":
            self._send_json({"status": "ok"})
            return

        if path == "/api/search":
            query = (params.get("q") or [""])[0].strip()
            if len(query) < 2:
                self._send_json({"results": []})
                return
            try:
                results = search_cities(query)
                self._send_json({"results": results})
            except WeatherAPIError as exc:
                self._send_json({"error": exc.message}, exc.status_code)
            return

        if path == "/api/weather":
            city = (params.get("city") or [""])[0].strip()
            lat_raw = (params.get("lat") or [""])[0].strip()
            lon_raw = (params.get("lon") or [""])[0].strip()

            try:
                if lat_raw and lon_raw:
                    try:
                        lat = float(lat_raw)
                        lon = float(lon_raw)
                    except ValueError:
                        self._send_json(
                            {"error": "Latitude and longitude must be valid numbers."},
                            HTTPStatus.BAD_REQUEST,
                        )
                        return

                    if not (-90 <= lat <= 90 and -180 <= lon <= 180):
                        self._send_json(
                            {"error": "Coordinates out of valid range."},
                            HTTPStatus.BAD_REQUEST,
                        )
                        return

                    location_meta = {
                        "name": (params.get("name") or [""])[0].strip(),
                        "admin1": (params.get("admin1") or [""])[0].strip(),
                        "country": (params.get("country") or [""])[0].strip(),
                    }
                    payload = get_weather_by_coords(lat, lon, location_meta=location_meta)
                    self._send_json(payload)
                    return

                if city:
                    payload = get_weather_by_city(city)
                    self._send_json(payload)
                    return

                self._send_json(
                    {"error": "Provide either 'city' or both 'lat' and 'lon' query parameters."},
                    HTTPStatus.BAD_REQUEST,
                )
            except WeatherAPIError as exc:
                self._send_json({"error": exc.message}, exc.status_code)
            return

        if path.startswith("/api/"):
            self._send_json({"error": "Endpoint not found"}, HTTPStatus.NOT_FOUND)
            return

        self._send_static_file(path)


def create_server(host: str = "127.0.0.1", port: int = 8000) -> ThreadingHTTPServer:
    """Create and return the configured HTTP server instance."""
    return ThreadingHTTPServer((host, port), WeatherRequestHandler)


def main() -> None:
    host = os.environ.get("HOST", "127.0.0.1")
    port = int(os.environ.get("PORT", "8000"))
    server = create_server(host=host, port=port)
    print(f"Weather Forecasting server running at http://{host}:{port}")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nShutting down server...")
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
