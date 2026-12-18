// Allocate: for one plant, every order (rows, earliest first) against every lot (columns).
// People type trays of the lot going to each order. Behind the scenes lots are measured
// in plants (trays x cells x per cell x expected take) and orders in plugs, with plants
// per plug from Plant List Reference, so one lot can feed orders of different sizes.
import { HelpTip, Term } from "./help/Help.tsx";
import { useEffect, useMemo, useState } from "react";
import { api, fmtNum, num, type Lists, type Lot, type OrderLine } from "./api.ts";
import { lotTrays, shortDate } from "../../shared/plugProgram.ts";
import { usePref } from "./prefs.ts";
import { useAutoRefresh } from "./refresh.ts";
import { OthersHere } from "./presence.tsx";
import { lotSize, needsMoveUp } from "./Transplants.tsx";
import { allocPlants, cellsOf, fmtInt, lotPerCell, lotPlants, perPlug, plantsPerTray, plantsPerUnit, plugsFromPlants, r1, sparePlants, stillNeeds, traysOf, unshipped } from "./plants.ts";
import { Modal, Unit } from "./parts.tsx";

const ACTIVE = ["growing", "saleable"];

type PlantSummary = { name: string; lines: OrderLine[]; lots: Lot[]; shortPlugs: number; checks: number; sparePlants: number; spareTrays: number; over: number };

const lineMapOf = (lines: OrderLine[]) => new Map(lines.map((l) => [l.id, l]));

/** Kept for other screens: spare of a lot, in plants. */
export function spareOf(lot: Lot, lines: Map<number, OrderLine>): number | null {
  return sparePlants(lot, lines);
}

export function Allocate({ lists, startPlant = "" }: { lists: Lists; startPlant?: string }) {
  const [lines, setLines] = useState<OrderLine[] | null>(null);
  const [lots, setLots] = useState<Lot[]>([]);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [savedShow, setSavedShow] = usePref("allocate", "show", "attention");
  // Opened for one plant (from a lot's "Open in Allocate"): show all plants so it is in the list.
  const [show, setShowNow] = useState(startPlant ? "all" : savedShow);
  const setShow = (v: string) => { setShowNow(v); setSavedShow(v); };
  const [plant, setPlant] = useState(startPlant);
  const [showMg, setShowMg] = usePref("allocate", "millgrove", true);

  const load = () => Promise.all([api.orderLines(), api.lots()]).then(([l, t]) => { setLines(l); setLots(t); }).catch((e) => setError(e.message));
  useEffect(() => { load(); }, []);
  useAutoRefresh(load);

  const lineMap = useMemo(() => lineMapOf(lines ?? []), [lines]);

  const plants = useMemo(() => {
    const m = new Map<string, PlantSummary>();
    const get = (name: string) => m.get(name) ?? (m.set(name, { name, lines: [], lots: [], shortPlugs: 0, checks: 0, sparePlants: 0, spareTrays: 0, over: 0 }), m.get(name)!);
    for (const l of lines ?? []) if (l.plant && !l.cancelled && (showMg || l.customer_kind !== "internal")) get(l.plant).lines.push(l);
    for (const t of lots) {
      if (!t.plant) continue;
      if (!ACTIVE.includes(t.status) && !t.allocations.some((a) => a.order_line_id && lineMap.has(a.order_line_id))) continue;
      get(t.plant).lots.push(t);
    }
    for (const p of m.values()) {
      p.shortPlugs = p.lines.reduce((s, l) => s + stillNeeds(l), 0);
      p.checks = p.lots.filter((t) => t.needs_check).length;
      p.over = p.lots.filter((t) => (sparePlants(t, lineMap) ?? 0) < -0.5).length;
      p.sparePlants = r1(p.lots.filter((t) => ACTIVE.includes(t.status)).reduce((s, t) => s + Math.max(0, sparePlants(t, lineMap) ?? 0), 0));
      p.spareTrays = r1(p.lots.filter((t) => ACTIVE.includes(t.status)).reduce((s, t) => s + Math.max(0, traysOf(t, sparePlants(t, lineMap)) ?? 0), 0));
    }
    return [...m.values()].sort((a, b) => a.name.localeCompare(b.name));
  }, [lines, lots, lineMap, showMg]);

  // Worth a look: over-allotted or flagged lots, or spare plants while an order is still short.
  const attention = (p: PlantSummary) => p.over > 0 || p.checks > 0 || (p.sparePlants >= 1 && p.shortPlugs > 0);
  const listed = plants.filter((p) =>
    (show === "all" || (show === "attention" ? attention(p) : show === "short" ? p.shortPlugs > 0 : p.checks > 0)) &&
    (!search.trim() || p.name.toLowerCase().includes(search.trim().toLowerCase())));
  const current = plants.find((p) => p.name === plant);

  return (
    <>
      <h1>Allocate</h1>
      <p className="sub">
        Pick a plant. Its orders are listed earliest first, and each <Term id="lot" /> on the floor is a column with its trays at the top.
        Type how many <Term id="tray">trays</Term> of a lot go to each order; the lot's "left" count updates as you type.<HelpTip id="allocateHow" />
      </p>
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
              <option value="short">Orders short of plugs</option>
              <option value="check">Lots flagged to check</option>
              <option value="all">All plants</option>
            </select>
            <label style={{ flexDirection: "row", alignItems: "center", gap: 6, display: "flex", marginBottom: 8 }}><input type="checkbox" style={{ width: "auto" }} checked={showMg} onChange={(e) => setShowMg(e.target.checked)} /> Show Millgrove</label>
            <div className="muted" style={{ marginBottom: 6 }}>{listed.length} plants</div>
            <div className="plist">
              {listed.map((p) => (
                <button key={p.name} className={`pitem ${p.name === plant ? "on" : ""}`} onClick={() => setPlant(p.name)}>
                  <span>{p.name}</span>
                  <span className="badges">
                    {p.over > 0 && <span className="chip bad">over-allotted</span>}
                    {p.checks > 0 && <span className="chip warn">{p.checks} to check</span>}
                    {p.shortPlugs > 0 && <span className="chip short">short {fmtInt(p.shortPlugs)} plugs</span>}
                    {p.spareTrays >= 0.1 && <span className="chip grow">{fmtNum(p.spareTrays)} {p.spareTrays === 1 ? "tray" : "trays"} spare</span>}
                  </span>
                </button>
              ))}
            </div>
          </aside>
          <section>
            {!current && <div className="empty">Pick a plant on the left.</div>}
            {current && <PlantTable key={current.name} p={current} lists={lists} lineMap={lineMap} onChanged={load} />}
          </section>
        </div>
      )}
    </>
  );
}

type Row =
  | { kind: "line"; key: string; line: OrderLine }
  | { kind: "keep"; key: string; customerId: number; name: string };

const q2 = (n: number) => Math.round(n * 100) / 100;

function PlantTable({ p, lists, lineMap, onChanged }: { p: PlantSummary; lists: Lists; lineMap: Map<number, OrderLine>; onChanged: () => void }) {
  const [error, setError] = useState("");
  const [extraRows, setExtraRows] = useState<number[]>([]);
  const [hideDone, setHideDone] = usePref("allocate", "hideDone", false);
  // What's typed but not saved yet, so "left" counts update while typing.
  const [draft, setDraft] = useState<Record<string, string>>({});
  // Millgrove in 72s: ask how many plugs go in each gallon (1, 2 or 3) before saving. Answers for unsaved boxes are kept here.
  const [asking, setAsking] = useState<{ t: Lot; r: Extract<Row, { kind: "line" }>; raw: string } | null>(null);
  const [doubled, setDoubled] = useState<Record<string, number>>({});
  const custName = (id: number) => lists.customers.find((c) => c.id === id)?.name ?? "?";

  const lots = [...p.lots].sort((a, b) => Number(b.needs_check) - Number(a.needs_check) || (a.started_on ?? "").localeCompare(b.started_on ?? ""));
  const lineRowsAll: Extract<Row, { kind: "line" }>[] = [...p.lines]
    .sort((a, b) => a.target_date.localeCompare(b.target_date) || a.customer.localeCompare(b.customer))
    .map((l) => ({ kind: "line", key: `l${l.id}`, line: l }));
  const keepIds = [...new Set([...p.lots.flatMap((t) => t.allocations.filter((a) => !a.order_line_id && a.customer_id).map((a) => a.customer_id!)), ...extraRows])];
  const keepRows: Row[] = keepIds.map((id) => ({ kind: "keep", key: `c${id}`, customerId: id, name: custName(id) }));

  const allocsFor = (t: Lot, r: Row) => t.allocations.filter((a) => (r.kind === "line" ? a.order_line_id === r.line.id : !a.order_line_id && a.customer_id === r.customerId));

  /** Trays of this lot given to this row (saved). */
  function savedTrays(t: Lot, r: Row): number | "all" | null {
    const as = allocsFor(t, r);
    if (!as.length) return null;
    if (r.kind === "keep" && as.some((a) => a.plants === null)) return "all";
    const plants = as.reduce((s, a) => s + (allocPlants(t, a, lineMap) ?? 0), 0);
    const tr = traysOf(t, plants);
    return tr === null ? null : q2(plants / (plantsPerTray(t) || 1));
  }
  const cellKey = (t: Lot, r: Row) => `${t.id}|${r.key}`;
  const shownValue = (t: Lot, r: Row) => {
    const k = cellKey(t, r);
    if (k in draft) return draft[k];
    const v = savedTrays(t, r);
    return v === null ? "" : v === "all" ? "all" : fmtNum(v);
  };
  /** Trays of a lot still free, counting what's typed but not saved. */
  function traysLeft(t: Lot): number | null {
    const per = plantsPerTray(t);
    const total = lotPlants(t);
    if (!per || total === null) return null;
    let used = 0;
    const rowsHere = new Set([...lineRowsAll, ...keepRows].map((r) => r.key));
    for (const a of t.allocations) {
      const r: Row | undefined = a.order_line_id ? lineRowsAll.find((x) => x.line.id === a.order_line_id) : keepRows.find((x) => x.kind === "keep" && x.customerId === a.customer_id);
      if (r && cellKey(t, r) in draft) continue;
      const pl = allocPlants(t, a, lineMap);
      if (pl === null) return 0;
      used += pl / per;
    }
    for (const [k, v] of Object.entries(draft)) {
      const [lot, rk] = k.split("|");
      if (Number(lot) === t.id && rowsHere.has(rk)) used += Number(v.replace(/,/g, "")) || 0;
    }
    return q2(total / per - used);
  }

  /** Trays an order still needs (in trays of the order's own size) and has allotted. */
  const lineTrays = (l: OrderLine) => {
    const cells = cellsOf(l.size);
    const need = unshipped(l);
    const got = Number(l.plugs_covered);
    return { cells, needPlugs: need, gotPlugs: got, need: cells ? q2(need / cells) : null, got: cells ? q2(got / cells) : null };
  };

  const isMg72 = (t: Lot, r: Row) => r.kind === "line" && r.line.customer_kind === "internal" && cellsOf(lotSize(t)) === 72;
  /** Plugs of the lot per plug the order counts: 2 or 3 when doubled or tripled up, else 1 (what's saved, or the answer just given). */
  const perUnitOf = (t: Lot, r: Row) => {
    const k = cellKey(t, r);
    if (k in doubled) return doubled[k];
    const a = allocsFor(t, r)[0];
    return a ? Number(a.per_unit) || 1 : 1;
  };

  async function save(t: Lot, r: Row, raw: string, answered?: number) {
    const k = cellKey(t, r);
    // First time a Millgrove line gets trays of 72s from this lot: ask whether to double up.
    const typedNow = Number(raw.trim().replace(/,/g, "")) || 0;
    if (answered === undefined && r.kind === "line" && isMg72(t, r) && typedNow > 0 && !(k in doubled) && !allocsFor(t, r).length) {
      setAsking({ t, r, raw });
      return;
    }
    const perUnit = answered ?? perUnitOf(t, r);
    const old = (() => { const v = savedTrays(t, r); return v === null ? "" : v === "all" ? "all" : fmtNum(v); })();
    const clean = raw.trim().replace(/,/g, "");
    const drop = () => setDraft((d) => { const n = { ...d }; delete n[k]; return n; });
    if (clean === old.replace(/,/g, "") && perUnit === (Number(allocsFor(t, r)[0]?.per_unit) || 1)) return drop();
    const typed = clean === "" ? 0 : Number(clean);
    if (!(typed >= 0)) { drop(); return setError("Type a number of trays (like 2 or 1.5), or leave it empty for none."); }
    const per = plantsPerTray(t);
    if (!per) { drop(); return setError(`${t.lot_code}'s tray size isn't a cell count, so it can't be split by trays.`); }
    // Orders are stored in plugs, set-asides in plants.
    const amount = r.kind === "line" ? Math.round((typed * per) / plantsPerUnit(r.line, t, perUnit)) : Math.round(typed * per);
    try {
      setError("");
      const where = r.kind === "line" ? { order_line_id: r.line.id, per_unit: perUnit } : { customer_id: r.customerId };
      await api.setAllocation({ lot_id: t.id, ...where, amount, expected_version: t.row_version });
      await onChanged();
    } catch (e) { setError((e as Error).message); }
    drop();
  }

  // "Fill earliest orders": the lot's free trays go to the earliest orders still short.
  function fillPlan(t: Lot, spare: number) {
    let plants = spare;
    const plan: { line: OrderLine; add: number; current: number }[] = [];
    for (const r of lineRowsAll) {
      if (plants < 1) break;
      const short = unshipped(r.line) - Number(r.line.plugs_covered);
      if (short <= 0) continue;
      const add = Math.min(short, plugsFromPlants(plants, r.line, t.method));
      if (add <= 0) continue;
      const current = allocsFor(t, r).reduce((s, a) => s + (num(a.plugs) ?? 0), 0);
      plan.push({ line: r.line, add, current });
      plants -= add * perPlug(r.line, t.method);
    }
    return plan;
  }
  async function fillEarliest(t: Lot, spare: number) {
    try {
      setError("");
      let version = t.row_version;
      for (const x of fillPlan(t, spare)) {
        version = (await api.setAllocation({ lot_id: t.id, order_line_id: x.line.id, amount: x.current + x.add, reason: "Fill earliest orders", expected_version: version })).row_version;
      }
      onChanged();
    } catch (e) { setError((e as Error).message); }
  }

  /** Plugs given to an order, counting typed-but-unsaved cells. */
  const givenPlugs = (r: Row) => {
    if (r.kind !== "line") return 0;
    let got = lineTrays(r.line).gotPlugs;
    for (const t of lots) {
      const k = cellKey(t, r);
      if (!(k in draft)) continue;
      const savedPl = allocsFor(t, r).reduce((s, a) => s + (num(a.plugs) ?? 0), 0);
      const typedPl = ((Number(draft[k].replace(/,/g, "")) || 0) * (plantsPerTray(t) || 0)) / plantsPerUnit(r.line, t, perUnitOf(t, r));
      got += typedPl - savedPl;
    }
    return got;
  };

  const covered = (l: OrderLine) => unshipped(l) <= 0 || Number(l.plugs_covered) >= unshipped(l);
  const lineRows = lineRowsAll.filter((r) => !hideDone || !covered(r.line) || lots.some((t) => allocsFor(t, r).length));
  const rows: Row[] = [...lineRows, ...keepRows];
  const addable = lists.customers.filter((c) => !keepIds.includes(c.id));

  // Arrow keys and Enter move between cells, like a spreadsheet.
  function onKey(e: React.KeyboardEvent<HTMLInputElement>, ri: number, ci: number) {
    const go = (r: number, c: number) => {
      const el = (e.currentTarget.closest("table") ?? document).querySelector<HTMLInputElement>(`input[data-cell="${r}:${c}"]`);
      if (el) { e.preventDefault(); el.focus(); el.select(); }
    };
    if (e.key === "Enter" || e.key === "ArrowDown") go(ri + 1, ci);
    else if (e.key === "ArrowUp") go(ri - 1, ci);
    else if (e.key === "ArrowRight" && (e.currentTarget.selectionStart ?? 0) >= e.currentTarget.value.length) go(ri, ci + 1);
    else if (e.key === "ArrowLeft" && (e.currentTarget.selectionStart ?? 0) === 0) go(ri, ci - 1);
    else if (e.key === "Escape") { const k = e.currentTarget.dataset.key!; setDraft((d) => { const n = { ...d }; delete n[k]; return n; }); e.currentTarget.blur(); }
  }

  return (
    <>
      <h2 style={{ margin: "0 0 4px" }}>{p.name}</h2>
      <OthersHere item={`allocate:${p.name}`} />
      <p className="muted" style={{ marginTop: 0 }}>
        Every box is in <Unit of="trays" />: type how many trays of each lot go to each order (quarters are fine: 1.5, 0.25). Orders show their <Unit of="plugs" /> under the customer.
        Seed lots allow for <Term id="take">expected germination</Term> (seed {lists.settings.take_seed_pct ?? 90}% unless set for this plant), so one tray may cover a little less than a full tray of plugs.
      </p>
      {error && <div className="banner err">{error}</div>}
      {lots.map((t) => ({ t, left: traysLeft(t) })).filter((x) => x.left !== null && x.left < -0.05).map(({ t, left }) => (
        <div key={t.id} className="banner err">
          ⚠ {t.lot_code} has {fmtNum(-(left ?? 0))} more {(-(left ?? 0)) === 1 ? "tray" : "trays"} given out than it has. Lower one of its numbers, or if the lot really has more, fix its trays on the Lots screen.
        </div>
      ))}
      {!p.lots.length && <div className="banner info">No lots of this plant are on the floor yet. Add it to a list on To do, or with + New lot.</div>}
      <div className="bar" style={{ margin: "0 0 8px" }}>
        <label style={{ flexDirection: "row", alignItems: "center", gap: 6, display: "flex" }}>
          <input type="checkbox" style={{ width: "auto" }} checked={hideDone} onChange={(e) => setHideDone(e.target.checked)} /> Hide orders already covered (unless they use one of these lots)
        </label>
      </div>
      {(() => {
        // Extras at a glance: how many are handed out, to how many orders, and what's still free on the floor.
        let extra = 0, extraOrders = 0, short = 0, shortOrders = 0;
        for (const r of lineRowsAll) {
          const need = lineTrays(r.line).needPlugs;
          if (need <= 0) continue;
          const d = givenPlugs(r) - need;
          if (d >= 0.5) { extra += d; extraOrders++; } else if (d <= -0.5) { short -= d; shortOrders++; }
        }
        const free = lots.reduce((s, t) => s + Math.max(0, ACTIVE.includes(t.status) ? traysLeft(t) ?? 0 : 0), 0);
        return (
          <div className="bar alloc-sum">
            <span className="chip extra">Extras given out: {fmtInt(extra)} plugs to {extraOrders} {extraOrders === 1 ? "order" : "orders"}</span>
            {short > 0 && <span className="chip short">Short: {fmtInt(short)} plugs on {shortOrders} {shortOrders === 1 ? "order" : "orders"}</span>}
            <span className={`chip ${free >= 0.25 ? "grow" : "none"}`}>Not given out yet: {fmtNum(q2(free))} {q2(free) === 1 ? "tray" : "trays"} on the floor</span>
          </div>
        );
      })()}
      <div className="pp-wrap">
        <table className="pp at2">
          <thead>
            <tr>
              <th className="stick">Order</th>
              <th title="Trays of the order's size still needed (plugs if it isn't a tray size)">Still needs</th>
              <th title="Trays given to the order / trays it still needs. Green: it has extras. Orange: short.">Given / needs</th>
              {lots.map((t) => {
                const left = traysLeft(t);
                const total = lotTrays(t);
                const plan = left !== null && left >= 0.25 && ACTIVE.includes(t.status) ? fillPlan(t, left * (plantsPerTray(t) || 0)) : [];
                return (
                  <th key={t.id} className="lothead">
                    <div className="lt-trays">{fmtNum(total)} <Unit of="trays" n={total} /> <span>of {lotSize(t)}</span></div>
                    <div className="lt-code">{t.lot_code}{num(t.current_per_cell ?? t.per_cell) && Number(t.current_per_cell ?? t.per_cell) !== 1 ? ` · ${fmtNum(t.current_per_cell ?? t.per_cell)}/cell` : ""}</div>
                    <div className="lt-sub">{t.status}, {t.method}{t.started_on ? `, ${shortDate(t.started_on)}` : ""}</div>
                    {Number(t.take_pct) < 100 && <div className="lt-sub" title="Expected germination or rooting">≈ {fmtNum(q2(total * Number(t.take_pct) / 100))} trays good ({fmtNum(t.take_pct)}%)</div>}
                    {t.needs_check && <div className="checknote" title={t.check_reason ?? ""}>⚑ check</div>}
                    <div className={`lt-left ${left === null ? "" : left < -0.05 ? "over" : left >= 0.25 ? "free" : "zero"}`}>
                      {left === null ? "size?" : left < -0.05 ? `${fmtNum(-left)} ${-left === 1 ? "tray" : "trays"} over` : `${fmtNum(Math.max(0, left))} ${Math.max(0, left) === 1 ? "tray" : "trays"} left`}
                    </div>
                    {plan.length > 0 && (
                      <button className="btn small" style={{ marginTop: 4 }} title={plan.map((x) => `${x.line.customer} ${shortDate(x.line.target_date)}: +${fmtInt(x.add)} plugs`).join("\n")} onClick={() => fillEarliest(t, left! * (plantsPerTray(t) || 0))}>Fill earliest</button>
                    )}
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {rows.map((r, ri) => {
              const lt = r.kind === "line" ? lineTrays(r.line) : null;
              const gotPlugs = givenPlugs(r);
              const diffPlugs = r.kind === "line" ? gotPlugs - lt!.needPlugs : 0;
              const diffTrays = lt?.cells ? q2(diffPlugs / lt.cells) : null;
              return (
                <tr key={r.key} className={r.kind === "keep" ? "keep" : r.line.customer_kind === "internal" ? "mg" : ""}>
                  <td className="stick">
                    {r.kind === "line" ? (
                      <>
                        <b>{shortDate(r.line.target_date)}</b> · {r.line.customer}
                        <div className="muted">{r.line.size}{cellsOf(r.line.size) ? "s" : ""} · {fmtInt(r.line.qty_plugs)} plugs{Number(r.line.shipped_plugs) > 0 ? ` · ${fmtInt(Number(r.line.shipped_plugs))} shipped` : ""}</div>
                        {lots.some((t) => allocsFor(t, r).some((a) => Number(a.per_unit) > 1)) && <span className="chip grow" title="Some of its trays are 72s planted 2 or 3 plugs per gallon, so it needs more plugs">doubled up</span>}
                      </>
                    ) : (
                      <><b>{r.name}</b><div className="muted">set aside, no specific order</div></>
                    )}
                  </td>
                  <td className="num needs">{lt ? (lt.need !== null ? <><b>{fmtNum(lt.need)}</b> <Unit of="trays" n={lt.need} /> <span className="muted">of {r.kind === "line" ? r.line.size : ""}</span></> : <span title="Not a tray size">{fmtInt(lt.needPlugs)} <Unit of="plugs" /></span>) : ""}</td>
                  <td className="num">
                    {r.kind !== "line" ? "" : lt!.needPlugs <= 0 ? <span className="chip ok">shipped</span> : (() => {
                      // "5/4 trays": given to the order / still needed. Green when it has extras, orange when short.
                      const cls = Math.abs(diffPlugs) < 0.5 ? "ok" : diffPlugs < 0 ? "short" : "extra";
                      const got = lt!.cells ? q2(gotPlugs / lt!.cells) : null;
                      const label = got !== null && lt!.need !== null ? `${fmtNum(Math.max(0, got))}/${fmtNum(lt!.need)} ${lt!.need === 1 && got === 1 ? "tray" : "trays"}` : `${fmtInt(Math.max(0, gotPlugs))}/${fmtInt(lt!.needPlugs)} plugs`;
                      const tip = cls === "extra" ? `${diffTrays !== null ? `${fmtNum(diffTrays)} trays` : `${fmtInt(diffPlugs)} plugs`} extra (${fmtInt(diffPlugs)} plugs)`
                        : cls === "short" ? `Short ${diffTrays !== null ? `${fmtNum(-diffTrays)} trays` : `${fmtInt(-diffPlugs)} plugs`} (${fmtInt(-diffPlugs)} plugs)` : "Exactly covered";
                      return <span className={`chip ${cls}`} title={tip}>{label}{cls === "extra" && diffTrays !== null ? <span className="chip-sub"> +{fmtNum(diffTrays)}</span> : ""}</span>;
                    })()}
                  </td>
                  {lots.map((t, ci) => {
                    const k = cellKey(t, r);
                    const v = shownValue(t, r);
                    const swap = r.kind === "line" && v && needsMoveUp(lotSize(t), r.line.size);
                    return (
                      <td key={t.id} className={`cellin ${v ? "has" : ""}`}>
                        <input value={v} inputMode="decimal" placeholder="trays" data-cell={`${ri}:${ci}`} data-key={k}
                          aria-label={`Trays of ${t.lot_code} for ${r.kind === "line" ? `${r.line.customer} ${r.line.target_date}` : r.name}`}
                          disabled={v === "all" || !plantsPerTray(t)}
                          onChange={(e) => setDraft((d) => ({ ...d, [k]: e.target.value }))}
                          onFocus={(e) => e.target.select()}
                          onBlur={(e) => save(t, r, e.target.value)}
                          onKeyDown={(e) => onKey(e, ri, ci)} />
                        {r.kind === "line" && v && v !== "all" && isMg72(t, r) && (
                          <button type="button" className="dbl" title="Plugs of 72 that go in each gallon. Click to change." onClick={() => setAsking({ t, r: r as Extract<Row, { kind: "line" }>, raw: v })}>
                            {perUnitOf(t, r) > 1 ? `×${perUnitOf(t, r)} per gallon` : "1 per gallon"}
                          </button>
                        )}
                        {swap && <div className="swap" title={`${t.lot_code} is in ${lotSize(t)}s; it needs transplanting to ${r.line.size}s for this order. It's on To do > Transplanting.`}>{lotSize(t)} → {r.line.size}</div>}
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {asking && <PerGallonAsk t={asking.t} line={asking.r.line} raw={asking.raw} current={cellKey(asking.t, asking.r) in doubled || allocsFor(asking.t, asking.r).length ? perUnitOf(asking.t, asking.r) : null}
        onCancel={() => { const a = asking; setAsking(null); if (!allocsFor(a.t, a.r).length) setDraft((d) => { const n = { ...d }; delete n[cellKey(a.t, a.r)]; return n; }); }}
        onPick={(n) => { const a = asking; setAsking(null); setDoubled((d) => ({ ...d, [cellKey(a.t, a.r)]: n })); save(a.t, a.r, a.raw, n); }} />}
      <div className="bar" style={{ marginTop: 12 }}>
        <label><span>Set trays aside for a customer, Stock or Orders (no specific order)<HelpTip id="allocateAside" /></span>
          <select value="" onChange={(e) => e.target.value && setExtraRows([...extraRows, Number(e.target.value)])}>
            <option value="">Add a row…</option>
            {addable.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </label>
      </div>
    </>
  );
}

/** "Double up?" for Millgrove 72s: shows the lot (trays, per cell) and Millgrove's #/, and offers 1, 2 or 3 plugs per gallon. */
function PerGallonAsk({ t, line, raw, current, onCancel, onPick }: {
  t: Lot; line: OrderLine; raw: string; current: number | null; onCancel: () => void; onPick: (n: number) => void;
}) {
  const need = perPlug(line, t.method);
  const perCell = lotPerCell(t);
  const typed = Number(raw.replace(/,/g, "")) || 0;
  const perTray = plantsPerTray(t) || 0;
  const best = [1, 2, 3].find((n) => perCell * n >= need) ?? 3;
  const pick = current && perCell * current >= need ? current : best;
  return (
    <Modal title="How many plugs per gallon?" help="allocate" onClose={onCancel}>
      <p style={{ marginTop: 0 }}>
        <b>{t.lot_code}</b>: {fmtNum(lotTrays(t))} <Unit of="trays" n={lotTrays(t)} /> of {lotSize(t)}, <b>{fmtNum(perCell)} per cell</b>
        {Number(t.take_pct ?? 100) < 100 && <span className="muted"> (expecting {Number(t.take_pct)}% to take)</span>}.
      </p>
      <p>
        {line.customer} {shortDate(line.target_date)} wants {fmtInt(line.qty_plugs)} <Unit of="plugs" n={line.qty_plugs} /> (gallons) at <b>{fmtNum(need)} per gallon</b> (#/).
        You're giving it {fmtNum(typed)} <Unit of="trays" n={typed} />.
      </p>
      <table className="t" style={{ marginBottom: 10 }}>
        <thead><tr><th>Plugs per gallon</th><th>Plants per gallon</th><th>These trays fill</th><th></th></tr></thead>
        <tbody>
          {[1, 2, 3].map((n) => {
            const plants = perCell * n;
            const gallons = Math.floor((typed * perTray) / Math.max(need, plants));
            return (
              <tr key={n}>
                <td>{n === 1 ? "1 (no doubling)" : n === 2 ? "2 (double up)" : "3 (triple up)"}</td>
                <td>{fmtNum(plants)} {plants >= need ? <span className="chip ok">reaches {fmtNum(need)}</span> : <span className="chip warn">short of {fmtNum(need)}</span>}</td>
                <td>{plants >= need ? <>{fmtInt(gallons)} <Unit of="plugs" n={gallons} /> (gallons)</> : <span className="muted">not enough per gallon</span>}</td>
                <td><button type="button" className={`btn ${n === pick ? "primary" : ""}`} autoFocus={n === pick} disabled={plants < need}
                  title={plants < need ? `Needs ${fmtNum(need)} per gallon. If the lot really has more per cell, fix it on the lot.` : undefined} onClick={() => onPick(n)}>Use {n}</button></td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <p className="muted" style={{ fontSize: 13 }}>
        The order only counts as covered once each gallon has its plugs. With 2 per gallon it needs twice the plugs of 72 allotted, with 3 it needs three times.
      </p>
      <div className="row-end"><button type="button" className="btn" onClick={onCancel}>Cancel</button></div>
    </Modal>
  );
}
