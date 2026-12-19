// ─── AP3X · xFRL — Expected FERDA points (pure) ─────────────────────────────
// A transparent projection built from REAL past outcomes, scored with the league's own
// rules (calcDriverScore): every past finish / laps-led line is re-scored as if it had
// happened from THIS week's starting spot, then blended with fixed weights.
//
//   Track & package fit      30   this driver's Next Gen results at this track
//   Practice / pace          25   SportsDataIO's practice-informed projection (when posted)
//   Current form             20   his last 5 scored FERDA races
//   Manufacturer             15   his make's average result at this track
//   Weather                 ±10%  hot, slick tracks reward drivers who gain spots as tires fall off
//
// Components with no data are dropped and the rest are re-weighted, so a missing input
// never silently counts as zero — the breakdown says exactly what was used.

import { calcDriverScore } from "./scoring.js";
import { STAGE_POINTS } from "../constants.js";

const r1 = n => Math.round(n * 10) / 10;
const clampFinish = f => Math.max(1, Math.min(40, Math.round(f)));

export const XFRL_WEIGHTS = { track: 30, pace: 25, form: 20, oem: 15 };
export const WEATHER_MAX_SWING = 0.10;

/** Score one past outcome as if it had happened from `start` (mull = mulligan scoring: finish + net position only). */
export function scoreOutcome(o, { ty, start = null, mull = false, three = false }) {
  const line = {
    finish: clampFinish(o.finish), qualPos: start ?? o.start ?? null, lapsLed: o.led || 0,
    dnf: !!o.dnf, dq: false, pole: false, stage1: 0, stage2: 0, stage3: 0,
  };
  return calcDriverScore(line, ty, mull, three).total;
}

/** Average stage points per race (S1–S3 positions + stage-win bonuses) from raw league lines. */
export function stageAvg(lines) {
  if (!lines?.length) return 0;
  const sum = lines.reduce((t, d) => {
    let s = 0;
    [d.stage1, d.stage2, d.stage3].forEach(p => { if (p > 0 && p <= 10) s += STAGE_POINTS[p]; });
    [d.stageWin1, d.stageWin2, d.stageWin3].forEach(w => { if (w) s += 2.5; });
    return t + s;
  }, 0);
  return sum / lines.length;
}

function weightedMean(scored) {
  const w = scored.reduce((t, x) => t + x.w, 0);
  return w ? scored.reduce((t, x) => t + x.s * x.w, 0) / w : null;
}

/** Weighted quantile of [{ s, w }] (q = 0.25 → the "floor"). */
export function quantile(scored, q) {
  if (!scored.length) return null;
  const a = [...scored].sort((x, y) => x.s - y.s);
  const total = a.reduce((t, x) => t + x.w, 0);
  let acc = 0;
  for (const x of a) { acc += x.w / total; if (acc >= q) return x.s; }
  return a[a.length - 1].s;
}

/** P(a driver beats b) from two weighted score distributions (independent draws). */
export function probBeats(a, b) {
  const wa = a.reduce((t, x) => t + x.w, 0), wb = b.reduce((t, x) => t + x.w, 0);
  if (!wa || !wb) return null;
  let p = 0;
  a.forEach(x => b.forEach(y => { if (x.s > y.s) p += x.w * y.w; else if (x.s === y.s) p += 0.5 * x.w * y.w; }));
  return p / (wa * wb);
}

/**
 * Expected FERDA points.
 *   track  [{ finish, led, dnf, start, w }]   Next Gen results here (w = recency weight)
 *   form   [{ finish, led, dnf, start, w }]   last scored races
 *   pace   { finish, led } | null             practice-informed projection
 *   oem    { finish } | null                  manufacturer baseline here
 *   stage  average stage points per race (added once; not available in public history)
 *   weather { slick, pd }                     pd = driver's average place-diff (spots gained)
 * Returns null with no data at all, else
 *   { xfrl, floor, dist:[{s,w}], parts:[{ id, label, weight, pts, n }], coverage }
 */
export function xfrl({ ty, start = null, track = [], form = [], pace = null, oem = null, stage = 0, weather = null, three = false, mull = false }) {
  const sc = o => scoreOutcome(o, { ty, start, mull, three });
  const comps = [
    { id: "track", label: "Track & package fit", base: XFRL_WEIGHTS.track, outs: track },
    { id: "pace",  label: "Practice / pace",     base: XFRL_WEIGHTS.pace,  outs: pace ? [{ ...pace, w: 1 }] : [] },
    { id: "form",  label: "Current form",        base: XFRL_WEIGHTS.form,  outs: form },
    { id: "oem",   label: "Manufacturer",        base: XFRL_WEIGHTS.oem,   outs: oem ? [{ ...oem, w: 1 }] : [] },
  ].map(c => {
    const scored = c.outs.filter(o => o.finish > 0).map(o => ({ s: sc(o), w: o.w ?? 1 }));
    return { ...c, scored, pts: weightedMean(scored) };
  });
  const live = comps.filter(c => c.pts != null);
  const have = live.reduce((t, c) => t + c.base, 0);
  if (!have) return null;

  let base = live.reduce((t, c) => t + (c.base / have) * c.pts, 0);
  const add = mull ? 0 : stage;
  let total = base + add;
  let weatherFactor = 1;
  if (!mull && weather?.slick && total > 0) {
    weatherFactor = 1 + WEATHER_MAX_SWING * Math.tanh((weather.pd || 0) / 5);
    total *= weatherFactor;
  }

  // distribution for floor / head-to-head: each component's outcomes weighted by its share
  const dist = live.flatMap(c => {
    const cw = c.base / have, sw = c.scored.reduce((t, x) => t + x.w, 0);
    return c.scored.map(x => ({ s: x.s + add, w: cw * x.w / sw }));
  });
  return {
    xfrl: r1(total),
    floor: r1(quantile(dist, 0.25) * weatherFactor),
    stage: r1(add),
    weatherFactor: Math.round(weatherFactor * 1000) / 1000,
    dist,
    parts: comps.map(c => ({
      id: c.id, label: c.label, n: c.scored.length,
      weight: c.pts != null ? Math.round((c.base / have) * 100) : 0,
      pts: c.pts != null ? r1(c.pts) : null,
    })),
    coverage: have / (XFRL_WEIGHTS.track + XFRL_WEIGHTS.pace + XFRL_WEIGHTS.form + XFRL_WEIGHTS.oem),
  };
}
