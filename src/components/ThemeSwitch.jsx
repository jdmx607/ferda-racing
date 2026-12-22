import { useState } from "react";
import { getThemeMode, switchThemeMode } from "../theme";

/**
 * Neon / Classic look switch. Per-device (localStorage), never touches the league data.
 * `player` + `tab` let the page come straight back to where you were after the reload.
 */
export function ThemeSwitch({ player = null, tab = null, compact = false }) {
  const [mode] = useState(getThemeMode);
  const pick = m => { if (m !== mode) switchThemeMode(m, { player: player?.id, tab }); };
  return (
    <div className={"theme-switch" + (compact ? " compact" : "")} role="group" aria-label="App look">
      {[["neon", "Neon"], ["classic", "Classic"]].map(([id, label]) => (
        <button key={id} type="button" aria-pressed={mode === id} onClick={() => pick(id)}>{label}</button>
      ))}
    </div>
  );
}
