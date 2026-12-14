// Allocate: for one plant, every lot (rows) against every order (columns).
// Each cell is the trays from that lot going to that order, and can be changed.
import { useEffect, useMemo, useState } from "react";
import { api, fmtNum, num, type Lists, type Lot, type OrderLine } from "./api.ts";
import { lotTrays, shortDate } from "../../shared/plugProgram.ts";
import { usePref } from "./prefs.ts";

const ACTIVE = ["growing", "saleable"];
const cellsOf = (size: string | null | undefined) => (size && /^\d+$/.test(size) ? Number(size) : null);
const r2 = (n: number) => Math.round(n * 100) / 100;

type PlantSummary = { name: string; lines: OrderLine[]; lots: Lot[]; short: number; checks: number; spare: number; over: number };

/** Trays of a lot not yet given to anything, in the lot's own tray size. null = whole lot kept for a customer. */
export function spareTrays(lot: Lot, lineSize: Map<number, string>): number | null {
  const lotCells = cellsOf(lot.upsize_size ?? lot.initial_size);
  let used = 0;
  for (const a of lot.allocations) {
    if (a.trays === null) return null;
    const t = Number(a.trays);
    const oc = a.order_line_id ? cellsOf(lineSize.get(a.order_line_id)) : null;
    used += oc && lotCells ? (t * oc) / lotCells : t;
  }
  return r2(lotTrays(lot) - used);
}

export function Allocate({ lists }: { lists: Lists }) {
  const [lines, setLines] = useState<OrderLine[] | null>(null);
  const [lots, setLots] = useState<Lot[]>([]);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [show, setShow] = usePref("allocate", "show", "attention");
  const [plant, setPlant] = useState("");

  const load = () => Promise.all([api.orderLines(), api.lots()]).then(([l, t]) => { setLines(l); setLots(t); }).catch((e) => setError(e.message));
  useEffect(() => { load(); }, []);

  const lineSize = useMemo(() => new Map((lines ?? []).map((l) => [l.id, l.size])), [lines]);

  const plants = useMemo(() => {
    const m = new Map<string, PlantSummary>();
    const get = (name: string) => m.get(name) ?? (m.set(name, { name, lines: [], lots: [], short: 0, checks: 0, spare: 0, over: 0 }), m.get(name)!);
    for (const l of lines ?? []) if (l.plant && !l.cancelled && l.customer_kind !== "internal") get(l.plant).lines.push(l);
    const lineIds = new Set((lines ?? []).map((l) => l.id));
    for (const t of lots) {
      if (!t.plant) continue;
      if (!ACTIVE.includes(t.status) && !t.allocations.some((a) => a.order_line_id && lineIds.has(a.order_line_id))) continue;
      get(t.plant).lots.push(t);
    }
    for (const p of m.values()) {
      for (const l of p.lines) {
        const need = num(l.trays_needed);
        if (need !== null) p.short += Math.max(0, need - Number(l.trays_covered));
      }
      p.short = r2(p.short);
      p.checks = p.lots.filter((t) => t.needs_check).length;
      p.over = p.lots.filter((t) => (spareTrays(t, lineSize) ?? 0) < -0.005).length;
      p.spare = r2(p.lots.filter((t) => ACTIVE.includes(t.status)).reduce((s, t) => s + Math.max(0, spareTrays(t, lineSize) ?? 0), 0));
    }
    return [...m.values()].sort((a, b) => a.name.localeCompare(b.name));
  }, [lines, lots, lineSize]);

  // Worth a look: lots to check, or spare trays on the floor while an order is still short.
  const attention = (p: PlantSummary) => p.over > 0 || p.checks > 0 || (p.spare > 0 && p.short > 0);
  const listed = plants.filter((p) =>
    (show === "all" || (show === "attention" ? attention(p) : show === "short" ? p.short > 0 : p.checks > 0)) &&
    (!search.trim() || p.name.toLowerCase().includes(search.trim().toLowerCase())));
  const current = plants.find((p) => p.name === plant);

  return (
    <>
      <h1>Allocate</h1>
      <p className="sub">Pick a plant to see every lot against every order for it, earliest orders on the left. Click any cell and type the trays from that lot for that order (clear it to remove), or use "Fill earliest orders" on a lot.</p>
      {error && <div className="banner err">{error}</div>}
      {!lines && !error && <p>Loading…</p>}
      {lines && (
        <div className="alloc">
          <aside>
            <div className="bar" style={{ marginBottom: 8 }}>
              <label style={{ flex: 1 }}>Search<input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Plant" /></label>
            </div>
            <select value={show} onChange={(e) => setShow(e.target.value)} style={{ width: "100%", marginBottom: 8 }}>
              <option value="attention">Needs attention</option>
              <option value="short">Orders short of trays</option>
              <option value="check">Lots flagged to check</option>
              <option value="all">All plants</option>
            </select>
            <div className="muted" style={{ marginBottom: 6 }}>{listed.length} plants</div>
            <div className="plist">
              {listed.map((p) => (
                <button key={p.name} className={`pitem ${p.name === plant ? "on" : ""}`} onClick={() => setPlant(p.name)}>
                  <span>{p.name}</span>
                  <span className="badges">
                    {p.over > 0 && <span className="chip bad">over-allotted</span>}
                    {p.checks > 0 && <span className="chip warn">{p.checks} to check</span>}
                    {p.short > 0 && <span className="chip short">short {fmtNum(p.short)}</span>}
                    {p.spare > 0 && <span className="chip grow">{fmtNum(p.spare)} spare</span>}
                  </span>
                </button>
              ))}
            </div>
          </aside>
          <section>
            {!current && <div className="empty">Pick a plant on the left.</div>}
            {current && <PlantTable key={current.name} p={current} lists={lists} lineSize={lineSize} onChanged={load} />}
          </section>
        </div>
      )}
    </>
  );
}

type Col =
  | { kind: "line"; key: string; line: OrderLine; title: string; sub: string; cells: number | null }
  | { kind: "keep"; key: string; customerId: number; title: string; sub: string };

function PlantTable({ p, lists, lineSize, onChanged }: { p: PlantSummary; lists: Lists; lineSize: Map<number, string>; onChanged: () => void }) {
  const [error, setError] = useState("");
  const [extraCols, setExtraCols] = useState<number[]>([]);
  const custName = (id: number) => lists.customers.find((c) => c.id === id)?.name ?? "?";

  const lineCols: Col[] = [...p.lines]
    .sort((a, b) => a.target_date.localeCompare(b.target_date) || a.customer.localeCompare(b.customer))
    .map((l) => ({ kind: "line", key: `l${l.id}`, line: l, title: l.customer, sub: `${shortDate(l.target_date)} · ${l.size}s`, cells: cellsOf(l.size) }));
  const keepIds = [...new Set([...p.lots.flatMap((t) => t.allocations.filter((a) => !a.order_line_id && a.customer_id).map((a) => a.customer_id!)), ...extraCols])];
  const keepCols: Col[] = keepIds.map((id) => ({ kind: "keep", key: `c${id}`, customerId: id, title: custName(id), sub: "set aside, no order" }));
  const cols = [...lineCols, ...keepCols];

  const lots = [...p.lots].sort((a, b) => Number(b.needs_check) - Number(a.needs_check) || (a.started_on ?? "").localeCompare(b.started_on ?? ""));

  function cellValue(t: Lot, c: Col): string {
    const as = t.allocations.filter((a) => (c.kind === "line" ? a.order_line_id === c.line.id : !a.order_line_id && a.customer_id === c.customerId));
    if (!as.length) return "";
    if (as.some((a) => a.trays === null)) return "all";
    return fmtNum(as.reduce((s, a) => s + Number(a.trays), 0));
  }

  async function setCell(t: Lot, c: Col, raw: string, old: string) {
    const v = raw.trim() === "" ? 0 : Number(raw.replace(",", "."));
    if (raw.trim() === old || (raw.trim() === "" && old === "")) return;
    if (!(v >= 0)) return setError("Type a number of trays, or leave it empty for none.");
    try {
      setError("");
      await api.setAllocation(c.kind === "line" ? { lot_id: t.id, order_line_id: c.line.id, trays: v } : { lot_id: t.id, customer_id: c.customerId, trays: v });
      onChanged();
    } catch (e) { setError((e as Error).message); }
  }

  // "Fill earliest orders": the lot's spare trays go to the earliest short orders it
  // can fill (same tray size, or a bigger-cell size it will be upsized to).
  function fillPlan(t: Lot, spare: number) {
    const lotCells = cellsOf(t.upsize_size ?? t.initial_size);
    if (!lotCells) return [];
    let plugs = spare * lotCells;
    const plan: { col: Extract<Col, { kind: "line" }>; add: number; current: number }[] = [];
    for (const c of lineCols) {
      if (c.kind !== "line" || !c.cells || c.cells > lotCells || plugs <= 0.5) continue;
      const need = num(c.line.trays_needed);
      if (need === null) continue;
      const short = r2(need - allotted(c));
      if (short <= 0) continue;
      const add = r2(Math.min(short, plugs / c.cells));
      if (add <= 0) continue;
      const current = t.allocations.filter((a) => a.order_line_id === c.line.id).reduce((s, a) => s + (num(a.trays) ?? 0), 0);
      plan.push({ col: c, add, current });
      plugs -= add * c.cells;
    }
    return plan;
  }

  async function fillEarliest(t: Lot, spare: number) {
    try {
      setError("");
      for (const x of fillPlan(t, spare)) {
        await api.setAllocation({ lot_id: t.id, order_line_id: x.col.line.id, trays: r2(x.current + x.add), reason: "Fill earliest orders" });
      }
      onChanged();
    } catch (e) { setError((e as Error).message); }
  }

  // Totals per order column, in that order's tray size.
  const allotted = (c: Col) => p.lots.reduce((s, t) => s + t.allocations.filter((a) => (c.kind === "line" ? a.order_line_id === c.line.id : !a.order_line_id && a.customer_id === c.customerId)).reduce((x, a) => x + (num(a.trays) ?? 0), 0), 0);
  const addable = lists.customers.filter((c) => !keepIds.includes(c.id));

  return (
    <>
      <h2 style={{ margin: "0 0 4px" }}>{p.name}</h2>
      <p className="muted" style={{ marginTop: 0 }}>
        Numbers under an order are trays in that order's size (a lot of 128s going to a 72 order is counted in 72s, after upsizing).
        "Spare" is what's left of each lot, in the lot's own size. Every change goes into the history.
      </p>
      {error && <div className="banner err">{error}</div>}
      {lots.map((t) => ({ t, s: spareTrays(t, lineSize) })).filter((x) => (x.s ?? 0) < -0.005).map(({ t, s }) => (
        <div key={t.id} className="banner err">
          ⚠ {t.lot_code} has {fmtNum(-(s ?? 0))} more trays allotted than it has ({fmtNum(lotTrays(t))} × {t.upsize_size ?? t.initial_size}).
          Lower one of its numbers, or if the lot really has more trays, fix its count on the Lots screen.
        </div>
      ))}
      {!p.lots.length && <div className="banner info">No lots of this plant are on the floor yet. Add one with + New lot.</div>}
      <div className="pp-wrap">
        <table className="pp at">
          <thead>
            <tr>
              <th className="stick">Lot</th>
              <th>Lot trays</th>
              {cols.map((c) => <th key={c.key} className={c.kind === "keep" ? "keep" : ""}>{c.title}<br /><span className="muted">{c.sub}</span></th>)}
              <th>Spare</th>
            </tr>
          </thead>
          <tbody>
            {lots.map((t) => {
              const spare = spareTrays(t, lineSize);
              return (
                <tr key={t.id}>
                  <td className="stick">
                    <b>{t.lot_code}</b> <span className="muted">{t.status}{t.started_on ? `, started ${shortDate(t.started_on)}` : ""}</span>
                    {t.intended_customer && <div className="muted">Master Records note: {t.intended_customer}</div>}
                    {t.needs_check && <div className="checknote">⚠ {t.check_reason ?? "Check this lot"}</div>}
                  </td>
                  <td style={{ textAlign: "right" }}>{fmtNum(lotTrays(t))} × {t.upsize_size ?? t.initial_size}</td>
                  {cols.map((c) => {
                    const v = cellValue(t, c);
                    return (
                      <td key={c.key} className={`cellin ${c.kind === "keep" ? "keep" : ""}`}>
                        <input defaultValue={v} key={v} inputMode="decimal" aria-label={`Trays of ${t.lot_code} for ${c.title} ${c.sub}`}
                          onBlur={(e) => setCell(t, c, e.target.value, v)}
                          onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }} />
                      </td>
                    );
                  })}
                  <td className={`tot ${spare !== null && spare > 0.005 ? "spare" : ""} ${spare !== null && spare < -0.005 ? "over" : ""}`}>
                    {spare === null ? <span className="muted">kept whole</span> : spare < -0.005 ? `${fmtNum(-spare)} too many` : fmtNum(Math.max(0, spare)) || "0"}
                    {spare !== null && spare > 0.005 && ACTIVE.includes(t.status) && fillPlan(t, spare).length > 0 && (
                      <div><button className="btn small" style={{ marginTop: 4 }} title={fillPlan(t, spare).map((x) => `${x.col.title} ${x.col.sub}: +${fmtNum(x.add)}`).join("\n")} onClick={() => fillEarliest(t, spare)}>Fill earliest orders</button></div>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
          <tfoot>
            <tr>
              <td className="stick">Trays needed</td><td />
              {cols.map((c) => <td key={c.key} style={{ textAlign: "right" }}>{c.kind === "line" ? fmtNum(c.line.trays_needed) || `${c.line.qty_plugs} plugs` : ""}</td>)}
              <td />
            </tr>
            <tr>
              <td className="stick">Trays allotted</td><td />
              {cols.map((c) => <td key={c.key} style={{ textAlign: "right" }}>{fmtNum(allotted(c)) || "0"}</td>)}
              <td />
            </tr>
            <tr>
              <td className="stick">Short or extra</td><td />
              {cols.map((c) => {
                if (c.kind !== "line" || num(c.line.trays_needed) === null) return <td key={c.key} />;
                const diff = r2(allotted(c) - Number(c.line.trays_needed));
                return (
                  <td key={c.key} style={{ textAlign: "right" }}>
                    {diff < 0 ? <span className="chip short">short {fmtNum(-diff)}</span> : diff > 0 ? <span className="chip grow">+{fmtNum(diff)} extra</span> : <span className="chip ok">exact</span>}
                  </td>
                );
              })}
              <td />
            </tr>
          </tfoot>
        </table>
      </div>
      <div className="bar" style={{ marginTop: 12 }}>
        <label>Set trays aside for a customer, Stock or Orders (no specific order)
          <select value="" onChange={(e) => e.target.value && setExtraCols([...extraCols, Number(e.target.value)])}>
            <option value="">Add a column…</option>
            {addable.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </label>
      </div>
    </>
  );
}
