// Plug Program: the familiar grid of varieties down the side and shipments across the top.
import { HelpTip } from "./help/Help.tsx";
import { can } from "./auth.ts";
import { Fragment, useEffect, useMemo, useState } from "react";
import { api, fmtDate, fmtNum, type Lists, type Lot, type OrderLine } from "./api.ts";
import { buildGrid, floorLots, shortDate, type GridLine } from "../../shared/plugProgram.ts";
import { EditLine } from "./Orders.tsx";
import { STATUSES, STATUS, effectiveStatus } from "../../shared/statuses.ts";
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
  const [prop, setProp] = usePref("plugprogram", "prop", "");
  const [editing, setEditing] = useState<OrderLine | null>(null);
  const canStatus = can("order_change");

  const setStatus = async (line: OrderLine, status: string) => {
    try {
      setError("");
      await api.updateOrderLine(line.id, { status: status || null, expected_version: line.row_version });
      await load();
    } catch (e) { setError((e as Error).message); load(); }
  };

  const load = () => Promise.all([api.orderLines(), api.lots()]).then(([l, t]) => { setLines(l); setLots(t); }).catch((e) => setError(e.message));
  useEffect(() => { load(); }, []);
  useAutoRefresh(load);

  const months = useMemo(() => [...new Set((lines ?? []).map((l) => l.target_date.slice(0, 7)))].sort(), [lines]);
  const grid = useMemo(
    () => {
      const internal = new Set(lists.customers.filter((c) => c.kind === "internal").map((c) => c.name));
      return buildGrid((lines ?? []) as GridLine[], floorLots(lots, internal), { millgrove, fromMonth, toMonth, search, prop });
    },
    [lines, lots, lists, millgrove, fromMonth, toMonth, search, prop],
  );
  const groups = onlyToStart
    ? grid.groups.map((g) => ({ ...g, rows: g.rows.filter((r) => (r.traysToStart ?? 0) > 0) })).filter((g) => g.rows.length)
    : grid.groups;

  const exportUrl = `/api/export.xlsx?millgrove=${millgrove ? 1 : 0}`;
  const monthLabel = (m: string) => fmtDate(`${m}-01`).replace(/ 1,/, "");
  const nCols = grid.columns.length * 2 + 6;

  return (
    <>
      <h1>Plug Program<HelpTip id="gridHow" /></h1>
      <p className="sub">
        Every variety and size against every shipment. Click a number to change it, or pick a status right in its Status column. Trays on the floor counts growing or saleable lots linked to these orders, plus unlinked lots of the same plant and tray size.{" "}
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
        <label>Started by
          <select value={prop} onChange={(e) => setProp(e.target.value)}>
            <option value="">All</option>
            <option value="s">Seed (and both)</option>
            <option value="c">Cuttings (and both)</option>
            <option value="sp">Split</option>
          </select>
        </label>
        <label className="check"><input type="checkbox" checked={millgrove} onChange={(e) => setMillgrove(e.target.checked)} /> Show Millgrove</label>
        <label className="check"><input type="checkbox" checked={onlyToStart} onChange={(e) => setOnlyToStart(e.target.checked)} /> Only rows with trays to start</label>
        {can("export") && <a className="btn" href={exportUrl} style={{ textDecoration: "none" }}>Download Excel</a>}
      </div>
      <div className="legend">
        <span><i style={{ background: "#e1f0e5" }} />Millgrove column</span>
        <span><i style={{ background: "#fce8d4" }} />Trays still to start</span>
        {STATUSES.filter((x) => x.code !== "-").map((x) => <span key={x.code}><i style={{ background: x.bg }} /><b>{x.code}</b> {x.label !== x.code ? x.label : ""}</span>)}
      </div>
      {!lines && !error && <p>Loading…</p>}
      {lines && (
        <div className="pp-wrap">
          <table className="pp">
            <thead>
              <tr>
                <th className="stick">Variety</th>
                <th>Size</th>
                <th title="How it's started: s seed, c cuttings, b both, sp split">Prop</th>
                {grid.columns.map((c) => (
                  <Fragment key={c.shipment_id}>
                    <th className={c.customer_kind === "internal" ? "mg" : ""} title={`${c.customer}, ${fmtDate(c.target_date)}`}>
                      {c.customer}<br /><span className="muted">{shortDate(c.target_date)}</span>
                    </th>
                    <th className={`stcol ${c.customer_kind === "internal" ? "mg" : ""}`}>Status</th>
                  </Fragment>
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
                      <td className="muted">{r.prop ?? ""}</td>
                      {grid.columns.map((c) => {
                        const cells = r.cells.get(c.shipment_id);
                        if (!cells) return <Fragment key={c.shipment_id}><td /><td className="stcol" /></Fragment>;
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
                            <td className="stcol" style={style} title={look ? `${look.label}${eff.auto ? " (automatic, from the lots and shipping)" : ""}` : undefined}>
                              {cells.length > 1 || !canStatus
                                ? cells.map((x) => effectiveStatus(x.line).code).filter(Boolean).join(", ")
                                : (
                                  <select aria-label={`Status for ${r.plant} ${r.size}, ${c.customer}`} value={eff.auto ? "" : (first.status ?? "").trim().toLowerCase()}
                                          className={eff.auto ? "auto" : ""} style={style}
                                          onChange={(e) => setStatus(first, e.target.value)}>
                                    <option value="">{first.auto_status ?? ""}</option>
                                    {STATUSES.map((x) => <option key={x.code} value={x.code} title={x.label}>{x.code}</option>)}
                                    {first.status && !STATUS.has(first.status.trim().toLowerCase()) && <option value={first.status.trim().toLowerCase()}>{first.status}</option>}
                                  </select>
                                )}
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
                <td className="stick">Totals</td><td /><td />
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
      {editing && <EditLine line={editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); load(); }} />}
    </>
  );
}
