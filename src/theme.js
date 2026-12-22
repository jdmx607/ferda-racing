// ─── UI DESIGN TOKENS ─────────────────────────────────────────────────────────
// "Pit-Wall Minimalism": monochrome base, colour reserved for live telemetry.
//
// The CSS variables in styles.css are the source of truth for theming (they carry
// the light-mode overrides). This JS object mirrors the DARK values as plain hex
// because much of the UI still builds colours like `C.accent + "22"` (hex + alpha),
// which `var(--x)` strings can't do. Migrate call sites to the CSS vars / classes
// in styles.css over time; once they're gone these can become `var(--…)`.
// League data (players, scoring, schedule) lives in constants.js.

export const C = {
  // surfaces
  bg:      "#0F1115",
  bgDeep:  "#0B0D10",
  card:    "#181B22",
  cardAlt: "#14171D",
  input:   "#14171D",
  border:       "#24272E",   // ≈ rgba(255,255,255,0.07) on --surface
  borderBright: "#363A43",

  // text
  text:    "#F4F6F9",
  textDim: "#C4C9D2",
  dim:     "#949BA8",
  muted:   "#6B7280",

  // base UI is monochrome — "accent" is just high-contrast white
  accent:    "#F4F6F9",
  accentDim: "#C4C9D2",
  gold:      "#E7E9EE",
  goldDim:   "#A6ACB8",
  blue:      "#B4BAC6",
  blueDim:   "#8B93A1",
  purple:    "#A5ABB7",

  // live telemetry — the only bright colours
  green:   "#10B981",   // green flag / position gain
  greenDim:"#059669",
  red:     "#EF4444",   // red flag / position loss / DNF
  redDim:  "#DC2626",
  amber:   "#F59E0B",   // caution / cutoff warning
};

// ── Player signature colours ─────────────────────────────────────────────────
// The ONE place each manager's permanent colour is defined. Every screen reads it
// from here (login pit passes, More drawer, Draft board, Results dots, Live
// standings, Stats ownership dots…). CSS mirrors these as --p-<id> in styles.css.
export const SIGNATURE = {
  justin:    "#F59E0B",   // Championship Gold
  monroe:    "#10B981",   // Emerald Green
  bigmonroe: "#3B82F6",   // Electric Blue
  rich:      "#EF4444",   // Crimson Red
};

// Per-player identity. Cards are flat dark surfaces; `accent` is the signature
// colour (dots, bars, headers). `fg` is neutral so names stay readable.
export const PClr = {
  justin:   { bg:"#181B22", fg:"#F4F6F9", accent:SIGNATURE.justin },
  bigmonroe:{ bg:"#181B22", fg:"#F4F6F9", accent:SIGNATURE.bigmonroe },
  monroe:   { bg:"#181B22", fg:"#F4F6F9", accent:SIGNATURE.monroe },
  rich:     { bg:"#181B22", fg:"#F4F6F9", accent:SIGNATURE.rich },
};

// Per-player accent (chart lines, highlights)
export const PC = { ...SIGNATURE };

// Draft Room manager colours — the same signature colours.
export const DRAFT_CLR = SIGNATURE;

// Track types are shown in greys — the label (SS / ST / INT / RC) carries the meaning
export const TTC = {
  superspeedway: "#D5D9E0",
  short_track:   "#B0B6C2",
  intermediate:  "#8D95A3",
  road_course:   "#6F7786",
};

export const TTL = {
  superspeedway: "SS",
  short_track:   "ST",
  intermediate:  "INT",
  road_course:   "RC",
};

// ─── SPACING SCALE (4px grid) ─────────────────────────────────────────────────
export const sp = { 1:4, 2:8, 3:12, 4:16, 5:20, 6:24, 7:32, 8:40, 9:48, 10:64 };

// ─── BORDER RADIUS ────────────────────────────────────────────────────────────
export const r = { sm:6, md:8, lg:12, xl:14, pill:9999 };

// ─── BOX SHADOWS — flat UI: depth comes from borders, not glow ────────────────
export const shadow = {
  sm:  "none",
  md:  "none",
  lg:  "0 8px 24px rgba(0,0,0,0.35)",
  xl:  "0 16px 40px rgba(0,0,0,0.45)",
  glow:      () => "none",
  glowStrong:() => "none",
  card: "none",
};

// ─── TRANSITIONS ──────────────────────────────────────────────────────────────
export const t = {
  fast:   "all 0.12s ease",
  normal: "all 0.22s ease",
  slow:   "all 0.35s ease",
};

// ─── POSITION RANK PALETTE (monochrome) ───────────────────────────────────────
export const rankColor = {
  1: { fg:"#F4F6F9", bg:"rgba(244,246,249,0.10)", label:"1ST" },
  2: { fg:"#C4C9D2", bg:"rgba(196,201,210,0.08)", label:"2ND" },
  3: { fg:"#949BA8", bg:"rgba(148,155,168,0.08)", label:"3RD" },
  4: { fg:"#6B7280", bg:"rgba(107,114,128,0.08)", label:""    },
};

// ─── THEME MODES: "neon" (default) and "classic" (the original flat look) ─────
// Two layers switch together:
//   1. the `data-theme` attribute on <html> → CSS variables / rules in styles.css
//   2. the plain-hex constants above (C, PClr, STRIPES), which components read at render time
// The choice is per DEVICE (localStorage) — nothing is saved to the league database.
// Switching reloads the page (so module-level styles pick it up) and `resumeSession()`
// puts you straight back where you were.
export const THEME_KEY = "ferda-theme";
export const THEME_MODES = ["neon", "classic"];
const RESUME_KEY = "ferda-resume";

// Brand stripes in the small FERDA wordmark.
export const STRIPES = ["#FFCF00", "#EF2B2D", "#FF7A1A", "#0077C8"];

const CLASSIC = {
  C: { ...C },
  pclrBg: Object.fromEntries(Object.keys(PClr).map(k => [k, PClr[k].bg])),
  stripes: [...STRIPES],
  chrome: "#0F1115",
};

// Neon palette: #711c91 purple · #ea00d9 magenta · #0abdc6 cyan · #133e7c navy · #000000 black.
// Purple/navy are too dark to read as text on black, so they only appear as fills, glows and borders.
// Flag / up-down / DNF colours (green, red, amber) and each player's signature colour are unchanged.
const NEON = {
  C: {
    bg: "#000000", bgDeep: "#000000", card: "#070a18", cardAlt: "#050713", input: "#050713",
    border: "#0f2a4a", borderBright: "#176088",
    text: "#F2F4FF", textDim: "#C3CCF0", dim: "#9AA9D6", muted: "#5E6B98",
    accent: "#0abdc6", accentDim: "#08939b",
    gold: "#ea00d9", goldDim: "#b300a5",
    blue: "#0abdc6", blueDim: "#1a6fb5",
    purple: "#b86ae0",
  },
  pclrBg: "#070a18",
  stripes: ["#0abdc6", "#ea00d9", "#711c91", "#133e7c"],
  chrome: "#000000",
};

export function getThemeMode() {
  try { return localStorage.getItem(THEME_KEY) === "classic" ? "classic" : "neon"; } catch { return "neon"; }
}

/** Apply a mode to the colour constants + <html>. Safe to call repeatedly. */
export function applyThemeMode(mode = getThemeMode()) {
  const neon = mode !== "classic";
  Object.assign(C, neon ? NEON.C : CLASSIC.C);
  for (const k of Object.keys(PClr)) PClr[k].bg = neon ? NEON.pclrBg : CLASSIC.pclrBg[k];
  STRIPES.splice(0, STRIPES.length, ...(neon ? NEON.stripes : CLASSIC.stripes));
  if (typeof document !== "undefined") {
    document.documentElement.setAttribute("data-theme", neon ? "neon" : "classic");
    document.querySelectorAll('meta[name="theme-color"], meta[name="msapplication-navbutton-color"]')
      .forEach(m => m.setAttribute("content", neon ? NEON.chrome : CLASSIC.chrome));
  }
  return neon ? "neon" : "classic";
}

/** Persist a mode and reload so every screen restyles; `player`/`tab` bring you back to the same place. */
export function switchThemeMode(mode, { player = null, tab = null } = {}) {
  try {
    localStorage.setItem(THEME_KEY, mode === "classic" ? "classic" : "neon");
    if (player) sessionStorage.setItem(RESUME_KEY, JSON.stringify({ player, tab }));
  } catch { /* private mode: still reload with the in-memory choice lost */ }
  if (typeof location !== "undefined") location.reload();
}

/** One-shot: who was logged in (and on which tab) when the theme switch reloaded the page. */
export function resumeSession() {
  try {
    const raw = sessionStorage.getItem(RESUME_KEY);
    if (!raw) return null;
    sessionStorage.removeItem(RESUME_KEY);
    const s = JSON.parse(raw);
    return s && s.player ? s : null;
  } catch { return null; }
}

applyThemeMode();
