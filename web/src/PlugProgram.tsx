// Plug Program: the familiar grid of varieties down the side and shipments across the top.
import { HelpTip } from "./help/Help.tsx";
import { can } from "./auth.ts";
import { Fragment, useEffect, useMemo, useState } from "react";
import { api, fmtDate, fmtNum, type Lists, type Lot, type OrderLine } from "./api.ts";
import { buildGrid, floorLots, shortDate, type GridLine } from "../../shared/plugProgram.ts";
import { EditLine } from "./Orders.tsx";
import { usePref } from "./prefs.ts";
import { useAutoRefresh } from "./refresh.ts";

export function PlugProgram({ lists }: { lists: Lists }) {
  const [lines, setLines] = useState<OrderLine[] | null>(null);
  const [lots, setLots] = useState<Lot[]>([]);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [fromMonth, setFromMonth] = usePref("plugprogram", "from", "");
  const [toMonth, setToMonth] = usePref("plugprogram", "to", "");
  const [millgrove, setMillgrove] = usePref("plugprogram", "millgrove", false);
  const [onlyToStart, setOnlyToStart] = usePref("plugprogram", "onlyToStart", false);
  const [editing, setEditing] = useState<OrderLine | null>(null);

  const load = () => Promise.all([api.orderLines(), api.lots()]).then(([l, t]) => { setLines(l); setLots(t); }).catch((e) => setError(e.message));
  useEffect(() => { load(); }, []);
  useAutoRefresh(load);

  const months = useMemo(() => [...new Set((lines ?? []).map((l) => l.target_date.slice(0, 7)))].sort(), [lines]);
  const grid = useMemo(
    () => {
      const internal = new Set(lists.customers.filter((c) => c.kind === "internal").map((c) => c.name));
      return buildGrid((lines ?? []) as GridLine[], floorLots(lots, internal), { millgrove, fromMonth, toMonth, search });
    },
    [lines, lots, lists, millgrove, fromMonth, toMonth, search],
  );
  const groups = onlyToStart
    ? grid.groups.map((g) => ({ ...g, rows: g.rows.filter((r) => (r.traysToStart ?? 0) > 0) })).filter((g) => g.rows.length)
    : grid.groups;

  const exportUrl = `/api/export.xlsx?millgrove=${millgrove ? 1 : 0}`;
  const monthLabel = (m: string) => fmtDate(`${m}-01`).replace(/ 1,/, "");
  const nCols = grid.columns.length + 5;

  return (
    <>
      <h1>Plug Program<HelpTip id="gridHow" /></h1>
      <p className="sub">
        Every variety and size against every shipment. Click a number to change it. Trays on the floor counts growing or saleable lots linked to these orders, plus unlinked lots of the same plant and tray size.{" "}
        {lines && `${grid.plugs.toLocaleString("en-US")} plugs, ${fmtNum(grid.traysNeeded)} trays needed, ${fmtNum(grid.traysOnFloor)} on the floor, ${fmtNum(grid.traysToStart)} still to start.`}
      </p>
      {error && <div className="banner err">{error}</div>}
      <div className="bar">
        <label>Search<input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Plant" /></label>
        <label>From
          <select value={fromMonth} onChange={(e) => setFromMonth(e.target.value)}>
            <option value="">Start</option>
            {months.map((m) => <option key={m} value={m}>{monthLabel(m)}</option>)}
          </select>
        </label>
        <label>To
          <select value={toMonth} onChange={(e) => setToMonth(e.target.value)}>
            <option value="">End</option>
            {months.map((m) => <option key={m} value={m}>{monthLabel(m)}</option>)}
          </select>
        </label>
        <label className="check"><input type="checkbox" checked={millgrove} onChange={(e) => setMillgrove(e.target.checked)} /> Show Millgrove</label>
        <label className="check"><input type="checkbox" checked={onlyToStart} onChange={(e) => setOnlyToStart(e.target.checked)} /> Only rows with trays to start</label>
        {can("export") && <a className="btn" href={exportUrl} style={{ textDecoration: "none" }}>Download Excel</a>}
      </div>
      <div className="legend">
        <span><i style={{ background: "#e1f0e5" }} />Millgrove column</span>
        <span><i style={{ background: "#fce8d4" }} />Trays still to start</span>
        <span>Small text next to a number is its status. Millgrove (FLEX) rows count lots grown for Millgrove.</span>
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
                  <th key={c.shipment_id} className={c.customer_kind === "internal" ? "mg" : ""} title={`${c.customer}, ${fmtDate(c.target_date)}`}>
                    {c.customer}<br /><span className="muted">{shortDate(c.target_date)}</span>
                  </th>
                ))}
                <th>Total plugs</th>
                <th>Trays needed</th>
                <th title="Lots of this plant and tray size that are growing or saleable">Trays on floor</th>
                <th title="Trays needed minus trays on the floor">Trays to start</th>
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
                        if (!cells) return <td key={c.shipment_id} />;
                        const qty = cells.reduce((s, x) => s + x.line.qty_plugs, 0);
                        const status = cells.map((x) => x.line.status).filter(Boolean).join(", ");
                        const tip = cells.map((x) => [x.line.status && `Status: ${x.line.status}`, x.line.production_notes].filter(Boolean).join(" · ")).filter(Boolean).join("\n");
                        return (
                          <td key={c.shipment_id} className={`q ${c.customer_kind === "internal" ? "flex" : ""}`} title={tip || undefined}
                              onClick={() => setEditing(cells[0].line as OrderLine)}>
                            {qty.toLocaleString("en-US")}
                            {status && <span className="st">{status}</span>}
                          </td>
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
                  <td key={c.shipment_id} style={{ textAlign: "right" }}>
                    {c.plugs.toLocaleString("en-US")}
                    {c.trays > 0 && <span className="st muted" style={{ display: "block" }}>{fmtNum(c.trays)} trays</span>}
                  </td>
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
      {editing && <EditLine line={editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); load(); }} />}
    </>
  );
}
