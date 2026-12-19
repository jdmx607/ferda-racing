import { describe, test, expect } from "vitest";
import { askAp3x, whichPlayer, whichDriver, EXAMPLES } from "./ap3xAsk.js";
import { ap3xBoard } from "./ap3xDraft.js";
import { buildInitialData } from "./scoring.js";
import { getDraftOrder } from "./draft.js";

const data = buildInitialData();
const WEEK = 15;
const me = getDraftOrder(data, WEEK)[1];
const board = ap3xBoard({ data, week: WEEK, pid: me, ctx: {} });
const ask = q => askAp3x(q, { data, week: WEEK, me, board, weather: "Race day: 88°F." });

describe("who / which driver", () => {
  test("'big monroe' is not 'monroe'; 'my' is the asker", () => {
    expect(whichPlayer("how many titles does big monroe have", "rich")).toBe("bigmonroe");
    expect(whichPlayer("how many wins does monroe have", "rich")).toBe("monroe");
    expect(whichPlayer("how many mulligans do i have", "rich")).toBe("rich");
    expect(whichPlayer("who won", "rich")).toBeNull();
  });
  test("drivers by last name, full name or car number", () => {
    expect(whichDriver("how does hamlin run here")).toBe("#11 Denny Hamlin");
    expect(whichDriver("what about denny hamlin")).toBe("#11 Denny Hamlin");
    expect(whichDriver("tell me about #11")).toBe("#11 Denny Hamlin");
    expect(whichDriver("who won the 2024 title")).toBeNull();
  });
});

describe("league records (champions + career totals only)", () => {
  test("a year's champion, including the split crown", () => {
    expect(ask("Who won the 2024 title?").text).toBe("2024: Justin won both the Regular Season and the Overall title.");
    expect(ask("who won in 2023").text).toMatch(/Justin won the Overall.*Monroe won the Regular Season.*split/);
    expect(ask("who won the 2031 title").text).toMatch(/no season on record/);
  });
  test("titles, reigning champion, streak", () => {
    expect(ask("How many titles does Justin have?").text).toMatch(/Justin has 6 Overall titles/);
    expect(ask("how many titles does big monroe have").text).toMatch(/Big Monroe has 1 Overall title /);
    expect(ask("Who's the reigning champion?").text).toMatch(/Justin is the reigning champion \(2026\)/);
    expect(ask("longest championship streak").text).toMatch(/Justin's 4-Peat, 2023–2026/);
  });
  test("career wins", () => {
    expect(ask("how many career wins does justin have").text).toMatch(/Justin: 106 wins in 287 races/);
    expect(ask("who has the most wins").text).toMatch(/Justin leads the career win list with 106/);
  });
  test("race-by-race history for 2019–2025 is not available — and it says so", () => {
    const r = ask("who won week 5 of 2023");
    expect(r.ok).toBe(false);
    expect(r.text).toMatch(/only have champions and career totals/);
  });
});

describe("this season", () => {
  test("mulligans left, using the league's own allowance", () => {
    expect(ask("how many mulligans do I have left?").text).toMatch(/^You have \d+ mulligans? left/);
    expect(ask("how many mulligans does rich have").text).toMatch(/^Rich has/);
  });
  test("who picks next", () => {
    expect(ask("who picks next?").text).toMatch(/is on the clock|your turn|opens/);
  });
  test("a driver this week comes straight from AP3X's board", () => {
    const r = ask("How does Hamlin run here?");
    expect(r.ok).toBe(true);
    expect(r.text).toMatch(/AP3X projects Denny Hamlin for about [\d.]+ FERDA points/);
    expect(r.text).toMatch(/Odds he's still there at your pick: \d+%/);
  });
  test("weather passes through the sentence the app already built", () => {
    expect(ask("what's the weather?").text).toBe("Race day: 88°F.");
  });
});

describe("never guesses", () => {
  test("empty and unknown questions get a helpful 'here is what I can do', not an invention", () => {
    expect(ask("").ok).toBe(false);
    const r = ask("what is the meaning of life");
    expect(r.ok).toBe(false);
    expect(r.text).toMatch(/I can answer questions about/);
  });
  test("every example question gets a real answer", () => {
    EXAMPLES.forEach(q => expect(ask(q).ok, q).toBe(true));
  });
});
