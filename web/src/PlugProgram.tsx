// Plug Program: the familiar grid of varieties down the side and shipments across the top.
import { HelpTip } from "./help/Help.tsx";
import { can } from "./auth.ts";
import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { DateBox } from "./Combo.tsx";
import { api, fmtDate, fmtNum, type Lists, type Lot, type OrderLine } from "./api.ts";
import { buildGrid, floorLots, shortDate, type GridLine } from "../../shared/plugProgram.ts";
import { EditLine } from "./Orders.tsx";
import { Modal, Unit } from "./parts.tsx";
import { STATUSES, STATUS, effectiveStatus } from "../../shared/statuses.ts";
import { usePref } from "./prefs.ts";
import { useAutoRefresh } from "./refresh.ts";

export function PlugProgram({ lists }: { lists: Lists }) {
  const [lines, setLines] = useState<OrderLine[] | null>(null);
  const [lots, setLots] = useState<Lot[]>([]);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [fromDate, setFromDate] = usePref("plugprogram", "fromDate", "");
  const [toDate, setToDate] = usePref("plugprogram", "toDate", "");
  // Order picking, like Liner Sales "Show selected order group": click, drag, Shift+click or Ctrl+click headers.
  const [picked, setPicked] = useState<number[]>([]);
  const [only, setOnly] = useState<Set<number> | null>(null);
  const anchor = useRef<number | null>(null);
  const dragging = useRef(false);
  useEffect(() => { const up = () => { dragging.current = false; }; window.addEventListener("mouseup", up); return () => window.removeEventListener("mouseup", up); }, []);
  const [millgrove, setMillgrove] = usePref("plugprogram", "millgrove", false);
  const [onlyToStart, setOnlyToStart] = usePref("plugprogram", "onlyToStart", false);
  const [prop, setProp] = usePref("plugprogram", "prop", "");
  const [editing, setEditing] = useState<OrderLine | null>(null);
  const [marking, setMarking] = useState<OrderLine | null>(null);
  const canMark = can("lot_change");
  const load = () => Promise.all([api.orderLines(), api.lots()]).then(([l, t]) => { setLines(l); setLots(t); }).catch((e) => setError(e.message));
  useEffect(() => { load(); }, []);
  useAutoRefresh(load);

  const grid = useMemo(
    () => {
      const internal = new Set(lists.customers.filter((c) => c.kind === "internal").map((c) => c.name));
      return buildGrid((lines ?? []) as GridLine[], floorLots(lots, internal), { millgrove, fromDate, toDate, search, prop, shipments: only });
    },
    [lines, lots, lists, millgrove, fromDate, toDate, search, prop, only],
  );
  const groups = onlyToStart
    ? grid.groups.map((g) => ({ ...g, rows: g.rows.filter((r) => (r.traysToStart ?? 0) > 0) })).filter((g) => g.rows.length)
    : grid.groups;

  const exportUrl = `/api/export.xlsx?millgrove=${millgrove ? 1 : 0}`;
  const colIds = grid.columns.map((c) => c.shipment_id);
  const range = (a: number, b: number) => {
    const i = colIds.indexOf(a), j = colIds.indexOf(b);
    if (i < 0 || j < 0) return [b];
    return colIds.slice(Math.min(i, j), Math.max(i, j) + 1);
  };
  const pickDown = (id: number, e: React.MouseEvent) => {
    if (e.button !== 0) return;
    e.preventDefault();
    if (e.shiftKey && anchor.current !== null) setPicked(range(anchor.current, id));
    else if (e.ctrlKey || e.metaKey) { setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id])); anchor.current = id; }
    else { setPicked([id]); anchor.current = id; dragging.current = true; }
  };
  const pickEnter = (id: number) => { if (dragging.current && anchor.current !== null) setPicked(range(anchor.current, id)); };
  const showPicked = (ids = picked) => { if (ids.length) { setOnly(new Set(ids)); setPicked([]); } };
  const showAll = () => { setOnly(null); setPicked([]); };
  const nCols = grid.columns.length * 2 + 5;

  return (
    <>
      <h1>Plug Program<HelpTip id="gridHow" /></h1>
      <p className="sub">
        Every variety and size against every shipment. The numbers under each shipment are <Unit of="plugs" /> ordered; the last three columns are <Unit of="trays" />. Click a number to open the line. The coloured letter beside it is its status, filled in from the lots allotted to it and what has shipped. Trays on the floor counts growing or saleable lots linked to these orders, plus unlinked lots of the same plant and tray size.{" "}
        {lines && `${grid.plugs.toLocaleString("en-US")} plugs, ${fmtNum(grid.traysNeeded)} trays needed, ${fmtNum(grid.traysOnFloor)} trays on the floor, ${fmtNum(grid.traysToStart)} trays still to start.`}
      </p>
      {error && <div className="banner err">{error}</div>}
      <div className="bar">
        <label>Search<input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Plant" /></label>
        <label>Ship from<DateBox value={fromDate} onChange={setFromDate} future ariaLabel="Ship from" width={130} /></label>
        <label>to<DateBox value={toDate} onChange={setToDate} future ariaLabel="Ship to" width={130} /></label>
        {(fromDate || toDate) && <button type="button" className="btn" onClick={() => { setFromDate(""); setToDate(""); }}>All dates</button>}
        <div className="seg" role="group" aria-label="Started by">
          {[["", "All"], ["s", "Seed"], ["c", "Cuttings"], ["sp", "Split"]].map(([v, t]) => (
            <button key={v} type="button" className={prop === v ? "on" : ""} aria-pressed={prop === v} onClick={() => setProp(v)}>{t}</button>
          ))}
        </div>
        <label className="check"><input type="checkbox" checked={millgrove} onChange={(e) => setMillgrove(e.target.checked)} /> Show Millgrove</label>
        <label className="check"><input type="checkbox" checked={onlyToStart} onChange={(e) => setOnlyToStart(e.target.checked)} /> Only rows with trays to start</label>
        {can("export") && <a className="btn" href={exportUrl} style={{ textDecoration: "none" }}>Download Excel</a>}
      </div>
      {lines && (
        <div className="bar pick-bar">
          {picked.length === 0 && !only && <span className="muted">Pick orders by clicking or dragging across the customer headings, then show just those.</span>}
          {picked.length > 0 && <button type="button" className="btn primary" onClick={() => showPicked()}>Show selected {picked.length === 1 ? "order" : `orders (${picked.length})`}</button>}
          {picked.length > 0 && <button type="button" className="btn" onClick={() => setPicked([])}>Clear selection</button>}
          {only && <span>Showing {only.size === 1 ? "1 selected order" : `${only.size} selected orders`}.</span>}
          {only && <button type="button" className="btn" onClick={showAll}>Show all orders</button>}
        </div>
      )}
      <div className="legend">
        <span><i style={{ background: "#e1f0e5" }} />Millgrove column</span>
        <span><i style={{ background: "#fce8d4" }} />Trays still to start</span>
        {STATUSES.filter((x) => x.code !== "-" && x.code !== "f").map((x) => <span key={x.code}><span className="stchip" style={{ background: x.bg, color: x.fg }}>{x.code}</span> {x.label}</span>)}
      </div>
      {!lines && !error && <p>Loading…</p>}
      {lines && (
        <div className="pp-wrap">
          <table className="pp">
            <thead>
              <tr>
                <th className="stick">Variety</th>
                <th>Size</th>
                {grid.columns.map((c) => (
                  <Fragment key={c.shipment_id}>
                    <th colSpan={2} className={`ship ${c.customer_kind === "internal" ? "mg" : ""} ${picked.includes(c.shipment_id) ? "picked" : ""}`}
                        title={`${c.customer}, ${fmtDate(c.target_date)}. Click to select; drag, Shift+click or Ctrl+click for more; double-click to show just this order.`}
                        tabIndex={0} aria-selected={picked.includes(c.shipment_id)}
                        onMouseDown={(e) => pickDown(c.shipment_id, e)} onMouseEnter={() => pickEnter(c.shipment_id)}
                        onDoubleClick={() => showPicked([c.shipment_id])}
                        onKeyDown={(e) => {
                          if (e.key === " ") { e.preventDefault(); setPicked((p) => (p.includes(c.shipment_id) ? p.filter((x) => x !== c.shipment_id) : [...p, c.shipment_id])); anchor.current = c.shipment_id; }
                          if (e.key === "Enter") { e.preventDefault(); showPicked(picked.length ? picked : [c.shipment_id]); }
                        }}>
                      <div className="cust">{c.customer}</div><div className="muted">{shortDate(c.target_date)}</div>
                    </th>
                  </Fragment>
                ))}
                <th>Total <Unit of="plugs" /></th>
                <th>Needed <Unit of="trays" /></th>
                <th title="Lots of this plant and tray size that are growing or saleable">On floor <Unit of="trays" /></th>
                <th title="Trays needed minus trays on the floor">To start <Unit of="trays" /></th>
              </tr>
            </thead>
            <tbody>
              {groups.map((g) => (
                <Fragment key={g.genus}>
                  <tr className="genus"><td className="stick">{g.genus}</td><td colSpan={nCols - 1} /></tr>
                  {g.rows.map((r) => (
                    <tr key={r.key}>
                      <td className="stick">{r.plant}</td>
                      <td>{r.size}</td>
                      {grid.columns.map((c) => {
                        const cells = r.cells.get(c.shipment_id);
                        if (!cells) return <Fragment key={c.shipment_id}><td className="qe" /><td className="stcol" /></Fragment>;
                        const qty = cells.reduce((s, x) => s + x.line.qty_plugs, 0);
                        const tip = cells.map((x) => x.line.production_notes).filter(Boolean).join("\n");
                        const first = cells[0].line as OrderLine;
                        const eff = effectiveStatus(first);
                        const look = eff.code ? STATUS.get(eff.code) : undefined;
                        const style = look ? { background: look.bg, color: look.fg } : undefined;
                        return (
                          <Fragment key={c.shipment_id}>
                            <td className={`q ${c.customer_kind === "internal" ? "flex" : ""}`} title={tip || undefined}
                                onClick={() => setEditing(first)}>
                              {qty.toLocaleString("en-US")}
                            </td>
                            <td className={`stcol ${canMark && cells.length === 1 ? "click" : ""}`}
                                onClick={canMark && cells.length === 1 ? () => setMarking(first) : undefined} title={look ? `${look.label}${eff.auto ? " (automatic, from the lots and shipping)" : ""}` : undefined}>
                              {look && eff.code !== "-" && <span className="stchip" style={style}>{eff.code}</span>}
                            </td>
                          </Fragment>
                        );
                      })}
                      <td className="tot">{r.plugs.toLocaleString("en-US")}</td>
                      <td className="tot">{fmtNum(r.traysNeeded)}</td>
                      <td className="tot">{fmtNum(r.traysOnFloor || null)}</td>
                      <td className={`tot ${(r.traysToStart ?? 0) > 0 ? "todo" : ""}`}>{r.traysToStart === null ? "" : fmtNum(r.traysToStart)}</td>
                    </tr>
                  ))}
                </Fragment>
              ))}
            </tbody>
            <tfoot>
              <tr>
                <td className="stick">Totals</td><td />
                {grid.columns.map((c) => (
                  <Fragment key={c.shipment_id}>
                    <td style={{ textAlign: "right" }}>
                      {c.plugs.toLocaleString("en-US")}
                      {c.trays > 0 && <span className="st muted" style={{ display: "block" }}>{fmtNum(c.trays)} trays</span>}
                    </td>
                    <td className="stcol" />
                  </Fragment>
                ))}
                <td className="tot">{grid.plugs.toLocaleString("en-US")}</td>
                <td className="tot">{fmtNum(grid.traysNeeded)}</td>
                <td className="tot">{fmtNum(grid.traysOnFloor)}</td>
                <td className="tot">{fmtNum(grid.traysToStart)}</td>
              </tr>
            </tfoot>
          </table>
        </div>
      )}
      {marking && <MarkSaleable line={marking} lots={lots.filter((t) => t.allocations.some((a) => a.order_line_id === marking.id))}
                                onClose={() => setMarking(null)} onSaved={() => { setMarking(null); load(); }} />}
      {editing && <EditLine line={editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); load(); }} />}
    </>
  );
}

/** "Mark saleable?" from the Plug Program: marks the lots allotted to one line as saleable (the line then shows r). */
function MarkSaleable({ line, lots, onClose, onSaved }: { line: OrderLine; lots: Lot[]; onClose: () => void; onSaved: () => void }) {
  const open = lots.filter((t) => t.status === "growing");
  const [picked, setPicked] = useState<Set<number>>(() => new Set(open.map((t) => t.id)));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const title = `${line.plant ?? ""} ${line.size}, ${line.customer}`;
  async function save() {
    setBusy(true); setError("");
    try {
      for (const t of open.filter((t) => picked.has(t.id))) await api.updateLot(t.id, { status: "saleable", expected_version: t.row_version });
      onSaved();
    } catch (e) { setError((e as Error).message); setBusy(false); }
  }
  return (
    <Modal title={open.length ? "Mark saleable?" : "Nothing to mark saleable"} onClose={onClose} help="grid">
      <p style={{ marginTop: 0 }}>{title}</p>
      {error && <div className="banner err">{error}</div>}
      {lots.length === 0 && <p className="muted">No lots are allotted to this line yet. Allot one on the Allocate tab first.</p>}
      {lots.length > 0 && (
        <table className="t">
          <thead><tr><th style={{ width: 28 }}></th><th>Lot</th><th className="num"><Unit of="trays" /></th><th>Now</th></tr></thead>
          <tbody>
            {lots.map((t) => (
              <tr key={t.id}>
                <td>{t.status === "growing" && <input type="checkbox" aria-label={`Mark lot ${t.lot_code} saleable`} checked={picked.has(t.id)}
                      onChange={(e) => setPicked((p) => { const n = new Set(p); if (e.target.checked) n.add(t.id); else n.delete(t.id); return n; })} />}</td>
                <td>{t.lot_code}</td>
                <td className="num">{fmtNum(Number(t.current_trays))}</td>
                <td>{t.status}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <div className="row-end">
        <button type="button" className="btn" onClick={onClose}>{open.length ? "No" : "Close"}</button>
        {open.length > 0 && <button type="button" className="btn primary" autoFocus disabled={busy || picked.size === 0} onClick={save}>Yes, mark saleable</button>}
      </div>
    </Modal>
  );
}
