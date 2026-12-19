// ─── AP3X · room scouting (pure) ────────────────────────────────────────────
// Learns how each manager actually drafts from the league's own past drafts, then
// simulates the picks between now and your next turn to answer one question:
// "will this driver still be on the board when I pick?"
//
// How it works (nothing hidden, nothing invented):
//  1. Replay every past draft. At each pick, rank the drivers still on the board by
//     what the room could see THEN: how many times the league had already drafted him,
//     with his season-average FERDA points as the tiebreaker. (Tested against plain
//     season averages, same-track averages and per-manager counts on the league's real
//     drafts — this ranked actual picks best, though picks are only loosely predictable,
//     so the odds are deliberately broad.) Record where in that ranking the manager
//     reached: the best one, the 3rd best…
//  2. Per manager, that gives a "reach" curve (early rounds and late rounds kept
//     apart), blended with the whole league's curve so a few picks never overfit.
//  3. A manager who keeps coming back to the same driver gets that driver a boost.
//  4. To score a driver's survival we replay the real pick sequence many times with a
//     fixed random seed, each manager sampling a pick from their own curve.
//
// The draft order is the league's own (draft.js): the same order every round.

import { PLAYERS, SCHEDULES } from "../constants.js";
import { nameKey } from "../driverKey.js";
import { calcDriverScore } from "./scoring.js";
import { getDraftOrder, buildSnakeOrder } from "./draft.js";
import { scoredWeekList } from "./statsView.js";
import { storeFor } from "./events.js";

export const RANK_CAP = 12;             // reach curve buckets: rank 1…12, then "deeper"
export const PRIOR_STRENGTH = 10;       // how many picks the league curve counts for in a manager's curve
export const LOYALTY_GAIN = 1.5;        // a driver a manager ALWAYS takes is 2.5× as likely to go
const PRIOR_DECAY = 0.6;                // with no history at all: each rank is 0.6× as likely as the one above
const PHASES = ["early", "late"];       // rounds 1–2, rounds 3–5
export const phaseOf = round => (round <= 2 ? 0 : 1);

const tyIn = (year, w) => SCHEDULES[year]?.find(s => s.w === w)?.ty || "intermediate";

// ── Replaying a draft ────────────────────────────────────────────────────────
/**
 * The pick-by-pick draft for one week: [{ pid, driver, pickNum, round }].
 * Uses the saved draft log; for weeks entered by hand (lineup only) it rebuilds the
 * sequence from the lineup order. A mulligan swap-in is skipped (its original is lost).
 */
export function reconstructDraft(doc, w) {
  const src = storeFor(doc, w);
  const key = "w" + w;
  const log = src.drafts?.[key] || [];
  const seq = buildSnakeOrder(getDraftOrder(doc, w));
  if (log.length) return log.map((d, i) => ({ pid: d.pid, driver: d.driver, pickNum: i, round: seq[i]?.round || Math.floor(i / PLAYERS.length) + 1 }));
  const picks = src.picks?.[key];
  if (!picks) return [];
  const out = [];
  seq.forEach((t, i) => {
    const p = (picks[t.pid] || []).filter(x => !x.garage)[t.round - 1];
    if (p?.driver && !p.mulligan) out.push({ pid: t.pid, driver: p.driver, pickNum: i, round: t.round });
  });
  return out;
}

// ── "What the room could see" value ──────────────────────────────────────────
// value = (times the league has drafted him) + (season-average FERDA points ÷ 100).
// The points term only breaks ties, which is exactly how it is used: drivers nobody has
// drafted yet are ordered by how well they have run.
const seen = () => ({ pop: {}, avg: {} });
function addPicks(st, draft) {
  draft.forEach(pk => { const k = nameKey(pk.driver); if (k) st.pop[k] = (st.pop[k] || 0) + 1; });
}
function addResults(st, doc, w, wr, ty) {
  wr.raw.drivers.forEach(d => {
    if (!(d.finish > 0)) return;
    const k = nameKey(d.name);
    if (!k) return;
    const a = st.avg[k] || (st.avg[k] = { n: 0, sum: 0 });
    a.n++; a.sum += calcDriverScore(d, ty, false, !!wr.raw.threeStages).total;
  });
}
const valueOf = (st, k) => (st.pop[k] || 0) + (st.avg[k] ? st.avg[k].sum / st.avg[k].n / 100 : 0);
const hasSignal = (st, k) => !!st.pop[k] || !!st.avg[k];

/** Rank among the open drivers, ties split down the middle (0 = the room's top choice). */
function rankAmong(open, st, k) {
  const mine = valueOf(st, k);
  let better = 0, ties = 0;
  open.forEach(x => { const v = valueOf(st, x); if (v > mine + 1e-9) better++; else if (Math.abs(v - mine) <= 1e-9) ties++; });
  return Math.floor(better + Math.max(0, ties - 1) / 2);
}

/**
 * The room's own ranking of the drivers on the board (nameKeys, best first) — what the
 * simulation assumes other managers are looking at. Uses every draft and result in `docs`.
 */
export function roomValues(docs) {
  const st = seen();
  docs.forEach(({ year, doc }) => scoredWeekList(doc).forEach(({ w, wr }) => {
    addPicks(st, reconstructDraft(doc, w));
    addResults(st, doc, w, wr, tyIn(year, w));
  }));
  const out = {};
  new Set([...Object.keys(st.pop), ...Object.keys(st.avg)]).forEach(k => { out[k] = valueOf(st, k); });
  return out;
}

// ── Profiles ─────────────────────────────────────────────────────────────────
const emptyCurve = () => PHASES.map(() => Array(RANK_CAP + 1).fill(0));

/**
 * Learn the room.
 *   docs   [{ year, doc }]  season documents, oldest first (past seasons + the active one)
 * Returns
 *   { picks, league: counts[phase][rank], byPid: { [pid]: { n, counts[phase][rank], loyalty: { [nameKey]: 0–1 }, reach1 } } }
 * `counts[phase][i]` is how often a pick was the (i+1)-th best driver on the board; the last
 * bucket is "deeper than the cap". `loyalty` is the share of that manager's weeks they took him.
 * `reach1` is how often the manager takes the best driver on the board.
 */
export function buildRoomProfile(docs) {
  const league = emptyCurve();
  const byPid = {};
  PLAYERS.forEach(p => { byPid[p.id] = { n: 0, counts: emptyCurve(), took: {}, weeks: 0 }; });
  let picks = 0;
  const st = seen();                                  // carries across seasons: last year still counts

  docs.forEach(({ year, doc }) => {
    scoredWeekList(doc).forEach(({ w, wr }) => {
      const ty = tyIn(year, w);
      const field = [...new Set(wr.raw.drivers.filter(d => d.finish > 0).map(d => nameKey(d.name)).filter(Boolean))];
      const draft = reconstructDraft(doc, w);
      if (draft.length) {
        const taken = new Set();
        PLAYERS.forEach(p => { byPid[p.id].weeks++; });
        draft.forEach(pk => {
          const k = nameKey(pk.driver);
          const open = field.filter(x => !taken.has(x));
          // only learn from picks where the room had something to go on
          if (k && byPid[pk.pid] && open.includes(k) && open.filter(x => hasSignal(st, x)).length >= 10) {
            const idx = Math.min(rankAmong(open, st, k), RANK_CAP);
            const ph = phaseOf(pk.round);
            league[ph][idx]++; byPid[pk.pid].counts[ph][idx]++; byPid[pk.pid].n++; picks++;
          }
          if (k && byPid[pk.pid]) byPid[pk.pid].took[k] = (byPid[pk.pid].took[k] || 0) + 1;
          if (k) taken.add(k);
        });
        addPicks(st, draft);
      }
      addResults(st, doc, w, wr, ty);
    });
  });

  const leagueTop = league.reduce((t, c) => t + c[0], 0);
  Object.values(byPid).forEach(m => {
    m.loyalty = {};
    // taking a driver in half of all weeks (or more) = full loyalty
    Object.entries(m.took).forEach(([k, c]) => { if (m.weeks) m.loyalty[k] = Math.min(1, c / (0.5 * m.weeks)); });
    const top = m.counts.reduce((t, c) => t + c[0], 0);
    m.reach1 = m.n ? top / m.n : null;
  });
  return { picks, league, byPid, leagueReach1: picks ? leagueTop / picks : null };
}

/**
 * P(a pick lands on the i-th best driver on the board) for one manager and phase,
 * length RANK_CAP + 1 (the last bucket = "deeper"), summing to 1.
 */
export function reachCurve(profile, pid, phase) {
  const prior = Array.from({ length: RANK_CAP + 1 }, (_, i) => PRIOR_DECAY ** i);
  const ps = prior.reduce((t, x) => t + x, 0);
  const lg = profile?.league?.[phase] || [];
  const ln = lg.reduce((t, x) => t + x, 0);
  // league curve = observed counts blended with the geometric prior (so a thin league still behaves)
  const leagueP = prior.map((p, i) => ((lg[i] || 0) + 4 * (p / ps)) / (ln + 4));
  const m = profile?.byPid?.[pid];
  const c = m?.counts?.[phase] || [];
  const n = c.reduce((t, x) => t + x, 0);
  return leagueP.map((p, i) => ((c[i] || 0) + PRIOR_STRENGTH * p) / (n + PRIOR_STRENGTH));
}

/** Plain-English read on one manager for the drawer. */
export function describeManager(profile, pid) {
  const m = profile?.byPid?.[pid];
  if (!m || m.n < 8) return { pid, n: m?.n || 0, line: "Not enough drafts yet to read this manager.", style: null, favorites: [] };
  const early = reachCurve(profile, pid, 0);
  const top3 = early[0] + early[1] + early[2];                    // early rounds: chance of a top-3 board driver
  // "chalk" / "contrarian" are judged against THIS league's average, not a fixed bar
  const avg = profile.leagueReach1 ?? m.reach1;
  const style = m.reach1 >= avg + 0.06 ? "chalk" : m.reach1 <= avg - 0.06 ? "contrarian" : "balanced";
  const favorites = Object.entries(m.took).sort((a, b) => b[1] - a[1]).slice(0, 3).filter(([, n]) => n >= 3).map(([k, n]) => ({ key: k, n }));
  const pct = Math.round(m.reach1 * 100), lg = Math.round(avg * 100);
  const line = style === "chalk" ? `Goes for the room's top-ranked driver ${pct}% of the time (league: ${lg}%) — expect the obvious names to go.`
    : style === "contrarian" ? `Goes for the room's top-ranked driver only ${pct}% of the time (league: ${lg}%) — likes to reach for upside.`
    : `Goes for the room's top-ranked driver ${pct}% of the time (league: ${lg}%) — mixes safe and bold.`;
  return { pid, n: m.n, line, style, top3Early: Math.round(top3 * 100), favorites };
}

// ── Simulation ───────────────────────────────────────────────────────────────
/** Small fast seeded RNG (mulberry32) — the same inputs always give the same odds. */
export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Run one block of other managers' picks against a board.
 *   board    [nameKey] still available, best → worst by the room's own ranking
 *   turns    [{ pid, round }] the picks to simulate, in order
 *   profile  buildRoomProfile(...) — its per-manager loyalty pulls a pick toward a favorite
 *   random   a seeded rng()          curves  curvesFor(profile)
 * Returns the nameKeys still on the board afterwards (same order).
 */
export function simulateTurns(board, turns, profile, random, curves) {
  const left = [...board];
  for (const t of turns) {
    if (!left.length) break;
    const curve = curves[t.pid]?.[phaseOf(t.round)] || reachCurve(profile, t.pid, phaseOf(t.round));
    const deeper = Math.max(0, left.length - RANK_CAP);
    let total = 0;
    const w = left.map((k, i) => {
      const base = i < RANK_CAP ? curve[i] : (deeper ? curve[RANK_CAP] / deeper : 0);
      const wt = base * (1 + LOYALTY_GAIN * (profile?.byPid?.[t.pid]?.loyalty?.[k] || 0));
      total += wt;
      return wt;
    });
    let x = random() * total, pick = left.length - 1;
    for (let i = 0; i < w.length; i++) { x -= w[i]; if (x <= 0) { pick = i; break; } }
    left.splice(pick, 1);
  }
  return left;
}

/** Precompute every manager's reach curves once per board (they don't change per sim). */
export const curvesFor = profile =>
  Object.fromEntries(PLAYERS.map(p => [p.id, PHASES.map((_, ph) => reachCurve(profile, p.id, ph))]));

/**
 * Survival odds: { [nameKey]: 0–1 } — the chance each driver is still on the board after `turns`.
 */
export function survivalOdds({ board, turns, profile, sims = 400, seed = 1 }) {
  const curves = curvesFor(profile);
  const alive = Object.fromEntries(board.map(k => [k, 0]));
  for (let s = 0; s < sims; s++) {
    simulateTurns(board, turns, profile, rng(seed * 7919 + s), curves).forEach(k => { alive[k]++; });
  }
  Object.keys(alive).forEach(k => { alive[k] = alive[k] / sims; });
  return alive;
}

/** Stable small integer from a string (for seeding). */
export function hashSeed(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}
