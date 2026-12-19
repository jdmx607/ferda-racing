import { describe, test, expect } from "vitest";
import {
  raceDateISO, daysUntil, forecastRequest, readForecast, weatherLine, TRACK_COORDS, HOT_F,
} from "./ap3xWeather.js";
import { SCHEDULES } from "../constants.js";
import { trackSlug } from "./cheatSheet.js";

const NOW = new Date(2027, 1, 14, 9, 0).getTime();      // Feb 14, 2027, local time

describe("track coordinates", () => {
  test("every track on every schedule has coordinates", () => {
    const missing = new Set();
    Object.values(SCHEDULES).forEach(s => s.forEach(r => { if (!TRACK_COORDS[trackSlug(r.t)]) missing.add(r.t); }));
    expect([...missing]).toEqual([]);
  });
  test("all coordinates are plausible US lat/lon", () => {
    Object.values(TRACK_COORDS).forEach(([lat, lon]) => {
      expect(lat).toBeGreaterThan(24); expect(lat).toBeLessThan(50);
      expect(lon).toBeGreaterThan(-125); expect(lon).toBeLessThan(-66);
    });
  });
});

describe("race dates", () => {
  test("schedule labels become ISO dates", () => {
    expect(raceDateISO(2027, "Feb 21")).toBe("2027-02-21");
    expect(raceDateISO(2026, "Sep 5")).toBe("2026-09-05");
    expect(raceDateISO(2027, "Dec 3")).toBe("2027-12-03");
    expect(raceDateISO(2027, "TBD")).toBeNull();
    expect(raceDateISO(2027, "")).toBeNull();
  });
  test("every schedule date parses", () => {
    Object.entries(SCHEDULES).forEach(([year, s]) => s.forEach(r => expect(raceDateISO(year, r.d), `${year} ${r.r}`).not.toBeNull()));
  });
  test("daysUntil counts calendar days", () => {
    expect(daysUntil("2027-02-14", NOW)).toBe(0);
    expect(daysUntil("2027-02-21", NOW)).toBe(7);
    expect(daysUntil("2027-02-13", NOW)).toBe(-1);
  });
});

describe("forecastRequest", () => {
  const ask = o => forecastRequest({ track: "Daytona", year: 2027, dateLabel: "Feb 21", now: NOW, ...o });
  test("a race inside the horizon gets a keyless Open-Meteo URL with only coordinates + the date", () => {
    const r = ask();
    expect(r.url).toMatch(/^https:\/\/api\.open-meteo\.com\/v1\/forecast\?/);
    expect(r.url).toContain("latitude=29.1852"); expect(r.url).toContain("start_date=2027-02-21"); expect(r.url).toContain("temperature_unit=fahrenheit");
    expect(r.url).not.toMatch(/key|token|user|email/i);
  });
  test("too far out, past, unknown track, unreadable date → a reason, never a URL", () => {
    expect(ask({ dateLabel: "Jun 6" })).toMatchObject({ reason: "too-far" });
    expect(ask({ dateLabel: "Feb 1" })).toEqual({ reason: "past" });
    expect(ask({ track: "Nowhere" })).toEqual({ reason: "no-track" });
    expect(ask({ dateLabel: "soon" })).toEqual({ reason: "no-date" });
  });
  test("the 15-day edge is inclusive", () => {
    expect(ask({ dateLabel: "Mar 1" }).url).toBeDefined();      // 15 days out
    expect(ask({ dateLabel: "Mar 2" }).reason).toBe("too-far");
  });
});

describe("readForecast", () => {
  const json = (hi, rain, wind = 8) => ({ daily: { time: ["2027-07-04"], temperature_2m_max: [hi], precipitation_probability_max: [rain], wind_speed_10m_max: [wind] } });
  test("hot and dry at an intermediate = slick", () => {
    expect(readForecast(json(HOT_F, 10), "intermediate")).toMatchObject({ highF: 85, hot: true, rainRisk: false, slick: true });
  });
  test("cool, or rainy, or a superspeedway = not slick", () => {
    expect(readForecast(json(70, 5), "intermediate").slick).toBe(false);
    expect(readForecast(json(95, 60), "intermediate")).toMatchObject({ rainRisk: true, slick: false });
    expect(readForecast(json(95, 5), "superspeedway").slick).toBe(false);
  });
  test("bad / empty responses give null", () => {
    expect(readForecast(null, "intermediate")).toBeNull();
    expect(readForecast({ daily: {} }, "intermediate")).toBeNull();
    expect(readForecast({ daily: { temperature_2m_max: [null] } }, "intermediate")).toBeNull();
  });
  test("missing rain / wind are tolerated", () => {
    expect(readForecast({ daily: { temperature_2m_max: [90] } }, "intermediate")).toMatchObject({ highF: 90, rainPct: null, windMph: null, slick: true });
  });
});

describe("weatherLine", () => {
  test("says plainly when there is no forecast", () => {
    expect(weatherLine(null, "too-far")).toMatch(/two weeks/);
    expect(weatherLine(null)).toMatch(/isn't counted/);
  });
  test("explains what weather did (and didn't) do", () => {
    const base = { highF: 91, rainPct: 10, windMph: 9, hot: true, rainRisk: false };
    expect(weatherLine({ ...base, slick: true })).toMatch(/Hot and dry/);
    expect(weatherLine({ ...base, rainPct: 70, rainRisk: true, slick: false })).toMatch(/isn't counted/);
    expect(weatherLine({ ...base, highF: 60, hot: false, slick: false })).not.toMatch(/Hot and dry/);
  });
});
