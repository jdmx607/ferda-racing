import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { PNAME, DRIVERS } from "../constants";
import { PClr } from "../theme";
import { nameKey } from "../driverKey";
import { weekName } from "../exhibitions";
import { useAp3x } from "../hooks/useAp3x";
import { shownPct } from "../engine/ap3xDraft";
import { askAp3x, EXAMPLES } from "../engine/ap3xAsk";
import { useSlide } from "./DriverTelemetryCard";
import { haptic } from "../utils/haptics";

const f1 = v => (v == null ? "—" : (Math.round(v * 10) / 10).toFixed(1));
const pct = p => `${shownPct(p)}%`;
const NAME_BY_KEY = Object.fromEntries(DRIVERS.map(d => [nameKey(d), d.replace(/^#\S+\s+/, "")]));

function Survive({ p, label = "still there" }) {
  const tone = p >= 0.75 ? "go" : p <= 0.35 ? "stop" : "caution";
  return (
    <span className="ap3x-sv" data-tone={tone} title={`${pct(p)} chance he's ${label}`}>
      <span className="bar"><i style={{ width: `${Math.round(p * 100)}%` }} /></span>
      <b className="num">{pct(p)}</b>
    </span>
  );
}

/** One driver on the board. Tap to see why. */
function Row({ r, open, onToggle, onDraft, onQueue, queued, myTurn, onClock }) {
  const chip = r.verdict.label && <span className="ap3x-chip" data-v={r.verdict.id}>{r.verdict.label}</span>;
  return (
    <li className={"ap3x-row" + (open ? " open" : "")}>
      <button className="ap3x-rowbtn" onClick={onToggle} aria-expanded={open}>
        <span className="n num">#{r.num}</span>
        <span className="nm">{r.name}{chip}</span>
        <span className="pts num"><b>{r.xfrl == null ? "—" : f1(r.xfrl)}</b><small>{r.floor == null ? "no data" : `floor ${f1(r.floor)}`}</small></span>
        {r.xfrl != null && <Survive p={onClock ? (r.surviveNext ?? 1) : r.survive} label={onClock ? "there at your next pick" : "there at your pick"} />}
      </button>
      {open && (
        <div className="ap3x-why">
          <ul className="rs">
            {r.reasons.map((x, i) => <li key={i} data-tone={x.tone || undefined}>{x.text}</li>)}
          </ul>
          {r.xfrl != null && (
            <table className="ap3x-parts" aria-label={`How ${r.name}'s ${f1(r.xfrl)} is built`}>
              <tbody>
                {r.parts.map(p => (
                  <tr key={p.id} className={p.pts == null ? "off" : ""}>
                    <td>{p.label}</td>
                    <td className="num">{p.pts == null ? "not used" : `${f1(p.pts)} pts`}</td>
                    <td className="num">{p.pts == null ? "" : `${p.weight}%`}</td>
                  </tr>
                ))}
                {r.stage > 0 && <tr><td>Stage points</td><td className="num">+{f1(r.stage)} pts</td><td /></tr>}
                {r.weatherFactor !== 1 && <tr><td>Weather</td><td className="num">×{r.weatherFactor.toFixed(2)}</td><td /></tr>}
              </tbody>
            </table>
          )}
          {(myTurn || onQueue) && (
            <div className="ap3x-acts">
              {myTurn
                ? <button className="ap3x-act go" onClick={() => onDraft(r.driver)}>DRAFT #{r.num} {r.name.toUpperCase()}</button>
                : <button className="ap3x-act" onClick={() => onQueue(r.driver)}>{queued ? "REMOVE FROM QUEUE" : "ADD TO MY QUEUE"}</button>}
            </div>
          )}
        </div>
      )}
    </li>
  );
}

function Body({ data, week, player, draft, onClose }) {
  const ai = useAp3x({ data, week, pid: player.id, enabled: true, withPace: true });
  const b = ai.board;
  const [open, setOpen] = useState(null);
  const [all, setAll] = useState(false);
  const [q, setQ] = useState("");
  const [answer, setAnswer] = useState(null);
  const [busy, setBusy] = useState(false);

  const ask = text => {
    const res = askAp3x(text, { data, week, me: player.id, board: b, weather: ai.weatherLine });
    setAnswer({ q: text, ...res });
    setQ("");
  };

  if (!b) return <div className="ap3x-body"><div className="ap3x-empty">Thinking…</div></div>;
  const live = b.state === "myTurn" || b.state === "waiting";
  const rec = b.rec;
  const shown = all ? b.rows : b.rows.slice(0, 12);
  const clock = b.state === "myTurn" ? "YOUR PICK" : b.state === "waiting" ? `YOU PICK IN ${b.untilMe + 1}` : "";

  const draftRec = async () => {
    if (busy || !rec) return;
    setBusy(true);
    try { if ((await draft.onDraft(rec.driver)) !== false) onClose(); } finally { setBusy(false); }
  };

  return (
    <>
      <div className="ap3x-body">
        <header className="ap3x-hd">
          <span className="logo" aria-hidden="true">AP3X</span>
          <div className="tt"><h2>Draft Intel</h2><div className="sub">{weekName(week)} · {b.track}</div></div>
          {clock && <span className="ap3x-clock num">{clock}</span>}
        </header>

        {!live && (
          <div className="ap3x-empty">
            {b.state === "complete" ? "The draft is finished — nothing left to scout."
              : b.state === "done" ? "All of your picks are in."
              : "There's no draft to scout right now."}
          </div>
        )}

        {live && rec && (
          <section className="ap3x-rec" aria-label="Recommendation">
            <div className="k">{b.state === "myTurn" ? "AP3X RECOMMENDS" : "BEST TARGET AT YOUR PICK"}</div>
            <div className="who"><b className="num">#{rec.num}</b> {rec.name}</div>
            <div className="nums num">
              <span><b>{f1(rec.xfrl)}</b> projected pts</span>
              <span><b>{f1(rec.floor)}</b> floor</span>
              {b.state === "waiting" && <span><b>{pct(rec.survive)}</b> to last</span>}
            </div>
            <p className="hl">{b.headline}</p>
            <ul className="rs">{rec.reasons.map((x, i) => <li key={i} data-tone={x.tone || undefined}>{x.text}</li>)}</ul>
          </section>
        )}

        <section className="ap3x-cond" aria-label="Conditions and data">
          <div className="wx">{ai.weatherLine}</div>
          <div className="chips" aria-label="What AP3X used">
            <span data-on={b.notes?.sheet}>Track history</span>
            <span data-on={b.notes?.form}>Recent form</span>
            <span data-on={b.notes?.grid}>Qualifying grid</span>
            <span data-on={b.notes?.pace}>Practice data</span>
            <span data-on={!!ai.weather}>Forecast</span>
          </div>
          {!b.notes?.pace && <div className="note">{ai.paceNote ? `Practice data: ${ai.paceNote} ` : ""}Its 25% weight is spread across the other inputs — nothing is guessed.</div>}
          {!b.notes?.sheet && <div className="note">{ai.sheetLoading ? "Loading track history…" : "Track history isn't available offline yet — projections lean on recent form."}</div>}
        </section>

        {live && (
          <section aria-label="Ranked board">
            <h3 className="ap3x-h">{b.state === "myTurn" ? "Your best options" : "Who's likely to last"}<small>tap a driver for why</small></h3>
            <ul className="ap3x-list">
              {shown.map(r => (
                <Row
                  key={r.key} r={r} open={open === r.key} onToggle={() => setOpen(open === r.key ? null : r.key)}
                  myTurn={b.state === "myTurn" && !!draft?.myTurn} onClock={b.state === "myTurn"}
                  onDraft={async d => { if ((await draft.onDraft(d)) !== false) onClose(); }}
                  onQueue={draft?.onQueue} queued={draft?.isQueued?.(r.driver)}
                />
              ))}
            </ul>
            {b.rows.length > 12 && <button className="ap3x-more" onClick={() => setAll(a => !a)}>{all ? "Show fewer" : `Show all ${b.rows.length}`}</button>}
          </section>
        )}

        {live && (
          <section aria-label="Reading the room">
            <h3 className="ap3x-h">Reading the room<small>from {b.notes.room} past picks</small></h3>
            <ul className="ap3x-room">
              {b.managers.filter(m => m.pid !== player.id).map(m => (
                <li key={m.pid}>
                  <i style={{ background: PClr[m.pid]?.accent }} />
                  <div>
                    <b>{PNAME[m.pid]}</b>
                    <span>{m.line}</span>
                    {m.favorites?.length > 0 && <span className="fav">Keeps coming back to {m.favorites.map(f => `${NAME_BY_KEY[f.key] || f.key} (${f.n}×)`).join(", ")}.</span>}
                  </div>
                </li>
              ))}
            </ul>
          </section>
        )}

        <section aria-label="Ask AP3X">
          <h3 className="ap3x-h">Ask AP3X<small>league records &amp; this week</small></h3>
          <form className="ap3x-ask" onSubmit={e => { e.preventDefault(); ask(q); }}>
            <input value={q} onChange={e => setQ(e.target.value)} placeholder="Ask about titles, wins, mulligans, a driver…" aria-label="Ask AP3X a question" enterKeyHint="send" />
            <button type="submit" disabled={!q.trim()}>Ask</button>
          </form>
          <div className="ap3x-ex">
            {EXAMPLES.slice(0, 5).map(x => <button key={x} onClick={() => ask(x)}>{x}</button>)}
          </div>
          {answer && (
            <div className="ap3x-ans" data-ok={answer.ok} role="status" aria-live="polite">
              <div className="q">{answer.q}</div>
              <div className="a">{answer.text}</div>
            </div>
          )}
        </section>

        <p className="ap3x-foot">
          AP3X is a rules-based projection, not a crystal ball. Every number comes from this league's scoring rules and real race
          results, and the odds are backtested on past drafts — but races are unpredictable. It never makes a pick for you.
        </p>
      </div>

      {live && rec && (
        <footer className="dtc-cta">
          {b.state === "myTurn" && draft?.myTurn
            ? <button className="dtc-btn" data-kind="draft" onClick={draftRec} disabled={busy}>DRAFT #{rec.num} {rec.name.toUpperCase()}</button>
            : <button className="dtc-btn" data-kind={draft?.isQueued?.(rec.driver) ? "unqueue" : "queue"} onClick={() => { draft.onQueue(rec.driver); haptic(10); }}>
                {draft?.isQueued?.(rec.driver) ? "REMOVE FROM QUEUE" : `ADD #${rec.num} ${rec.name.toUpperCase()} TO MY QUEUE`}
              </button>}
        </footer>
      )}
    </>
  );
}

/**
 * AP3X Draft Intel — a frosted bottom sheet over the Draft Room.
 *   open      boolean
 *   draft     { myTurn, onDraft(driver) → Promise<false|…>, onQueue(driver), isQueued(driver) }
 * Closes on backdrop tap, ✕ or Escape.
 */
export function Ap3xDrawer({ open, onClose, data, week, player, draft }) {
  const { held, visible } = useSlide(open ? "ap3x" : null);
  const closeRef = useRef(null);
  const opener = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    opener.current = document.activeElement;
    const onKey = e => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      const el = opener.current;
      if (el && document.contains(el)) el.focus?.({ preventScroll: true });
    };
  }, [open, onClose]);
  useEffect(() => { if (visible) closeRef.current?.focus?.({ preventScroll: true }); }, [visible]);

  return createPortal(
    <>
      <div className={"dtc-scrim" + (visible ? " open" : "")} onClick={onClose} aria-hidden="true" />
      <div className={"dtc ap3x" + (visible ? " open" : "")} role="dialog" aria-modal="true" aria-label="AP3X draft intel" aria-hidden={!visible}>
        <div className="dtc-top">
          <span className="dtc-grab" aria-hidden="true" />
          <button ref={closeRef} className="dtc-x" onClick={onClose} aria-label="Close">✕</button>
        </div>
        {held && <Body data={data} week={week} player={player} draft={draft} onClose={onClose} />}
      </div>
    </>,
    document.body
  );
}
