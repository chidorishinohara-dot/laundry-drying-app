(function (root, factory) {
  const provider = factory();
  if (typeof module === "object" && module.exports) module.exports = provider;
  else root.WeatherProvider = provider;
})(globalThis, function () {
  "use strict";
  const HOUR = 3600000;
  const CACHE_KEY = "laundry-drying-weather-cache-v1";
  const MAX_FALLBACK_AGE = 36 * HOUR;
  const LOCATION = Object.freeze({ name: "示例位置", latitude: 31.2304, longitude: 121.4737 });
  const valueAt = (data, key, i) => data[key]?.[i] ?? null;
  const maximum = (a, b) => Number.isFinite(a) && Number.isFinite(b) ? Math.max(a, b) : null;

  function forecastUrl() {
    const url = new URL("https://api.open-meteo.com/v1/forecast");
    url.search = new URLSearchParams({
      latitude: LOCATION.latitude,
      longitude: LOCATION.longitude,
      timezone: "Asia/Shanghai",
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

  function parseWeather(data, now = Date.now()) {
    const source = data.hourly;
    const units = data.hourly_units;
    if (!Array.isArray(source?.time) || units?.time !== "unixtime" ||
        units.wind_speed_10m !== "km/h" ||
        units.precipitation !== "mm" || units.temperature_2m !== "°C" ||
        units.relative_humidity_2m !== "%" || units.precipitation_probability !== "%" ||
        units.wind_gusts_10m !== "km/h") throw new Error("天气数据格式或单位不完整");
    const localMidnight = Math.floor((now + 8 * HOUR) / (24 * HOUR)) * 24 * HOUR - 8 * HOUR;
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
    return { current, hours, grid: { latitude: data.latitude, longitude: data.longitude } };
  }

  function buildDemoPayload(now = Date.now()) {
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
      latitude: LOCATION.latitude,
      longitude: LOCATION.longitude,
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
        if (!response.ok) throw new Error(`天气服务暂不可用（${response.status}）`);
        return response.json();
      })
      .catch((error) => {
        if (error.name === "AbortError") throw new Error("天气请求超时");
        throw error;
      })
      .finally(() => clearTimeout(timer));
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

  function saveBrowserCache(data, savedAt = Date.now()) {
    try {
      localStorage.setItem(CACHE_KEY, JSON.stringify({ version: 1, generated_at: new Date(savedAt).toISOString(), data }));
    } catch { /* Private browsing or storage quotas must not break live weather. */ }
  }

  function loadBrowserCache(now = Date.now()) {
    try {
      const raw = localStorage.getItem(CACHE_KEY);
      if (!raw) throw new Error("没有本机备用天气数据");
      return parseEnvelope(JSON.parse(raw), now);
    } catch (error) {
      if (error.message) throw error;
      throw new Error("无法读取本机备用天气数据");
    }
  }

  function withSource(weather, kind, generatedAt) {
    return { ...weather, source: { kind, generatedAt } };
  }

  function demoWeather(now = Date.now()) {
    return withSource(parseWeather(buildDemoPayload(now), now), "demo", now);
  }

  async function fetchWeather(options = {}) {
    const forceDemo = options.forceDemo ||
      (typeof location === "object" && new URLSearchParams(location.search).get("demo") === "1");
    if (forceDemo) return demoWeather();

    try {
      const data = await fetchJson(forecastUrl(), 10000);
      saveBrowserCache(data);
      return withSource(parseWeather(data), "live", Date.now());
    } catch { /* fall through to site snapshot */ }

    try {
      const envelope = await fetchJson(fallbackUrl(), 5000);
      const fallback = parseEnvelope(envelope);
      saveBrowserCache(envelope.data, fallback.generatedAt);
      return withSource(fallback.weather, "site-fallback", fallback.generatedAt);
    } catch { /* fall through to browser cache */ }

    try {
      const cached = loadBrowserCache();
      return withSource(cached.weather, "browser-cache", cached.generatedAt);
    } catch { /* fall through to built-in demo weather so UI is never blank */ }

    return demoWeather();
  }

  return {
    LOCATION, CACHE_KEY, MAX_FALLBACK_AGE,
    forecastUrl, fallbackUrl, parseWeather, parseEnvelope,
    buildDemoPayload, demoWeather, fetchWeather
  };
});
