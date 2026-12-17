// Lots: every lot on one fast, searchable screen, run from the keyboard.
//   Ctrl+F or /  search (Ctrl+F again: the browser's own find)
//   N            new lot row
//   ↑ ↓          move between lots, Enter opens the lot
//   In a lot:    T transplant, L log trays, G grown for, U update, H history, P tag, Esc close
//   Several:     Space marks a lot, Shift+↑↓ marks as you go, Ctrl+A marks all shown;
//                then D dump, O pot up, M move, S status for all marked; Esc unmarks
import { HelpTip, Term } from "./help/Help.tsx";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { usePaneActive } from "./tabs.tsx";
import { workDate } from "./work.ts";
import { can } from "./auth.ts";
import { api, fmtDate, fmtNum, num, supplierLabel, today, type Lists, type Lot, type OrderLine } from "./api.ts";
import { History, LotTag, Modal, Unit } from "./parts.tsx";
import { usePref } from "./prefs.ts";
import { useAutoRefresh, useFollow } from "./refresh.ts";
import { OthersHere } from "./presence.tsx";
import { sparePlants } from "./plants.ts";
import { Combo, DateBox, type ComboHandle, type Option } from "./Combo.tsx";
import { NewLotRow, locationOptions, perPlug, sizeOptions } from "./NewLot.tsx";
import { useGrowingSummary } from "./GrowingInfo.tsx";
import { LOSS_REASONS, lossReasonText } from "../../shared/lossReasons.ts";

const REASON_OPTIONS: Option[] = LOSS_REASONS.map((r) => ({ value: r.value, label: r.label, keys: r.keys }));

const STATUSES = ["growing", "saleable", "shipped", "dumped", "potted up", "stock plants", "closed"];
const CLOSED = ["shipped", "dumped", "potted up", "stock plants", "closed"];
const statusChip = (s: string) => (s === "saleable" ? "ok" : s === "growing" ? "grow" : "none");
const short = (d: string | null | undefined) => (d ? fmtDate(d).replace(/, \d{4}$/, "") : "");

type SortKey = "lot" | "plant" | "started" | "size" | "left" | "where" | "status";
type Popup = "transplant" | "log" | "grown" | "update" | "history" | "tag" | null;
type BulkAction = "dumped" | "potted up" | "moved" | "status";

/** Everything about a lot as one lower-case string, for the search box. */
function haystack(l: Lot): string {
  return [
    l.lot_code, l.plant, l.plant_code, l.method, l.supplier, l.supplier_month && supplierLabel(l.supplier, l.supplier_month), l.initial_size && `${l.initial_size}s`,
    l.current_size && `${l.current_size}s`, l.location, l.status, l.notes, l.intended_customer, l.parent_lot, l.check_reason, l.created_by,
    fmtDate(l.started_on), fmtDate(l.saleable_on), ...l.allocations.map((a) => a.label),
    ...l.steps.map((s) => `${s.to_size}s ${s.notes ?? ""} ${s.location ?? ""}`), ...l.events.map((e) => `${e.kind} ${e.notes ?? ""} ${e.for ?? ""}`),
  ].filter(Boolean).join(" ").toLowerCase();
}

export function Lots({ lists, openCode, onOpened, newSignal = 0 }: { lists: Lists; openCode: string; onOpened: () => void; newSignal?: number }) {
  const paneActive = usePaneActive(); // keys only for the tab you're working in
  const [lots, setLots] = useState<Lot[] | null>(null);
  const [lines, setLines] = useState<OrderLine[]>([]);
  const [error, setError] = useState("");
  const [flash, setFlash] = useState("");
  const lineMap = useMemo(() => new Map(lines.map((x) => [x.id, x])), [lines]);
  const [search, setSearch] = useState(openCode);
  const [savedStatus, setSavedStatus] = usePref("lots", "status", "open");
  const [status, setStatusNow] = useState(openCode ? "" : savedStatus);
  const setStatus = (v: string) => { setStatusNow(v); setSavedStatus(v); };
  const [checkOnly, setCheckOnly] = useState(false);
  const [location, setLocation] = usePref("lots", "location", "");
  const [sort, setSort] = usePref<{ key: SortKey; desc: boolean }>("lots", "sort", { key: "started", desc: true });
  const [sel, setSel] = useState<number | null>(null);        // highlighted lot id
  const [openId, setOpenId] = useState<number | null>(null);  // lot shown in the side panel
  const [popup, setPopup] = useState<Popup>(null);
  const [marked, setMarked] = useState<Set<number>>(new Set());  // lots marked for a bulk change
  const [bulk, setBulk] = useState<BulkAction | null>(null);
  const [lastSaved, setLastSaved] = useState<Lot | null>(null);
  const [newFocus, setNewFocus] = useState(newSignal);
  const searchRef = useRef<HTMLInputElement>(null);
  const tableRef = useRef<HTMLDivElement>(null);

  const load = () => Promise.all([api.lots(), api.orderLines()]).then(([l, o]) => { setLots(l); setLines(o); }).catch((e) => setError(e.message));
  useEffect(() => { load(); }, []);
  useAutoRefresh(load);
  useEffect(() => { if (newSignal) setNewFocus(newSignal); }, [newSignal]);
  useEffect(() => {
    if (!openCode || !lots) return;
    const lot = lots.find((l) => l.lot_code === openCode);
    if (lot) { setSel(lot.id); setOpenId(lot.id); }
    onOpened();
  }, [openCode, lots]);

  const index = useMemo(() => new Map((lots ?? []).map((l) => [l.id, haystack(l)])), [lots]);
  const shown = useMemo(() => {
    const words = search.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const rows = (lots ?? []).filter((l) =>
      (!status || (status === "open" ? !CLOSED.includes(l.status) : l.status === status)) &&
      (!checkOnly || l.needs_check) &&
      (!location || l.location === location) &&
      words.every((w) => index.get(l.id)!.includes(w)));
    const val = (l: Lot): string | number => {
      switch (sort.key) {
        case "lot": return l.lot_code;
        case "plant": return (l.plant ?? "").toLowerCase();
        case "size": return Number(l.current_size) || 0;
        case "left": return Number(l.current_trays) || 0;
        case "where": return l.location ?? "";
        case "status": return l.status;
        default: return `${l.started_on ?? ""} ${String(l.id).padStart(6, "0")}`;
      }
    };
    return rows.sort((a, b) => { const x = val(a), y = val(b); return (x < y ? -1 : x > y ? 1 : 0) * (sort.desc ? -1 : 1); });
  }, [lots, index, search, status, checkOnly, location, sort]);

  const byId = useMemo(() => new Map((lots ?? []).map((l) => [l.id, l])), [lots]);
  const openLot = openId ? byId.get(openId) ?? null : null;

  function replace(updated: Lot[]) {
    setLots((ls) => {
      if (!ls) return ls;
      const map = new Map(updated.map((u) => [u.id, u]));
      const out = ls.map((l) => map.get(l.id) ?? l);
      for (const u of updated) if (!ls.some((l) => l.id === u.id)) out.unshift(u);
      return out;
    });
  }

  function move(delta: number, markAlong = false) {
    if (!shown.length) return;
    const i = shown.findIndex((l) => l.id === sel);
    const next = shown[Math.min(Math.max(i + delta, 0), shown.length - 1)];
    if (markAlong) setMarked((m) => new Set([...m, ...(sel ? [sel] : []), next.id]));
    setSel(next.id);
    if (openId) setOpenId(next.id);
    setTimeout(() => tableRef.current?.querySelector(`tr[data-id="${next.id}"]`)?.scrollIntoView({ block: "nearest" }), 0);
  }

  // Screen-wide keys.
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (!paneActive()) return;
      if (popup || bulk) return;
      const t = e.target as HTMLElement;
      const typing = t.closest("input, textarea, select, [contenteditable]") !== null;
      const inSearch = t === searchRef.current;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "f") {
        if (inSearch) return; // second Ctrl+F: the browser's own find
        e.preventDefault(); searchRef.current?.focus(); searchRef.current?.select();
        return;
      }
      if (inSearch && (e.key === "ArrowDown" || e.key === "Enter")) {
        e.preventDefault(); searchRef.current?.blur();
        if (!shown.some((l) => l.id === sel)) setSel(shown[0]?.id ?? null);
        if (e.key === "Enter" && shown.length === 1) setOpenId(shown[0].id);
        return;
      }
      if (inSearch && e.key === "Escape") { e.preventDefault(); if (search) setSearch(""); else searchRef.current?.blur(); return; }
      if (!typing && (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "a") {
        e.preventDefault(); setMarked(new Set(shown.filter((l) => !CLOSED.includes(l.status)).map((l) => l.id))); return;
      }
      if (typing || e.ctrlKey || e.metaKey || e.altKey) return;
      const k = e.key.toLowerCase();
      if (e.shiftKey && (e.key === "ArrowDown" || e.key === "ArrowUp")) { e.preventDefault(); move(e.key === "ArrowDown" ? 1 : -1, true); return; }
      if (e.key === " " && sel) {
        e.preventDefault();
        setMarked((m) => { const n = new Set(m); if (n.has(sel)) n.delete(sel); else n.add(sel); return n; });
        move(1); return;
      }
      if (marked.size > 0) {
        const bulkKeys: Record<string, BulkAction> = { d: "dumped", o: "potted up", m: "moved", s: "status" };
        if (bulkKeys[k]) { e.preventDefault(); setBulk(bulkKeys[k]); return; }
        if (e.key === "Escape" && !openId) { e.preventDefault(); setMarked(new Set()); return; }
      }
      if (e.key === "/") { e.preventDefault(); searchRef.current?.focus(); return; }
      if (k === "n") { e.preventDefault(); setNewFocus((n) => n + 1); return; }
      if (e.key === "ArrowDown" || e.key === "j") { e.preventDefault(); move(1); return; }
      if (e.key === "ArrowUp" || e.key === "k") { e.preventDefault(); move(-1); return; }
      if (e.key === "PageDown") { e.preventDefault(); move(15); return; }
      if (e.key === "PageUp") { e.preventDefault(); move(-15); return; }
      if (e.key === "Enter" && sel) { e.preventDefault(); setOpenId(sel); return; }
      if (e.key === "Escape" && openId) { e.preventDefault(); setOpenId(null); return; }
      const target = openId ?? sel;
      if (!target) return;
      if (k === "a") { const l = byId.get(target); if (l) { e.preventDefault(); openAllocate(l); } return; }
      const keyMap: Record<string, Popup> = { t: "transplant", l: "log", g: "grown", u: "update", h: "history", p: "tag" };
      if (keyMap[k]) { e.preventDefault(); setOpenId(target); setPopup(keyMap[k]); }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [popup, bulk, shown, sel, openId, search, marked]);

  const toCheck = (lots ?? []).filter((l) => l.needs_check).length;
  const popupLot = openLot ?? (sel ? byId.get(sel) ?? null : null);
  const closePopup = () => { setPopup(null); };
  const afterSave = (updated: Lot[], msg?: string) => { replace(updated); setPopup(null); if (msg) setFlash(msg); };

  const th = (key: SortKey | null, label: ReactNode, cls = "") => (
    <th className={`${cls} ${key ? "sortable" : ""}`} onClick={key ? () => setSort({ key, desc: sort.key === key ? !sort.desc : key === "started" }) : undefined}>
      {label}{key && sort.key === key ? (sort.desc ? " ▼" : " ▲") : ""}
    </th>
  );

  return (
    <div className={openLot ? "with-panel" : ""}>
      <h1>Lots</h1>
      <p className="sub">Every <Term id="lot" />, entered once.</p>
      {error && <div className="banner err">{error}</div>}
      {flash && <div className="banner ok" onClick={() => setFlash("")}>{flash}</div>}
      <NewLotRow lists={lists} lines={lines} lastLot={lastSaved ?? (lots?.[0] ?? null)} focusSignal={newFocus}
        onSaved={(lot) => { replace([lot]); setLastSaved(lot); setSel(lot.id); setFlash(`Saved ${lot.lot_code}: ${lot.plant}, ${fmtNum(lot.flats)} trays of ${lot.initial_size}. Press Esc then P for its tag.`); }} />
      {toCheck > 0 && (
        <div className="banner info">
          {toCheck} lots need a quick check. The reason is under each "check" tag.{" "}
          <button className="btn small" onClick={() => { setCheckOnly(true); setStatusNow(""); }}>Show them</button>
        </div>
      )}
      <div className="bar">
        <label style={{ flex: "1 1 340px" }}><span>Search <span className="muted">any words: plant, lot, supplier, size, customer, place, notes</span><HelpTip id="lotsSearch" /></span>
          <input ref={searchRef} value={search} onChange={(e) => setSearch(e.target.value)} placeholder="e.g. echinacea 38 darwin" />
        </label>
        <label><span>Status<HelpTip id="lotsStatus" /></span>
          <select value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="open">On the floor</option>
            <option value="">All</option>
            {STATUSES.map((s) => <option key={s} value={s}>{s[0].toUpperCase() + s.slice(1)}</option>)}
          </select>
        </label>
        <label>Where
          <select value={location} onChange={(e) => setLocation(e.target.value)}>
            <option value="">All</option>
            {lists.locations.map((l) => <option key={l.id}>{l.code}</option>)}
          </select>
        </label>
        <label className="check"><input type="checkbox" checked={checkOnly} onChange={(e) => setCheckOnly(e.target.checked)} /> Needs checking only</label>
        <span className="muted" style={{ alignSelf: "center" }}>{shown.length} of {lots?.length ?? 0} lots</span>
      </div>
      {marked.size > 0 && (
        <div className="bulk-bar">
          <b>{marked.size} {marked.size === 1 ? "lot" : "lots"} <Term id="marked">marked</Term></b>
          <span className="muted">{fmtNum([...marked].reduce((n, id) => n + (Number(byId.get(id)?.current_trays) || 0), 0))} trays</span>
          <button className="btn small" title="Shortcut: D" onClick={() => setBulk("dumped")}>Dump</button>
          <button className="btn small" title="Shortcut: O" onClick={() => setBulk("potted up")}>Pot up</button>
          <button className="btn small" title="Shortcut: M" onClick={() => setBulk("moved")}>Move</button>
          <button className="btn small" title="Shortcut: S" onClick={() => setBulk("status")}>Status</button>
          <button className="btn small" title="Shortcut: Esc" onClick={() => setMarked(new Set())}>Unmark</button>
        </div>
      )}
      {!lots && !error && <p>Loading…</p>}
      {lots && (
        <div className="scroll lots-scroll" ref={tableRef}>
          <table className="t dense">
            <thead>
              <tr>
                <th className="mark" title="Space marks a lot, Ctrl+A marks all shown">
                  <input type="checkbox" tabIndex={-1} checked={shown.length > 0 && shown.every((l) => marked.has(l.id))}
                    onChange={(e) => setMarked(e.target.checked ? new Set(shown.map((l) => l.id)) : new Set())} />
                </th>
                {th("lot", "Lot")}{th("plant", "Plant")}{th("started", "Started")}<th>Method</th><th>Supplier</th>
                <th>Started in <Unit of="trays" /></th><th className="num"><Term id="perCell">Per cell</Term></th><th>Transplants <Unit of="trays" /></th>{th("size", "Now", "num")}{th("left", <>Left <Unit of="trays" /></>, "num")}
                {th("where", "Where")}{th("status", "Status")}<th><Term id="grownFor">Grown for</Term></th><th>Notes</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((l) => {
                const spare = sparePlants(l, lineMap);
                return (
                  <tr key={l.id} data-id={l.id} className={`${l.id === sel ? "sel" : ""} ${marked.has(l.id) ? "marked" : ""} ${CLOSED.includes(l.status) ? "closed" : ""}`}
                    onClick={() => setSel(l.id)} onDoubleClick={() => { setSel(l.id); setOpenId(l.id); }}>
                    <td className="mark"><input type="checkbox" tabIndex={-1} checked={marked.has(l.id)} onClick={(e) => e.stopPropagation()}
                      onChange={() => setMarked((m) => { const n = new Set(m); if (n.has(l.id)) n.delete(l.id); else n.add(l.id); return n; })} /></td>
                    <td className="code">{l.lot_code}{l.parent_lot && <div className="muted">from {l.parent_lot}</div>}</td>
                    <td className="plant">{l.plant ?? <span className="chip warn">not matched</span>}</td>
                    <td className="nw">{short(l.started_on)}</td>
                    <td>{l.method}</td>
                    <td className="nw">{supplierLabel(l.supplier, l.supplier_month)}</td>
                    <td className="nw hover-count" title={startCount(l)}>{fmtNum(l.flats)} × {l.initial_size}</td>
                    <td className="num nw hover-count" title={startCount(l)}>{l.start_per_cell ? `${fmtNum(l.start_per_cell)}/cell` : ""}</td>
                    <td className="nw">{l.steps.map((s) => <div key={s.id}>{s.trays_used !== null ? `${fmtNum(s.trays_used)}×${s.from_size}` : s.from_size} → <b>{fmtNum(s.trays)}×{s.to_size}</b> <span className="muted">{short(s.done_on)}</span></div>)}</td>
                    <td className="num">{l.current_size}</td>
                    <td className="num"><b>{fmtNum(l.current_trays)}</b></td>
                    <td>{l.location}</td>
                    <td>
                      <span className={`chip ${statusChip(l.status)}`}>{l.status}</span>
                      {(spare ?? 0) < -0.5 && <> <span className="chip bad" title="More plants allotted to orders than this lot is expected to have">over-allotted</span></>}
                      {l.needs_check && <> <span className="chip warn" title={l.check_reason ?? ""}>check</span></>}
                    </td>
                    <td className="for">{l.allocations.map((a) => a.label).join(", ") || <span className="muted">{l.intended_customer ? `MR: ${l.intended_customer}` : "Not allotted"}</span>}</td>
                    <td className="notes">{l.notes}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {shown.length === 0 && <p style={{ padding: 14 }} className="muted">No lots match. Esc in the search box clears it.</p>}
        </div>
      )}
      {openLot && <LotPanel lot={openLot} lineMap={lineMap} onClose={() => setOpenId(null)} onAction={setPopup} onOpenLot={(code) => {
        const l = lots?.find((x) => x.lot_code === code); if (l) { setSel(l.id); setOpenId(l.id); }
      }} onChanged={(l) => replace([l])} setError={setError} />}
      {bulk && <BulkChange action={bulk} lots={[...marked].map((id) => byId.get(id)).filter((l): l is Lot => !!l)} lists={lists}
        onClose={() => setBulk(null)}
        onSaved={(updated, msg) => { replace(updated); setBulk(null); setMarked(new Set()); setFlash(msg); }} />}
      {popup && popupLot && (
        <>
          {popup === "transplant" && <Transplant lot={popupLot} lots={lots ?? []} lists={lists} startSize={transplantSize(popupLot, lineMap)} onClose={closePopup}
            onSaved={(r) => { load(); afterSave([r.lot, r.transplanted], r.lot.id !== r.transplanted.id ? `Split off ${r.transplanted.lot_code} and transplanted it.` : `${r.lot.lot_code} transplanted.`); }} />}
          {popup === "log" && <LogTrays lot={popupLot} lists={lists} lines={lines} onClose={closePopup} onSaved={(l) => afterSave([l])} />}
          {popup === "update" && <UpdateLot lot={popupLot} onClose={closePopup} onSaved={(l) => afterSave([l])} />}
          {popup === "grown" && <MoveTrays lot={popupLot} lists={lists} lines={lines} onClose={closePopup} onSaved={() => { setPopup(null); load(); }} />}
          {popup === "history" && <History entity="lot" id={popupLot.id} title={`${popupLot.lot_code}, ${popupLot.plant}`} onClose={closePopup} />}
          {popup === "tag" && <LotTag lot={popupLot} onClose={closePopup} />}
        </>
      )}
    </div>
  );
}

/** "2 × 128 at 3/cell = 768 seeds sown, about 691 expected to come up (90%)": shown on hover only. */
function startCount(l: Lot): string {
  const cells = Number(l.initial_size);
  if (!cells || !l.flats) return "";
  const per = Number(l.start_per_cell) || 1;
  const sown = Number(l.flats) * cells * per;
  const what = l.method === "seed" ? "seeds sown" : l.method === "cuttings" ? "cuttings stuck" : "divisions";
  const take = l.method === "seed" && !l.transplanted ? Number(l.take_pct) : 100;
  const n = (x: number) => Math.round(x).toLocaleString("en-US");
  return `${fmtNum(l.flats)} × ${l.initial_size} at ${fmtNum(per)}/cell = ${n(sown)} ${what}` +
    (take < 100 ? `, about ${n(sown * take / 100)} expected to come up (${fmtNum(take)}%)` : "");
}

const trays = (n: number | string | null) => `${fmtNum(n)} ${Number(n) === 1 ? "tray" : "trays"}`;

const KIND_TEXT: Record<string, string> = {
  shipped: "Shipped", dumped: "Dumped", "potted up": "Potted up", "stock plants": "Became stock plants", moved: "Moved", counted: "Counted", "split off": "Transplanted", other: "Other",
};

function LotPanel({ lot, lineMap, onClose, onAction, onOpenLot, onChanged, setError }: {
  lot: Lot; lineMap: Map<number, OrderLine>; onClose: () => void; onAction: (p: Popup) => void; onOpenLot: (code: string) => void;
  onChanged: (l: Lot) => void; setError: (s: string) => void;
}) {
  const spare = sparePlants(lot, lineMap);
  const growing = useGrowingSummary(lot.plant_id);
  const btn = (p: Popup, key: string, label: string) => (
    <button className="btn small" onClick={() => onAction(p)}><u>{key}</u>{label}</button>
  );
  async function removeEvent(id: number) {
    try { onChanged(await api.removeEvent(lot.id, id, lot.row_version)); } catch (e) { setError((e as Error).message); }
  }
  async function undoStep() {
    try { onChanged(await api.undoStep(lot.id, lot.row_version)); } catch (e) { setError((e as Error).message); }
  }
  return (
    <aside className="lot-panel" aria-label={`Lot ${lot.lot_code}`}>
      <div className="lp-head">
        <div>
          <div className="lp-code">{lot.lot_code} <span className={`chip ${statusChip(lot.status)}`}>{lot.status}</span></div>
          <div className="lp-plant">{lot.plant ?? "Plant not matched"}</div>
        </div>
        <button className="btn small" onClick={onClose} aria-label="Close" title="Close (Esc)">×</button>
      </div>
      <OthersHere item={`lot:${lot.id}`} />
      <div className="actions" style={{ margin: "8px 0 12px" }}>
        {btn("transplant", "T", "ransplant")}{btn("log", "L", "og trays")}{btn("grown", "G", "rown for")}
        {btn("update", "U", "pdate")}<button className="btn small" onClick={() => openAllocate(lot)}><u>A</u>llocate</button>{btn("history", "H", "istory")}<button className="btn small" onClick={() => onAction("tag")}><u>P</u>rint tag</button>
      </div>
      {lot.needs_check && <div className="banner info">To check: {lot.check_reason ?? "confirm this lot's state"}. Update (U) clears it.</div>}
      <dl className="facts">
        <dt>Now</dt><dd><b>{trays(lot.current_trays)} of {lot.current_size}s</b>{lot.current_per_cell ? `, ${fmtNum(lot.current_per_cell)}/${lot.transplanted ? "plug" : "cell"}` : ""}</dd>
        {(spare ?? 0) < -0.5 && <><dt></dt><dd><span className="chip bad">over-allotted</span> More is allotted to orders than this lot is expected to give. Open it in Allocate (A).</dd></>}
        <dt>Where</dt><dd>{lot.location ?? <span className="muted">not recorded</span>}</dd>
        <dt>Started</dt><dd className="hover-count" title={startCount(lot)}>{fmtDate(lot.started_on)} · {lot.method ?? "method?"} · {fmtNum(lot.flats)} trays of {lot.initial_size}{lot.start_per_cell ? `, ${fmtNum(lot.start_per_cell)}/cell` : ""}</dd>
        <dt>Supplier</dt><dd>{supplierLabel(lot.supplier, lot.supplier_month) || <span className="muted">not recorded</span>}</dd>
        {lot.saleable_on && <><dt>Saleable</dt><dd>{fmtDate(lot.saleable_on)}</dd></>}
        <dt>Grown for</dt><dd>{lot.allocations.map((a) => `${a.label}${a.plugs ? ` (${fmtNum(a.plugs)} plugs)` : a.trays ? ` (${fmtNum(a.trays)} trays)` : ""}`).join(", ") || <span className="muted">Not allotted{lot.intended_customer ? `. Master Records said: ${lot.intended_customer}` : ""}</span>}</dd>
        {lot.parent_lot && <><dt>Split from</dt><dd><button className="linkish" onClick={() => onOpenLot(lot.parent_lot!)}>{lot.parent_lot}</button></dd></>}
        {growing && <><dt><Term id="growingInfo">Growing</Term></dt><dd>{growing}</dd></>}
        {lot.notes && <><dt>Notes</dt><dd style={{ whiteSpace: "pre-wrap" }}>{lot.notes}</dd></>}
        <dt>Entered by</dt><dd>{lot.created_by ?? "import"}{lot.source_ref ? <span className="muted"> · {lot.source_ref}</span> : ""}</dd>
      </dl>
      <h3>Timeline</h3>
      <ol className="timeline">
        <li><span className="when">{short(lot.started_on)}</span> Started {fmtNum(lot.flats)} trays of {lot.initial_size} ({lot.method ?? "?"})</li>
        {[
          ...lot.steps.map((s) => ({ date: s.done_on, order: s.step_no * 2, el: (
            <li key={`s${s.id}`} className="step">
              <span className="when">{short(s.done_on)}</span> Transplanted {s.trays_used !== null ? `${fmtNum(s.trays_used)} trays of ${s.from_size}` : `${s.from_size}s`} → <b>{fmtNum(s.trays)} trays of {s.to_size}</b>
              {s.per_cell ? ` at ${fmtNum(s.per_cell)}/plug` : ""}{s.location ? `, to ${s.location}` : ""}{s.notes ? ` · ${s.notes}` : ""} <span className="muted">{s.by}</span>
              {s.step_no === lot.stage && <button className="x" title="Remove this transplant (typo)" onClick={undoStep}>×</button>}
            </li>) })),
          ...lot.events.map((e) => ({ date: e.happened_on, order: e.stage * 2 + 1, el: (
            <li key={`e${e.id}`} className={`ev ${e.kind.replace(" ", "-")}`}>
              <span className="when">{short(e.happened_on)}</span> {KIND_TEXT[e.kind] ?? e.kind}
              {e.kind === "split off" ? "" : e.kind === "moved" ? ` to ${e.location}` : e.kind === "counted" ? `: ${trays(e.trays)}` : e.trays !== null ? ` ${trays(Math.abs(e.trays))}` : ""}
              {e.kind !== "moved" && e.kind !== "counted" && e.trays === null && e.trays_change ? ` ${trays(e.trays_change)}` : ""}
              {e.loss_reason ? <>: <b>{lossReasonText(e.loss_reason)}</b></> : ""}
              {e.for ? ` for ${e.for}` : ""}{e.related_lot && e.kind !== "split off" ? <> as <button className="linkish" onClick={() => onOpenLot(e.related_lot!)}>{e.related_lot}</button></> : ""}
              {e.kind === "split off" && e.related_lot && <>: {(e.notes ?? "").split(e.related_lot).map((part, i, arr) => <span key={i}>{part}{i < arr.length - 1 && <button className="linkish" onClick={() => onOpenLot(e.related_lot!)}>{e.related_lot}</button>}</span>)}</>}
              {e.notes && e.kind !== "split off" ? ` · ${e.notes}` : ""} <span className="muted">{e.by}</span>
              {e.kind !== "split off" && e.by !== "import" && <button className="x" title="Remove this line" onClick={() => removeEvent(e.id)}>×</button>}
            </li>) })),
        ].sort((a, b) => a.order - b.order || a.date.localeCompare(b.date)).map((x) => x.el)}
      </ol>
    </aside>
  );
}

/** Opens the Allocate screen on this lot's plant. */
function openAllocate(lot: Lot) {
  if (lot.plant) window.dispatchEvent(new CustomEvent("open-allocate", { detail: lot.plant }));
}

/** Enter moves on, Ctrl+Enter saves: shared by the small forms. */
function useFormKeys(save: () => void) {
  return (e: React.KeyboardEvent) => {
    if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); save(); }
  };
}
function focusNext(from: HTMLElement | null) {
  const form = from?.closest(".modal");
  if (!form) return;
  const items = [...form.querySelectorAll<HTMLElement>("input:not([disabled]), select, textarea, button.primary")];
  const i = items.findIndex((x) => x === from || x.contains(from) || from!.contains(x));
  items[i + 1]?.focus();
}
const enterNext = (e: React.KeyboardEvent<HTMLElement>) => {
  if (e.key === "Enter" && !e.ctrlKey && !e.metaKey && !e.defaultPrevented) { e.preventDefault(); focusNext(e.currentTarget); }
};

/** The size to transplant to: the earliest unshipped order this lot is allotted to that needs a
 * bigger plug than it is now; otherwise the usual 128/288/72 → 38. Always editable. */
export function transplantSize(lot: Lot, lineMap: Map<number, OrderLine>): string {
  const cells = (s: string | null | undefined) => (s && /^\d+$/.test(s) ? Number(s) : null);
  const now = cells(lot.current_size);
  const orders = lot.allocations
    .map((a) => (a.order_line_id ? lineMap.get(a.order_line_id) : undefined))
    .filter((l): l is OrderLine => !!l && !l.cancelled && cells(l.size) !== null && (now === null || cells(l.size)! < now) && l.qty_plugs > Number(l.shipped_plugs ?? 0))
    .sort((a, b) => a.target_date.localeCompare(b.target_date));
  if (orders[0]) return orders[0].size;
  return lot.current_size === "128" || lot.current_size === "288" || lot.current_size === "72" ? "38" : "";
}

export function Transplant({ lot, lots, lists, onClose, onSaved, startSize, side }: {
  lot: Lot; lots: Lot[]; lists: Lists; onClose: () => void; onSaved: (r: { lot: Lot; transplanted: Lot }) => void;
  /** From the order the lot is grown for (transplantSize). */
  startSize?: string;
  /** Shown beside the form: the variety's orders, in Transplanting mode. */
  side?: ReactNode;
}) {
  const first = useRef<ComboHandle>(null);
  const [date, setDate] = useState(workDate);
  const [size, setSizeNow] = useState(startSize ?? (lot.current_size === "128" || lot.current_size === "288" ? "38" : lot.current_size === "72" ? "38" : ""));
  // Follows the order it's grown for (e.g. after changing allotments beside it) until someone types a size.
  const sizeTouched = useRef(false);
  const setSize = (v: string) => { sizeTouched.current = true; setSizeNow(v); };
  useEffect(() => { if (startSize && !sizeTouched.current) setSizeNow(startSize); }, [startSize]);
  const [used, setUsed] = useState(fmtNum(lot.current_trays));
  const [made, setMade] = useState("");
  const suggested = perPlug(lists, lot.plant_id ?? undefined, size, lot.method ?? "seed");
  const [per, setPer] = useState("");
  const [loc, setLoc] = useState("");
  const [notes, setNotes] = useState("");
  const [error, setError] = useState("");
  const [extra, setExtra] = useState<{ lot: string; used: string }[]>([]);
  const extraRefs = useRef<(ComboHandle | null)[]>([]);
  const available = Number(lot.current_trays);
  const partial = Number(used) > 0 && Number(used) < available - 0.001;
  const tooMany = Number(used) > available + 0.001;
  const [split, setSplit] = useState(true);
  useEffect(() => { first.current?.focus(); }, []);

  // Other lots of the same variety with trays left, to combine into this job.
  const candidates = useMemo(() => lots.filter((l) =>
    l.id !== lot.id && l.plant_id === lot.plant_id && !CLOSED.includes(l.status) && Number(l.current_trays) > 0.001), [lots, lot]);
  const candOptions: Option[] = candidates.map((l) => ({
    value: String(l.id), label: `${l.lot_code}: ${fmtNum(l.current_trays)} trays of ${l.current_size}`,
    hint: `started ${short(l.started_on)}${l.location ? `, ${l.location}` : ""}`,
  }));
  const extraLot = (id: string) => candidates.find((l) => String(l.id) === id);
  const extraOver = extra.some((x) => { const l = extraLot(x.lot); return l && Number(x.used) > Number(l.current_trays) + 0.001; });
  function addRow() {
    setExtra((xs) => [...xs, { lot: "", used: "" }]);
    setTimeout(() => extraRefs.current[extra.length]?.focus(), 0);
  }

  async function save() {
    setError("");
    if (tooMany) return setError(`Only ${trays(available)} of ${lot.current_size}s available in ${lot.lot_code}.`);
    if (extraOver) return setError("One of the added lots doesn't have that many trays left.");
    try {
      onSaved(await api.addStep(lot.id, {
        expected_version: lot.row_version,
        done_on: date, to_size: size, trays: Number(made), trays_used: used === "" ? null : Number(used),
        per_cell: per ? Number(per) : suggested, location_id: loc ? Number(loc) : null, notes: notes || null, split: partial && split,
        combine: extra.filter((x) => x.lot && Number(x.used) > 0).map((x) => ({ lot_id: Number(x.lot), trays_used: Number(x.used) })),
      }));
    } catch (e) { setError((e as Error).message); }
  }
  const keys = (e: React.KeyboardEvent) => {
    if (e.altKey && e.key.toLowerCase() === "n") { e.preventDefault(); addRow(); return; }
    if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); save(); }
  };
  const sources = [`${used || 0} trays of ${lot.current_size} (${lot.lot_code})`, ...extra.filter((x) => x.lot && Number(x.used) > 0)
    .map((x) => `${x.used} trays of ${extraLot(x.lot)?.current_size} (${extraLot(x.lot)?.lot_code})`)];
  return (
    <Modal title={`Transplant ${lot.lot_code}: ${lot.plant}`} onClose={onClose} item={`lot:${lot.id}`} wide={!!side} help="transplant">
      <div className={side ? "tp-dual" : ""}>
      <div onKeyDown={keys}>
        <p className="muted">Now {fmtNum(lot.current_trays)} {Number(lot.current_trays) === 1 ? "tray" : "trays"} of {lot.current_size}s{lot.location ? ` in ${lot.location}` : ""}, started {short(lot.started_on)}. Every number here is in <Unit of="trays" />.</p>
        {error && <div className="banner err">{error}</div>}
        <div className="grid">
          <label className="field">New size<Combo ref={first} value={size} options={sizeOptions} onChange={setSize} onEnter={() => focusNext(document.activeElement as HTMLElement)} /></label>
          <label className="field">Date<DateBox value={date} onChange={setDate} onEnter={() => focusNext(document.activeElement as HTMLElement)} /></label>
          <div className="field">
            <label htmlFor="tp-used"><Unit of="trays" /> of {lot.current_size}s used <span className={tooMany ? "over-note" : "muted"}>{fmtNum(available)} available</span></label>
            <input id="tp-used" inputMode="decimal" value={used} className={tooMany ? "invalid" : ""} onChange={(e) => setUsed(e.target.value.replace(/[^0-9.]/g, ""))} onKeyDown={enterNext} />
            {partial && (
              <div className="field-note">
                <label className="check-inline"><input type="checkbox" checked={split} onChange={(e) => setSplit(e.target.checked)} />
                  {" "}Only {used} of {fmtNum(available)} trays: these become a new lot.</label><HelpTip id="transplantPart" />
                <div className="muted">{split ? `The other ${fmtNum(available - Number(used))} trays stay as ${lot.current_size}s in ${lot.lot_code}.` : `The other ${fmtNum(available - Number(used))} trays are counted as used up.`}</div>
              </div>
            )}
          </div>
          <label className="field"><span><Unit of="trays" /> of {size || "new size"}s made</span><input inputMode="decimal" value={made} onChange={(e) => setMade(e.target.value)} onKeyDown={enterNext} /></label>
          <label className="field">#/plug<input inputMode="decimal" value={per} placeholder={suggested !== null ? `${suggested} (Plant List)` : ""} onChange={(e) => setPer(e.target.value)} onKeyDown={enterNext} /></label>
          <label className="field">Moved to<Combo value={loc} options={[{ value: "", label: "Same place" }, ...locationOptions(lists)]} onChange={setLoc} onEnter={() => focusNext(document.activeElement as HTMLElement)} /></label>
        </div>

        <div className="combine">
          {extra.map((x, i) => {
            const l = extraLot(x.lot);
            const over = l && Number(x.used) > Number(l.current_trays) + 0.001;
            return (
              <div className="combine-row" key={i}>
                <label className="field" style={{ flex: "1 1 260px" }}>Also from lot
                  <Combo ref={(h) => { extraRefs.current[i] = h; }} value={x.lot} options={candOptions.filter((o) => o.value === x.lot || !extra.some((y) => y.lot === o.value))}
                    onChange={(v) => setExtra((xs) => xs.map((y, j) => j === i ? { lot: v, used: y.used || fmtNum(extraLot(v)?.current_trays) } : y))}
                    onEnter={() => focusNext(document.activeElement as HTMLElement)} placeholder="Type a lot number or date" />
                </label>
                <label className="field" style={{ width: 170 }}><span><Unit of="trays" /> used {l && <span className={over ? "over-note" : "muted"}>{fmtNum(l.current_trays)} available</span>}</span>
                  <input inputMode="decimal" value={x.used} className={over ? "invalid" : ""} onKeyDown={enterNext}
                    onChange={(e) => setExtra((xs) => xs.map((y, j) => j === i ? { ...y, used: e.target.value.replace(/[^0-9.]/g, "") } : y))} />
                </label>
                <button className="x" title="Remove" onClick={() => setExtra((xs) => xs.filter((_, j) => j !== i))}>×</button>
              </div>
            );
          })}
          {candidates.length > 0
            ? <button className="btn small" onClick={addRow}>+ Add another lot to this job </button>
            : <span className="muted">No other {lot.plant} lots with trays left to combine.</span>}
          {extra.some((x) => x.lot) && <p className="muted">Using {sources.join(" + ")}. They become one lot ({partial && split ? "a new lot" : lot.lot_code}).</p>}
        </div>

        <label className="field" style={{ marginTop: 12 }}>Notes<input value={notes} onChange={(e) => setNotes(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && !e.ctrlKey) { e.preventDefault(); save(); } }} /></label>
        <div className="row-end"><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" onClick={save}>Save transplant</button></div>
      </div>
      {side && <div className="tp-side">{side}</div>}
      </div>
    </Modal>
  );
}

const LOG_KINDS: Option[] = [
  { value: "shipped", label: "Shipped", keys: "s" },
  { value: "dumped", label: "Dumped", keys: "d" },
  { value: "potted up", label: "Potted up", keys: "p" },
  { value: "stock plants", label: "Became stock plants", keys: "k" },
  { value: "moved", label: "Moved to another place", keys: "m" },
  { value: "counted", label: "Counted: set trays left", keys: "c" },
  { value: "other", label: "Other (+ or − trays)", keys: "o" },
];

function LogTrays({ lot, lists, lines, onClose, onSaved }: { lot: Lot; lists: Lists; lines: OrderLine[]; onClose: () => void; onSaved: (l: Lot) => void }) {
  const first = useRef<ComboHandle>(null);
  // Without the Tray log permission someone may still dump trays (everyone can, Leah Dec 16).
  const onlyDump = !can("tray_log") && can("dump_trays");
  const kinds = onlyDump ? LOG_KINDS.filter((k) => k.value === "dumped") : LOG_KINDS;
  const [kind, setKind] = useState(onlyDump ? "dumped" : "shipped");
  const [date, setDate] = useState(workDate);
  const [trays, setTrays] = useState("");
  const [loc, setLoc] = useState("");
  const [forLine, setForLine] = useState("");
  const [reason, setReason] = useState("");
  const [notes, setNotes] = useState("");
  const [error, setError] = useState("");
  useEffect(() => { first.current?.focus(); }, []);
  // Dumped always asks why; "Other" asks (optional) when trays were lost.
  const askReason = kind === "dumped" || (kind === "other" && (num(trays) ?? 0) < 0);
  const lineOptions: Option[] = [{ value: "", label: "Not for a specific order" }, ...lines
    .filter((l) => l.plant_id === lot.plant_id && !l.cancelled)
    .map((l) => ({ value: String(l.id), label: `${l.customer}, ${fmtDate(l.target_date)}, ${l.size}`, hint: `${fmtNum(l.qty_plugs)} plugs` }))];
  async function save() {
    setError("");
    try {
      onSaved(await api.addEvent(lot.id, {
        expected_version: lot.row_version,
        happened_on: date, kind, trays: trays === "" ? null : Number(trays), location_id: loc ? Number(loc) : null,
        order_line_id: forLine ? Number(forLine) : null, notes: notes || null, loss_reason: askReason && reason ? reason : null,
      }));
    } catch (e) { setError((e as Error).message); }
  }
  const keys = useFormKeys(save);
  const traysLabel = kind === "counted" ? <><Unit of="trays" /> there now</> : kind === "other" ? <><Unit of="trays" /> (+2 found, −1 lost)</> : <>How many <Unit of="trays" /></>;
  const after = kind === "counted" ? num(trays) : kind === "other" ? Number(lot.current_trays) + (num(trays) ?? 0)
    : kind === "moved" ? Number(lot.current_trays) : Number(lot.current_trays) - (num(trays) ?? 0);
  return (
    <Modal title={`Log trays: ${lot.lot_code}, ${lot.plant}`} onClose={onClose} item={`lot:${lot.id}`} help="logTrays">
      <div onKeyDown={keys}>
        <p className="muted">Now {fmtNum(lot.current_trays)} {Number(lot.current_trays) === 1 ? "tray" : "trays"} of {lot.current_size}s{lot.location ? ` in ${lot.location}` : ""}.<HelpTip id="logTraysKinds" /></p>
        {error && <div className="banner err">{error}</div>}
        <div className="grid">
          <label className="field">What happened<Combo ref={first} value={kind} options={kinds} onChange={setKind} onEnter={() => focusNext(document.activeElement as HTMLElement)} /></label>
          <label className="field">Date<DateBox value={date} onChange={setDate} onEnter={() => focusNext(document.activeElement as HTMLElement)} /></label>
          {kind !== "moved" && <label className="field"><span>{traysLabel}</span><input inputMode="decimal" value={trays} onChange={(e) => setTrays(e.target.value.replace(/[^0-9.\-−]/g, "").replace("−", "-"))} onKeyDown={enterNext} /></label>}
          {kind === "moved" && <label className="field">Moved to<Combo value={loc} options={locationOptions(lists)} onChange={setLoc} onEnter={() => focusNext(document.activeElement as HTMLElement)} /></label>}
          {kind === "shipped" && <label className="field">For order<Combo value={forLine} options={lineOptions} onChange={setForLine} onEnter={() => focusNext(document.activeElement as HTMLElement)} /></label>}
          {askReason && <label className="field"><span>Why?{kind === "other" ? " (optional)" : ""} <HelpTip id="lossReason" /></span><Combo value={reason} options={REASON_OPTIONS} onChange={setReason} onEnter={() => focusNext(document.activeElement as HTMLElement)} placeholder="Type a reason" /></label>}
        </div>
        <label className="field" style={{ marginTop: 12 }}>Notes<input value={notes} onChange={(e) => setNotes(e.target.value)} placeholder={askReason && reason === "other" ? "Required: say why" : kind === "dumped" ? "Botrytis on the bottom row" : ""} onKeyDown={(e) => { if (e.key === "Enter" && !e.ctrlKey) { e.preventDefault(); save(); } }} /></label>
        {after !== null && kind !== "moved" && <p className="muted">Trays left after this: <b>{fmtNum(Math.max(after, 0))}</b>{after <= 0.001 && kind !== "counted" && kind !== "other" ? `, and the lot is marked ${kind}.` : "."}</p>}
        <div className="row-end"><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" onClick={save}>Save</button></div>
      </div>
    </Modal>
  );
}

const STATUS_OPTIONS: Option[] = STATUSES.map((s) => ({ value: s, label: s[0].toUpperCase() + s.slice(1), keys: s[0] }));

function UpdateLot({ lot, onClose, onSaved }: { lot: Lot; onClose: () => void; onSaved: (l: Lot) => void }) {
  const first = useRef<ComboHandle>(null);
  const [status, setStatus] = useFollow(lot.status);
  const [notes, setNotes] = useFollow(lot.notes ?? "");
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");
  useEffect(() => { first.current?.focus(); }, []);
  async function save() {
    try {
      onSaved(await api.updateLot(lot.id, { status, notes, reason, expected_version: lot.row_version, ...(status === "saleable" && !lot.saleable_on ? { saleable_on: today() } : {}) }));
    } catch (e) { setError((e as Error).message); }
  }
  const keys = useFormKeys(save);
  return (
    <Modal title={`${lot.lot_code}: ${lot.plant}`} onClose={onClose} item={`lot:${lot.id}`} help="lots">
      <div onKeyDown={keys}>
        {error && <div className="banner err">{error}</div>}
        {lot.needs_check && <div className="banner info">{lot.check_reason ? `To check: ${lot.check_reason}. ` : ""}Saving this confirms the lot's state and clears the "check" flag.</div>}
        <p className="muted">Trays left and location are changed with Log trays (L), so they keep a dated history.</p>
        <div className="grid">
          <label className="field">Status<Combo ref={first} value={status} options={STATUS_OPTIONS} onChange={setStatus} onEnter={() => focusNext(document.activeElement as HTMLElement)} /></label>
        </div>
        <label className="field" style={{ marginTop: 14 }}>Notes<textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} /></label>
        <label className="field" style={{ marginTop: 14 }}>Why the change? (optional)<input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Ready to sell" onKeyDown={(e) => { if (e.key === "Enter" && !e.ctrlKey) { e.preventDefault(); save(); } }} /></label>
        <div className="row-end"><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" onClick={save}>Save</button></div>
      </div>
    </Modal>
  );
}

function MoveTrays({ lot, lists, lines, onClose, onSaved }: { lot: Lot; lists: Lists; lines: OrderLine[]; onClose: () => void; onSaved: () => void }) {
  const first = useRef<ComboHandle>(null);
  const [from, setFrom] = useState(lot.allocations[0] ? String(lot.allocations[0].id) : "");
  const [to, setTo] = useState("");
  const [trays, setTrays] = useState(String(num(lot.current_trays) || num(lot.flats) || ""));
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");
  useEffect(() => { first.current?.focus(); }, []);
  const toOptions: Option[] = [
    ...lines.filter((l) => l.plant_id === lot.plant_id && !l.cancelled).map((l) => {
      const need = num(l.trays_needed);
      const left = need === null ? null : Math.max(need - (num(l.trays_covered) ?? 0), 0);
      return { value: `line:${l.id}`, label: `${l.customer}, ${fmtDate(l.target_date)}, ${l.size}s`, hint: left !== null ? `needs ${fmtNum(left)} more trays` : undefined, group: `Orders for ${lot.plant}` };
    }),
    ...lists.customers.map((c) => ({ value: `cust:${c.id}`, label: c.name, group: "Customer, no specific order yet" })),
  ];
  const fromOptions: Option[] = [{ value: "", label: "Nowhere (adding)" }, ...lot.allocations.map((a) => ({ value: String(a.id), label: a.label, hint: a.trays ? `${fmtNum(a.trays)} trays` : undefined }))];
  async function save() {
    if (!to) return setError("Pick where the trays are going.");
    const [kind, id] = to.split(":");
    try {
      await api.allocate({
        expected_version: lot.row_version, lot_id: lot.id, from_allocation_id: from ? Number(from) : null, trays: Number(trays), reason,
        order_line_id: kind === "line" ? Number(id) : null, customer_id: kind === "cust" ? Number(id) : null,
      });
      onSaved();
    } catch (e) { setError((e as Error).message); }
  }
  const keys = (e: React.KeyboardEvent) => {
    if (e.altKey && e.key.toLowerCase() === "a") { e.preventDefault(); openAllocate(lot); return; }
    if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); save(); }
  };
  return (
    <Modal title={`Who ${lot.lot_code} is grown for`} onClose={onClose} item={`lot:${lot.id}`} help="lots">
      <div onKeyDown={keys}>
        {error && <div className="banner err">{error}</div>}
        <div className="banner info">
          Tip: the <b>Allocate</b> screen is the best place to divide lots between orders. It shows every order and lot for {lot.plant} side by side, earliest orders first.{" "}
          <button className="btn small" onClick={() => openAllocate(lot)}>Open in Allocate (Alt+A)</button>
        </div>
        <p className="muted">Or move trays of just this lot to an order or a customer here.</p>
        <div className="grid">
          <label className="field">Grow them for<Combo ref={first} value={to} options={toOptions} onChange={setTo} onEnter={() => focusNext(document.activeElement as HTMLElement)} placeholder="Type a customer" /></label>
          <label className="field"><span>How many <Unit of="trays" /></span><input inputMode="decimal" value={trays} onChange={(e) => setTrays(e.target.value)} onKeyDown={enterNext} /></label>
          <label className="field">Take trays from<Combo value={from} options={fromOptions} onChange={setFrom} onEnter={() => focusNext(document.activeElement as HTMLElement)} /></label>
        </div>
        <label className="field" style={{ marginTop: 14 }}>Why? (optional)<input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Moved to cover CBV's April order" onKeyDown={(e) => { if (e.key === "Enter" && !e.ctrlKey) { e.preventDefault(); save(); } }} /></label>
        <div className="row-end"><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" onClick={save}>Save</button></div>
      </div>
    </Modal>
  );
}

const BULK_OPTIONS: Option[] = [
  { value: "dumped", label: "Dump every tray left", keys: "d" },
  { value: "potted up", label: "Pot up every tray left", keys: "o p" },
  { value: "moved", label: "Move to one place", keys: "m" },
  { value: "status", label: "Set the status", keys: "s" },
];

/** One change for every marked lot, saved together (all or nothing). */
function BulkChange({ action: start, lots, lists, onClose, onSaved }: {
  action: BulkAction; lots: Lot[]; lists: Lists; onClose: () => void; onSaved: (updated: Lot[], msg: string) => void;
}) {
  const first = useRef<ComboHandle>(null);
  const [action, setAction] = useState<string>(start);
  const [date, setDate] = useState(workDate);
  const [loc, setLoc] = useState("");
  const [status, setStatus] = useState("saleable");
  const [reason, setReason] = useState("");
  const [notes, setNotes] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const locRef = useRef<ComboHandle>(null);
  const reasonRef = useRef<ComboHandle>(null);
  const statusRef = useRef<ComboHandle>(null);
  const notesRef = useRef<HTMLInputElement>(null);
  // Start where the typing is: the place for a move, the status, the reason for a dump, or the notes for pot up.
  useEffect(() => { (start === "moved" ? locRef.current : start === "status" ? statusRef.current : start === "dumped" ? reasonRef.current : notesRef.current)?.focus(); }, []);
  const out = action === "dumped" || action === "potted up";
  const totalTrays = lots.reduce((n, l) => n + (Number(l.current_trays) || 0), 0);
  const allotted = out ? lots.filter((l) => l.allocations.some((a) => a.order_line_id && Number(a.plugs) > 0)) : [];
  const locCode = lists.locations.find((x) => String(x.id) === loc)?.code;
  async function save() {
    setError(""); setSaving(true);
    try {
      const updated = await api.bulkLots({ action, happened_on: date, location_id: loc ? Number(loc) : null, status, notes: notes || null,
        loss_reason: action === "dumped" ? reason || null : null,
        lots: lots.map((l) => ({ id: l.id, expected_version: l.row_version })) });
      const what = action === "moved" ? `moved to ${locCode}` : action === "status" ? `set to ${status}`
        : `${action} (${fmtNum(totalTrays)} trays${action === "dumped" ? `, ${lossReasonText(reason).toLowerCase()}` : ""})`;
      onSaved(updated, `${lots.length} ${lots.length === 1 ? "lot" : "lots"} ${what}: ${lots.map((l) => l.lot_code).join(", ")}.`);
    } catch (e) { setError((e as Error).message); } finally { setSaving(false); }
  }
  const keys = useFormKeys(save);
  return (
    <Modal title={`Change ${lots.length} marked ${lots.length === 1 ? "lot" : "lots"}`} onClose={onClose} wide help="lots">
      <div onKeyDown={keys}>
        {error && <div className="banner err">{error}</div>}
        <div className="grid">
          <label className="field">What to do<Combo ref={first} value={action} options={BULK_OPTIONS} onChange={setAction} onEnter={() => focusNext(document.activeElement as HTMLElement)} /></label>
          {action !== "status" && <label className="field">Date<DateBox value={date} onChange={setDate} onEnter={() => focusNext(document.activeElement as HTMLElement)} /></label>}
          {action === "moved" && <label className="field">Move to<Combo ref={locRef} value={loc} options={locationOptions(lists)} onChange={setLoc} onEnter={() => focusNext(document.activeElement as HTMLElement)} /></label>}
          {action === "dumped" && <label className="field"><span>Why? <HelpTip id="lossReason" /></span><Combo ref={reasonRef} value={reason} options={REASON_OPTIONS} onChange={setReason} onEnter={() => focusNext(document.activeElement as HTMLElement)} placeholder="Type a reason" /></label>}
          {action === "status" && <label className="field">New status<Combo ref={statusRef} value={status} options={STATUS_OPTIONS} onChange={setStatus} onEnter={() => focusNext(document.activeElement as HTMLElement)} /></label>}
        </div>
        <label className="field" style={{ marginTop: 12 }}>Notes (go on every lot)<input ref={notesRef} value={notes} onChange={(e) => setNotes(e.target.value)}
          placeholder={action === "dumped" && reason === "other" ? "Required: say why" : action === "dumped" ? "Botrytis in P3" : action === "moved" ? "Making room in P1" : ""}
          onKeyDown={(e) => { if (e.key === "Enter" && !e.ctrlKey) { e.preventDefault(); save(); } }} /></label>
        <div className="scroll" style={{ maxHeight: "40vh", overflow: "auto", marginTop: 12 }}>
          <table className="t dense">
            <thead><tr><th>Lot</th><th>Plant</th><th className="num">Left <Unit of="trays" /></th><th>Where</th><th>Status</th><th>After</th></tr></thead>
            <tbody>
              {lots.map((l) => (
                <tr key={l.id}>
                  <td className="code">{l.lot_code}</td><td>{l.plant}</td>
                  <td className="num">{fmtNum(l.current_trays)} of {l.current_size}s</td><td>{l.location}</td><td>{l.status}</td>
                  <td className="muted">{out ? (Number(l.current_trays) > 0 ? `0 trays, ${action}` : "no trays left: unchanged")
                    : action === "moved" ? (locCode ? (l.location === locCode ? "already there" : `in ${locCode}`) : "")
                    : status !== l.status ? status : "unchanged"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {allotted.length > 0 && <p className="over-note">{allotted.map((l) => l.lot_code).join(", ")} {allotted.length === 1 ? "is" : "are"} allotted to orders. Those orders will need covering from another lot (Allocate).</p>}
        <div className="row-end">
          <button className="btn" onClick={onClose}>Cancel</button>
          <button className="btn primary" disabled={saving || (action === "moved" && !loc) || (action === "dumped" && (!reason || (reason === "other" && !notes.trim())))} onClick={save}>
            {out ? `${action === "dumped" ? "Dump" : "Pot up"} ${fmtNum(totalTrays)} trays` : action === "moved" ? `Move ${lots.length} lots` : `Set ${lots.length} lots to ${status}`}
          </button>
        </div>
      </div>
    </Modal>
  );
}
