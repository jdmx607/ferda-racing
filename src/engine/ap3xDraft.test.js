import { describe, test, expect } from "vitest";
import {
  normMake, pickWindows, ap3xBoard, trackOutcomes, makeBaselines, recencyWeight, formOutcomes, stageFor, reasonsFor, plainSentence,
} from "./ap3xDraft.js";
import { buildInitialData } from "./scoring.js";
import { getDraftOrder, buildSnakeOrder } from "./draft.js";
import { availableDrivers } from "./simple.js";
import { nameKey } from "../driverKey.js";

const data = buildInitialData();
const WEEK = 15;                                         // not scored yet in the fixture
const order = getDraftOrder(data, WEEK);
const seq = buildSnakeOrder(order);

/** A draft that has advanced `n` picks (each opponent takes the next driver from the pool). */
function draftedTo(n) {
  const pool = availableDrivers(data, WEEK);
  return { ...data, drafts: { [`w${WEEK}`]: seq.slice(0, n).map((t, i) => ({ pid: t.pid, driver: pool[i], pickNum: i })) } };
}

const sheet = {
  seasons: [2025, 2026],
  drivers: [
    { key: "dennyhamlin", make: "Toyota", tier: 1, stats: { starts: 4, wins: 2, avgFinish: 4.5, avgPlaceDiff: 3 },
      log: [{ season: 2026, finish: 1, start: 2, led: 80, status: "running" }, { season: 2025, finish: 3, start: 5, led: 40, status: "running" }] },
    { key: "chaseelliott", make: "Chevrolet", tier: 2, stats: { starts: 3, wins: 0, avgFinish: 9, avgPlaceDiff: -2 },
      log: [{ season: 2026, finish: 9, start: 4, led: 0, status: "running" }, { season: 2025, finish: 22, start: 3, led: 0, status: "accident" }] },
  ],
};

describe("pickWindows", () => {
  const s = [..."ABCD", ..."ABCD"].map((pid, i) => ({ pid, round: 1 + Math.floor(i / 4) }));
  test("on the clock: nobody picks before me; three opponents sit between my picks", () => {
    const w = pickWindows(s, 0, "A");
    expect(w.before).toEqual([]);
    expect(w.after.map(t => t.pid)).toEqual(["B", "C", "D"]);
    expect(w.hasAfter).toBe(true);
  });
  test("waiting: the opponents before my turn, then the ones after", () => {
    const w = pickWindows(s, 1, "D");
    expect(w.before.map(t => t.pid)).toEqual(["B", "C"]);
    expect(w.after.map(t => t.pid)).toEqual(["A", "B", "C"]);
  });
  test("my last pick: no 'after' window", () => {
    expect(pickWindows(s, 4, "A").hasAfter).toBe(false);
    expect(pickWindows(s, 7, "D")).toMatchObject({ before: [], after: [], hasAfter: false });
  });
});

describe("inputs from the Ferda Tips sheet", () => {
  test("recency weights follow tracks_master: current/last 1, two back 0.75, older 0.5", () => {
    expect([2026, 2025, 2024, 2023, 2022].map(y => recencyWeight(y, 2026))).toEqual([1, 1, 0.75, 0.5, 0.5]);
  });
  test("track outcomes carry finish, laps led, DNF and recency", () => {
    const o = trackOutcomes(sheet.drivers[1], 2026);
    expect(o).toEqual([
      { finish: 9, led: 0, dnf: false, start: 4, w: 1 },
      { finish: 22, led: 0, dnf: true, start: 3, w: 1 },
    ]);
    expect(trackOutcomes(null, 2026)).toEqual([]);
  });
  test("manufacturer baselines average every driver of that make", () => {
    const b = makeBaselines(sheet);
    expect(b.Toyota.finish).toBe(2);
    expect(b.Chevrolet.finish).toBeCloseTo(15.5);
    expect(makeBaselines(null)).toEqual({});
  });
  test("form = the driver's last 5 scored races, newest first", () => {
    const f = formOutcomes(data, "denny" + "hamlin");
    expect(f.outs.length).toBeGreaterThan(0);
    expect(f.outs.length).toBeLessThanOrEqual(5);
    expect(f.finishes[0]).toMatch(/^(P\d+|DNF)$/);
    expect(formOutcomes(data, "nobodyatall").outs).toEqual([]);
  });
  test("stage average comes from his own FERDA lines", () => {
    expect(stageFor(data, "dennyhamlin", "intermediate").pts).toBeGreaterThan(0);
    expect(stageFor(data, "nobodyatall", "intermediate")).toEqual({ pts: 0, races: 0 });
  });
});

describe("manufacturer matching", () => {
  test("the app's 'Chevy' and the sheets' 'Chevrolet' are the same make", () => {
    expect(normMake("Chevy")).toBe("Chevrolet");
    expect(normMake("Chevrolet")).toBe("Chevrolet");
    expect(normMake("Ford")).toBe("Ford");
    expect(normMake("toyota")).toBe("Toyota");
    expect(normMake("")).toBeNull();
  });
  test("a Chevy driver gets his make's baseline at the track (regression: it was silently dropped)", () => {
    const b = ap3xBoard({ data, week: WEEK, pid: order[1], ctx: { sheet } });
    const elliott = b.rows.find(r => r.key === "chaseelliott");        // DRIVER_INFO says "Chevy"
    expect(elliott.parts.find(p => p.id === "oem").pts).not.toBeNull();
  });
});

describe("ap3xBoard", () => {
  const myPid = order[1];                                // second in the order

  test("before the draft: not my turn → 'waiting' with a target and survival odds", () => {
    const b = ap3xBoard({ data, week: WEEK, pid: myPid, ctx: { sheet } });
    expect(b.state).toBe("waiting");
    expect(b.untilMe).toBe(1);
    expect(b.rec).toBeTruthy();
    expect(b.headline).toMatch(/best target/i);
    b.rows.forEach(r => { expect(r.survive).toBeGreaterThanOrEqual(0); expect(r.survive).toBeLessThanOrEqual(1); });
  });
  test("on the clock: survival is 1 now, the recommendation is marked TAKE NOW, and the next-pick odds exist", () => {
    const b = ap3xBoard({ data: draftedTo(1), week: WEEK, pid: myPid, ctx: { sheet } });
    expect(b.state).toBe("myTurn");
    expect(b.untilMe).toBe(0);
    expect(b.rec.verdict.id).toBe("take");
    expect(b.rows.filter(r => r.verdict.id === "take")).toHaveLength(1);
    expect(b.rec.survive).toBe(1);
    expect(b.rows.some(r => r.surviveNext != null)).toBe(true);
    expect(b.headline).toMatch(/^Take #/);
  });
  test("never recommends a driver who's already taken", () => {
    const d = draftedTo(5);
    const taken = new Set(d.drafts[`w${WEEK}`].map(p => p.driver));
    const b = ap3xBoard({ data: d, week: WEEK, pid: seq[5].pid, ctx: { sheet } });
    expect(taken.has(b.rec.driver)).toBe(false);
    b.rows.forEach(r => expect(taken.has(r.driver)).toBe(false));
  });
  test("is deterministic: same inputs → identical board", () => {
    const a = ap3xBoard({ data, week: WEEK, pid: myPid, ctx: { sheet } });
    const b = ap3xBoard({ data, week: WEEK, pid: myPid, ctx: { sheet } });
    expect(a.rows.map(r => [r.driver, r.xfrl, r.survive, r.plan])).toEqual(b.rows.map(r => [r.driver, r.xfrl, r.survive, r.plan]));
  });
  test("a driver with sheet history at this track outranks the same driver without it (inputs matter)", () => {
    const withSheet = ap3xBoard({ data, week: WEEK, pid: myPid, ctx: { sheet } }).rows.find(r => r.key === "dennyhamlin");
    const without = ap3xBoard({ data, week: WEEK, pid: myPid, ctx: {} }).rows.find(r => r.key === "dennyhamlin");
    expect(withSheet.parts.find(p => p.id === "track").pts).not.toBeNull();
    expect(without.parts.find(p => p.id === "track").pts).toBeNull();
    expect(withSheet.coverage).toBeGreaterThan(without.coverage);
  });
  test("honest about what it didn't have: no practice data, no forecast, no sheet", () => {
    const b = ap3xBoard({ data, week: WEEK, pid: myPid, ctx: {} });
    expect(b.notes).toMatchObject({ sheet: false, grid: false, pace: false, weather: false });
    const full = ap3xBoard({ data, week: WEEK, pid: myPid, ctx: { sheet, pace: { dennyhamlin: { finish: 3, led: 20 } }, weather: { slick: true }, grid: { dennyhamlin: 4 } } });
    expect(full.notes).toMatchObject({ sheet: true, grid: true, pace: true, weather: true });
    expect(full.rows.find(r => r.key === "dennyhamlin").parts.find(p => p.id === "pace").pts).not.toBeNull();
  });
  test("a hot, slick race moves place-gainers up and place-losers down", () => {
    const flat = ap3xBoard({ data, week: WEEK, pid: myPid, ctx: { sheet } }).rows;
    const hot = ap3xBoard({ data, week: WEEK, pid: myPid, ctx: { sheet, weather: { slick: true } } }).rows;
    const f = k => flat.find(r => r.key === k).xfrl, h = k => hot.find(r => r.key === k).xfrl;
    expect(h("dennyhamlin")).toBeGreaterThan(f("dennyhamlin"));    // avgPlaceDiff +3
    expect(h("chaseelliott")).toBeLessThan(f("chaseelliott"));     // avgPlaceDiff −2
  });
  test("to-the-rear drivers are flagged but the projection isn't invented", () => {
    const b = ap3xBoard({ data, week: WEEK, pid: myPid, ctx: { sheet, toRear: new Set(["#11 Denny Hamlin"]) } });
    const r = b.rows.find(x => x.key === "dennyhamlin");
    expect(r.toRear).toBe(true);
    expect(r.reasons[0].text).toMatch(/back/i);
  });
  test("terminal states: finished draft, my picks all in, no race", () => {
    expect(ap3xBoard({ data: draftedTo(20), week: WEEK, pid: myPid }).state).toBe("complete");
    expect(ap3xBoard({ data, week: 99, pid: myPid }).state).toBe("none");
    const mineDone = { ...data, picks: { ...data.picks, [`w${WEEK}`]: { [myPid]: Array.from({ length: 5 }, (_, i) => ({ driver: "#" + (900 + i) + " X" })) } } };
    expect(ap3xBoard({ data: mineDone, week: WEEK, pid: myPid }).state).toBe("done");
  });
  test("the last pick has no look-ahead but still recommends someone", () => {
    const b = ap3xBoard({ data: draftedTo(16), week: WEEK, pid: seq[16].pid, ctx: { sheet } });
    expect(b.state).toBe("myTurn");
    expect(b.rec).toBeTruthy();
    expect(b.rows.every(r => r.surviveNext == null)).toBe(true);
  });
  test("every available driver appears once; rows with no history say so", () => {
    const b = ap3xBoard({ data, week: WEEK, pid: myPid, ctx: {} });
    const pool = availableDrivers(data, WEEK);
    expect(b.rows.map(r => r.driver).sort()).toEqual([...pool].sort());
    b.rows.filter(r => r.xfrl == null).forEach(r => { expect(r.verdict.id).toBe("unrated"); expect(r.reasons[0].text).toMatch(/gamble/); });
  });
});

describe("plain English", () => {
  test("reasons cap at three and prefer the useful ones", () => {
    const row = { xfrl: 50, toRear: true, pdUpside: true, start: 28, sheetStats: { starts: 5, avgFinish: 6, wins: 1 }, formFinishes: ["P1", "P2", "P3"], tier: 1, weatherNote: { tone: "go", text: "x" } };
    const r = reasonsFor(row, { track: "Michigan" });
    expect(r).toHaveLength(3);
    expect(r[0].text).toMatch(/back/);
  });
  test("Simplified sentence: no jargon, a real number", () => {
    const s = plainSentence({ xfrl: 47.6, sheetStats: { starts: 5, avgFinish: 6.2 }, formFinishes: [] }, "Michigan");
    expect(s).toBe("He usually finishes around 6th at Michigan. I think he scores about 48 points.");
    expect(s).not.toMatch(/xFRL|floor|FERDA|survive/i);
    expect(plainSentence({ xfrl: null }, "x")).toBe("");
  });
});
