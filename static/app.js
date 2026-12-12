(() => {
  "use strict";

  const DEFAULT_CITIES = ["New York", "London", "Tokyo", "Mumbai", "Sydney"];
  const STORAGE_UNIT_KEY = "weatherpulse_unit";
  const STORAGE_CITIES_KEY = "weatherpulse_recent_cities";
  const STORAGE_LAST_CITY_KEY = "weatherpulse_last_city";
  const AUTO_REFRESH_MS = 5 * 60 * 1000;

  const state = {
    unit: localStorage.getItem(STORAGE_UNIT_KEY) === "F" ? "F" : "C",
    recentCities: loadRecentCities(),
    weatherData: null,
    activeQuery: null,
    suggestions: [],
    selectedSuggestionIndex: -1,
    refreshTimerId: null,
  };

  const els = {
    body: document.body,
    searchForm: document.getElementById("search-form"),
    cityInput: document.getElementById("city-input"),
    suggestionsList: document.getElementById("suggestions-list"),
    geoBtn: document.getElementById("geo-btn"),
    unitToggle: document.getElementById("unit-toggle"),
    refreshBtn: document.getElementById("refresh-btn"),
    recentCities: document.getElementById("recent-cities"),
    statusBanner: document.getElementById("status-banner"),
    loadingSkeleton: document.getElementById("loading-skeleton"),
    weatherContent: document.getElementById("weather-content"),
    locationName: document.getElementById("location-name"),
    locationRegion: document.getElementById("location-region"),
    observationTime: document.getElementById("observation-time"),
    lastUpdated: document.getElementById("last-updated"),
    coordsBadge: document.getElementById("coords-badge"),
    currentIcon: document.getElementById("current-icon"),
    currentTemp: document.getElementById("current-temp"),
    currentCondition: document.getElementById("current-condition"),
    feelsLike: document.getElementById("feels-like"),
    highLow: document.getElementById("high-low"),
    currentPrecip: document.getElementById("current-precip"),
    cloudCover: document.getElementById("cloud-cover"),
    hourlyList: document.getElementById("hourly-list"),
    dailyList: document.getElementById("daily-list"),
    windSpeed: document.getElementById("wind-speed"),
    windDetail: document.getElementById("wind-detail"),
    humidityValue: document.getElementById("humidity-value"),
    humidityDetail: document.getElementById("humidity-detail"),
    uvValue: document.getElementById("uv-value"),
    uvDetail: document.getElementById("uv-detail"),
    pressureValue: document.getElementById("pressure-value"),
    pressureDetail: document.getElementById("pressure-detail"),
    sunriseValue: document.getElementById("sunrise-value"),
    sunsetValue: document.getElementById("sunset-value"),
  };

  function loadRecentCities() {
    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE_CITIES_KEY) || "null");
      if (Array.isArray(saved) && saved.length > 0) {
        return saved.slice(0, 6);
      }
    } catch {
      // Ignore malformed storage
    }
    return [...DEFAULT_CITIES];
  }

  function saveRecentCity(cityName) {
    if (!cityName || cityName.includes(",")) {
      return;
    }
    const normalized = cityName.trim();
    const filtered = state.recentCities.filter(
      (item) => item.toLowerCase() !== normalized.toLowerCase()
    );
    state.recentCities = [normalized, ...filtered].slice(0, 6);
    localStorage.setItem(STORAGE_CITIES_KEY, JSON.stringify(state.recentCities));
    localStorage.setItem(STORAGE_LAST_CITY_KEY, normalized);
    renderRecentCities();
  }

  function formatTemp(celsius) {
    if (celsius === null || celsius === undefined || Number.isNaN(celsius)) {
      return "--°";
    }
    const val = state.unit === "F" ? (celsius * 9) / 5 + 32 : celsius;
    return `${Math.round(val)}°`;
  }

  function tempNumber(celsius) {
    if (celsius === null || celsius === undefined || Number.isNaN(celsius)) {
      return 0;
    }
    return state.unit === "F" ? (celsius * 9) / 5 + 32 : celsius;
  }

  function formatWind(kmh) {
    if (kmh === null || kmh === undefined || Number.isNaN(kmh)) {
      return "--";
    }
    if (state.unit === "F") {
      return `${Math.round(kmh * 0.621371)} mph`;
    }
    return `${Math.round(kmh)} km/h`;
  }

  function compassDirection(degrees) {
    if (degrees === null || degrees === undefined || Number.isNaN(degrees)) {
      return "--";
    }
    const dirs = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"];
    return dirs[Math.round(degrees / 45) % 8];
  }

  function uvDescription(uv) {
    if (uv === null || uv === undefined) return "Unavailable";
    if (uv < 3) return "Low exposure";
    if (uv < 6) return "Moderate exposure";
    if (uv < 8) return "High — protection advised";
    if (uv < 11) return "Very high — seek shade";
    return "Extreme UV";
  }

  function humidityDescription(humidity) {
    if (humidity === null || humidity === undefined) return "Relative humidity";
    if (humidity < 30) return "Dry air";
    if (humidity <= 65) return "Comfortable humidity";
    return "Humid atmosphere";
  }

  function formatTimeOnly(isoStr) {
    if (!isoStr || !isoStr.includes("T")) return "--:--";
    const timePart = isoStr.split("T")[1].slice(0, 5);
    const [hStr, mStr] = timePart.split(":");
    const hour = Number(hStr);
    const suffix = hour >= 12 ? "PM" : "AM";
    const h12 = hour % 12 === 0 ? 12 : hour % 12;
    return `${h12}:${mStr} ${suffix}`;
  }

  function formatHourLabel(isoStr, index) {
    if (index === 0) return "Now";
    if (!isoStr || !isoStr.includes("T")) return "--";
    const hour = Number(isoStr.split("T")[1].slice(0, 2));
    const suffix = hour >= 12 ? "PM" : "AM";
    const h12 = hour % 12 === 0 ? 12 : hour % 12;
    return `${h12} ${suffix}`;
  }

  function formatDayLabel(dateStr, index) {
    if (index === 0) return "Today";
    const [year, month, day] = dateStr.split("-").map(Number);
    const dt = new Date(Date.UTC(year, month - 1, day));
    return dt.toLocaleDateString("en-US", { weekday: "short", timeZone: "UTC" });
  }

  function formatObservationTimestamp(isoStr, tzAbbr) {
    if (!isoStr) return "Local time unavailable";
    const [datePart, timePart] = isoStr.split("T");
    const [y, m, d] = datePart.split("-").map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d));
    const dateLabel = dt.toLocaleDateString("en-US", {
      weekday: "long",
      month: "short",
      day: "numeric",
      timeZone: "UTC",
    });
    const clock = formatTimeOnly(isoStr);
    return `${dateLabel} • ${clock}${tzAbbr ? ` (${tzAbbr})` : ""}`;
  }

  function createWeatherSvg(iconKey, isDay = true) {
    const sun = `<circle cx="32" cy="32" r="12" fill="#FDE047"/>
      <g stroke="#FDE047" stroke-width="3" stroke-linecap="round">
        <line x1="32" y1="6" x2="32" y2="13"/>
        <line x1="32" y1="51" x2="32" y2="58"/>
        <line x1="6" y1="32" x2="13" y2="32"/>
        <line x1="51" y1="32" x2="58" y2="32"/>
        <line x1="13.6" y1="13.6" x2="18.6" y2="18.6"/>
        <line x1="45.4" y1="45.4" x2="50.4" y2="50.4"/>
        <line x1="13.6" y1="50.4" x2="18.6" y2="45.4"/>
        <line x1="45.4" y1="18.6" x2="50.4" y2="13.6"/>
      </g>`;

    const moon = `<path d="M40 16a16 16 0 1 0 12 26.6A14 14 0 0 1 40 16Z" fill="#E2E8F0"/>`;

    const cloud = `<path d="M20 46h26a10 10 0 0 0 1.4-19.9A13 13 0 0 0 22.3 23 11 11 0 0 0 20 46Z" fill="#F1F5F9"/>`;

    const darkCloud = `<path d="M20 43h26a10 10 0 0 0 1.4-19.9A13 13 0 0 0 22.3 20 11 11 0 0 0 20 43Z" fill="#CBD5E1"/>`;

    let inner = cloud;
    if (iconKey === "clear") {
      inner = isDay ? sun : moon;
    } else if (iconKey === "partly-cloudy") {
      inner = isDay
        ? `<g transform="translate(8,-6) scale(0.75)">${sun}</g>${cloud}`
        : `<g transform="translate(8,-6) scale(0.75)">${moon}</g>${cloud}`;
    } else if (iconKey === "cloudy") {
      inner = `<g opacity="0.7" transform="translate(-6,-5) scale(0.85)">${darkCloud}</g>${cloud}`;
    } else if (iconKey === "fog") {
      inner = `${darkCloud}
        <g stroke="#E2E8F0" stroke-width="3" stroke-linecap="round">
          <line x1="14" y1="49" x2="50" y2="49"/>
          <line x1="18" y1="55" x2="46" y2="55"/>
        </g>`;
    } else if (iconKey === "drizzle" || iconKey === "rain" || iconKey === "rain-heavy") {
      const drops =
        iconKey === "rain-heavy"
          ? `<line x1="20" y1="47" x2="17" y2="57"/><line x1="30" y1="47" x2="27" y2="57"/><line x1="40" y1="47" x2="37" y2="57"/><line x1="49" y1="47" x2="46" y2="57"/>`
          : `<line x1="22" y1="47" x2="19" y2="56"/><line x1="33" y1="47" x2="30" y2="56"/><line x1="44" y1="47" x2="41" y2="56"/>`;
      inner = `${darkCloud}<g stroke="#38BDF8" stroke-width="3" stroke-linecap="round">${drops}</g>`;
    } else if (iconKey === "snow" || iconKey === "sleet") {
      inner = `${darkCloud}
        <g fill="#E0F2FE">
          <circle cx="22" cy="51" r="2.6"/>
          <circle cx="33" cy="54" r="2.6"/>
          <circle cx="44" cy="50" r="2.6"/>
        </g>`;
    } else if (iconKey === "thunderstorm") {
      inner = `${darkCloud}
        <polygon points="34,43 25,53 31,53 28,61 40,49 34,49" fill="#FACC15"/>`;
    }

    return `<svg viewBox="0 0 64 64" fill="none" xmlns="http://www.w3.org/2000/svg">${inner}</svg>`;
  }

  function applyTheme(category, isDay) {
    const themeClasses = [
      "theme-clear-day",
      "theme-clear-night",
      "theme-partly-cloudy-day",
      "theme-partly-cloudy-night",
      "theme-cloudy",
      "theme-fog",
      "theme-drizzle",
      "theme-rain",
      "theme-snow",
      "theme-thunderstorm",
    ];
    els.body.classList.remove(...themeClasses);

    let nextTheme = "theme-clear-day";
    if (category === "clear") {
      nextTheme = isDay ? "theme-clear-day" : "theme-clear-night";
    } else if (category === "partly-cloudy") {
      nextTheme = isDay ? "theme-partly-cloudy-day" : "theme-partly-cloudy-night";
    } else if (["cloudy", "fog", "drizzle", "rain", "snow", "thunderstorm"].includes(category)) {
      nextTheme = `theme-${category}`;
    }
    els.body.classList.add(nextTheme);
  }

  function showError(message) {
    els.statusBanner.textContent = message;
    els.statusBanner.classList.remove("hidden");
  }

  function clearError() {
    els.statusBanner.textContent = "";
    els.statusBanner.classList.add("hidden");
  }

  function setLoading(isLoading) {
    els.refreshBtn.classList.toggle("spinning", isLoading);
    if (isLoading && !state.weatherData) {
      els.loadingSkeleton.classList.remove("hidden");
      els.weatherContent.classList.add("hidden");
    } else if (!isLoading) {
      els.loadingSkeleton.classList.add("hidden");
    }
  }

  function renderUnitToggle() {
    els.unitToggle.querySelectorAll(".unit-option").forEach((el) => {
      el.classList.toggle("active", el.dataset.unit === state.unit);
    });
  }

  function renderRecentCities() {
    els.recentCities.innerHTML = "";
    const activeName = state.weatherData?.location?.name?.toLowerCase();
    state.recentCities.forEach((city) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "city-chip";
      if (activeName && activeName === city.toLowerCase()) {
        btn.classList.add("active");
      }
      btn.textContent = city;
      btn.addEventListener("click", () => {
        els.cityInput.value = city;
        hideSuggestions();
        loadWeatherByCity(city);
      });
      els.recentCities.appendChild(btn);
    });
  }

  function renderWeather(data) {
    state.weatherData = data;
    const { location, current, hourly, daily } = data;

    applyTheme(current.category, current.is_day);

    els.locationName.textContent = location.name;
    const regionParts = [location.admin1, location.country].filter(Boolean);
    els.locationRegion.textContent = regionParts.join(", ") || "Coordinates Lookup";
    els.observationTime.textContent = formatObservationTimestamp(
      current.time,
      location.timezone_abbreviation
    );
    els.lastUpdated.textContent = `Synced ${new Date().toLocaleTimeString([], {
      hour: "2-digit",
      minute: "2-digit",
    })}`;
    els.coordsBadge.textContent = `${Number(location.latitude).toFixed(2)}°, ${Number(
      location.longitude
    ).toFixed(2)}°`;

    els.currentIcon.innerHTML = createWeatherSvg(current.icon, current.is_day);
    els.currentTemp.textContent = formatTemp(current.temperature);
    els.currentCondition.textContent = current.label;
    els.feelsLike.textContent = formatTemp(current.apparent_temperature);
    els.highLow.textContent = `${formatTemp(current.temp_max)} / ${formatTemp(current.temp_min)}`;
    els.currentPrecip.textContent =
      current.precipitation !== null && current.precipitation !== undefined
        ? `${current.precipitation} mm`
        : "0 mm";
    els.cloudCover.textContent =
      current.cloud_cover !== null && current.cloud_cover !== undefined
        ? `${Math.round(current.cloud_cover)}%`
        : "--%";

    // Metrics
    els.windSpeed.textContent = formatWind(current.wind_speed);
    els.windDetail.textContent = `Gusts ${formatWind(current.wind_gusts)} • Dir ${compassDirection(
      current.wind_direction
    )}`;
    els.humidityValue.textContent =
      current.relative_humidity !== null && current.relative_humidity !== undefined
        ? `${Math.round(current.relative_humidity)}%`
        : "--%";
    els.humidityDetail.textContent = humidityDescription(current.relative_humidity);
    els.uvValue.textContent =
      current.uv_index !== null && current.uv_index !== undefined
        ? Number(current.uv_index).toFixed(1)
        : "--";
    els.uvDetail.textContent = uvDescription(current.uv_index);
    els.pressureValue.textContent =
      current.pressure_msl !== null && current.pressure_msl !== undefined
        ? `${Math.round(current.pressure_msl)} hPa`
        : "-- hPa";
    els.sunriseValue.textContent = formatTimeOnly(current.sunrise);
    els.sunsetValue.textContent = formatTimeOnly(current.sunset);

    // Hourly strip
    els.hourlyList.innerHTML = "";
    (hourly || []).forEach((item, idx) => {
      const card = document.createElement("div");
      card.className = `hourly-item${idx === 0 ? " now" : ""}`;

      const timeEl = document.createElement("span");
      timeEl.className = "hourly-time";
      timeEl.textContent = formatHourLabel(item.time, idx);

      const iconEl = document.createElement("div");
      iconEl.className = "hourly-icon";
      iconEl.innerHTML = createWeatherSvg(item.icon, item.is_day);

      const precipEl = document.createElement("span");
      precipEl.className = "hourly-precip";
      precipEl.textContent =
        item.precipitation_probability > 0 ? `${item.precipitation_probability}%` : "";

      const tempEl = document.createElement("span");
      tempEl.className = "hourly-temp";
      tempEl.textContent = formatTemp(item.temperature);

      card.append(timeEl, iconEl, precipEl, tempEl);
      els.hourlyList.appendChild(card);
    });

    // Daily list with normalized min/max temperature range bars
    els.dailyList.innerHTML = "";
    const validDays = (daily || []).filter(
      (d) => d.temp_min !== null && d.temp_max !== null
    );
    const weekMin = validDays.length
      ? Math.min(...validDays.map((d) => tempNumber(d.temp_min)))
      : 0;
    const weekMax = validDays.length
      ? Math.max(...validDays.map((d) => tempNumber(d.temp_max)))
      : 1;
    const span = Math.max(weekMax - weekMin, 1);

    (daily || []).forEach((day, idx) => {
      const row = document.createElement("div");
      row.className = "daily-row";

      const dayEl = document.createElement("span");
      dayEl.className = "daily-day";
      dayEl.textContent = formatDayLabel(day.date, idx);

      const iconEl = document.createElement("div");
      iconEl.className = "daily-icon";
      iconEl.innerHTML = createWeatherSvg(day.icon, true);

      const precipEl = document.createElement("span");
      precipEl.className = "daily-precip";
      precipEl.textContent =
        day.precipitation_probability_max > 0
          ? `${day.precipitation_probability_max}%`
          : "";

      const rangeWrap = document.createElement("div");
      rangeWrap.className = "daily-range";

      const minEl = document.createElement("span");
      minEl.className = "daily-min";
      minEl.textContent = formatTemp(day.temp_min);

      const track = document.createElement("div");
      track.className = "temp-bar-track";
      const fill = document.createElement("div");
      fill.className = "temp-bar-fill";
      const leftPct = ((tempNumber(day.temp_min) - weekMin) / span) * 100;
      const widthPct = Math.max(
        ((tempNumber(day.temp_max) - tempNumber(day.temp_min)) / span) * 100,
        10
      );
      fill.style.left = `${leftPct}%`;
      fill.style.width = `${Math.min(widthPct, 100 - leftPct)}%`;
      track.appendChild(fill);

      const maxEl = document.createElement("span");
      maxEl.className = "daily-max";
      maxEl.textContent = formatTemp(day.temp_max);

      rangeWrap.append(minEl, track, maxEl);
      row.append(dayEl, iconEl, precipEl, rangeWrap);
      els.dailyList.appendChild(row);
    });

    els.weatherContent.classList.remove("hidden");
    renderRecentCities();
  }

  async function fetchWeather(url) {
    clearError();
    setLoading(true);
    try {
      const response = await fetch(url);
      const payload = await response.json();
      if (!response.ok) {
        throw new Error(payload.error || "Unable to fetch weather data.");
      }
      renderWeather(payload);
      return payload;
    } catch (err) {
      showError(err.message || "Network error while loading weather.");
      return null;
    } finally {
      setLoading(false);
    }
  }

  async function loadWeatherByCity(city) {
    const trimmed = city.trim();
    if (!trimmed) return;
    state.activeQuery = { type: "city", city: trimmed };
    const data = await fetchWeather(`/api/weather?city=${encodeURIComponent(trimmed)}`);
    if (data?.location?.name) {
      saveRecentCity(data.location.name);
    }
    scheduleAutoRefresh();
  }

  async function loadWeatherByCoords(lat, lon, meta = {}) {
    state.activeQuery = { type: "coords", lat, lon, meta };
    const params = new URLSearchParams({
      lat: String(lat),
      lon: String(lon),
    });
    if (meta.name) params.set("name", meta.name);
    if (meta.admin1) params.set("admin1", meta.admin1);
    if (meta.country) params.set("country", meta.country);

    const data = await fetchWeather(`/api/weather?${params.toString()}`);
    if (data?.location?.name && meta.name && !meta.skipRecent) {
      saveRecentCity(data.location.name);
    }
    scheduleAutoRefresh();
  }

  function scheduleAutoRefresh() {
    if (state.refreshTimerId) {
      clearInterval(state.refreshTimerId);
    }
    state.refreshTimerId = setInterval(() => {
      refreshCurrentWeather();
    }, AUTO_REFRESH_MS);
  }

  function refreshCurrentWeather() {
    if (!state.activeQuery) return;
    if (state.activeQuery.type === "coords") {
      const { lat, lon, meta } = state.activeQuery;
      loadWeatherByCoords(lat, lon, meta);
    } else {
      loadWeatherByCity(state.activeQuery.city);
    }
  }

  function hideSuggestions() {
    state.suggestions = [];
    state.selectedSuggestionIndex = -1;
    els.suggestionsList.innerHTML = "";
    els.suggestionsList.classList.add("hidden");
    els.cityInput.setAttribute("aria-expanded", "false");
  }

  function renderSuggestions(results) {
    state.suggestions = results;
    state.selectedSuggestionIndex = -1;
    els.suggestionsList.innerHTML = "";

    if (!results.length) {
      hideSuggestions();
      return;
    }

    results.forEach((item, idx) => {
      const li = document.createElement("li");
      li.className = "suggestion-item";
      li.role = "option";
      li.dataset.index = String(idx);

      const left = document.createElement("div");
      const main = document.createElement("div");
      main.className = "suggestion-main";
      main.textContent = item.name;

      const sub = document.createElement("div");
      sub.className = "suggestion-sub";
      sub.textContent = [item.admin1, item.country].filter(Boolean).join(", ");
      left.append(main, sub);

      const coords = document.createElement("span");
      coords.className = "suggestion-coords";
      coords.textContent = `${Number(item.latitude).toFixed(2)}, ${Number(item.longitude).toFixed(2)}`;

      li.append(left, coords);
      li.addEventListener("mousedown", (evt) => {
        evt.preventDefault();
        selectSuggestion(item);
      });
      els.suggestionsList.appendChild(li);
    });

    els.suggestionsList.classList.remove("hidden");
    els.cityInput.setAttribute("aria-expanded", "true");
  }

  function selectSuggestion(item) {
    els.cityInput.value = item.name;
    hideSuggestions();
    loadWeatherByCoords(item.latitude, item.longitude, {
      name: item.name,
      admin1: item.admin1,
      country: item.country,
    });
  }

  function highlightSuggestion(index) {
    const items = els.suggestionsList.querySelectorAll(".suggestion-item");
    items.forEach((el, idx) => {
      el.classList.toggle("active", idx === index);
    });
  }

  let searchDebounceTimer = null;
  els.cityInput.addEventListener("input", () => {
    const query = els.cityInput.value.trim();
    clearTimeout(searchDebounceTimer);
    if (query.length < 2) {
      hideSuggestions();
      return;
    }
    searchDebounceTimer = setTimeout(async () => {
      try {
        const res = await fetch(`/api/search?q=${encodeURIComponent(query)}`);
        if (!res.ok) return;
        const data = await res.json();
        if (els.cityInput.value.trim() === query) {
          renderSuggestions(data.results || []);
        }
      } catch {
        // Ignore transient autocomplete network failures
      }
    }, 240);
  });

  els.cityInput.addEventListener("keydown", (evt) => {
    if (els.suggestionsList.classList.contains("hidden") || !state.suggestions.length) {
      return;
    }
    if (evt.key === "ArrowDown") {
      evt.preventDefault();
      state.selectedSuggestionIndex =
        (state.selectedSuggestionIndex + 1) % state.suggestions.length;
      highlightSuggestion(state.selectedSuggestionIndex);
    } else if (evt.key === "ArrowUp") {
      evt.preventDefault();
      state.selectedSuggestionIndex =
        (state.selectedSuggestionIndex - 1 + state.suggestions.length) %
        state.suggestions.length;
      highlightSuggestion(state.selectedSuggestionIndex);
    } else if (evt.key === "Enter" && state.selectedSuggestionIndex >= 0) {
      evt.preventDefault();
      selectSuggestion(state.suggestions[state.selectedSuggestionIndex]);
    } else if (evt.key === "Escape") {
      hideSuggestions();
    }
  });

  els.cityInput.addEventListener("blur", () => {
    setTimeout(hideSuggestions, 150);
  });

  els.searchForm.addEventListener("submit", (evt) => {
    evt.preventDefault();
    const query = els.cityInput.value.trim();
    if (!query) {
      showError("Please enter a city name to search.");
      return;
    }
    hideSuggestions();
    loadWeatherByCity(query);
  });

  els.unitToggle.addEventListener("click", () => {
    state.unit = state.unit === "C" ? "F" : "C";
    localStorage.setItem(STORAGE_UNIT_KEY, state.unit);
    renderUnitToggle();
    if (state.weatherData) {
      renderWeather(state.weatherData);
    }
  });

  els.refreshBtn.addEventListener("click", () => {
    refreshCurrentWeather();
  });

  els.geoBtn.addEventListener("click", () => {
    if (!navigator.geolocation) {
      showError("Geolocation is not supported by your browser.");
      return;
    }
    clearError();
    setLoading(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        loadWeatherByCoords(pos.coords.latitude, pos.coords.longitude, {
          name: "Current Location",
          skipRecent: true,
        });
      },
      () => {
        setLoading(false);
        showError("Location access was denied. Please search for a city instead.");
      },
      { timeout: 8000 }
    );
  });

  // Initial boot
  renderUnitToggle();
  renderRecentCities();
  const initialCity = localStorage.getItem(STORAGE_LAST_CITY_KEY) || "New York";
  els.cityInput.value = initialCity;
  loadWeatherByCity(initialCity);
})();
