import { describe, test, expect } from "vitest";
import {
  rng, hashSeed, reachCurve, simulateTurns, curvesFor, survivalOdds, reconstructDraft, buildRoomProfile,
  roomValues, describeManager, phaseOf, RANK_CAP,
} from "./ap3xRoom.js";
import { buildInitialData } from "./scoring.js";
import { getDraftOrder, buildSnakeOrder } from "./draft.js";
import { PLAYERS } from "../constants.js";

const data = buildInitialData();           // the real 2026 W1–W14 results + lineups
const profile = buildRoomProfile([{ year: 2026, doc: data }]);
const sum = a => a.reduce((t, x) => t + x, 0);

describe("rng / hashSeed", () => {
  test("same seed → same sequence; different seed → different", () => {
    const a = rng(42), b = rng(42), c = rng(43);
    const xs = [a(), a(), a()], ys = [b(), b(), b()];
    expect(xs).toEqual(ys);
    expect(c()).not.toBe(xs[0]);
    xs.forEach(x => { expect(x).toBeGreaterThanOrEqual(0); expect(x).toBeLessThan(1); });
  });
  test("hashSeed is stable and spreads", () => {
    expect(hashSeed("15:0:justin")).toBe(hashSeed("15:0:justin"));
    expect(hashSeed("15:0:justin")).not.toBe(hashSeed("15:1:justin"));
  });
});

describe("reconstructDraft", () => {
  test("rebuilds a hand-entered week from lineup order, in the real pick sequence", () => {
    const d = reconstructDraft(data, 5);
    expect(d).toHaveLength(20);
    const seq = buildSnakeOrder(getDraftOrder(data, 5));
    d.forEach((p, i) => { expect(p.pid).toBe(seq[i].pid); expect(p.round).toBe(seq[i].round); });
    expect(new Set(d.map(p => p.driver)).size).toBe(20);           // nobody twice
  });
  test("prefers the saved draft log when there is one", () => {
    const doc = { ...data, drafts: { w5: [{ pid: "rich", driver: "#1 Ross Chastain" }] } };
    expect(reconstructDraft(doc, 5)).toEqual([{ pid: "rich", driver: "#1 Ross Chastain", pickNum: 0, round: 1 }]);
  });
  test("a week with nothing saved → empty", () => {
    expect(reconstructDraft(data, 30)).toEqual([]);
  });
  test("a mulligan swap-in is skipped, not mistaken for a draft pick", () => {
    const picks = JSON.parse(JSON.stringify(data.picks.w5));
    picks.justin[0] = { ...picks.justin[0], mulligan: true };
    const d = reconstructDraft({ ...data, picks: { ...data.picks, w5: picks } }, 5);
    expect(d).toHaveLength(19);
  });
});

describe("reach curves", () => {
  test("every manager's curve is a probability distribution of RANK_CAP+1 buckets", () => {
    PLAYERS.forEach(p => [0, 1].forEach(ph => {
      const c = reachCurve(profile, p.id, ph);
      expect(c).toHaveLength(RANK_CAP + 1);
      expect(sum(c)).toBeCloseTo(1, 6);
      c.forEach(x => expect(x).toBeGreaterThan(0));
    }));
  });
  test("with no history the curve is the geometric prior: best driver most likely, decaying", () => {
    const c = reachCurve(null, "justin", 0);
    expect(sum(c)).toBeCloseTo(1, 6);
    for (let i = 1; i < c.length; i++) expect(c[i]).toBeLessThan(c[i - 1]);
  });
  test("rounds 1–2 are 'early', 3–5 'late'", () => {
    expect([1, 2, 3, 5].map(phaseOf)).toEqual([0, 0, 1, 1]);
  });
});

describe("buildRoomProfile", () => {
  test("learns from real picks; counts line up", () => {
    expect(profile.picks).toBeGreaterThan(100);
    const per = PLAYERS.reduce((t, p) => t + profile.byPid[p.id].n, 0);
    expect(per).toBe(profile.picks);
    expect(sum(profile.league.map(sum))).toBe(profile.picks);
  });
  test("an empty league learns nothing and doesn't crash", () => {
    const p = buildRoomProfile([{ year: 2026, doc: { results: {}, picks: {} } }]);
    expect(p.picks).toBe(0);
    expect(describeManager(p, "justin").style).toBeNull();
  });
  test("manager reads are plain-English and compared with the league", () => {
    const m = describeManager(profile, "bigmonroe");
    expect(m.line).toMatch(/league: \d+%/);
    expect(["chalk", "contrarian", "balanced"]).toContain(m.style);
  });
  test("roomValues ranks heavily-drafted drivers above never-drafted ones", () => {
    const v = roomValues([{ year: 2026, doc: data }]);
    const keys = Object.keys(v).sort((a, b) => v[b] - v[a]);
    expect(v[keys[0]]).toBeGreaterThan(1);       // someone has been drafted more than once
    expect(v[keys[keys.length - 1]]).toBeLessThan(1);
  });
});

describe("simulation", () => {
  const board = Array.from({ length: 20 }, (_, i) => "d" + i);
  const turns = [{ pid: "justin", round: 1 }, { pid: "monroe", round: 1 }, { pid: "rich", round: 1 }];
  const curves = curvesFor(null);

  test("each simulated pick removes exactly one driver, and only from the board", () => {
    const left = simulateTurns(board, turns, null, rng(1), curves);
    expect(left).toHaveLength(17);
    left.forEach(k => expect(board).toContain(k));
    expect(new Set(left).size).toBe(17);
  });
  test("an empty window leaves the board alone; a tiny board runs out gracefully", () => {
    expect(simulateTurns(board, [], null, rng(1), curves)).toEqual(board);
    expect(simulateTurns(["a", "b"], turns, null, rng(1), curves)).toEqual([]);
  });
  test("survival odds: top of the board is the likeliest to go; all odds in [0,1]; the same seed repeats exactly", () => {
    const a = survivalOdds({ board, turns, profile: null, sims: 600, seed: 9 });
    const b = survivalOdds({ board, turns, profile: null, sims: 600, seed: 9 });
    expect(a).toEqual(b);
    Object.values(a).forEach(p => { expect(p).toBeGreaterThanOrEqual(0); expect(p).toBeLessThanOrEqual(1); });
    expect(a.d0).toBeLessThan(a.d10);
    expect(sum(Object.values(a))).toBeCloseTo(17, 0);       // 20 drivers − 3 picks
  });
  test("a manager's loyalty makes that driver likelier to go", () => {
    const loyal = { byPid: { justin: { loyalty: { d1: 1 }, counts: [[], []] } }, league: [[], []] };
    const t = [{ pid: "justin", round: 1 }];
    const base = survivalOdds({ board, turns: t, profile: null, sims: 800, seed: 3 }).d1;
    const withLoyalty = survivalOdds({ board, turns: t, profile: loyal, sims: 800, seed: 3 }).d1;
    expect(withLoyalty).toBeLessThan(base);
  });
});
