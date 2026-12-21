// Small pieces shared by the screens: pop-up box, change history, lot tag.
import { OthersHere } from "./presence.tsx";
import { useEffect, useRef, useState, type ReactNode, type RefObject, type KeyboardEvent as ReactKeyboardEvent } from "react";
import QRCode from "qrcode";
import { api, fmtDate, type HistoryRow, type Lot } from "./api.ts";
import { GuideLink, useHelpPage } from "./help/Help.tsx";
import type { GuideId } from "./help/index.ts";
import { usePaneActive } from "./tabs.tsx";

/**
 * Trays or plugs? Every count a person reads or types says which, with this small tag.
 * Trays are green, plugs are blue, everywhere in the app, so the colour alone tells them apart.
 * n: the count, so it can say "1 tray" / "2 trays". Without n it reads "trays" / "plugs".
 */
export function Unit({ of, n }: { of: "trays" | "plugs"; n?: number | null }) {
  const one = n !== undefined && n !== null && Math.abs(n) === 1;
  return <span className={`unit ${of}`}>{of === "trays" ? (one ? "tray" : "trays") : one ? "plug" : "plugs"}</span>;
}

/**
 * Shows the same count in the other unit, under a box: plugs typed -> "= 2.5 trays of 72";
 * trays typed (5t) -> "= 360 plugs". Nothing when the size isn't a tray size.
 */
export function OtherUnit({ plugs, size, typedTrays }: { plugs: number | null; size: string | null | undefined; typedTrays?: boolean }) {
  if (!plugs) return null;
  if (typedTrays) return <div className="qty-echo">= {plugs.toLocaleString("en-US")} <Unit of="plugs" n={plugs} /></div>;
  const cells = size && /^\d+$/.test(size) ? Number(size) : null;
  if (!cells) return null;
  const t = Math.round((plugs / cells) * 100) / 100;
  return <div className="qty-echo">= {t.toLocaleString("en-US")} <Unit of="trays" n={t} /> of {size}</div>;
}

/** item ("order_line:12", "lot:5" ...) shows who else has the same record open. help: the guide for this pop-up (a "?" by the title, and F1). */
export function Modal({ title, onClose, children, item, wide, mid, help }: { title: string; onClose: () => void; children: ReactNode; item?: string; wide?: boolean; mid?: boolean; help?: GuideId }) {
  useHelpPage(help);
  const paneActive = usePaneActive(); // Esc only closes the pop-up in the tab you're working in
  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === "Escape" && paneActive() && onClose();
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [onClose]);
  return (
    <div className="modal-back" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={`modal ${wide ? "wide" : mid ? "mid" : ""}`} role="dialog" aria-modal="true" aria-label={title}>
        <h2>{title}{help && <GuideLink id={help} />}</h2>
        {item && <OthersHere item={item} />}
        {children}
      </div>
    </div>
  );
}

const FIELD_NAMES: Record<string, string> = {
  qty_plugs: "Plugs", status: "Status", production_notes: "Notes", target_date: "Ship target", date_kind: "Date type",
  date_note: "Date note", location_id: "Location", trays_remaining: "Trays left", saleable_on: "Saleable on",
  needs_check: "Needs check", planned_for: "Week of", trays: "Trays", size: "Size", kind: "List", plant_id: "Plant", order_line_id: "Order", customer_id: "Customer", upsize_on: "Upsized on", upsize_size: "Upsized to", upsize_flats: "Trays after upsize", notes: "Notes", allocation: "Grown for", "lot added": "Lot added", "lot removed": "Lot removed",
};

export function History({ entity, id, onClose, title }: { entity: string; id: number; title: string; onClose: () => void }) {
  const [rows, setRows] = useState<HistoryRow[] | null>(null);
  useEffect(() => { api.history(entity, id).then(setRows).catch(() => setRows([])); }, [entity, id]);
  return (
    <Modal title={`Change history: ${title}`} onClose={onClose} help="start">
      {rows === null && <p>Loading…</p>}
      {rows?.length === 0 && <p className="muted">No changes recorded since the app started.</p>}
      {rows?.map((h, i) => (
        <div className="hist" key={i}>
          <div style={{ width: 150 }} className="muted">{new Date(h.changed_at).toLocaleString("en-CA", { dateStyle: "medium", timeStyle: "short" })}</div>
          <div style={{ width: 70, fontWeight: 600 }}>{h.changed_by}</div>
          <div style={{ flex: "1 1 240px" }}>
            {h.field ? <><b>{FIELD_NAMES[h.field] ?? h.field}</b>: {h.old_value ?? "—"} → {h.new_value ?? "—"}</> : h.reason}
            {h.field && h.reason && <span className="muted"> ({h.reason})</span>}
          </div>
        </div>
      ))}
      <div className="row-end"><button className="btn" onClick={onClose}>Close</button></div>
    </Modal>
  );
}

/** Printable lot tag. The QR code opens this lot in the app when scanned. */
export function LotTag({ lot, onClose }: { lot: Lot; onClose: () => void }) {
  const [qr, setQr] = useState("");
  useEffect(() => {
    QRCode.toDataURL(`${location.origin}/lot/${lot.lot_code}`, { margin: 1, width: 240 }).then(setQr);
  }, [lot.lot_code]);
  const forText = lot.allocations.map((a) => a.label).join(", ") || "Extras";
  return (
    <Modal title={`Tag for ${lot.lot_code}`} onClose={onClose} help="lots">
      <div className="print-area">
        <div className="tag">
          {qr && <img src={qr} width={96} height={96} alt={`QR code for ${lot.lot_code}`} />}
          <div style={{ lineHeight: 1.4 }}>
            <div className="code">{lot.lot_code}</div>
            <div style={{ fontWeight: 600 }}>{lot.plant}</div>
            <div>Started {fmtDate(lot.started_on)} · {lot.initial_size}s</div>
            <div>For: {forText}</div>
          </div>
        </div>
      </div>
      <p className="muted">Scanning the code with a phone on the office network opens this lot.</p>
      <div className="row-end">
        <button className="btn" onClick={onClose}>Close</button>
        <button className="btn primary" onClick={() => window.print()}>Print tag</button>
      </div>
    </Modal>
  );
}

/**
 * The page's search box. Every page with a list uses this one, so it looks the same everywhere and
 * stands out. Ctrl+F jumps into it (a second Ctrl+F, while you're already in it, is the browser's
 * own find). Esc clears it. Only the page you're working in answers Ctrl+F when two are side by side.
 */
export function SearchBox({ value, onChange, placeholder, label, inputRef, onKeyDown, autoFocus, help }: {
  value: string; onChange: (v: string) => void; placeholder: string; label?: string;
  inputRef?: RefObject<HTMLInputElement | null>; onKeyDown?: (e: ReactKeyboardEvent<HTMLInputElement>) => void; autoFocus?: boolean; help?: ReactNode;
}) {
  const own = useRef<HTMLInputElement>(null);
  const ref = inputRef ?? own;
  const active = usePaneActive();
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.defaultPrevented || !(e.ctrlKey || e.metaKey) || e.altKey || e.key.toLowerCase() !== "f") return;
      const box = ref.current;
      if (!box || !active() || box.offsetParent === null || document.activeElement === box) return;
      if (document.querySelector(".modal") && !box.closest(".modal")) return;
      e.preventDefault(); box.focus(); box.select();
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, []);
  return (
    <div className="searchbox" role="search">
      <svg className="searchbox-icon" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="M20 20l-4-4" /></svg>
      <input ref={ref} type="search" data-page-search value={value} autoFocus={autoFocus} aria-label={label ?? "Search"} placeholder={placeholder}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => { onKeyDown?.(e); if (!e.defaultPrevented && e.key === "Escape" && value) { e.preventDefault(); e.stopPropagation(); onChange(""); } }} />
      {value && <button type="button" className="searchbox-clear" tabIndex={-1} aria-label="Clear the search" title="Clear the search" onClick={() => { onChange(""); ref.current?.focus(); }}>×</button>}
      {help}
    </div>
  );
}
