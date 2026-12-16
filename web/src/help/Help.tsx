// The help system: small "?" pop-ups, underlined words that explain themselves, and a guide panel
// for each page (Help button, F1 or ?). All the words come from helpText() (en.ts), never from here.
import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { helpText, type GuideId, type TermId, type TipId } from "./index.ts";
import type { Guide } from "./types.ts";

// ---------------------------------------------------------------------------------------------
// Which guide belongs to what's on screen. The page sets one; an open pop-up (New order, Ship …)
// pushes its own on top while it's open, so F1 always opens the most fitting guide.
const pageStack: GuideId[] = [];
let basePage: GuideId = "start";
export function setHelpPage(id: GuideId) { basePage = id; }
const currentGuide = (): GuideId => pageStack[pageStack.length - 1] ?? basePage;

/** While the calling component is on screen, F1 opens this guide. */
export function useHelpPage(id: GuideId | undefined) {
  useEffect(() => {
    if (!id) return;
    pageStack.push(id);
    return () => { const i = pageStack.lastIndexOf(id); if (i >= 0) pageStack.splice(i, 1); };
  }, [id]);
}

/** Opens the guide panel, on a guide (default: the one for what's on screen). */
export function openGuide(id?: GuideId) {
  window.dispatchEvent(new CustomEvent("open-help", { detail: id ?? currentGuide() }));
}

// ---------------------------------------------------------------------------------------------
// Help sentences use small marks: **bold**, [[term]], [[term|words]], [[guide:id|words]], {{Ctrl+F}}.
const MARKS = /(\*\*[^*]+\*\*|\[\[[^\]]+\]\]|\{\{[^}]+\}\})/g;

export function Rich({ text, onGuide }: { text: string; onGuide?: (id: GuideId) => void }) {
  const parts = text.split(MARKS);
  return <>{parts.map((p, i) => {
    if (p.startsWith("**")) return <b key={i}>{p.slice(2, -2)}</b>;
    if (p.startsWith("{{")) return <Keys key={i} keys={p.slice(2, -2)} />;
    if (p.startsWith("[[")) {
      const [ref, words] = p.slice(2, -2).split("|");
      if (ref.startsWith("guide:")) {
        const id = ref.slice(6) as GuideId;
        return <button key={i} type="button" className="help-link" tabIndex={-1} onClick={() => (onGuide ?? openGuide)(id)}>{words ?? helpText().guides[id]?.title ?? id}</button>;
      }
      return <Term key={i} id={ref as TermId}>{words}</Term>;
    }
    return <Fragment key={i}>{p}</Fragment>;
  })}</>;
}

/** "Ctrl+Shift+Enter" drawn as key caps. "F1 or ?" and "↑ / ↓" keep their words. */
export function Keys({ keys }: { keys: string }) {
  const words = keys.split(/(\s+or\s+|\s+\/\s+|\s*,\s*|\s+\(.*\))/);
  return <span className="help-keys">{words.map((w, i) => {
    if (!w) return null;
    if (/^\s+or\s+$|^\s+\/\s+$|^\s*,\s*$|^\s+\(.*\)$/.test(w)) return <span key={i} className="muted"> {w.trim()} </span>;
    return <Fragment key={i}>{w.split(/\+(?=.)/).map((k, j) => <Fragment key={j}>{j > 0 && "+"}<kbd>{k}</kbd></Fragment>)}</Fragment>;
  })}</span>;
}

// ---------------------------------------------------------------------------------------------
// A small pop-up next to something. Opens on pointing (after a moment) or on a click/tap; a click
// keeps it open until you click elsewhere or press Esc.
function usePop() {
  const anchor = useRef<HTMLElement | null>(null);
  const [open, setOpen] = useState<"" | "hover" | "pinned">("");
  const timer = useRef<number>(0);
  useEffect(() => {
    if (open !== "pinned") return;
    const away = (e: MouseEvent) => {
      const t = e.target as Node;
      if (!anchor.current?.contains(t) && !document.querySelector(".help-pop")?.contains(t)) setOpen("");
    };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") { e.stopPropagation(); setOpen(""); } };
    document.addEventListener("mousedown", away);
    window.addEventListener("keydown", esc, true);
    return () => { document.removeEventListener("mousedown", away); window.removeEventListener("keydown", esc, true); };
  }, [open]);
  useEffect(() => () => clearTimeout(timer.current), []);
  return {
    anchor, open,
    handlers: {
      onMouseEnter: () => { clearTimeout(timer.current); timer.current = window.setTimeout(() => setOpen((o) => o || "hover"), 350); },
      onMouseLeave: () => { clearTimeout(timer.current); setOpen((o) => (o === "hover" ? "" : o)); },
      onClick: (e: React.MouseEvent) => { e.preventDefault(); e.stopPropagation(); clearTimeout(timer.current); setOpen((o) => (o === "pinned" ? "" : "pinned")); },
    },
    close: () => setOpen(""),
  };
}

function Pop({ anchor, children, wide }: { anchor: HTMLElement | null; children: ReactNode; wide?: boolean }) {
  const box = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  useLayoutEffect(() => {
    if (!anchor || !box.current) return;
    const a = anchor.getBoundingClientRect();
    const b = box.current.getBoundingClientRect();
    const left = Math.max(8, Math.min(a.left + a.width / 2 - b.width / 2, window.innerWidth - b.width - 8));
    const below = a.bottom + 8;
    const top = below + b.height > window.innerHeight - 8 ? Math.max(8, a.top - b.height - 8) : below;
    setPos({ left, top });
  }, [anchor]);
  return createPortal(
    <div ref={box} className={`help-pop ${wide ? "wide" : ""}`} role="tooltip" style={pos ? { left: pos.left, top: pos.top } : { left: -9999, top: 0 }}>
      {children}
    </div>,
    document.body,
  );
}

/** A small "?" that explains the box or heading next to it. */
export function HelpTip({ id, label }: { id: TipId; label?: string }) {
  const tip = helpText().tips[id];
  const p = usePop();
  if (!tip) return null;
  return (
    <>
      <button type="button" className="help-tip" tabIndex={-1} aria-label={label ?? helpText().ui.whatIsThis}
        ref={(el) => { p.anchor.current = el; }} {...p.handlers}>?</button>
      {p.open && (
        <Pop anchor={p.anchor.current}>
          <div onMouseEnter={p.handlers.onMouseEnter} onMouseLeave={p.handlers.onMouseLeave}>
            <Rich text={tip.text} />
            {tip.guide && <div className="help-pop-more">
              <button type="button" className="help-link" tabIndex={-1} onClick={() => { p.close(); openGuide(tip.guide); }}>{helpText().ui.moreInGuide} ›</button>
            </div>}
          </div>
        </Pop>
      )}
    </>
  );
}

/** An underlined word that explains itself. <Term id="lot" /> shows the word; children show other words. */
export function Term({ id, children }: { id: TermId; children?: ReactNode }) {
  const term = helpText().terms[id];
  const p = usePop();
  if (!term) return <>{children}</>;
  return (
    <>
      <span className="help-term" ref={(el) => { p.anchor.current = el; }} {...p.handlers}>{children ?? term.word}</span>
      {p.open && (
        <Pop anchor={p.anchor.current}>
          <div onMouseEnter={p.handlers.onMouseEnter} onMouseLeave={p.handlers.onMouseLeave}>
            <b className="help-pop-word">{term.word}</b> <span>{term.means}</span>
          </div>
        </Pop>
      )}
    </>
  );
}

/** The "Help" button in the top bar. */
export function HelpButton() {
  return <button type="button" className="help-btn" title={helpText().ui.helpTitle} onClick={() => openGuide()}><span aria-hidden>?</span> {helpText().ui.help}</button>;
}

/** A small "How this works" link, e.g. in a pop-up's title, that opens its guide. */
export function GuideLink({ id }: { id: GuideId }) {
  return <button type="button" className="help-tip" tabIndex={-1} title={helpText().guides[id]?.title} aria-label={helpText().ui.help} onClick={() => openGuide(id)}>?</button>;
}

// ---------------------------------------------------------------------------------------------
// The guide panel. Rendered once, in main.tsx.
type Hit = { guide: GuideId; heading: string; text: string } | { term: TermId; heading: string; text: string };

/** Plain words of a help sentence, for searching. */
const plain = (s: string) => s.replace(/\[\[(?:guide:)?([^|\]]+)\|?([^\]]*)\]\]/g, (_, a, b) => b || a).replace(/\*\*|\{\{|\}\}/g, "");

function search(q: string): Hit[] {
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const t = helpText();
  const has = (s: string) => { const l = s.toLowerCase(); return words.every((w) => l.includes(w)); };
  const hits: Hit[] = [];
  for (const [id, term] of Object.entries(t.terms)) if (has(`${term.word} ${term.means}`)) hits.push({ term: id as TermId, heading: term.word, text: term.means });
  for (const [id, g] of Object.entries(t.guides) as [GuideId, Guide][]) {
    if (has(`${g.title} ${g.intro}`)) hits.push({ guide: id, heading: g.title, text: plain(g.intro) });
    for (const s of g.sections) {
      const body = s.body.map(plain).join(" ");
      if (has(`${g.title} ${s.heading} ${body}`)) hits.push({ guide: id, heading: `${g.title}: ${s.heading}`, text: s.body.map(plain).find(has) ?? plain(s.body[0] ?? "") });
    }
    for (const k of g.keys ?? []) if (has(`${k.keys} ${k.does}`)) hits.push({ guide: id, heading: `${g.title}: ${t.ui.keys}`, text: `${k.keys}: ${k.does}` });
  }
  return hits.slice(0, 40);
}

/** Lets a key press (F1 or ?) open help, unless someone is typing a "?" into a box. */
function isTyping(t: EventTarget | null) {
  return t instanceof HTMLElement && t.closest("input, textarea, select, [contenteditable]") !== null;
}

export function HelpPanel() {
  const t = helpText();
  const [guide, setGuide] = useState<GuideId | null>(null);
  const [trail, setTrail] = useState<GuideId[]>([]);
  const [q, setQ] = useState("");
  const panel = useRef<HTMLElement>(null);
  const searchBox = useRef<HTMLInputElement>(null);
  const returnTo = useRef<HTMLElement | null>(null);

  const show = (id: GuideId, fromHere = false) => {
    setGuide((g) => { if (fromHere && g && g !== id) setTrail((tr) => [...tr, g]); return id; });
    if (!fromHere) setTrail([]);
    setQ("");
    panel.current?.scrollTo?.(0, 0);
  };
  const close = () => { setGuide(null); setQ(""); returnTo.current?.focus?.(); returnTo.current = null; };

  useEffect(() => {
    const open = (e: Event) => {
      if (!guide) returnTo.current = document.activeElement as HTMLElement | null;
      show((e as CustomEvent<GuideId>).detail);
      setTimeout(() => searchBox.current?.focus(), 0);
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === "F1" || (e.key === "?" && !e.ctrlKey && !e.metaKey && !e.altKey && !isTyping(e.target))) {
        e.preventDefault(); e.stopPropagation();
        if (guide && e.key === "F1") close(); else openGuide();
        return;
      }
      // Esc closes the guide first, before any pop-up underneath it.
      if (e.key === "Escape" && guide) { e.preventDefault(); e.stopPropagation(); close(); }
    };
    window.addEventListener("open-help", open);
    window.addEventListener("keydown", key, true);
    return () => { window.removeEventListener("open-help", open); window.removeEventListener("keydown", key, true); };
  }, [guide]);

  const hits = useMemo(() => search(q), [q]);
  if (!guide) return null;
  const g = t.guides[guide];
  const goTo = (id: GuideId) => show(id, true);

  return createPortal(
    // Keys pressed in the guide stay in the guide (they don't reach the page's own keys).
    <aside ref={panel} className="help-panel" role="dialog" aria-label={t.ui.help} onKeyDown={(e) => e.stopPropagation()}>
      <div className="help-head">
        <select value={guide} onChange={(e) => show(e.target.value as GuideId)} aria-label={t.ui.allGuides} tabIndex={0}>
          {(Object.keys(t.guides) as GuideId[]).map((id) => <option key={id} value={id}>{t.guides[id].title}</option>)}
        </select>
        <button type="button" className="btn small" onClick={close} title="Esc">{t.ui.close}</button>
      </div>
      <input ref={searchBox} className="help-search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t.ui.searchPlaceholder} aria-label={t.ui.search} />

      {q.trim() ? (
        <div className="help-body">
          {hits.length === 0 && <p className="muted">{t.ui.noMatches}</p>}
          {hits.map((h, i) => (
            <button key={i} type="button" className="help-hit" onClick={() => "guide" in h ? goTo(h.guide) : goTo("words")}>
              <b>{h.heading}</b><span>{h.text}</span>
            </button>
          ))}
        </div>
      ) : (
        <div className="help-body">
          {trail.length > 0 && (
            <button type="button" className="help-link" onClick={() => { const prev = trail[trail.length - 1]; setTrail(trail.slice(0, -1)); setGuide(prev); }}>
              ‹ {t.ui.backTo}: {t.guides[trail[trail.length - 1]].title}
            </button>
          )}
          <h2>{g.title}</h2>
          <p className="help-intro"><Rich text={g.intro} onGuide={goTo} /></p>
          {g.sections.map((s) => (
            <section key={s.heading}>
              <h3>{s.heading}</h3>
              {s.body.map((b, i) => <p key={i}><Rich text={b} onGuide={goTo} /></p>)}
            </section>
          ))}
          {guide === "words" && (
            <dl className="help-words">
              {(Object.values(t.terms)).slice().sort((a, b) => a.word.localeCompare(b.word)).map((w) => (
                <Fragment key={w.word}><dt>{w.word}</dt><dd>{w.means}</dd></Fragment>
              ))}
            </dl>
          )}
          {g.keys && g.keys.length > 0 && (
            <section>
              <h3>{t.ui.keys}</h3>
              <p className="muted">{t.ui.keysNote}</p>
              <table className="help-keytable"><tbody>
                {g.keys.map((k, i) => <tr key={i}><td><Keys keys={k.keys} /></td><td>{k.does}</td></tr>)}
              </tbody></table>
            </section>
          )}
          {g.related && g.related.length > 0 && (
            <section>
              <h3>{t.ui.seeAlso}</h3>
              <div className="help-related">
                {g.related.map((id) => <button key={id} type="button" className="btn small" onClick={() => goTo(id)}>{t.guides[id].title}</button>)}
              </div>
            </section>
          )}
        </div>
      )}
    </aside>,
    document.body,
  );
}
