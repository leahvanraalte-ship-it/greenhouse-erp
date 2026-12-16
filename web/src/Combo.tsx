// Keyboard-first pick box: type a few letters, arrow to the match, Enter or Tab to pick.
// Alt+Down (or F4) opens the whole list. Escape puts the old value back.
import { forwardRef, useEffect, useImperativeHandle, useMemo, useRef, useState } from "react";

export type Option = { value: string; label: string; hint?: string; keys?: string; group?: string };

type Props = {
  value: string;
  options: Option[];
  onChange: (value: string) => void;
  /** Called after Enter picks a value, so the form can move to the next box. */
  onEnter?: () => void;
  placeholder?: string;
  width?: number | string;
  disabled?: boolean;
  ariaLabel?: string;
  className?: string;
  /** Optional: offers "+ Add …" for a typed name that isn't in the list. */
  onCreate?: (text: string) => void;
  createLabel?: string;
};

const norm = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");

/** Best matches first: whole label starts with it, then any word starts with each typed word, then contains. */
export function rank(options: Option[], q: string): Option[] {
  const query = norm(q.trim());
  if (!query) return options;
  const words = query.split(/\s+/);
  const scored: [number, Option][] = [];
  for (const o of options) {
    const label = norm(o.label);
    const hay = `${label} ${norm(o.keys ?? "")} ${norm(o.hint ?? "")}`;
    const tokens = hay.split(/[\s\-(),·/.]+/);
    let score = -1;
    if (norm(o.keys ?? "").split(/\s+/).includes(query)) score = 0; // exact short key: "s" = seed
    else if (label === query) score = 0;
    else if (label.startsWith(query)) score = 1;
    else if (words.every((w) => tokens.some((t) => t.startsWith(w)))) score = 2;
    else if (words.every((w) => hay.includes(w))) score = 3;
    if (score >= 0) scored.push([score, o]);
  }
  return scored.sort((a, b) => a[0] - b[0]).map((x) => x[1]);
}

export type ComboHandle = { focus: () => void };

export const Combo = forwardRef<ComboHandle, Props>(function Combo(
  { value, options, onChange, onEnter, placeholder, width, disabled, ariaLabel, className, onCreate, createLabel = "new" }, ref,
) {
  const input = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  useImperativeHandle(ref, () => ({ focus: () => { input.current?.focus(); input.current?.select(); } }), []);
  const selected = options.find((o) => o.value === value);
  const [text, setText] = useState(selected?.label ?? "");
  const [typing, setTyping] = useState(false);
  const [open, setOpen] = useState(false);
  const [hi, setHi] = useState(0);
  // A typed name that isn't in the list (only where a new one can be added): it stays in the box,
  // marked red, until it's added or replaced, so nothing typed is ever silently wiped (Leah, Dec 16).
  const [held, setHeld] = useState<string | null>(null);

  // Show the picked label whenever the value changes from outside.
  useEffect(() => {
    if (selected) setHeld(null);
    if (!typing && !(held && !selected)) setText(selected?.label ?? "");
  }, [value, selected?.label]);

  const matches = useMemo(() => (typing ? rank(options, text) : options).slice(0, 200), [options, text, typing]);
  // "+ Add" sits after the matches when the typed text isn't an exact name.
  const canCreate = !!onCreate && typing && text.trim().length > 1 && !options.some((o) => norm(o.label) === norm(text.trim()));
  const last = matches.length - 1 + (canCreate ? 1 : 0);
  function create() { const t = text.trim(); setTyping(false); setOpen(false); setText(t); setHeld(t); onCreate?.(t); }
  /** Keep unmatched typed text in the box (red) instead of clearing it. */
  function hold() { const t = text.trim(); setTyping(false); setOpen(false); setText(t); setHeld(t); }
  const unmatched = () => !!onCreate && text.trim() !== "" && !options.some((o) => norm(o.label) === norm(text.trim()));
  useEffect(() => { listRef.current?.querySelector(".on")?.scrollIntoView({ block: "nearest" }); }, [hi, open]);

  function pick(o: Option | undefined) {
    setTyping(false);
    setOpen(false);
    if (o) { onChange(o.value); setText(o.label); } else setText(selected?.label ?? "");
  }

  function onKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if ((e.altKey && e.key === "ArrowDown") || e.key === "F4") {
      e.preventDefault(); setOpen(true); setHi(Math.max(0, matches.findIndex((o) => o.value === value)));
      return;
    }
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (!open) { setOpen(true); setHi(Math.max(0, matches.findIndex((o) => o.value === value))); return; }
      setHi((h) => Math.min(Math.max(h + (e.key === "ArrowDown" ? 1 : -1), 0), last));
      return;
    }
    if (e.key === "Escape" && (open || typing || held)) {
      e.preventDefault(); e.stopPropagation(); setTyping(false); setOpen(false); setHeld(null); setText(selected?.label ?? "");
      return;
    }
    // Right arrow at the end of a new name: same as Enter on "+ Add".
    if (e.key === "ArrowRight" && canCreate && matches.length === 0 && e.currentTarget.selectionStart === text.length) {
      e.preventDefault(); e.stopPropagation(); create(); return;
    }
    if (e.key === "Enter" && !e.ctrlKey && !e.metaKey) {
      if (canCreate && (hi === matches.length || matches.length === 0)) { e.preventDefault(); e.stopPropagation(); create(); return; }
      if (held && !typing && onCreate) { e.preventDefault(); e.stopPropagation(); create(); return; }
      if (open || typing) { e.preventDefault(); pick(matches[hi]); onEnter?.(); return; }
      if (onEnter) { e.preventDefault(); onEnter(); }
      return;
    }
    if (e.key === "Tab" && (open || typing) && !e.shiftKey) {
      // Tab takes the highlighted match and moves on, like Excel's autocomplete.
      if (typing && text.trim() === "") { pick(undefined); onChange(""); return; }
      if (matches.length === 0 && unmatched()) { hold(); return; }
      pick(matches[hi]);
    }
  }

  function onBlur() {
    if (!typing) { setOpen(false); return; }
    // Leaving the box keeps a typed name only if it matches one exactly; a cleared box means blank.
    if (text.trim() === "") { setHeld(null); pick(undefined); onChange(""); return; }
    const exact = options.find((o) => norm(o.label) === norm(text.trim()));
    if (!exact && unmatched()) { hold(); return; }
    pick(exact);
  }

  const addOpt = (
    <div role="option" aria-selected={hi === matches.length || matches.length === 0} className={`combo-opt combo-add ${hi === matches.length || matches.length === 0 ? "on" : ""}`}
      onMouseDown={(e) => { e.preventDefault(); create(); }} onMouseEnter={() => setHi(matches.length)}>
      + Add “{text.trim()}” as a {createLabel}…
    </div>
  );
  let lastGroup: string | undefined;
  return (
    <div className={`combo ${className ?? ""} ${held && !typing ? "needs" : ""}`} style={{ width }}
      title={held && !typing ? `“${held}” isn't in the list yet. Press Enter to add it, or type another name.` : undefined}>
      <input
        ref={input}
        value={text}
        disabled={disabled}
        placeholder={placeholder}
        aria-label={ariaLabel}
        role="combobox"
        aria-expanded={open}
        aria-autocomplete="list"
        onFocus={(e) => e.target.select()}
        onChange={(e) => { setText(e.target.value); setTyping(true); setOpen(true); setHi(0); setHeld(null); }}
        onKeyDown={onKeyDown}
        onBlur={onBlur}
      />
      {open && matches.length > 0 && (
        <div className="combo-list" ref={listRef} role="listbox">
          {matches.map((o, i) => {
            const head = o.group && o.group !== lastGroup ? o.group : null;
            lastGroup = o.group;
            return (
              <div key={o.value}>
                {head && <div className="combo-group">{head}</div>}
                <div
                  role="option"
                  aria-selected={i === hi}
                  className={`combo-opt ${i === hi ? "on" : ""} ${o.value === value ? "picked" : ""}`}
                  onMouseDown={(e) => { e.preventDefault(); pick(o); }}
                  onMouseEnter={() => setHi(i)}
                >
                  <span>{o.label}</span>{o.hint && <span className="muted"> {o.hint}</span>}
                </div>
              </div>
            );
          })}
          {canCreate && addOpt}
        </div>
      )}
      {open && canCreate && matches.length === 0 && <div className="combo-list">{addOpt}</div>}
      {open && typing && matches.length === 0 && !canCreate && <div className="combo-list"><div className="combo-opt muted">No match. Esc to undo.</div></div>}
      {held && !typing && !open && <div className="combo-needs">Not in the list yet: add it or pick another</div>}
    </div>
  );
});

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

/**
 * Reads a typed date: "t" or "today", "y", "-2" (days ago), "12/14", "dec 14", "14 dec", "2026-12-14".
 * Returns "YYYY-MM-DD" or null. A month/day without a year means the most recent such date (up to 2 months ahead).
 */
export function parseDate(input: string, today = new Date(), future = false): string | null {
  const s = input.trim().toLowerCase();
  const iso = (d: Date) => d.toLocaleDateString("en-CA");
  if (!s) return null;
  if (s === "t" || s === "today") return iso(today);
  if (s === "y" || s === "yesterday") return iso(new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1));
  if (/^[-+]\d+$/.test(s)) return iso(new Date(today.getFullYear(), today.getMonth(), today.getDate() + Number(s)));
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (m) return valid(+m[1], +m[2], +m[3]);
  let month = 0, day = 0, year = 0;
  if ((m = s.match(/^(\d{1,2})[/.-](\d{1,2})(?:[/.-](\d{2,4}))?$/))) { month = +m[1]; day = +m[2]; year = m[3] ? +m[3] : 0; }
  else if ((m = s.match(/^([a-z]{3})[a-z]*\.?\s*(\d{1,2})(?:,?\s*(\d{2,4}))?$/))) { month = MONTHS.indexOf(m[1]) + 1; day = +m[2]; year = m[3] ? +m[3] : 0; }
  else if ((m = s.match(/^(\d{1,2})\s*([a-z]{3})[a-z]*\.?(?:,?\s*(\d{2,4}))?$/))) { month = MONTHS.indexOf(m[2]) + 1; day = +m[1]; year = m[3] ? +m[3] : 0; }
  else return null;
  if (!month) return null;
  if (year && year < 100) year += 2000;
  if (!year) {
    year = today.getFullYear();
    const guess = new Date(year, month - 1, day);
    // Ship dates look ahead (next such date); work dates look back (most recent).
    if (future) { if (today.getTime() - guess.getTime() > 7 * 86400000) year += 1; }
    else if (guess.getTime() - today.getTime() > 61 * 86400000) year -= 1;
  }
  return valid(year, month, day);
}

function valid(y: number, m: number, d: number): string | null {
  const dt = new Date(y, m - 1, d);
  if (dt.getFullYear() !== y || dt.getMonth() !== m - 1 || dt.getDate() !== d) return null;
  return dt.toLocaleDateString("en-CA");
}

/** Date box: type it any way (t, y, -3, 12/14, dec 14); shows the date it understood. */
export function DateBox({ value, onChange, onEnter, ariaLabel, width, future = false }: {
  value: string; onChange: (v: string) => void; onEnter?: () => void; ariaLabel?: string; width?: number | string; future?: boolean;
}) {
  const [text, setText] = useState(value);
  const [focused, setFocused] = useState(false);
  useEffect(() => { if (!focused) setText(value ? short(value) : ""); }, [value, focused]);
  const parsed = parseDate(text, new Date(), future);
  return (
    <div className="combo" style={{ width }}>
      <input
        value={text}
        aria-label={ariaLabel}
        placeholder="t, y, 12/14, dec 14"
        className={text && !parsed ? "invalid" : ""}
        onFocus={(e) => { setFocused(true); e.target.select(); }}
        onChange={(e) => { setText(e.target.value); const p = parseDate(e.target.value, new Date(), future); if (p) onChange(p); }}
        onBlur={() => { setFocused(false); if (!parsed) setText(value ? short(value) : ""); }}
        onKeyDown={(e) => {
          if (e.key === "ArrowUp" || e.key === "ArrowDown") {
            // Arrow keys move the date a day at a time.
            e.preventDefault();
            const base = parsed ?? value ?? new Date().toLocaleDateString("en-CA");
            const [y, m, d] = base.split("-").map(Number);
            const next = new Date(y, m - 1, d + (e.key === "ArrowUp" ? 1 : -1)).toLocaleDateString("en-CA");
            onChange(next); setText(short(next));
          }
          if (e.key === "Enter" && !e.ctrlKey && !e.metaKey && onEnter) { e.preventDefault(); onEnter(); }
        }}
      />
      {focused && text && <div className="date-hint">{parsed ? long(parsed) : "Not a date yet"}</div>}
    </div>
  );
}

const M = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const short = (iso: string) => { const [y, m, d] = iso.split("-").map(Number); return `${M[m - 1]} ${d}, ${y}`; };
const long = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString("en-CA", { weekday: "short", month: "short", day: "numeric", year: "numeric" });
