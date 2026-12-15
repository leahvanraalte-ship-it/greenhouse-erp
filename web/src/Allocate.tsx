// Allocate: for one plant, every lot (rows) against every order (columns).
// Each cell is the plugs from that lot going to that order, and can be changed.
// Lots are measured in plants (trays x cells x per cell x expected take), orders in
// plugs; plants per plug come from Plant List Reference, so one lot can feed orders
// of different sizes and #/ values.
import { useEffect, useMemo, useState } from "react";
import { api, fmtNum, num, type Lists, type Lot, type OrderLine } from "./api.ts";
import { lotTrays, shortDate } from "../../shared/plugProgram.ts";
import { usePref } from "./prefs.ts";
import { useAutoRefresh } from "./refresh.ts";
import { OthersHere } from "./presence.tsx";
import { lotSize, needsMoveUp } from "./Transplants.tsx";
import { allocPlants, cellsOf, fmtInt, lotPlants, perPlug, plantsPerTray, plugsFromPlants, r1, sparePlants, stillNeeds, traysOf, unshipped } from "./plants.ts";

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

  const load = () => Promise.all([api.orderLines(), api.lots()]).then(([l, t]) => { setLines(l); setLots(t); }).catch((e) => setError(e.message));
  useEffect(() => { load(); }, []);
  useAutoRefresh(load);

  const lineMap = useMemo(() => lineMapOf(lines ?? []), [lines]);

  const plants = useMemo(() => {
    const m = new Map<string, PlantSummary>();
    const get = (name: string) => m.get(name) ?? (m.set(name, { name, lines: [], lots: [], shortPlugs: 0, checks: 0, sparePlants: 0, spareTrays: 0, over: 0 }), m.get(name)!);
    for (const l of lines ?? []) if (l.plant && !l.cancelled && l.customer_kind !== "internal") get(l.plant).lines.push(l);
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
  }, [lines, lots, lineMap]);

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
        Pick a plant to see every lot against every order for it, earliest orders on the left. Click any cell and type the plugs from that lot
        for that order (clear it to remove), or use "Fill earliest orders" on a lot.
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

type Col =
  | { kind: "line"; key: string; line: OrderLine; title: string; sub: string }
  | { kind: "keep"; key: string; customerId: number; title: string; sub: string };

function PlantTable({ p, lists, lineMap, onChanged }: { p: PlantSummary; lists: Lists; lineMap: Map<number, OrderLine>; onChanged: () => void }) {
  const [error, setError] = useState("");
  const [extraCols, setExtraCols] = useState<number[]>([]);
  const custName = (id: number) => lists.customers.find((c) => c.id === id)?.name ?? "?";

  const lineCols: Extract<Col, { kind: "line" }>[] = [...p.lines]
    .sort((a, b) => a.target_date.localeCompare(b.target_date) || a.customer.localeCompare(b.customer))
    .map((l) => ({ kind: "line", key: `l${l.id}`, line: l, title: l.customer, sub: `${shortDate(l.target_date)} · ${l.size}${cellsOf(l.size) ? "s" : ""}` }));
  const keepIds = [...new Set([...p.lots.flatMap((t) => t.allocations.filter((a) => !a.order_line_id && a.customer_id).map((a) => a.customer_id!)), ...extraCols])];
  const keepCols: Col[] = keepIds.map((id) => ({ kind: "keep", key: `c${id}`, customerId: id, title: custName(id), sub: "set aside, in trays" }));
  const cols: Col[] = [...lineCols, ...keepCols];

  const lots = [...p.lots].sort((a, b) => Number(b.needs_check) - Number(a.needs_check) || (a.started_on ?? "").localeCompare(b.started_on ?? ""));

  const allocsFor = (t: Lot, c: Col) => t.allocations.filter((a) => (c.kind === "line" ? a.order_line_id === c.line.id : !a.order_line_id && a.customer_id === c.customerId));

  /** What a cell shows: plugs for an order, trays of the lot for a set-aside column. */
  function cellValue(t: Lot, c: Col): string {
    const as = allocsFor(t, c);
    if (!as.length) return "";
    if (c.kind === "keep") return as.some((a) => a.plants === null) ? "all" : fmtNum(traysOf(t, as.reduce((s, a) => s + Number(a.plants), 0)) ?? 0);
    const plugs = as.reduce((s, a) => s + (num(a.plugs) ?? (num(a.trays) ?? 0) * (cellsOf(c.line.size) ?? 0)), 0);
    return fmtInt(plugs);
  }

  async function setCell(t: Lot, c: Col, raw: string, old: string) {
    const clean = raw.trim().replace(/,/g, "");
    if (clean === old.replace(/,/g, "")) return;
    const typed = clean === "" ? 0 : Number(clean);
    if (!(typed >= 0)) return setError("Type a number, or leave it empty for none.");
    // Set-aside columns are typed in trays of this lot and stored as plants.
    const per = c.kind === "keep" ? plantsPerTray(t) : 1;
    if (!per) return setError(`${t.lot_code}'s tray size isn't a cell count, so it can't be split by trays.`);
    const v = c.kind === "keep" ? Math.round(typed * per) : typed;
    try {
      setError("");
      const where = c.kind === "line" ? { order_line_id: c.line.id } : { customer_id: c.customerId };
      await api.setAllocation({ lot_id: t.id, ...where, amount: v, expected_version: t.row_version });
      onChanged();
    } catch (e) { setError((e as Error).message); }
  }

  const allottedPlugs = (c: Extract<Col, { kind: "line" }>) => Number(c.line.plugs_covered);
  const keptTrays = (c: Extract<Col, { kind: "keep" }>) => r1(p.lots.reduce((s, t) => s + (traysOf(t, allocsFor(t, c).reduce((x, a) => x + (num(a.plants) ?? 0), 0)) ?? 0), 0));

  // "Fill earliest orders": the lot's spare plants become plugs for the earliest short orders.
  function fillPlan(t: Lot, spare: number) {
    let plants = spare;
    const plan: { col: Extract<Col, { kind: "line" }>; add: number; current: number }[] = [];
    for (const c of lineCols) {
      if (plants < 1) break;
      const short = unshipped(c.line) - allottedPlugs(c);
      if (short <= 0) continue;
      const add = Math.min(short, plugsFromPlants(plants, c.line, t.method));
      if (add <= 0) continue;
      const current = allocsFor(t, c).reduce((s, a) => s + (num(a.plugs) ?? 0), 0);
      plan.push({ col: c, add, current });
      plants -= add * perPlug(c.line, t.method);
    }
    return plan;
  }

  async function fillEarliest(t: Lot, spare: number) {
    try {
      setError("");
      // Each save hands back the lot's new version, so the next one goes through, but
      // a change by someone else before the first one stops the whole fill.
      let version = t.row_version;
      for (const x of fillPlan(t, spare)) {
        version = (await api.setAllocation({ lot_id: t.id, order_line_id: x.col.line.id, amount: x.current + x.add, reason: "Fill earliest orders", expected_version: version })).row_version;
      }
      onChanged();
    } catch (e) { setError((e as Error).message); }
  }

  const addable = lists.customers.filter((c) => !keepIds.includes(c.id));

  return (
    <>
      <h2 style={{ margin: "0 0 4px" }}>{p.name}</h2>
      <OthersHere item={`allocate:${p.name}`} />
      <p className="muted" style={{ marginTop: 0 }}>
        Numbers under an order are its plugs. Numbers under a set-aside column are trays of that lot. Spare trays are what's left of each lot after its allotments,
        allowing for the #/ of each order and expected germination (seed {lists.settings.take_seed_pct ?? 90}%, cuttings {lists.settings.take_cutting_pct ?? 100}% unless
        set for this plant; 100% once transplanted). Every change goes into the history.
      </p>
      {error && <div className="banner err">{error}</div>}
      {lots.map((t) => ({ t, s: sparePlants(t, lineMap) })).filter((x) => (x.s ?? 0) < -0.5).map(({ t, s }) => (
        <div key={t.id} className="banner err">
          ⚠ {t.lot_code} has about {fmtNum(traysOf(t, -(s ?? 0)))} trays more allotted than it's expected to have ({fmtNum(traysOf(t, lotPlants(t)))} trays).
          Lower one of its numbers, or if the lot really has more, fix its trays or per-cell count on the Lots screen.
        </div>
      ))}
      {!p.lots.length && <div className="banner info">No lots of this plant are on the floor yet. Add it to a list on To do, or with + New lot.</div>}
      <div className="pp-wrap">
        <table className="pp at">
          <thead>
            <tr>
              <th className="stick">Lot</th>
              <th>Trays</th>
              {cols.map((c) => (
                <th key={c.key} className={c.kind === "keep" ? "keep" : ""}>
                  {c.title}<br /><span className="muted">{c.sub}</span>
                  {c.kind === "line" && <><br /><span className="muted">{fmtNum(perPlug(c.line, "seed"))}/plug seed · {fmtNum(perPlug(c.line, "cuttings"))}/plug cut.</span></>}
                </th>
              ))}
              <th>Spare trays</th>
            </tr>
          </thead>
          <tbody>
            {lots.map((t) => {
              const spare = sparePlants(t, lineMap);
              const total = lotPlants(t);
              const plan = spare !== null && spare >= 1 && ACTIVE.includes(t.status) ? fillPlan(t, spare) : [];
              return (
                <tr key={t.id}>
                  <td className="stick">
                    <b>{t.lot_code}</b> <span className="muted">{t.status}, {t.method ?? "?"}{t.started_on ? `, started ${shortDate(t.started_on)}` : ""}</span>
                    {t.intended_customer && <div className="muted">Master Records note: {t.intended_customer}</div>}
                    {t.needs_check && <div className="checknote">⚠ {t.check_reason ?? "Check this lot"}</div>}
                  </td>
                  <td style={{ textAlign: "right" }}>
                    {fmtNum(lotTrays(t))} × {t.current_size ?? t.upsize_size ?? t.initial_size}{num(t.current_per_cell ?? t.per_cell) && Number(t.current_per_cell ?? t.per_cell) !== 1 ? `, ${fmtNum(t.current_per_cell ?? t.per_cell)} per` : ""}
                    {total === null ? <div className="muted">size?</div> : Number(t.take_pct) < 100 ? <div className="muted">≈ {fmtNum(traysOf(t, total))} good ({fmtNum(t.take_pct)}%)</div> : null}
                  </td>
                  {cols.map((c) => {
                    const v = cellValue(t, c);
                    const used = c.kind === "line" && v ? allocsFor(t, c).reduce((s, a) => s + (allocPlants(t, a, lineMap) ?? 0), 0) : null;
                    return (
                      <td key={c.key} className={`cellin ${c.kind === "keep" ? "keep" : ""}`} title={used ? `Uses about ${fmtNum(traysOf(t, used))} trays of ${t.lot_code}` : undefined}>
                        <input defaultValue={v} key={v} inputMode="numeric" aria-label={`${c.kind === "line" ? "Plugs" : "Trays"} of ${t.lot_code} for ${c.title} ${c.sub}`}
                          onBlur={(e) => setCell(t, c, e.target.value, v)}
                          onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }} />
                        {v && c.kind === "line" && needsMoveUp(lotSize(t), c.line.size) && (
                          <div className="swap" title={`${t.lot_code} is in ${lotSize(t)}s; it needs transplanting to ${c.line.size}s for this order. It's on To do > Transplanting.`}>{lotSize(t)} → {c.line.size}</div>
                        )}
                      </td>
                    );
                  })}
                  <td className={`tot ${spare !== null && spare >= 1 ? "spare" : ""} ${spare !== null && spare < -0.5 ? "over" : ""}`}>
                    {spare === null ? <span className="muted">{total === null ? "" : "kept whole"}</span> : spare < -0.5 ? `${fmtNum(traysOf(t, -spare))} too many` : fmtNum(traysOf(t, Math.max(0, spare)))}
                    {plan.length > 0 && (
                      <div><button className="btn small" style={{ marginTop: 4 }} title={plan.map((x) => `${x.col.title} ${x.col.sub}: +${fmtInt(x.add)} plugs`).join("\n")} onClick={() => fillEarliest(t, spare!)}>Fill earliest orders</button></div>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
          <tfoot>
            <tr>
              <td className="stick">Plugs needed</td><td />
              {cols.map((c) => <td key={c.key} style={{ textAlign: "right" }}>{c.kind === "line" ? fmtInt(c.line.qty_plugs) : ""}{c.kind === "line" && Number(c.line.shipped_plugs) > 0 ? <div className="muted">{fmtInt(Number(c.line.shipped_plugs))} shipped</div> : null}{c.kind === "line" && c.line.trays_needed ? <div className="muted">{fmtNum(c.line.trays_needed)} trays</div> : null}</td>)}
              <td />
            </tr>
            <tr>
              <td className="stick">Allotted</td><td />
              {cols.map((c) => <td key={c.key} style={{ textAlign: "right" }}>{c.kind === "line" ? fmtInt(allottedPlugs(c)) : `${fmtNum(keptTrays(c))} trays`}</td>)}
              <td />
            </tr>
            <tr>
              <td className="stick">Short or extra</td><td />
              {cols.map((c) => {
                if (c.kind !== "line") return <td key={c.key} />;
                const diff = allottedPlugs(c) - unshipped(c.line);
                return (
                  <td key={c.key} style={{ textAlign: "right" }}>
                    {diff < 0 ? <span className="chip short">short {fmtInt(-diff)}</span> : diff > 0 ? <span className="chip grow">+{fmtInt(diff)} extra</span> : <span className="chip ok">exact</span>}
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
