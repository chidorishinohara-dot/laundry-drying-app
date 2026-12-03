(function (root, factory) {
  const provider = factory();
  if (typeof module === "object" && module.exports) module.exports = provider;
  else root.WeatherProvider = provider;
})(globalThis, function () {
  "use strict";
  const HOUR = 3600000;
  const CACHE_KEY = "laundry-drying-weather-cache-v2";
  const LOCATION_KEY = "laundry-drying-location-v1";
  const MAX_FALLBACK_AGE = 36 * HOUR;
  const DEFAULT_LOCATION = Object.freeze({
    name: "上海（默认）",
    latitude: 31.2304,
    longitude: 121.4737,
    timezone: "Asia/Shanghai",
    source: "default"
  });
  const PRESET_CITIES = Object.freeze([
    { name: "上海", latitude: 31.2304, longitude: 121.4737, timezone: "Asia/Shanghai", source: "city" },
    { name: "北京", latitude: 39.9042, longitude: 116.4074, timezone: "Asia/Shanghai", source: "city" },
    { name: "广州", latitude: 23.1291, longitude: 113.2644, timezone: "Asia/Shanghai", source: "city" },
    { name: "成都", latitude: 30.5728, longitude: 104.0668, timezone: "Asia/Shanghai", source: "city" }
  ]);

  const valueAt = (data, key, i) => data[key]?.[i] ?? null;
  const maximum = (a, b) => Number.isFinite(a) && Number.isFinite(b) ? Math.max(a, b) : null;

  function normalizeLocation(loc) {
    if (!loc || !Number.isFinite(loc.latitude) || !Number.isFinite(loc.longitude)) return DEFAULT_LOCATION;
    return {
      name: typeof loc.name === "string" && loc.name.trim() ? loc.name.trim() : "自定义位置",
      latitude: Number(loc.latitude.toFixed(4)),
      longitude: Number(loc.longitude.toFixed(4)),
      timezone: typeof loc.timezone === "string" && loc.timezone ? loc.timezone : "auto",
      source: loc.source || "city"
    };
  }

  function locationKey(loc) {
    const n = normalizeLocation(loc);
    return `${n.latitude.toFixed(2)},${n.longitude.toFixed(2)}`;
  }

  function loadLocation() {
    try {
      const raw = localStorage.getItem(LOCATION_KEY);
      if (!raw) return DEFAULT_LOCATION;
      return normalizeLocation(JSON.parse(raw));
    } catch {
      return DEFAULT_LOCATION;
    }
  }

  function saveLocation(loc) {
    const normalized = normalizeLocation(loc);
    try {
      localStorage.setItem(LOCATION_KEY, JSON.stringify(normalized));
    } catch { /* ignore storage limits */ }
    return normalized;
  }

  function forecastUrl(loc = DEFAULT_LOCATION) {
    const target = normalizeLocation(loc);
    const url = new URL("https://api.open-meteo.com/v1/forecast");
    url.search = new URLSearchParams({
      latitude: String(target.latitude),
      longitude: String(target.longitude),
      timezone: target.timezone || "auto",
      timeformat: "unixtime",
      forecast_days: "8",
      wind_speed_unit: "kmh",
      precipitation_unit: "mm",
      temperature_unit: "celsius",
      current: "temperature_2m,relative_humidity_2m,precipitation,weather_code,wind_speed_10m,wind_gusts_10m",
      hourly: "temperature_2m,relative_humidity_2m,precipitation_probability,precipitation,weather_code,wind_speed_10m,wind_gusts_10m"
    }).toString();
    return url;
  }

  function geocodeUrl(query) {
    const url = new URL("https://geocoding-api.open-meteo.com/v1/search");
    url.search = new URLSearchParams({
      name: query.trim(),
      count: "6",
      language: "zh",
      format: "json"
    }).toString();
    return url;
  }

  function parseWeather(data, now = Date.now()) {
    const source = data.hourly;
    const units = data.hourly_units;
    if (!Array.isArray(source?.time) || units?.time !== "unixtime" ||
        units.wind_speed_10m !== "km/h" ||
        units.precipitation !== "mm" || units.temperature_2m !== "°C" ||
        units.relative_humidity_2m !== "%" || units.precipitation_probability !== "%" ||
        units.wind_gusts_10m !== "km/h") throw new Error("天气数据格式或单位不完整");
    const utcOffsetMs = Number.isFinite(data.utc_offset_seconds) ? data.utc_offset_seconds * 1000 : 8 * HOUR;
    const localMidnight = Math.floor((now + utcOffsetMs) / (24 * HOUR)) * 24 * HOUR - utcOffsetMs;
    const cutoff = localMidnight + 7 * 24 * HOUR;
    const hours = [];
    // Aggregates at T describe [T-1h, T), unlike instantaneous temperature/RH.
    for (let i = 1; i < source.time.length; i++) {
      const start = source.time[i - 1] * 1000;
      const end = source.time[i] * 1000;
      if (!Number.isFinite(start) || !Number.isFinite(end) || end - start !== HOUR || end <= now || start >= cutoff) continue;
      hours.push({
        date: new Date(start),
        end: new Date(end),
        temperature: valueAt(source, "temperature_2m", i - 1),
        humidity: valueAt(source, "relative_humidity_2m", i - 1),
        wind: maximum(valueAt(source, "wind_speed_10m", i - 1), valueAt(source, "wind_speed_10m", i)),
        gust: valueAt(source, "wind_gusts_10m", i),
        weatherCode: maximum(valueAt(source, "weather_code", i - 1), valueAt(source, "weather_code", i)),
        rainProbability: valueAt(source, "precipitation_probability", i),
        precipitation: valueAt(source, "precipitation", i)
      });
    }
    if (!hours.length) throw new Error("没有有效的未来小时预报");
    const current = data.current && Number.isFinite(data.current.time) ? {
      date: new Date(data.current.time * 1000),
      temperature: data.current.temperature_2m ?? null,
      humidity: data.current.relative_humidity_2m ?? null,
      precipitation: data.current.precipitation ?? null,
      weatherCode: data.current.weather_code ?? null,
      wind: data.current.wind_speed_10m ?? null,
      gust: data.current.wind_gusts_10m ?? null
    } : null;
    return {
      current,
      hours,
      timezone: typeof data.timezone === "string" ? data.timezone : "Asia/Shanghai",
      utcOffsetSeconds: Number.isFinite(data.utc_offset_seconds) ? data.utc_offset_seconds : 8 * 3600,
      grid: { latitude: data.latitude, longitude: data.longitude }
    };
  }

  function buildDemoPayload(now = Date.now(), loc = DEFAULT_LOCATION) {
    const target = normalizeLocation(loc);
    const startSec = Math.floor(now / HOUR) * 3600 - 3600;
    const dayProfiles = [
      { tLo: 16, tHi: 25, rhLo: 44, rhHi: 74, wind: 11, rain: 10, code: 1 },
      { tLo: 15, tHi: 23, rhLo: 52, rhHi: 80, wind: 9, rain: 45, code: 2 },
      { tLo: 14, tHi: 19, rhLo: 76, rhHi: 92, wind: 8, rain: 75, code: 61 },
      { tLo: 17, tHi: 26, rhLo: 38, rhHi: 68, wind: 13, rain: 5, code: 0 },
      { tLo: 16, tHi: 24, rhLo: 46, rhHi: 74, wind: 10, rain: 15, code: 1 },
      { tLo: 15, tHi: 22, rhLo: 58, rhHi: 84, wind: 8, rain: 30, code: 3 },
      { tLo: 16, tHi: 25, rhLo: 42, rhHi: 72, wind: 12, rain: 10, code: 1 },
      { tLo: 16, tHi: 24, rhLo: 45, rhHi: 74, wind: 11, rain: 10, code: 1 }
    ];
    const time = [];
    const temperature_2m = [];
    const relative_humidity_2m = [];
    const wind_speed_10m = [];
    const wind_gusts_10m = [];
    const precipitation_probability = [];
    const precipitation = [];
    const weather_code = [];
    const count = 192;
    const baseDay = Math.floor((now + 8 * HOUR) / (24 * HOUR));

    for (let i = 0; i < count; i++) {
      const ts = startSec + i * 3600;
      const ms = ts * 1000;
      const dayIdx = Math.max(0, Math.min(dayProfiles.length - 1, Math.floor((ms + 8 * HOUR) / (24 * HOUR)) - baseDay));
      const p = dayProfiles[dayIdx];
      const h = new Date(ms + 8 * HOUR).getUTCHours();
      const wave = (Math.cos(((h - 14) / 24) * 2 * Math.PI) + 1) / 2;
      time.push(ts);
      temperature_2m.push(Number((p.tLo + (p.tHi - p.tLo) * wave).toFixed(1)));
      relative_humidity_2m.push(Math.round(p.rhHi - (p.rhHi - p.rhLo) * wave));
      wind_speed_10m.push(Number((p.wind + 3 * wave).toFixed(1)));
      wind_gusts_10m.push(Number((p.wind * 1.55 + 4 * wave).toFixed(1)));
      precipitation_probability.push(p.rain);
      precipitation.push(p.code >= 61 && h >= 9 && h <= 17 ? 1.2 : 0);
      weather_code.push(p.code);
    }

    const nowIdx = 1;
    return {
      latitude: target.latitude,
      longitude: target.longitude,
      timezone: "Asia/Shanghai",
      utc_offset_seconds: 28800,
      current: {
        time: time[nowIdx],
        temperature_2m: temperature_2m[nowIdx],
        relative_humidity_2m: relative_humidity_2m[nowIdx],
        precipitation: precipitation[nowIdx],
        weather_code: weather_code[nowIdx],
        wind_speed_10m: wind_speed_10m[nowIdx],
        wind_gusts_10m: wind_gusts_10m[nowIdx]
      },
      hourly_units: {
        time: "unixtime",
        temperature_2m: "°C",
        relative_humidity_2m: "%",
        wind_speed_10m: "km/h",
        wind_gusts_10m: "km/h",
        precipitation: "mm",
        precipitation_probability: "%"
      },
      hourly: {
        time,
        temperature_2m,
        relative_humidity_2m,
        wind_speed_10m,
        wind_gusts_10m,
        precipitation_probability,
        precipitation,
        weather_code
      }
    };
  }

  function fetchJson(url, timeoutMs) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    return fetch(url, { signal: controller.signal, cache: "no-store" })
      .then(async (response) => {
        if (!response.ok) throw new Error(`天气服务返回 HTTP ${response.status}`);
        return response.json();
      })
      .catch((error) => {
        if (error.name === "AbortError") throw new Error("天气接口请求超时");
        throw error;
      })
      .finally(() => clearTimeout(timer));
  }

  async function searchCities(query) {
    const trimmed = String(query || "").trim();
    if (!trimmed) return [];
    const data = await fetchJson(geocodeUrl(trimmed), 8000);
    if (!Array.isArray(data?.results)) return [];
    return data.results.map((item) => ({
      name: [item.name, item.admin1, item.country].filter(Boolean).slice(0, 2).join(" · "),
      latitude: Number(item.latitude.toFixed(4)),
      longitude: Number(item.longitude.toFixed(4)),
      timezone: item.timezone || "auto",
      source: "city"
    }));
  }

  function requestCurrentPosition(timeoutMs = 10000) {
    return new Promise((resolve, reject) => {
      if (typeof navigator !== "object" || !navigator.geolocation) {
        reject(new Error("当前浏览器不支持定位，请手动搜索城市"));
        return;
      }
      navigator.geolocation.getCurrentPosition(
        (pos) => resolve({
          name: "当前定位",
          latitude: Number(pos.coords.latitude.toFixed(4)),
          longitude: Number(pos.coords.longitude.toFixed(4)),
          timezone: "auto",
          source: "gps"
        }),
        (err) => {
          if (err.code === 1) reject(new Error("未授予位置权限，可在浏览器设置中开启或手动选城市"));
          else if (err.code === 3) reject(new Error("获取定位超时，请重试或手动选城市"));
          else reject(new Error("无法获取当前定位，请手动搜索城市"));
        },
        { enableHighAccuracy: false, timeout: timeoutMs, maximumAge: 10 * 60000 }
      );
    });
  }

  function fallbackUrl() {
    const base = typeof location === "object" && location.href ? location.href : "https://example.invalid/";
    return new URL("./weather-fallback.json", base).toString();
  }

  function parseEnvelope(envelope, now = Date.now()) {
    const generatedAt = Date.parse(envelope?.generated_at ?? envelope?.saved_at);
    if (envelope?.version !== 1 || !Number.isFinite(generatedAt) || !envelope.data) {
      throw new Error("备用天气数据格式不完整");
    }
    const age = now - generatedAt;
    if (age > MAX_FALLBACK_AGE || age < -HOUR) throw new Error("备用天气数据已过期");
    return { weather: parseWeather(envelope.data, now), generatedAt, age };
  }

  function saveBrowserCache(data, loc, savedAt = Date.now()) {
    try {
      localStorage.setItem(CACHE_KEY, JSON.stringify({
        version: 1,
        locationKey: locationKey(loc),
        generated_at: new Date(savedAt).toISOString(),
        data
      }));
    } catch { /* Private browsing or storage quotas must not break live weather. */ }
  }

  function loadBrowserCache(loc, now = Date.now()) {
    try {
      const raw = localStorage.getItem(CACHE_KEY);
      if (!raw) throw new Error("没有本机缓存");
      const parsed = JSON.parse(raw);
      if (parsed.locationKey && parsed.locationKey !== locationKey(loc)) {
        throw new Error("本机缓存对应其他地点");
      }
      return parseEnvelope(parsed, now);
    } catch (error) {
      if (error.message) throw error;
      throw new Error("无法读取本机缓存");
    }
  }

  function withSource(weather, kind, generatedAt, loc) {
    return { ...weather, location: normalizeLocation(loc), source: { kind, generatedAt } };
  }

  function demoWeather(now = Date.now(), loc = DEFAULT_LOCATION) {
    return withSource(parseWeather(buildDemoPayload(now, loc), now), "demo", now, loc);
  }

  async function fetchWeather(options = {}) {
    const loc = normalizeLocation(options.location || loadLocation());
    const forceDemo = options.forceDemo ||
      (typeof location === "object" && new URLSearchParams(location.search).get("demo") === "1");
    if (forceDemo) return demoWeather(Date.now(), loc);

    const failures = [];
    try {
      const data = await fetchJson(forecastUrl(loc), 10000);
      saveBrowserCache(data, loc);
      return withSource(parseWeather(data), "live", Date.now(), loc);
    } catch (error) {
      failures.push(error.message || "实时接口连接失败");
    }

    // Only use same-origin site fallback if it matches the default location coordinates.
    if (locationKey(loc) === locationKey(DEFAULT_LOCATION)) {
      try {
        const envelope = await fetchJson(fallbackUrl(), 5000);
        const fallback = parseEnvelope(envelope);
        saveBrowserCache(envelope.data, loc, fallback.generatedAt);
        return withSource(fallback.weather, "site-fallback", fallback.generatedAt, loc);
      } catch { /* ignore if site fallback not published */ }
    }

    try {
      const cached = loadBrowserCache(loc);
      return withSource(cached.weather, "browser-cache", cached.generatedAt, loc);
    } catch { /* no valid local cache for this location */ }

    // Never silently fabricate fake weather when real weather fails.
    throw new Error(`无法获取 Open-Meteo 实时天气（${failures[0]}）`);
  }

  return {
    LOCATION: DEFAULT_LOCATION,
    DEFAULT_LOCATION,
    PRESET_CITIES,
    CACHE_KEY,
    LOCATION_KEY,
    MAX_FALLBACK_AGE,
    normalizeLocation,
    locationKey,
    loadLocation,
    saveLocation,
    forecastUrl,
    geocodeUrl,
    searchCities,
    requestCurrentPosition,
    fallbackUrl,
    parseWeather,
    parseEnvelope,
    buildDemoPayload,
    demoWeather,
    fetchWeather
  };
});
