import { writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { forecastUrl } = require("../../app.js");
const output = resolve(process.cwd(), process.argv[2] || "weather-fallback.json");
const requiredHourly = [
  "time",
  "temperature_2m",
  "relative_humidity_2m",
  "precipitation_probability",
  "precipitation",
  "weather_code",
  "wind_speed_10m",
  "wind_gusts_10m"
];

function validate(data) {
  if (!data || !Array.isArray(data.hourly?.time) || data.hourly.time.length < 168) {
    throw new Error("Weather response does not contain a full seven-day hourly forecast.");
  }
  if (data.hourly_units?.time !== "unixtime" || data.hourly_units?.temperature_2m !== "°C" ||
      data.hourly_units?.relative_humidity_2m !== "%" || data.hourly_units?.wind_speed_10m !== "km/h") {
    throw new Error("Weather response units are not compatible with the app.");
  }
  for (const key of requiredHourly) {
    if (!Array.isArray(data.hourly[key]) || data.hourly[key].length !== data.hourly.time.length) {
      throw new Error(`Weather response is missing hourly ${key}.`);
    }
  }
}

const response = await fetch(forecastUrl(), {
  headers: { "User-Agent": "laundry-drying-app-weather-fallback/1.0" },
  signal: AbortSignal.timeout(30000)
});
if (!response.ok) throw new Error(`Weather fallback request failed with HTTP ${response.status}.`);
const data = await response.json();
validate(data);
const envelope = {
  version: 1,
  generated_at: new Date().toISOString(),
  source: "Open-Meteo Forecast API",
  data
};
await writeFile(output, `${JSON.stringify(envelope)}\n`, "utf8");
console.log(`Wrote ${output} with ${data.hourly.time.length} hourly values.`);
