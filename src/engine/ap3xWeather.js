// ─── AP3X · race-day weather (pure) ─────────────────────────────────────────
// A forecast for the track on race day, from Open-Meteo (free, no key, no account —
// the only thing sent is the track's latitude/longitude and the race date).
//
// What weather is allowed to do, and nothing more:
//   • HOT + DRY (race-day high ≥ 85°F, rain chance < 50%) at a non-superspeedway track
//     = "slick": tires fall off, so cars that gain spots are worth up to ±10% more
//     (see ap3xModel.WEATHER_MAX_SWING). Cars that lose spots are worth up to 10% less.
//   • RAIN RISK (≥ 50%) is shown as a warning only. We can't know how a rain-shortened
//     race plays out, so it never moves a number.
// With no forecast (more than ~2 weeks out, offline) weather is simply left out.

import { trackSlug } from "./cheatSheet.js";

export const HOT_F = 85;
export const RAIN_RISK_PCT = 50;
export const FORECAST_HORIZON_DAYS = 15;     // Open-Meteo forecasts reach about 16 days

/** Track → [latitude, longitude]. Keyed by the same slugs as the Ferda Tips sheets. */
export const TRACK_COORDS = {
  "atlanta": [33.3854, -84.3167],
  "bristol": [36.5158, -82.2570],
  "cota": [30.1328, -97.6411],
  "charlotte": [35.3519, -80.6828],
  "chicagoland": [41.4770, -88.0561],
  "darlington": [34.2954, -79.9042],
  "daytona": [29.1852, -81.0705],
  "dover": [39.1900, -75.5307],
  "homestead": [25.4517, -80.4088],
  "indianapolis": [39.7950, -86.2347],
  "iowa": [41.6756, -93.0147],
  "kansas": [39.1157, -94.8310],
  "las-vegas": [36.2722, -115.0100],
  "martinsville": [36.6340, -79.8512],
  "michigan": [42.0667, -84.2420],
  "n-wilkesboro": [36.1340, -81.1060],
  "nashville": [36.0014, -86.3979],
  "new-hampshire": [43.3628, -71.4605],
  "phoenix": [33.3753, -112.3117],
  "pocono": [41.0553, -75.5116],
  "richmond": [37.5921, -77.4187],
  "san-diego": [32.6850, -117.1900],
  "sonoma": [38.1613, -122.4547],
  "talladega": [33.5693, -86.0643],
  "texas": [33.0372, -97.2814],
  "wwt-raceway": [38.6516, -90.1366],
  "watkins-glen": [42.3369, -76.9272],
};

const MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };

/** "Feb 21" + 2027 → "2027-02-21" (null if it can't be read). */
export function raceDateISO(year, label) {
  const m = String(label || "").trim().match(/^([A-Za-z]{3})[a-z]*\.?\s+(\d{1,2})$/);
  const mon = m && MONTHS[m[1].toLowerCase()];
  if (!mon) return null;
  return `${year}-${String(mon).padStart(2, "0")}-${String(+m[2]).padStart(2, "0")}`;
}

/** Whole days from `now` to the ISO date (race day counts as 0; past = negative). */
export function daysUntil(iso, now = Date.now()) {
  const today = new Date(now);
  const t0 = Date.UTC(today.getFullYear(), today.getMonth(), today.getDate());
  const [y, m, d] = iso.split("-").map(Number);
  return Math.round((Date.UTC(y, m - 1, d) - t0) / 86400000);
}

/**
 * Where and when to ask. Returns { url } or { reason } when no forecast is possible:
 *   reason: "no-track" | "no-date" | "past" | "too-far"
 */
export function forecastRequest({ track, year, dateLabel, now = Date.now() }) {
  const coords = TRACK_COORDS[trackSlug(track)];
  if (!coords) return { reason: "no-track" };
  const iso = raceDateISO(year, dateLabel);
  if (!iso) return { reason: "no-date" };
  const away = daysUntil(iso, now);
  if (away < 0) return { reason: "past" };
  if (away > FORECAST_HORIZON_DAYS) return { reason: "too-far", daysAway: away };
  const q = new URLSearchParams({
    latitude: String(coords[0]), longitude: String(coords[1]),
    daily: "temperature_2m_max,precipitation_probability_max,wind_speed_10m_max",
    temperature_unit: "fahrenheit", wind_speed_unit: "mph", timezone: "auto",
    start_date: iso, end_date: iso,
  });
  return { url: `https://api.open-meteo.com/v1/forecast?${q}`, date: iso, daysAway: away };
}

/**
 * Open-Meteo response → what AP3X uses, or null if it has no usable day.
 *   { highF, rainPct, windMph, hot, rainRisk, slick, date }
 * `ty` is the track type: superspeedway packs never go "slick" (tire falloff isn't the story there).
 */
export function readForecast(json, ty) {
  const d = json?.daily;
  const highF = d?.temperature_2m_max?.[0];
  if (!Number.isFinite(highF)) return null;
  const rainPct = Number.isFinite(d?.precipitation_probability_max?.[0]) ? d.precipitation_probability_max[0] : null;
  const windMph = Number.isFinite(d?.wind_speed_10m_max?.[0]) ? d.wind_speed_10m_max[0] : null;
  const hot = highF >= HOT_F;
  const rainRisk = rainPct != null && rainPct >= RAIN_RISK_PCT;
  return {
    date: d.time?.[0] || null,
    highF: Math.round(highF), rainPct, windMph: windMph == null ? null : Math.round(windMph),
    hot, rainRisk,
    slick: hot && !rainRisk && ty !== "superspeedway",
  };
}

/** One plain sentence for the drawer / the Simplified card. */
export function weatherLine(w, reason) {
  if (!w) {
    return reason === "too-far" ? "Forecast isn't posted yet — it shows up about two weeks before the race."
      : reason === "past" ? "Race day has passed."
      : "No forecast available right now, so weather isn't counted.";
  }
  const bits = [`${w.highF}°F`];
  if (w.rainPct != null) bits.push(`${w.rainPct}% rain`);
  if (w.windMph != null) bits.push(`${w.windMph} mph wind`);
  const tail = w.rainRisk ? " Rain could change this race — AP3X can't predict how, so it isn't counted."
    : w.slick ? " Hot and dry: tires wear out, so drivers who move forward get a small boost."
    : "";
  return `Race day: ${bits.join(" · ")}.${tail}`;
}
