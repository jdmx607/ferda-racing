// ─── AP3X · draft engine (pure) ─────────────────────────────────────────────
// Turns the league's data into a ranked, explained board for ONE manager at ONE moment
// of the draft: every available driver's expected FERDA points (ap3xModel), the odds he
// is still there when you pick (ap3xRoom, replaying the real pick order), and a
// two-pick look-ahead — "if I take him now, what's left for my next pick?".
//
// Rules-based and deterministic: same data in → same answer out. No network, no AI
// service; every number traces back to the league's scoring rules and real results.

import { ACTIVE_PICKS, ACTIVE_SEASON, SCHEDULE, DRIVER_INFO } from "../constants.js";
import { nameKey } from "../driverKey.js";
import { xfrl, stageAvg } from "./ap3xModel.js";
import { survivalOdds, simulateTurns, curvesFor, rng, hashSeed, roomValues, buildRoomProfile, describeManager } from "./ap3xRoom.js";
import { getDraftOrder, buildSnakeOrder } from "./draft.js";
import { availableDrivers, splitName } from "./simple.js";
import { scoredWeekList } from "./statsView.js";
import { storeFor } from "./events.js";
import { TIERS } from "./cheatSheet.js";
import { hasPdUpside } from "./scouting.js";

export const TOP_K = 12;            // candidates that get the full look-ahead
export const SIMS = 240;            // look-ahead simulations per candidate
export const SAFE = 0.75;           // survives ≥ 75% → "can wait"
export const GONE = 0.35;           // survives ≤ 35% → "likely gone"

const r1 = n => Math.round(n * 10) / 10;
/** Odds as a whole percent, never 0 or 100: a simulation can't promise certainty. */
export const shownPct = p => Math.min(99, Math.max(1, Math.round(p * 100)));
const pct = shownPct;

// ── Building each driver's inputs ────────────────────────────────────────────
/** Next Gen recency weights (tracks_master.json): this and last season 1, two back 0.75, older 0.5. */
export const recencyWeight = (season, latest) => {
  const d = latest - season;
  return d <= 1 ? 1 : d === 2 ? 0.75 : 0.5;
};

const isDnf = r => !!r.status && String(r.status).toLowerCase() !== "running";

/** The sheet's race log for a driver → model outcomes with recency weights. */
export function trackOutcomes(sheetDriver, latestSeason) {
  return (sheetDriver?.log || []).filter(r => r.finish > 0).map(r => ({
    finish: r.finish, led: r.led || 0, dnf: isDnf(r), start: r.start ?? null, w: recencyWeight(r.season, latestSeason),
  }));
}

/** "Chevy" (the app) and "Chevrolet" (the sheets) are the same make; so are the rest — compare on one spelling. */
export const normMake = m => {
  const s = String(m || "").toLowerCase();
  return s.startsWith("chev") ? "Chevrolet" : s.startsWith("ford") ? "Ford" : s.startsWith("toy") ? "Toyota" : s ? m : null;
};

/** What each manufacturer averages at this track: { [make]: { finish, led } } (recency-weighted). */
export function makeBaselines(sheet) {
  const latest = Math.max(0, ...(sheet?.seasons || []));
  const acc = {};
  (sheet?.drivers || []).forEach(d => {
    const make = normMake(d.make);
    if (!make) return;
    (d.log || []).filter(r => r.finish > 0).forEach(r => {
      const w = recencyWeight(r.season, latest);
      const a = acc[make] || (acc[make] = { w: 0, f: 0, l: 0 });
      a.w += w; a.f += w * r.finish; a.l += w * (r.led || 0);
    });
  });
  const out = {};
  Object.entries(acc).forEach(([make, a]) => { if (a.w) out[make] = { finish: a.f / a.w, led: a.l / a.w }; });
  return out;
}

/** A driver's last `n` scored FERDA races (newest first) as model outcomes + the raw lines. */
export function formOutcomes(data, key, n = 5) {
  const lines = [];
  [...scoredWeekList(data)].reverse().forEach(({ w, wr }) => {
    if (lines.length >= n) return;
    const d = wr.raw.drivers.find(x => nameKey(x.name) === key);
    if (d && d.finish > 0) lines.push({ w, d });
  });
  return {
    outs: lines.map(({ d }) => ({ finish: d.finish, led: d.lapsLed || 0, dnf: !!d.dnf, start: d.qualPos || null, w: 1 })),
    finishes: lines.map(({ d }) => (d.dnf ? "DNF" : `P${d.finish}`)),
  };
}

/** Average stage points per race from this driver's own FERDA lines (same track type first). */
export function stageFor(data, key, ty) {
  const same = [], all = [];
  scoredWeekList(data).forEach(({ w, wr }) => {
    const d = wr.raw.drivers.find(x => nameKey(x.name) === key);
    if (!d || !(d.finish > 0)) return;
    all.push(d);
    if (SCHEDULE.find(s => s.w === w)?.ty === ty) same.push(d);
  });
  const use = same.length >= 2 ? same : all.length >= 2 ? all : [];
  return { pts: use.length ? stageAvg(use) : 0, races: use.length };
}

// ── Plain-English reasons ────────────────────────────────────────────────────
/** Up to three short, honest reasons for one row (most useful first). */
export function reasonsFor(row, { track = "this track" } = {}) {
  const out = [];
  if (row.toRear) out.push({ tone: "caution", text: "Starts at the back this week (inspection / backup car)." });
  if (row.pdUpside) out.push({ tone: "go", text: `Starts P${row.start} but usually finishes much better — big place-gain upside.` });
  const st = row.sheetStats;
  if (st?.starts >= 2) {
    out.push({ tone: st.avgFinish <= 12 ? "go" : st.avgFinish >= 24 ? "caution" : "", text: `Averages P${st.avgFinish} at ${track} over ${st.starts} Next Gen starts${st.wins ? ` (${st.wins} win${st.wins > 1 ? "s" : ""})` : ""}.` });
  }
  if (row.formFinishes?.length >= 3) out.push({ tone: "", text: `Last ${row.formFinishes.length} races: ${row.formFinishes.join(" · ")}.` });
  if (row.weatherNote) out.push({ tone: row.weatherNote.tone, text: row.weatherNote.text });
  if (row.tier && out.length < 3) out.push({ tone: "", text: `Ferda Tips rates him "${TIERS[row.tier].plain}".` });
  if (row.xfrl == null) return [{ tone: "caution", text: "Not enough history on him to project — treat him as a gamble." }];
  return out.slice(0, 3);
}

/** One calm sentence for Simplified Mode (no jargon). */
export function plainSentence(row, track) {
  if (!row || row.xfrl == null) return "";
  const st = row.sheetStats;
  const where = st?.starts >= 2 ? `He usually finishes around ${ord(Math.round(st.avgFinish))} at ${track}.`
    : row.formFinishes?.length >= 3 ? `He has been running well lately.` : "";
  return `${where} I think he scores about ${Math.round(row.xfrl)} points.`.trim();
}
const ord = n => { const s = ["th", "st", "nd", "rd"], v = n % 100; return n + (s[(v - 20) % 10] || s[v] || s[0]); };

// ── The board ────────────────────────────────────────────────────────────────
/** Opponent turns before my next slot (`before`), then between that slot and the one after (`after`). */
export function pickWindows(snake, pickNum, pid) {
  const before = [], after = [];
  let mineAt = -1, nextMine = -1;
  for (let i = pickNum; i < snake.length; i++) {
    if (snake[i].pid === pid) { if (mineAt < 0) mineAt = i; else { nextMine = i; break; } continue; }
    (mineAt < 0 ? before : after).push({ pid: snake[i].pid, round: snake[i].round });
  }
  return { before, after: nextMine >= 0 ? after : [], mineAt, hasAfter: nextMine >= 0 };
}

/**
 * Everything for one decision.
 *   ctx.sheet      Ferda Tips sheet for this track (or null while loading / offline)
 *   ctx.grid       { [nameKey]: startPos } or null
 *   ctx.pace       { [nameKey]: { finish, led } } or null (practice-informed projection)
 *   ctx.weather    readForecast(...) or null
 *   ctx.archives   { [year]: seasonDoc } past seasons (more drafts to learn from)
 *   ctx.profile    a prebuilt buildRoomProfile (skips re-learning)
 *   ctx.toRear     Set of drivers flagged to the rear
 */
export function ap3xBoard({ data, week, pid, ctx = {}, sims = SIMS }) {
  const info = SCHEDULE.find(s => s.w === week);
  if (!info) return { state: "none", rows: [], rec: null };
  const src = storeFor(data, week);
  const key = "w" + week;
  const draft = src.drafts?.[key] || [];
  const snake = buildSnakeOrder(getDraftOrder(data, week));
  const pickNum = draft.length;
  const sheet = ctx.sheet || null;
  const grid = ctx.grid || null;

  const base = { week, ty: info.ty, track: info.t, pickNum, total: snake.length };
  if (pickNum >= snake.length) return { ...base, state: "complete", rows: [], rec: null };
  const mineLeft = snake.slice(pickNum).filter(t => t.pid === pid).length;
  const savedMine = (src.picks?.[key]?.[pid] || []).filter(p => !p.garage).length;
  if (!mineLeft || savedMine >= ACTIVE_PICKS) return { ...base, state: "done", rows: [], rec: null };

  const onClock = snake[pickNum].pid === pid;
  const pool = availableDrivers(data, week);

  // ── every driver's expected points ────────────────────────────────────────
  const latest = Math.max(0, ...(sheet?.seasons || []));
  const oem = makeBaselines(sheet);
  const sheetBy = new Map((sheet?.drivers || []).map(d => [d.key, d]));
  const rows = pool.map(driver => {
    const k = nameKey(driver);
    const sd = sheetBy.get(k) || null;
    const form = formOutcomes(data, k);
    const st = stageFor(data, k, info.ty);
    const start = grid?.[k] ?? null;
    const make = normMake(sd?.make || DRIVER_INFO[driver]?.make);
    const pd = sd?.stats?.avgPlaceDiff ?? null;
    const w = ctx.weather?.slick && pd != null ? { slick: true, pd } : null;
    const m = xfrl({
      ty: info.ty, start, track: trackOutcomes(sd, latest), form: form.outs,
      pace: ctx.pace?.[k] || null, oem: make && oem[make] ? oem[make] : null, stage: st.pts, weather: w,
    });
    const avgFinish = sd?.stats?.avgFinish ?? null;
    const weatherNote = w && Math.abs(pd) >= 1
      ? (pd > 0 ? { tone: "go", text: `Gains about ${r1(pd)} spots a race here — helps when tires wear in the heat.` }
                : { tone: "caution", text: `Tends to lose about ${r1(-pd)} spots a race here — hurts when tires wear in the heat.` })
      : null;
    return {
      driver, key: k, ...splitName(driver), team: DRIVER_INFO[driver]?.team || sd?.team || "", make,
      xfrl: m?.xfrl ?? null, floor: m?.floor ?? null, parts: m?.parts || [], stage: m?.stage ?? 0, coverage: m?.coverage ?? 0,
      weatherFactor: m?.weatherFactor ?? 1, tier: sd?.tier ?? null,
      sheetStats: sd?.stats || null, formFinishes: form.finishes, start,
      toRear: !!ctx.toRear?.has?.(driver),
      pdUpside: hasPdUpside(start, avgFinish),
      weatherNote,
    };
  });
  const rated = rows.filter(r => r.xfrl != null);

  // ── the room ──────────────────────────────────────────────────────────────
  const docs = [
    ...Object.entries(ctx.archives || {}).map(([y, doc]) => ({ year: +y, doc })).filter(d => d.year !== ACTIVE_SEASON).sort((a, b) => a.year - b.year),
    { year: ACTIVE_SEASON, doc: data },
  ];
  const profile = ctx.profile || buildRoomProfile(docs);
  const vals = roomValues(docs);
  const board = rows.map(r => r.key).sort((a, b) => (vals[b] ?? -1e9) - (vals[a] ?? -1e9) || a.localeCompare(b));
  const byKey = new Map(rows.map(r => [r.key, r]));
  const x = k => byKey.get(k)?.xfrl ?? 0;
  const bestOf = list => list.reduce((m, k) => Math.max(m, x(k)), 0);

  const { before, after, hasAfter } = pickWindows(snake, pickNum, pid);
  const seed = hashSeed(`${week}:${pickNum}:${pid}`);
  const curves = curvesFor(profile);
  const surviveNow = before.length ? survivalOdds({ board, turns: before, profile, sims: 400, seed }) : Object.fromEntries(board.map(k => [k, 1]));

  // ── look-ahead on the best candidates ─────────────────────────────────────
  const cands = [...rated].sort((a, b) => b.xfrl - a.xfrl).slice(0, TOP_K);
  const plan = {};
  cands.forEach(c => {
    let acc = 0;
    for (let j = 0; j < sims; j++) {
      const left = before.length ? simulateTurns(board, before, profile, rng(seed + j), curves) : board;
      if (left.includes(c.key)) {
        const rest = left.filter(k => k !== c.key);
        const next = hasAfter ? simulateTurns(rest, after, profile, rng(seed + 100003 + j), curves) : [];
        acc += c.xfrl + bestOf(next);
      } else {
        // he's gone — I take the best who's left instead
        const f = left.filter(k => byKey.get(k)?.xfrl != null).sort((a, b) => x(b) - x(a))[0];
        const rest = left.filter(k => k !== f);
        const next = hasAfter ? simulateTurns(rest, after, profile, rng(seed + 100003 + j), curves) : [];
        acc += (f ? x(f) : 0) + bestOf(next);
      }
    }
    plan[c.key] = acc / sims;
  });

  const ranked = [...cands].sort((a, b) => plan[b.key] - plan[a.key] || b.xfrl - a.xfrl);
  const rec = ranked[0] || null;

  // If I take `rec` now, who is still there for my pick after? (only meaningful on the clock)
  let surviveNext = {};
  if (onClock && rec && hasAfter) {
    surviveNext = survivalOdds({ board: board.filter(k => k !== rec.key), turns: after, profile, sims: 400, seed: seed + 7 });
  }
  const topX = rec ? Math.max(...cands.map(c => c.xfrl)) : 0;

  const verdictOf = r => {
    if (r.xfrl == null) return { id: "unrated", label: "NO DATA" };
    if (onClock) {
      if (rec && r.key === rec.key) return { id: "take", label: "TAKE NOW" };
      const s = surviveNext[r.key];
      if (s == null) return { id: "pass", label: "" };
      if (s >= SAFE) return { id: "wait", label: "CAN WAIT" };
      if (s <= GONE && r.xfrl >= topX - 6) return { id: "gone", label: "GONE BY YOUR NEXT PICK" };
      return { id: "pass", label: "" };
    }
    const s = surviveNow[r.key] ?? 1;
    if (rec && r.key === rec.key) return { id: "target", label: "BEST TARGET" };
    if (s <= GONE) return { id: "gone", label: "LIKELY GONE" };
    if (s >= SAFE) return { id: "safe", label: "LIKELY THERE" };
    return { id: "pass", label: "" };
  };

  const out = rows.map(r => ({
    ...r,
    survive: surviveNow[r.key] ?? 1,
    surviveNext: surviveNext[r.key] ?? null,
    plan: plan[r.key] ?? null,
    verdict: verdictOf(r),
    reasons: reasonsFor(r, { track: info.t }),
  })).sort((a, b) => {
    const pa = a.plan ?? -1, pb = b.plan ?? -1;
    if (pa !== pb) return pb - pa;
    return (b.xfrl ?? -1) - (a.xfrl ?? -1) || a.name.localeCompare(b.name);
  });
  const recRow = rec ? out.find(r => r.key === rec.key) : null;

  // plain-English headline
  let headline = "";
  if (recRow) {
    const next = hasAfter ? bestNextFor(recRow, out, surviveNext, onClock) : null;
    headline = onClock
      ? `Take #${recRow.num} ${recRow.name}.${next ? ` ${next}` : ""}`
      : `Your best target is #${recRow.num} ${recRow.name} — about ${pct(recRow.survive)}% likely to still be there when you pick.`;
  }

  return {
    ...base, state: onClock ? "myTurn" : "waiting", onClock, untilMe: before.length,
    rows: out, rec: recRow, headline,
    notes: {
      sheet: !!sheet, form: rated.some(r => r.formFinishes.length > 0), grid: !!grid, pace: !!ctx.pace && Object.keys(ctx.pace).length > 0, weather: !!ctx.weather,
      room: profile.picks,
    },
    managers: Object.keys(profile.byPid).map(p => describeManager(profile, p)),
    coverageAvg: rated.length ? r1(rated.reduce((t, r) => t + r.coverage, 0) / rated.length) : 0,
  };
}

function bestNextFor(rec, rows, surviveNext, onClock) {
  if (!onClock) return "";
  const next = rows.filter(r => r.key !== rec.key && r.xfrl != null && surviveNext[r.key] != null)
    .sort((a, b) => b.xfrl * surviveNext[b.key] - a.xfrl * surviveNext[a.key])[0];
  return next && surviveNext[next.key] >= 0.5
    ? `#${next.num} ${next.name} has a ${pct(surviveNext[next.key])}% chance to still be there at your next pick.` : "";
}
