// ─── AP3X · "Ask AP3X" league lookups (pure, rules-based) ───────────────────
// Answers a handful of plain questions straight from the league's own records.
// It matches keywords — it is NOT a chat model and never guesses. The records it can
// see are: the champions list (2019–), career finish totals, the record book, this
// season's draft / mulligans, and AP3X's own board for this week. There is NO
// race-by-race data for 2019–2025, so it says so instead of making something up.

import { PLAYERS, PNAME, DRIVERS, ACTIVE_SEASON } from "../constants.js";
import { CHAMPION_HISTORY } from "../championsHistory.js";
import { CAREER_STATS, LEAGUE_RACES, RECORD_BOOK } from "../careerStats.js";
import { getTitleTally, getReigning } from "./champions.js";
import { getCareerCards, getLongestStreak, peatLabel } from "./career.js";
import { draftStatus, myPicks, splitName } from "./simple.js";
import { getMulliganAllowance } from "./mulligans.js";
import { shownPct } from "./ap3xDraft.js";

export const EXAMPLES = [
  "Who won the 2024 title?",
  "How many titles does Justin have?",
  "Who's the reigning champion?",
  "Longest championship streak?",
  "How many mulligans do I have left?",
  "Who picks next?",
  "How does Hamlin run here?",
  "What's the weather?",
];

const norm = s => String(s || "").toLowerCase().replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim();
const has = (q, ...words) => words.some(w => q.includes(w));

/** Which manager is the question about? "big monroe" before "monroe"; "my / I / me" = the asker. */
export function whichPlayer(q, me) {
  if (q.includes("big monroe") || q.includes("bigmonroe")) return "bigmonroe";
  for (const p of PLAYERS) if (new RegExp(`\\b${PNAME[p.id].toLowerCase()}\\b`).test(q)) return p.id;
  if (/\b(my|i|me|mine)\b/.test(q)) return me;
  return null;
}

/** A driver named in the question (by last name, full name, or "#12"), from the pool. */
export function whichDriver(q) {
  const num = q.match(/#\s?(\d{1,3})\b/)?.[1];
  const hit = DRIVERS.find(d => {
    const { num: n, name } = splitName(d);
    const full = norm(name.split(" / ")[0]);
    const last = full.split(" ").filter(w => !["jr", "sr", "ii", "iii"].includes(w)).slice(-1)[0];
    if (num && n === num) return true;
    if (full && q.includes(full)) return true;
    return !!last && last.length > 3 && new RegExp(`\\b${last}\\b`).test(q);
  });
  return hit || null;
}

const yearOf = q => {
  const m = q.match(/\b(20\d\d)\b/);
  return m ? +m[1] : null;
};

/**
 * Answer one question.
 *   ctx { data, week, me, board (ap3xBoard result or null), weather (sentence) }
 * Returns { ok, text } — never throws, never invents.
 */
export function askAp3x(question, ctx) {
  const q = norm(question);
  const { data, week, me, board, weather } = ctx;
  if (!q) return { ok: false, text: "Ask me something — try one of the examples below." };
  const who = whichPlayer(q, me);
  const year = yearOf(q);

  // ── drivers (this week) ────────────────────────────────────────────────────
  const drv = whichDriver(q);
  if (drv && !has(q, "title", "champion")) {
    const row = board?.rows?.find(r => r.driver === drv);
    if (!row) return { ok: true, text: `${drv} isn't on this week's open board — he's already drafted or isn't eligible.` };
    if (row.xfrl == null) return { ok: true, text: `I don't have enough history on ${row.name} to project him.` };
    const st = row.sheetStats;
    const bits = [`AP3X projects ${row.name} for about ${row.xfrl} FERDA points (floor ${row.floor}) at ${board.track}.`];
    if (st?.starts) bits.push(`He has ${st.starts} Next Gen start${st.starts > 1 ? "s" : ""} here, averaging P${st.avgFinish}${st.wins ? `, with ${st.wins} win${st.wins > 1 ? "s" : ""}` : ""}.`);
    if (board.state === "waiting" || board.state === "myTurn") bits.push(`Odds he's still there at your pick: ${shownPct(row.survive)}%.`);
    return { ok: true, text: bits.join(" ") };
  }

  // ── weather ────────────────────────────────────────────────────────────────
  if (has(q, "weather", "forecast", "rain", "temperature", "hot")) return { ok: true, text: weather || "No forecast available right now." };

  // ── race-level history we don't have (2019–2025) ───────────────────────────
  if (year && year < ACTIVE_SEASON && /\b(week|race|weekend|round|stage|stages|lap|laps|finish|finished|score|scored|points|pick|picks|drafted)\b/.test(q)) {
    return { ok: false, text: `I only have champions and career totals for ${year} — not race-by-race results or lineups. Try "Who won the ${year} title?"` };
  }

  // ── champions / titles ─────────────────────────────────────────────────────
  if (has(q, "reigning", "defending", "current champ", "last year", "who is the champion", "who s the champion", "whos the champion")) {
    const r = getReigning(CHAMPION_HISTORY);
    return { ok: true, text: `${PNAME[r.pid]} is the reigning champion (${r.season.year})${r.dynasty ? ` — ${r.dynasty.toLowerCase()}` : ""}.` };
  }
  if (has(q, "streak", "dynasty", "peat", "in a row", "consecutive")) {
    const s = getLongestStreak(CHAMPION_HISTORY);
    return { ok: true, text: s ? `The longest championship streak is ${PNAME[s.pid]}'s ${s.length >= 2 ? peatLabel(s.length) : "single title"}, ${s.startYear}–${s.endYear}.` : "Nobody has repeated yet." };
  }
  if (year && has(q, "title", "champion", "won", "winner", "crown", "season")) {
    const s = CHAMPION_HISTORY.find(h => h.year === year);
    if (!s) return { ok: true, text: `I have no season on record for ${year}.` };
    const split = s.regularSeason !== s.overall;
    return { ok: true, text: split
      ? `${year}: ${PNAME[s.overall]} won the Overall title and ${PNAME[s.regularSeason]} won the Regular Season (a split crown).`
      : `${year}: ${PNAME[s.overall]} won both the Regular Season and the Overall title.` };
  }
  if (has(q, "title", "titles", "champion", "championship", "championships", "crowns")) {
    const tally = getTitleTally(CHAMPION_HISTORY);
    if (who) {
      const t = tally.find(x => x.id === who);
      const yrs = CHAMPION_HISTORY.filter(h => h.overall === who).map(h => h.year).sort();
      return { ok: true, text: `${PNAME[who]} has ${t.overall} Overall title${t.overall === 1 ? "" : "s"}${yrs.length ? ` (${yrs.join(", ")})` : ""} and ${t.regularSeason} Regular Season title${t.regularSeason === 1 ? "" : "s"}.` };
    }
    return { ok: true, text: `Overall titles: ${tally.map(t => `${PNAME[t.id]} ${t.overall}`).join(", ")}.` };
  }

  // ── career totals ──────────────────────────────────────────────────────────
  if (has(q, "wins", "win", "podium", "career", "record", "all time", "alltime", "best")) {
    const cards = getCareerCards(CAREER_STATS, CHAMPION_HISTORY);
    if (who) {
      const c = cards.find(x => x.id === who);
      return { ok: true, text: `${PNAME[who]}: ${c.finishes.first} wins in ${c.races} races (${c.winPct}%), podium rate ${c.podiumPct}%. ${c.milestone}.` };
    }
    const top = [...cards].sort((a, b) => b.finishes.first - a.finishes.first)[0];
    return { ok: true, text: `${PNAME[top.id]} leads the career win list with ${top.finishes.first} (of ${LEAGUE_RACES} league races). The single-season record is ${RECORD_BOOK.seasonWins.wins} wins by ${PNAME[RECORD_BOOK.seasonWins.pid]} (${RECORD_BOOK.seasonWins.year}); the top single-week score is ${RECORD_BOOK.weekScore.pts} by ${PNAME[RECORD_BOOK.weekScore.pid]} (${RECORD_BOOK.weekScore.race} ${RECORD_BOOK.weekScore.year}).` };
  }

  // ── this season: mulligans, picks, the clock ───────────────────────────────
  if (has(q, "mulligan")) {
    const pid = who || me;
    const m = getMulliganAllowance(data, pid, week);
    return { ok: true, text: `${pid === me ? "You have" : `${PNAME[pid]} has`} ${m.remaining} mulligan${m.remaining === 1 ? "" : "s"} left (${m.used} used of ${m.max}).` };
  }
  if (has(q, "my picks", "my lineup", "my team", "my drivers", "who do i have")) {
    const list = myPicks(data, week, me).filter(p => p.driver).map(p => p.driver);
    return { ok: true, text: list.length ? `Your picks this week: ${list.join(", ")}.` : "You haven't made any picks this week yet." };
  }
  if (has(q, "who picks", "my turn", "on the clock", "next pick", "when do i pick", "when do i")) {
    const s = draftStatus(data, week, me);
    const text = s.state === "myTurn" ? "It's your turn to pick right now."
      : s.state === "waiting" ? `${PNAME[s.onClock]} is on the clock. You pick #${s.nextOverall} overall (round ${s.nextRound}).`
      : s.state === "done" ? "All of your picks are in."
      : s.state === "complete" ? "The draft is finished."
      : s.state === "gated" ? `The draft opens ${new Date(s.opensAt).toLocaleString(undefined, { weekday: "long", hour: "numeric", minute: "2-digit" })}.`
      : "There's no draft right now.";
    return { ok: true, text };
  }

  // ── history we don't have ──────────────────────────────────────────────────
  if (year && year < 2026) {
    return { ok: false, text: `I only have champions and career totals for ${year} — not race-by-race results. Try "Who won the ${year} title?"` };
  }
  return { ok: false, text: "I can answer questions about champions, career wins, mulligans, who picks next, this week's drivers and the weather. Try one of the examples." };
}
