// Orders: every shipment and its lines, with how many trays of lots cover each line.
import { matchesSearch } from "../../shared/search.ts";
import { STATUS, effectiveStatus } from "../../shared/statuses.ts";
import { HelpTip, Term } from "./help/Help.tsx";
import { can } from "./auth.ts";
import { useEffect, useMemo, useState } from "react";
import { usePaneActive } from "./tabs.tsx";
import { api, firstStartBy, fmtDate, fmtNum, num, supplierLabel, type LineStartBy, type Lists, type Lot, type OrderLine } from "./api.ts";
import { START_BY_FILTERS, StartByChips, matchesStartByFilter } from "./StartBy.tsx";
import { History, Modal, OtherUnit, SearchBox, Unit } from "./parts.tsx";
import { usePref } from "./prefs.ts";
import { refreshNow, useAutoRefresh, useFollow } from "./refresh.ts";
import { ShipOrder } from "./ShipOrder.tsx";
import { NewOrder, parseQty } from "./NewOrder.tsx";
import { currentSeason, seasonOf, seasonStarting } from "./season.ts";
import type { SeasonRow } from "./api.ts";

function coverage(l: OrderLine) {
  const need = l.qty_plugs;
  const shipped = num(l.shipped_plugs) ?? 0;
  if (need > 0 && shipped >= need) return { cls: "ok", text: `Shipped ${fmtDate(l.last_shipped_on)}`, key: "covered" };
  // Plugs already shipped count as covered; allotments shrink as plugs ship.
  const have = (num(l.plugs_covered) ?? 0) + shipped;
  if (have >= need && need > 0) return { cls: "ok", text: `Covered: ${fmtNum(have)} of ${fmtNum(need)} plugs`, key: "covered" };
  if (have > 0) return { cls: "short", text: `Short: ${fmtNum(have)} of ${fmtNum(need)} plugs`, key: "short" };
  return { cls: "none", text: `Not allotted: 0 of ${fmtNum(need)} plugs`, key: "none" };
}

const DATE_KINDS: Record<string, string> = { fixed: "Fixed date", window: "Window", "after frost": "After last frost", "not set": "Date type not set" };

export function Orders({ lists, reloadLists }: { lists: Lists; reloadLists: () => Promise<unknown> }) {
  const paneActive = usePaneActive(); // keys only for the tab you're working in
  const [lines, setLines] = useState<OrderLine[] | null>(null);
  const [lots, setLots] = useState<Lot[]>([]);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [customer, setCustomer] = usePref("orders", "customer", "");
  const [shipFrom, setShipFrom] = usePref("orders", "shipFrom", "");
  const [shipTo, setShipTo] = usePref("orders", "shipTo", "");
  const [cover, setCover] = usePref("orders", "cover", "");
  const [showMillgrove, setShowMillgrove] = usePref("orders", "millgrove", true);
  const [showCancelled, setShowCancelled] = usePref("orders", "cancelled", false);
  // Plug season (Dec 1 to Nov 30): "current" follows the calendar, so on Dec 1 it moves on by itself.
  const [seasonPick, setSeason] = usePref("orders", "season", "current");
  // People who can't view past seasons (Staff) always see this season and what carried over into it.
  const season = can("past_seasons", "view") ? seasonPick : "current";
  const [seasons, setSeasons] = useState<SeasonRow[]>([]);
  useEffect(() => { if (can("past_seasons", "view")) api.seasons().then(setSeasons).catch(() => setSeasons([])); }, []);
  const seasonYear = season === "all" ? null : season === "current" ? currentSeason().startYear : Number(season);
  const closedYears = useMemo(() => new Set(seasons.filter((x) => x.closed_at).map((x) => x.start_year)), [seasons]);
  const [editing, setEditing] = useState<OrderLine | null>(null);
  const [editShip, setEditShip] = useState<OrderLine | null>(null);
  const [hist, setHist] = useState<OrderLine | null>(null);
  const [shipping, setShipping] = useState<number | null>(null); // shipment id
  const [flash, setFlash] = useState("");
  const [entering, setEntering] = useState<{ customer_id: number; target_date: string } | null | false>(false);
  // N starts a new order (when not typing in a box).
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (!paneActive() || e.key.toLowerCase() !== "n" || !can("order_new") || e.ctrlKey || e.metaKey || e.altKey || ["INPUT", "TEXTAREA", "SELECT"].includes(t.tagName) || document.querySelector(".modal")) return;
      e.preventDefault(); setEntering(null);
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, []);

  const [startBy, setStartBy] = useState<Record<number, LineStartBy[]>>({});
  const [startFilter, setStartFilter] = usePref("orders", "startBy", "");
  const [groupBy, setGroupBy] = usePref<"customer" | "variety">("orders", "groupBy", "customer");
  const byVariety = groupBy === "variety";
  const load = () => {
    api.startBy().then(setStartBy).catch(() => setStartBy({}));
    return Promise.all([api.orderLines(), api.lots()]).then(([l, t]) => { setLines(l); setLots(t); }).catch((e) => setError(e.message));
  };
  useEffect(() => { load(); }, []);
  useAutoRefresh(load);

  // Lots grown for a customer but not yet matched to one of its order lines.
  const unmatched = useMemo(() => {
    const m = new Map<string, number>();
    for (const lot of lots) {
      if (["shipped", "dumped", "potted up", "stock plants", "closed"].includes(lot.status)) continue;
      for (const a of lot.allocations) if (!a.order_line_id) m.set(a.label, (m.get(a.label) ?? 0) + 1);
    }
    return m;
  }, [lots]);


  const shown = useMemo(() => {
    const q = search;
    // A season shows its own lines plus unfinished lines carried over from earlier seasons.
    const inSeason = (l: OrderLine) => {
      if (seasonYear === null) return true;
      const y = seasonOf(l.target_date).startYear;
      return y === seasonYear || (y < seasonYear && !l.cancelled && Number(l.shipped_plugs) < l.qty_plugs);
    };
    return (lines ?? []).filter((l) =>
      inSeason(l) &&
      (showMillgrove || l.customer_kind !== "internal") &&
      (showCancelled || !l.cancelled) &&
      (!customer || l.customer === customer) &&
      (!shipFrom || l.target_date >= shipFrom) &&
      (!shipTo || l.target_date <= shipTo) &&
      (!cover || coverage(l).key === cover) &&
      (!startFilter || (coverage(l).key !== "covered" && !l.cancelled && matchesStartByFilter(startFilter, firstStartBy(startBy[l.id])?.lastStart))) &&
      matchesSearch(q, l.plant, l.customer, l.size, l.prop_method, l.supplier, l.supplier_month, l.production_notes, l.date_note, l.status, l.auto_status, fmtDate(l.target_date)));
  }, [lines, search, customer, shipFrom, shipTo, cover, showMillgrove, showCancelled, startFilter, startBy, seasonYear]);

  /** "from 2025-26" for carried-over lines, a lock for closed seasons. */
  const seasonTag = (date: string) => {
    const y = seasonOf(date).startYear;
    return <>
      {seasonYear !== null && y < seasonYear && <span className="chip short" title="Not finished last season, so it carries over">from {seasonStarting(y).label}</span>}
      {closedYears.has(y) && <span className="chip none" title="This season is closed: finished lines are read-only">🔒 {seasonStarting(y).label} closed</span>}
    </>;
  };

  // By customer: one group per shipment, in ship date order.
  // By variety: one group per plant A-Z, its lines by ship date, then customer.
  const groups = useMemo(() => {
    const g = new Map<string, OrderLine[]>();
    for (const l of shown) {
      const k = byVariety ? l.plant ?? "(plant not matched)" : String(l.shipment_id);
      g.set(k, [...(g.get(k) ?? []), l]);
    }
    if (!byVariety) return [...g.values()];
    return [...g.entries()].sort((a, b) => a[0].localeCompare(b[0]))
      .map(([, ls]) => ls.sort((a, b) => a.target_date.localeCompare(b.target_date) || a.customer.localeCompare(b.customer)));
  }, [shown, byVariety]);

  const totalPlugs = shown.reduce((s, l) => s + (l.cancelled ? 0 : l.qty_plugs), 0);

  return (
    <>
      <h1>Orders</h1>
      <p className="sub">Each line shows whether <Term id="lot">lots</Term> are growing to cover it. {lines && `${shown.length} lines, ${totalPlugs.toLocaleString("en-US")} plugs shown.`}</p>
      {error && <div className="banner err">{error}</div>}
      {flash && <div className="banner ok" onClick={() => setFlash("")}>{flash}</div>}
      <div className="bar">
        <SearchBox value={search} onChange={setSearch} label="Search orders" placeholder="Search orders: plant, customer, size, supplier, notes…" />
        {can("order_new") && <button className="btn primary" style={{ alignSelf: "end", marginBottom: 4 }} title="New order (N)" onClick={() => setEntering(null)}>+ New order</button>}
        {can("past_seasons", "view") && <label><span>Plug season<HelpTip id="ordersSeason" /></span>
          <select value={season} onChange={(e) => setSeason(e.target.value)} title="Dec 1 to Nov 30. Unfinished orders from earlier seasons carry over.">
            <option value="current">This season ({currentSeason().label})</option>
            {seasons.filter((x) => !x.current && x.order_lines > 0).map((x) => <option key={x.start_year} value={String(x.start_year)}>{x.label}</option>)}
            <option value="all">All seasons</option>
          </select>
        </label>}
        <label><span>Group by<HelpTip id="ordersGroupBy" /></span>
          <select value={groupBy} onChange={(e) => setGroupBy(e.target.value as "customer" | "variety")}>
            <option value="customer">Customer and ship date</option>
            <option value="variety">Variety (A-Z)</option>
          </select>
        </label>
        <label>Customer
          <select value={customer} onChange={(e) => setCustomer(e.target.value)}>
            <option value="">All</option>
            {lists.customers.filter((c) => c.kind !== "marker").map((c) => <option key={c.id}>{c.name}</option>)}
          </select>
        </label>
        <label><span>Ships from<HelpTip id="ordersDates" /></span>
          <input type="date" value={shipFrom} max={shipTo || undefined} onChange={(e) => setShipFrom(e.target.value)} />
        </label>
        <label>to
          <input type="date" value={shipTo} min={shipFrom || undefined} onChange={(e) => setShipTo(e.target.value)} />
        </label>
        {(shipFrom || shipTo) && <button className="btn small" style={{ alignSelf: "end", marginBottom: 6 }} onClick={() => { setShipFrom(""); setShipTo(""); }}>All dates</button>}
        <label><span>Coverage<HelpTip id="ordersCoverage" /></span>
          <select value={cover} onChange={(e) => setCover(e.target.value)}>
            <option value="">All</option>
            <option value="none">Not started</option>
            <option value="short">Short</option>
            <option value="covered">Covered</option>
          </select>
        </label>
        <label><span>Start by<HelpTip id="ordersStartBy" /></span>
          <select value={startFilter} onChange={(e) => setStartFilter(e.target.value)} title="Only lines not yet covered by lots">
            <option value="">All</option>
            {Object.entries(START_BY_FILTERS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </label>
        <label className="check"><input type="checkbox" checked={showMillgrove} onChange={(e) => setShowMillgrove(e.target.checked)} /> Show Millgrove</label>
        <label className="check"><input type="checkbox" checked={showCancelled} onChange={(e) => setShowCancelled(e.target.checked)} /> Show cancelled</label>
      </div>
      {!lines && !error && <p>Loading…</p>}
      {lines && (
        <div className="scroll">
          <table className="t">
            <thead>
              <tr>
                <th>{byVariety ? "Ships · Customer" : "Plant"}</th><th className="num">Size</th><th>Prop</th><th className="num" title="Plugs shipped so far">Shipped <Unit of="plugs" /></th><th className="num">Ordered <Unit of="plugs" /></th><th>Status</th><th>Supplier</th>
                <th>Allotted from lots</th><th>Notes</th><th title="Last possible start date from the lead time history, so it's saleable by the ship date">Start by</th><th></th>
              </tr>
            </thead>
            {groups.map((g) => {
              const s = g[0];
              const loose = s.customer_kind === "internal" ? 0 : unmatched.get(s.customer) ?? 0;
              return (
                <tbody key={byVariety ? `v-${s.plant}` : s.shipment_id}>
                  {byVariety ? (
                  <tr className="group">
                    <td colSpan={11}>
                      {s.plant ?? "(plant not matched)"}{" "}
                      <span className="muted">
                        · {g.length} lines · {g.reduce((n, l) => n + (l.cancelled ? 0 : l.qty_plugs), 0).toLocaleString("en-US")} plugs
                      </span>
                    </td>
                  </tr>
                  ) : (
                  <tr className="group">
                    <td colSpan={11}>
                      {s.customer} · {fmtDate(s.target_date)} {seasonTag(s.target_date)}{" "}
                      <span className="muted">
                        {DATE_KINDS[s.date_kind]}{s.date_note ? ` (${s.date_note})` : ""} · {g.length} lines ·{" "}
                        {g.reduce((n, l) => n + (l.cancelled ? 0 : l.qty_plugs), 0).toLocaleString("en-US")} plugs
                        {loose > 0 && ` · ${loose} lots for ${s.customer} with trays not linked to a line (extras or to check)`}
                      </span>{" "}
                      <button className="btn small" onClick={() => setEditShip(s)}>Edit date</button>{" "}
                      {s.shipment_status !== "cancelled" && <><button className="btn small" onClick={() => setEntering({ customer_id: s.customer_id, target_date: s.target_date })}>+ Add lines</button>{" "}</>}
                      {s.shipment_status !== "cancelled" && g.some((l) => !l.cancelled && Number(l.shipped_plugs) < l.qty_plugs) && (
                        <button className="btn small primary" onClick={() => setShipping(s.shipment_id)}>{s.shipment_status === "in progress" ? "Ship more" : "Ship this order"}</button>
                      )}
                      {s.shipment_status === "shipped" && <span className="chip ok">✓ shipped</span>}
                      {s.shipment_status === "in progress" && <span className="chip short">partly shipped</span>}
                    </td>
                  </tr>
                  )}
                  {g.map((l) => {
                    const c = coverage(l);
                    return (
                      <tr key={l.id} className={l.cancelled ? "cancelled" : ""}>
                        <td>{byVariety
                          ? <><span style={{ whiteSpace: "nowrap" }}>{fmtDate(l.target_date)}</span> · {l.customer} {seasonTag(l.target_date)}</>
                          : l.plant}</td>
                        <td className="num">{l.size}</td>
                        <td>{l.prop_method}</td>
                        <td className="num" title={l.last_shipped_on ? `Last shipped ${fmtDate(l.last_shipped_on)}` : ""}>{Number(l.shipped_plugs) > 0 ? <b>{fmtNum(l.shipped_plugs)}</b> : ""}</td>
                        <td className="num">{l.qty_plugs.toLocaleString("en-US")}{Number(l.shipped_plugs) > 0 && <span title="Shipped plugs are locked"> 🔒</span>}</td>
                        <td>{l.status}</td>
                        <td style={{ whiteSpace: "nowrap" }}>{supplierLabel(l.supplier, l.supplier_month)}</td>
                        <td><span className={`chip ${c.cls}`}>{c.text}</span></td>
                        <td>{l.production_notes}</td>
                        <td style={{ whiteSpace: "nowrap" }}>{l.cancelled ? null : <StartByChips list={startBy[l.id]} quiet={c.key === "covered"} line={l} />}</td>
                        <td>
                          <div className="actions" style={{ flexWrap: "nowrap" }}>
                            <button className="btn small" onClick={() => setEditing(l)}>Edit</button>
                            <button className="btn small" onClick={() => setHist(l)}>History{Number(l.changes) ? ` (${l.changes})` : ""}</button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              );
            })}
          </table>
        </div>
      )}
      {editing && <EditLine line={lines?.find((x) => x.id === editing.id) ?? editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); load(); }} />}
      {editShip && <EditShipment line={lines?.find((x) => x.id === editShip.id) ?? editShip} onClose={() => setEditShip(null)} onSaved={() => { setEditShip(null); load(); }} />}
      {shipping !== null && <ShipOrder lines={(lines ?? []).filter((l) => l.shipment_id === shipping)} lots={lots}
        onClose={() => setShipping(null)} onSaved={(msg) => { setShipping(null); setFlash(msg); load(); refreshNow(); }} />}
      {entering !== false && <NewOrder lists={lists} lines={lines ?? []} lots={lots} reloadLists={reloadLists} start={entering} onClose={() => setEntering(false)}
        onSaved={(msg) => { setFlash(msg); load(); refreshNow(); }} />}
      {hist && <History entity="order_line" id={hist.id} title={`${hist.customer}, ${hist.plant}`} onClose={() => setHist(null)} />}
    </>
  );
}

export function EditLine({ line, onClose, onSaved }: { line: OrderLine; onClose: () => void; onSaved: () => void }) {
  const [qty, setQty] = useFollow(String(line.qty_plugs));
  const eff = effectiveStatus(line);
  const look = eff.code ? STATUS.get(eff.code) : undefined;
  const [notes, setNotes] = useFollow(line.production_notes ?? "");
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");
  const qtyPlugs = parseQty(qty, line.size); // plugs, or trays with a t (5t)
  const qtyChanged = qtyPlugs !== line.qty_plugs;
  async function setLineCancelled(cancelled: boolean) {
    if (cancelled && !reason.trim()) return setError("Say why it's cancelled in the box below, for example \"customer dropped it\".");
    try {
      await api.updateOrderLine(line.id, { cancelled, reason: reason || (cancelled ? null : "Put back"), expected_version: line.row_version });
      onSaved();
    } catch (e) { setError((e as Error).message); }
  }
  async function save() {
    if (qtyPlugs === null) return setError("Type the plugs (or trays with a t, like 5t).");
    if (qtyChanged && !reason.trim()) return setError("Say why the quantity changed, for example \"customer added 2 trays\".");
    try {
      await api.updateOrderLine(line.id, { qty_plugs: qtyPlugs, production_notes: notes, reason, expected_version: line.row_version });
      onSaved();
    } catch (e) { setError((e as Error).message); }
  }
  return (
    <Modal title={`${line.customer} · ${fmtDate(line.target_date)}: ${line.plant}`} onClose={onClose} item={`order_line:${line.id}`} help="orders">
      {error && <div className="banner err">{error}</div>}
      <div className="grid">
        <label className="field"><span>Ordered <Unit of="plugs" /> <span className="muted">(or trays: 5t)</span></span>
          <input inputMode="decimal" value={qty} onChange={(e) => setQty(e.target.value)} className={qtyPlugs === null ? "invalid" : ""} />
          <OtherUnit plugs={qtyPlugs} size={line.size} typedTrays={/t/i.test(qty)} /></label>
        <div className="field"><span>Status <span className="muted">(fills in by itself)</span></span>
          <div style={{ padding: "8px 0" }}>{look && eff.code !== "-" ? <><span className="stchip" style={{ background: look.bg, color: look.fg }}>{eff.code}</span> {look.label}</> : <span className="muted">Not started</span>}</div></div>
      </div>
      <label className="field" style={{ marginTop: 14 }}>Notes<textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} /></label>
      <label className="field" style={{ marginTop: 14 }}>Why the change? {qtyChanged ? "(needed for a quantity change)" : "(optional)"}
        <input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Customer added 2 trays, via Sales" />
      </label>
      <div className="row-end" style={{ justifyContent: "space-between" }}>
        <span>
          {!line.cancelled && can("order_cancel") && <button className="btn" onClick={() => setLineCancelled(true)} title="Takes the line off the order and frees any lots allotted to it">Cancel this line</button>}
          {line.cancelled && can("order_cancel") && <button className="btn" onClick={() => setLineCancelled(false)}>Put this line back</button>}
        </span>
        <span><button className="btn" onClick={onClose}>Close</button> <button className="btn primary" onClick={save}>Save</button></span>
      </div>
    </Modal>
  );
}

function EditShipment({ line, onClose, onSaved }: { line: OrderLine; onClose: () => void; onSaved: () => void }) {
  const [date, setDate] = useFollow(line.target_date.slice(0, 10));
  const [kind, setKind] = useFollow(line.date_kind);
  const [note, setNote] = useFollow(line.date_note ?? "");
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");
  async function save() {
    try {
      await api.updateShipment(line.shipment_id, { target_date: date, date_kind: kind, date_note: note, reason, expected_version: line.shipment_version });
      onSaved();
    } catch (e) { setError((e as Error).message); }
  }
  return (
    <Modal title={`${line.customer} shipment`} onClose={onClose} item={`shipment:${line.shipment_id}`} help="orders">
      {error && <div className="banner err">{error}</div>}
      <div className="grid">
        <label className="field">Ship target<input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></label>
        <label className="field">Date type
          <select value={kind} onChange={(e) => setKind(e.target.value)}>
            {Object.entries(DATE_KINDS).map(([k, v]) => <option key={k} value={k}>{v.replace("Date type not set", "Not set")}</option>)}
          </select>
        </label>
      </div>
      <label className="field" style={{ marginTop: 14 }}>Date note<input value={note} onChange={(e) => setNote(e.target.value)} placeholder="In May, in batches" /></label>
      <label className="field" style={{ marginTop: 14 }}>Why the change? (optional)<input value={reason} onChange={(e) => setReason(e.target.value)} /></label>
      <div className="row-end"><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" onClick={save}>Save</button></div>
    </Modal>
  );
}
