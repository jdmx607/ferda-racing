import { describe, test, expect, vi, afterEach } from "vitest";
import { C, PClr, STRIPES, THEME_KEY, applyThemeMode, getThemeMode, switchThemeMode, resumeSession } from "./theme.js";

const store = () => { const m = new Map(); return { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k) }; };
afterEach(() => { vi.unstubAllGlobals(); applyThemeMode("neon"); });

describe("theme modes", () => {
  test("neon is the default (no saved choice, or storage unavailable)", () => {
    expect(getThemeMode()).toBe("neon");
    vi.stubGlobal("localStorage", store());
    expect(getThemeMode()).toBe("neon");
  });
  test("neon palette: black base, cyan accent, magenta highlight, navy-tinted cards", () => {
    applyThemeMode("neon");
    expect(C.bg).toBe("#000000");
    expect(C.accent).toBe("#0abdc6");
    expect(C.gold).toBe("#ea00d9");
    expect(C.card).toBe("#070a18");
    expect(PClr.justin.bg).toBe("#070a18");
    expect(STRIPES).toEqual(["#0abdc6", "#ea00d9", "#711c91", "#133e7c"]);
  });
  test("flag colours and each player's colour don't change between looks", () => {
    applyThemeMode("neon"); const neon = { g: C.green, r: C.red, a: C.amber, j: PClr.justin.accent };
    applyThemeMode("classic"); expect({ g: C.green, r: C.red, a: C.amber, j: PClr.justin.accent }).toEqual(neon);
  });
  test("classic restores the original flat look exactly", () => {
    applyThemeMode("classic");
    expect(C.bg).toBe("#0F1115");
    expect(C.accent).toBe("#F4F6F9");
    expect(C.card).toBe("#181B22");
    expect(PClr.rich.bg).toBe("#181B22");
    expect(STRIPES).toEqual(["#FFCF00", "#EF2B2D", "#FF7A1A", "#0077C8"]);
  });
  test("round-trips neon → classic → neon", () => {
    applyThemeMode("classic"); applyThemeMode("neon");
    expect(C.bg).toBe("#000000"); expect(C.accent).toBe("#0abdc6");
  });
  test("saved choice is read back; anything but 'classic' means neon", () => {
    const ls = store(); vi.stubGlobal("localStorage", ls);
    ls.setItem(THEME_KEY, "classic"); expect(getThemeMode()).toBe("classic");
    ls.setItem(THEME_KEY, "garbage"); expect(getThemeMode()).toBe("neon");
  });
  test("switching saves the look, remembers who was logged in and reloads", () => {
    const ls = store(), ss = store(), reload = vi.fn();
    vi.stubGlobal("localStorage", ls); vi.stubGlobal("sessionStorage", ss); vi.stubGlobal("location", { reload });
    switchThemeMode("classic", { player: "justin", tab: "settings" });
    expect(ls.getItem(THEME_KEY)).toBe("classic");
    expect(reload).toHaveBeenCalledTimes(1);
    expect(resumeSession()).toEqual({ player: "justin", tab: "settings" });
    expect(resumeSession()).toBeNull();                          // one-shot
  });
  test("resumeSession is null when nothing was saved or storage is missing", () => {
    expect(resumeSession()).toBeNull();
    vi.stubGlobal("sessionStorage", store());
    expect(resumeSession()).toBeNull();
  });
});
