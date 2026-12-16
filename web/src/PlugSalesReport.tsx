// Reports > Plug sales: plugs ordered or shipped, customers vs Millgrove, top customers,
// sizes, varieties, and trays/plugs on the floor on any day.
import { Unit } from "./parts.tsx";
import { HelpTip } from "./help/Help.tsx";
import { useEffect, useMemo, useState } from "react";
import { fmtDate, today } from "./api.ts";
import { DateBox } from "./Combo.tsx";
import { ListBars, TimeBars, fmtInt, timeBuckets } from "./charts.tsx";

type SaleLine = {
  id: number; customer: string; customer_kind: "customer" | "internal"; target_date: string; shipment_id: number;
  plant: string | null; genus: string | null; category: string | null; size: string; prop_method: string | null;
  qty_plugs: number; cancelled: boolean; shipped: { on: string; plugs: string }[];
};
type InvRow = { size: string; lots: number; trays: number; plugs: number | null; genera: number };

async function get<T>(url: string): Promise<T> {
  const res = await fetch(url);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.message ?? `Something went wrong (${res.status})`);
  return data as T;
}

const PROP: Record<string, string> = { s: "Seed", c: "Cuttings", b: "Seed or cuttings", sp: "Split" };
const pct = (n: number, total: number) => (total ? `${Math.round((n / total) * 100)}%` : "");
const sizeOrder = (s: string) => (/^\d+$/.test(s) ? Number(s) : 10_000);

/** One plug amount for the report: ordered (by ship date) or shipped (by the day it went out). */
type Item = { line: SaleLine; date: string; plugs: number };

export function PlugSalesReport({ from, to, onBounds }: { from: string; to: string; onBounds: (b: [string, string]) => void }) {
  const [lines, setLines] = useState<SaleLine[] | null>(null);
  const [error, setError] = useState("");
  const [count, setCount] = useState<"auto" | "ordered" | "shipped">("auto");
  const [who, setWho] = useState<"all" | "customer" | "internal">("all");
  useEffect(() => {
    get<SaleLine[]>("/api/reports/plug-sales").then((ls) => {
      setLines(ls);
      const dates = ls.flatMap((l) => [l.target_date, ...l.shipped.map((x) => x.on)]).sort();
      if (dates.length) onBounds([dates[0], dates.at(-1)!]);
    }, (e) => setError(e.message));
  }, []);

  const all = lines ?? [];
  const shippedItems: Item[] = useMemo(() => all.flatMap((l) => l.shipped.map((x) => ({ line: l, date: x.on, plugs: Number(x.plugs) }))), [lines]);
  const orderedItems: Item[] = useMemo(() => all.filter((l) => !l.cancelled).map((l) => ({ line: l, date: l.target_date, plugs: l.qty_plugs })), [lines]);
  const inRange = (x: Item) => x.date >= from && x.date <= to;
  const anyShipped = shippedItems.some(inRange);
  const mode = count === "auto" ? (anyShipped ? "shipped" : "ordered") : count;
  const items = (mode === "shipped" ? shippedItems : orderedItems).filter(inRange).filter((x) => who === "all" || x.line.customer_kind === who);
  const word = mode === "shipped" ? "shipped" : "ordered";

  // Totals
  const sum = (xs: Item[]) => xs.reduce((s, x) => s + x.plugs, 0);
  const toCustomers = sum(items.filter((x) => x.line.customer_kind === "customer"));
  const toMillgrove = sum(items.filter((x) => x.line.customer_kind === "internal"));
  const total = toCustomers + toMillgrove;
  const trays = items.reduce((s, x) => s + (/^\d+$/.test(x.line.size) ? x.plugs / Number(x.line.size) : 0), 0);
  const flexPlugs = sum(items.filter((x) => !/^\d+$/.test(x.line.size)));
  const orders = new Set(items.filter((x) => x.line.customer_kind === "customer").map((x) => x.line.shipment_id)).size;
  const customers = new Set(items.filter((x) => x.line.customer_kind === "customer").map((x) => x.line.customer)).size;
  const varieties = new Set(items.map((x) => x.line.plant)).size;
  const cancelled = all.filter((l) => l.cancelled && l.target_date >= from && l.target_date <= to && (who === "all" || l.customer_kind === who)).reduce((s, l) => s + l.qty_plugs, 0);

  // Over time: customers and Millgrove as two charts on the same scale.
  const tip = (n: number) => `${fmtInt(n)} plugs ${word}`;
  const custBars = timeBuckets(from, to, items.filter((x) => x.line.customer_kind === "customer").map((x) => ({ date: x.date, value: x.plugs })), tip);
  const millBars = timeBuckets(from, to, items.filter((x) => x.line.customer_kind === "internal").map((x) => ({ date: x.date, value: x.plugs })), tip);
  const scaleMax = Math.max(1, ...custBars.bars.map((b) => b.value), ...millBars.bars.map((b) => b.value));

  const group = (key: (x: Item) => string | null) => {
    const m = new Map<string, number>();
    for (const x of items) { const k = key(x) ?? "(not set)"; m.set(k, (m.get(k) ?? 0) + x.plugs); }
    return [...m.entries()].sort((a, b) => b[1] - a[1]);
  };
  const custItems = items.filter((x) => x.line.customer_kind === "customer");
  const custTotal = sum(custItems);
  const topCustomers = (() => { const m = new Map<string, number>(); for (const x of custItems) m.set(x.line.customer, (m.get(x.line.customer) ?? 0) + x.plugs); return [...m.entries()].sort((a, b) => b[1] - a[1]); })();
  const bySize = group((x) => x.line.size).sort((a, b) => sizeOrder(a[0]) - sizeOrder(b[0]));
  const byVariety = group((x) => x.line.plant).slice(0, 15);
  const byGenus = group((x) => x.line.genus).slice(0, 12);
  const byProp = group((x) => PROP[x.line.prop_method ?? ""] ?? "(not set)");
  const byCategory = group((x) => x.line.category);

  // Per-customer table: ordered, shipped, still to ship (always both, whatever the count above).
  const custTable = useMemo(() => {
    const m = new Map<string, { name: string; kind: string; orders: Set<number>; lines: number; ordered: number; shipped: number }>();
    for (const l of all) {
      if (l.cancelled || l.target_date < from || l.target_date > to) continue;
      if (who !== "all" && l.customer_kind !== who) continue;
      let r = m.get(l.customer);
      if (!r) m.set(l.customer, (r = { name: l.customer, kind: l.customer_kind, orders: new Set(), lines: 0, ordered: 0, shipped: 0 }));
      r.orders.add(l.shipment_id); r.lines++; r.ordered += l.qty_plugs;
      r.shipped += l.shipped.reduce((s, x) => s + Number(x.plugs), 0);
    }
    return [...m.values()].sort((a, b) => b.ordered - a.ordered);
  }, [lines, from, to, who]);

  if (error) return <div className="banner err">{error}</div>;
  if (!lines) return <p>Loading…</p>;
  return (
    <>
      <div className="bar" style={{ marginBottom: 10 }}>
        <div className="field"><span>Count<HelpTip id="plugSalesCount" /></span>
          <div className="range-pills" role="radiogroup" aria-label="Count">
            {(["ordered", "shipped"] as const).map((k) => (
              <button key={k} role="radio" aria-checked={mode === k} className={`btn small ${mode === k ? "primary" : ""}`} onClick={() => setCount(k)}>
                {k === "ordered" ? "Ordered (by ship date)" : "Shipped (by day shipped)"}
              </button>
            ))}
          </div>
        </div>
        <label>Who
          <select value={who} onChange={(e) => setWho(e.target.value as typeof who)}>
            <option value="all">Customers and Millgrove</option>
            <option value="customer">Customers only</option>
            <option value="internal">Millgrove only</option>
          </select>
        </label>
      </div>
      {count === "auto" && !anyShipped && <div className="banner info">Nothing has been shipped through the app in this time range yet, so this shows plugs <b>ordered</b>, by ship date. Liner Sales is still the real order system, so these are the orders brought in from it.</div>}

      <div className="tiles">
        <div className="tile"><div className="tile-num">{fmtInt(toCustomers)}</div><div className="tile-label">plugs {word} to customers</div><div className="muted">{customers} customer{customers === 1 ? "" : "s"} · {orders} order{orders === 1 ? "" : "s"}</div></div>
        <div className="tile"><div className="tile-num">{fmtInt(toMillgrove)}</div><div className="tile-label">plugs {word} to Millgrove</div><div className="muted">{pct(toMillgrove, total)} of all plugs</div></div>
        <div className="tile"><div className="tile-num">{fmtInt(trays)}</div><div className="tile-label">trays</div><div className="muted">{flexPlugs ? `plus ${fmtInt(flexPlugs)} FLEX plugs (no tray size)` : "all with a tray size"}</div></div>
        <div className="tile"><div className="tile-num">{fmtInt(varieties)}</div><div className="tile-label">varieties</div><div className="muted">{cancelled ? `${fmtInt(cancelled)} plugs cancelled` : "nothing cancelled"}</div></div>
      </div>

      {(who === "all" || who === "customer") && (
        <section className="card report-card">
          <h3>Plugs {word} to customers, per {custBars.by}</h3>
          {custBars.bars.some((b) => b.value) ? <TimeBars bars={custBars.bars} unit="Plugs" max={who === "all" ? scaleMax : undefined} /> : <p className="muted">None in this time range.</p>}
        </section>
      )}
      {(who === "all" || who === "internal") && (
        <section className="card report-card">
          <h3>Plugs {word} to Millgrove, per {millBars.by}</h3>
          {who === "all" && <p className="muted" style={{ marginTop: 0 }}>Same scale as the customers chart above, so the two can be compared.</p>}
          {millBars.bars.some((b) => b.value) ? <TimeBars bars={millBars.bars} unit="Plugs" max={who === "all" ? scaleMax : undefined} /> : <p className="muted">None in this time range.</p>}
        </section>
      )}

      <div className="report-grid">
        {who !== "internal" && (
          <section className="card report-card">
            <h3>Top customers <Unit of="plugs" /></h3>
            <ListBars rows={topCustomers.slice(0, 15).map(([c, n]) => ({ key: c, label: c, value: n, text: `${fmtInt(n)} · ${pct(n, custTotal)}` }))} />
            {topCustomers.length > 15 && <p className="muted">and {topCustomers.length - 15} more in the table below.</p>}
          </section>
        )}
        <section className="card report-card">
          <h3>Plugs by size</h3>
          <ListBars rows={bySize.map(([s, n]) => ({ key: s, label: /^\d+$/.test(s) ? `${s}s` : s, sub: /^\d+$/.test(s) ? `· ${fmtInt(n / Number(s))} trays` : "", value: n, text: `${fmtInt(n)} · ${pct(n, total)}` }))} />
        </section>
        <section className="card report-card">
          <h3>Top varieties <Unit of="plugs" /></h3>
          <ListBars rows={byVariety.map(([v, n]) => ({ key: v, label: v, value: n }))} />
        </section>
        <section className="card report-card">
          <h3>Top genera <Unit of="plugs" /></h3>
          <ListBars rows={byGenus.map(([g, n]) => ({ key: g, label: g, value: n, text: `${fmtInt(n)} · ${pct(n, total)}` }))} />
        </section>
        <section className="card report-card">
          <h3>Seed, cuttings or split <Unit of="plugs" /></h3>
          <ListBars rows={byProp.map(([p, n]) => ({ key: p, label: p, value: n, text: `${fmtInt(n)} · ${pct(n, total)}` }))} />
        </section>
        {byCategory.length > 1 && (
          <section className="card report-card">
            <h3>Perennials, grasses, groundcovers <Unit of="plugs" /></h3>
            <ListBars rows={byCategory.map(([c, n]) => ({ key: c, label: c, value: n, text: `${fmtInt(n)} · ${pct(n, total)}` }))} />
          </section>
        )}
      </div>

      <section className="card report-card">
        <h3>By customer: ordered and shipped</h3>
        <p className="muted" style={{ marginTop: 0 }}>Orders with a ship date in the time range, whatever “Count” is set to. Cancelled lines are left out.</p>
        <div className="scroll">
          <table className="t">
            <thead><tr><th>Customer</th><th className="num">Orders</th><th className="num">Lines</th><th className="num">Ordered <Unit of="plugs" /></th><th className="num">Shipped <Unit of="plugs" /></th><th className="num">Still to ship <Unit of="plugs" /></th><th className="num">Share of plugs</th></tr></thead>
            <tbody>
              {custTable.length === 0 && <tr><td colSpan={7} className="muted">No orders with a ship date in this time range.</td></tr>}
              {custTable.map((r) => {
                const all = custTable.reduce((s, x) => s + x.ordered, 0);
                return (
                  <tr key={r.name}>
                    <td><b>{r.name}</b>{r.kind === "internal" && <span className="muted"> (Millgrove)</span>}</td>
                    <td className="num">{r.orders.size}</td>
                    <td className="num">{r.lines}</td>
                    <td className="num">{fmtInt(r.ordered)}</td>
                    <td className="num">{r.shipped ? fmtInt(r.shipped) : "—"}</td>
                    <td className="num">{fmtInt(Math.max(0, r.ordered - r.shipped))}</td>
                    <td className="num">{pct(r.ordered, all)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      <Inventory />
    </>
  );
}

/** Trays and plugs on the floor at the end of a chosen day, by size. */
function Inventory() {
  const [date, setDate] = useState(today());
  const [data, setData] = useState<{ date: string; rows: InvRow[] } | null>(null);
  const [error, setError] = useState("");
  useEffect(() => { get<{ date: string; rows: InvRow[] }>(`/api/reports/inventory?date=${date}`).then(setData, (e) => setError(e.message)); }, [date]);
  const rows = data?.rows ?? [];
  const plugs = rows.reduce((s, r) => s + (r.plugs ?? 0), 0);
  const trays = rows.reduce((s, r) => s + r.trays, 0);
  const lots = rows.reduce((s, r) => s + r.lots, 0);
  return (
    <section className="card report-card">
      <div className="bar" style={{ marginBottom: 6 }}>
        <h3 style={{ flex: "1 1 300px", margin: 0 }}>Plugs on hand by size</h3>
        <label>On<DateBox value={date} onChange={(v) => setDate(v || today())} ariaLabel="Inventory on" width={150} /></label>
      </div>
      <p className="muted" style={{ marginTop: 0 }}>
        What was on the floor at the end of {fmtDate(date)}: lots started by then, in the size of their latest transplant by then, less trays shipped, dumped or potted up by then.
        Lots brought in from Master Records only have trays used up since the app started tracking, so earlier dates are rough.
      </p>
      {error && <div className="banner err">{error}</div>}
      <div className="tiles">
        <div className="tile"><div className="tile-num">{fmtInt(plugs)}</div><div className="tile-label">plugs on hand</div></div>
        <div className="tile"><div className="tile-num">{fmtInt(trays)}</div><div className="tile-label">trays</div></div>
        <div className="tile"><div className="tile-num">{fmtInt(lots)}</div><div className="tile-label">lots</div></div>
      </div>
      <div className="report-grid">
        <div>
          <ListBars rows={rows.filter((r) => r.plugs).map((r) => ({ key: r.size, label: `${r.size}s`, value: r.plugs ?? 0, text: fmtInt(r.plugs ?? 0) }))} empty="No lots on the floor on that day." />
        </div>
        <div className="scroll">
          <table className="t">
            <thead><tr><th>Size</th><th className="num">Lots</th><th className="num"><Unit of="trays" /></th><th className="num"><Unit of="plugs" /></th></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.size}><td><b>{/^\d+$/.test(r.size) ? `${r.size}s` : r.size}</b></td><td className="num">{r.lots}</td><td className="num">{fmtInt(r.trays)}</td><td className="num">{r.plugs === null ? "—" : fmtInt(r.plugs)}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
}
