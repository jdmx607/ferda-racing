import { useEffect, useMemo, useState } from "react";
import { SCHEDULE, ACTIVE_SEASON } from "../constants";
import { nameKey } from "../driverKey";
import { fetchDriverProjections } from "../nascar";
import { currentTrack } from "../engine/cheatSheet";
import { getToRear } from "../engine/scouting";
import { ap3xBoard } from "../engine/ap3xDraft";
import { forecastRequest, readForecast, weatherLine } from "../engine/ap3xWeather";
import { useCheatSheet } from "./useCheatSheet";
import { useStartingGrid } from "./useNascarFeeds";
import { useArchivedSeasons } from "./useDriverCard";

// ── Forecast (Open-Meteo: free, no key; only the track's coordinates + the date are sent) ──
const FORECAST_TTL = 30 * 60 * 1000;
const forecasts = new Map();                 // url → { at, promise }
function loadForecast(url) {
  const hit = forecasts.get(url);
  if (hit && Date.now() - hit.at < FORECAST_TTL) return hit.promise;
  const promise = fetch(url).then(r => (r.ok ? r.json() : null)).catch(() => null);
  forecasts.set(url, { at: Date.now(), promise });
  return promise;
}

/** Race-day weather for one week: { weather, line, reason } — weather is null until / unless a forecast exists. */
export function useRaceWeather(week, enabled = true) {
  const info = SCHEDULE.find(s => s.w === week);
  const req = useMemo(
    () => (info ? forecastRequest({ track: info.t, year: ACTIVE_SEASON, dateLabel: info.d }) : { reason: "no-date" }),
    [info?.t, info?.d]                                   // eslint-disable-line react-hooks/exhaustive-deps
  );
  const [state, setState] = useState({ url: null, weather: null, done: false });
  useEffect(() => {
    if (!enabled || !req.url) return undefined;
    let alive = true;
    loadForecast(req.url).then(json => {
      if (alive) setState({ url: req.url, weather: readForecast(json, info?.ty), done: true });
    });
    return () => { alive = false; };
  }, [enabled, req.url, info?.ty]);
  const ready = state.url === req.url && state.done;
  const weather = ready ? state.weather : null;
  return { weather, reason: req.reason || (ready && !weather ? "none" : null), line: weatherLine(weather, req.reason) };
}

// ── Practice-informed projections (SportsDataIO) — only when the drawer asks, once per week ──
const paceCache = new Map();                 // week → Promise<{ pace, note }>

/** SportsDataIO's raw error → one calm sentence. */
function paceNote(res) {
  const e = String(res?.error || "");
  if (/key rejected|HTTP 40[13]/i.test(e)) return "SportsDataIO isn't connected for NASCAR yet.";
  if (/no projections|not available yet|typically post/i.test(e)) return "SportsDataIO hasn't posted projections yet (they usually appear Thursday or Friday).";
  return "It isn't available right now.";
}
function loadPace(week) {
  if (!paceCache.has(week)) {
    paceCache.set(week, fetchDriverProjections(week).then(res => {
      if (!res?.ok) return { pace: null, note: paceNote(res) };
      const pace = {};
      res.drivers.forEach(d => { if (d.projectedFinish > 0) pace[nameKey(d.name)] = { finish: d.projectedFinish, led: d.projectedLapsLed || 0 }; });
      return Object.keys(pace).length ? { pace, note: null } : { pace: null, note: "SportsDataIO has no projections posted yet." };
    }).catch(() => ({ pace: null, note: "Couldn't reach SportsDataIO." })));
  }
  return paceCache.get(week);
}

/**
 * Everything AP3X knows for one manager and week.
 *   enabled   compute only while it is on screen (the engine runs ~100 ms)
 *   withPace  also ask for practice projections (the drawer does; the Simplified card doesn't)
 * Returns { board, weather, weatherLine, paceNote, loading }.
 */
export function useAp3x({ data, week, pid, enabled = true, withPace = false }) {
  const race = currentTrack(week);
  const sheet = useCheatSheet(enabled ? race?.slug : null);
  const grid = useStartingGrid(week, enabled && !!race);
  const wx = useRaceWeather(week, enabled);
  const archives = useArchivedSeasons(enabled);
  const [pace, setPace] = useState({ week: null, pace: null, note: null });
  useEffect(() => {
    if (!enabled || !withPace) return undefined;
    let alive = true;
    loadPace(week).then(r => { if (alive) setPace({ week, ...r }); });
    return () => { alive = false; };
  }, [enabled, withPace, week]);
  const paceNow = pace.week === week ? pace : { pace: null, note: withPace ? "Checking for practice data…" : null };

  const board = useMemo(() => {
    if (!enabled || !data || !pid) return null;
    return ap3xBoard({
      data, week, pid,
      ctx: {
        sheet: sheet.data, grid, pace: paceNow.pace, weather: wx.weather, archives,
        toRear: new Set(getToRear(data, week)),
      },
    });
  }, [enabled, data, week, pid, sheet.data, grid, paceNow.pace, wx.weather, archives]);

  return {
    board, weather: wx.weather, weatherLine: wx.line, weatherReason: wx.reason,
    paceNote: paceNow.note, sheetLoading: sheet.loading, sheetError: sheet.error,
  };
}
