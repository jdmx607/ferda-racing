import { describe, test, expect } from "vitest";
import { xfrl, scoreOutcome, stageAvg, quantile, probBeats, XFRL_WEIGHTS, WEATHER_MAX_SWING } from "./ap3xModel.js";
import { calcDriverScore } from "./scoring.js";

const out = (finish, extra = {}) => ({ finish, led: 0, dnf: false, start: null, w: 1, ...extra });

describe("scoreOutcome — uses the league's own scoring", () => {
  test("matches calcDriverScore for the same line", () => {
    const direct = calcDriverScore({ finish: 3, qualPos: 12, lapsLed: 20, dnf: false, dq: false, pole: false, stage1: 0, stage2: 0, stage3: 0 }, "intermediate", false, false).total;
    expect(scoreOutcome(out(3, { led: 20, start: 12 }), { ty: "intermediate" })).toBe(direct);
  });
  test("re-scores net position from THIS week's start, not the old one", () => {
    const fromBack = scoreOutcome(out(5, { start: 3 }), { ty: "intermediate", start: 25 });
    const fromFront = scoreOutcome(out(5, { start: 3 }), { ty: "intermediate", start: 2 });
    expect(fromBack).toBeGreaterThan(fromFront);        // +10 net (capped) vs −3
    expect(fromBack - fromFront).toBe(13);
  });
  test("mulligan scoring = finish points + net position only (no top-5 bonus, no laps led)", () => {
    const m = scoreOutcome(out(2, { led: 50, start: 10 }), { ty: "intermediate", mull: true });
    const full = scoreOutcome(out(2, { led: 50, start: 10 }), { ty: "intermediate" });
    expect(m).toBeLessThan(full);
  });
  test("a DNF still scores its finish spot (league rule: only DQ overrides)", () => {
    expect(scoreOutcome(out(35, { dnf: true }), { ty: "intermediate" })).toBe(scoreOutcome(out(35), { ty: "intermediate" }));
  });
});

describe("stageAvg", () => {
  test("stage positions + stage wins, averaged per race", () => {
    expect(stageAvg([{ stage1: 1, stage2: 10, stageWin1: true }, { stage1: 0, stage2: 0 }])).toBe((10 + 1 + 2.5) / 2);
    expect(stageAvg([])).toBe(0);
  });
});

describe("xfrl", () => {
  const base = { ty: "intermediate" };
  test("no data at all → null (never a fake number)", () => {
    expect(xfrl({ ...base })).toBeNull();
  });
  test("missing components are dropped and the rest re-weighted — never counted as zero", () => {
    const only = xfrl({ ...base, form: [out(5)] });
    expect(only.xfrl).toBe(only.parts.find(p => p.id === "form").pts);
    expect(only.parts.find(p => p.id === "form").weight).toBe(100);
    expect(only.parts.find(p => p.id === "pace")).toMatchObject({ pts: null, weight: 0 });
    expect(only.coverage).toBeCloseTo(XFRL_WEIGHTS.form / 90);
  });
  test("blends by the fixed weights 30 / 25 / 20 / 15", () => {
    const m = xfrl({ ...base, track: [out(1)], pace: out(10), form: [out(20)], oem: out(30) });
    expect(m.parts.map(p => p.weight)).toEqual([33, 28, 22, 17]);   // renormalised over 90
    expect(m.coverage).toBe(1);
    expect(m.parts[0].pts).toBeGreaterThan(m.parts[1].pts);
  });
  test("a better finish history gives a higher projection", () => {
    expect(xfrl({ ...base, form: [out(2), out(3)] }).xfrl).toBeGreaterThan(xfrl({ ...base, form: [out(22), out(25)] }).xfrl);
  });
  test("recency weights tilt the average", () => {
    const hi = xfrl({ ...base, track: [out(1, { w: 1 }), out(30, { w: 0.5 })] }).xfrl;
    const lo = xfrl({ ...base, track: [out(1, { w: 0.5 }), out(30, { w: 1 })] }).xfrl;
    expect(hi).toBeGreaterThan(lo);
  });
  test("stage points are added once, and not at all for a mulligan", () => {
    const a = xfrl({ ...base, form: [out(8)], stage: 6 });
    const b = xfrl({ ...base, form: [out(8)] });
    expect(a.xfrl - b.xfrl).toBeCloseTo(6, 1);
    expect(a.stage).toBe(6);
    expect(xfrl({ ...base, form: [out(8)], stage: 6, mull: true }).stage).toBe(0);
  });
  test("a hot, slick race nudges place-gainers up and place-losers down, never past ±10%", () => {
    const flat = xfrl({ ...base, form: [out(8)] }).xfrl;
    const up = xfrl({ ...base, form: [out(8)], weather: { slick: true, pd: 8 } });
    const down = xfrl({ ...base, form: [out(8)], weather: { slick: true, pd: -8 } });
    expect(up.xfrl).toBeGreaterThan(flat); expect(down.xfrl).toBeLessThan(flat);
    expect(up.xfrl / flat).toBeLessThanOrEqual(1 + WEATHER_MAX_SWING + 0.01);
    expect(down.xfrl / flat).toBeGreaterThanOrEqual(1 - WEATHER_MAX_SWING - 0.01);
    expect(xfrl({ ...base, form: [out(8)], weather: { slick: false, pd: 8 } }).xfrl).toBe(flat);
  });
  test("floor is the 25th percentile of the outcomes — below the projection for a mixed history", () => {
    const m = xfrl({ ...base, form: [out(1), out(3), out(15), out(30), out(34)] });
    expect(m.floor).toBeLessThan(m.xfrl);
  });
});

describe("distribution helpers", () => {
  const d = [{ s: 10, w: 1 }, { s: 20, w: 1 }, { s: 30, w: 1 }, { s: 40, w: 1 }];
  test("quantile", () => { expect(quantile(d, 0.25)).toBe(10); expect(quantile(d, 1)).toBe(40); expect(quantile([], 0.5)).toBeNull(); });
  test("probBeats is 0.5 for identical draws and ordered for shifted ones", () => {
    expect(probBeats(d, d)).toBeCloseTo(0.5);
    expect(probBeats(d.map(x => ({ ...x, s: x.s + 100 })), d)).toBe(1);
    expect(probBeats([], d)).toBeNull();
  });
});
