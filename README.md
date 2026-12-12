# WeatherPulse — Live Weather Forecasting App

A full-stack weather forecasting web application built with **Python**, **HTML**, **CSS**, and **JavaScript**, integrated with the **Open-Meteo** Geocoding and Weather Forecast APIs (no API key required).

## Features

- **Live Weather Display**: Current temperature, feels-like temperature, condition label, dynamic SVG weather icons, today's high/low, precipitation, cloud cover, wind speed/gusts/direction, humidity, UV index, pressure, and sunrise/sunset times.
- **Search Weather by City**: Instant city autocomplete powered by `/api/search` (Open-Meteo Geocoding API) with keyboard navigation, saved recent city shortcuts, and browser geolocation lookup.
- **24-Hour & 7-Day Forecasts**: Scrollable 24-hour temperature + rain probability timeline and 7-day forecast with relative temperature range bars.
- **Unit Switching & Dynamic Themes**: Instant `°C` / `°F` (`km/h` / `mph`) toggle and atmospheric background themes that adapt to current conditions and day/night state.
- **Zero External Python Dependencies**: Uses Python 3 standard library (`http.server`, `urllib`, `json`).

## Project Structure

```text
weather forecasting/
├── app.py              # Python HTTP server & Open-Meteo API integration
├── static/
│   ├── index.html      # Semantic dashboard layout
│   ├── styles.css      # Responsive glassmorphism UI & weather themes
│   └── app.js          # Client state, autocomplete, SVG icons, unit conversion
├── tests/
│   └── test_app.py     # Unit & HTTP integration tests
└── README.md
```

## Running the App

Using `uv` (or Python 3.10+):

```powershell
uv run python app.py
```

Then open http://127.0.0.1:8000 in your browser.

Optional environment variables:
- `HOST` (default `127.0.0.1`)
- `PORT` (default `8000`)

## Running Tests

```powershell
uv run python -m unittest discover -s tests -v
```
