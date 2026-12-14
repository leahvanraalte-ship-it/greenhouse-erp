// To-do lists: seeding, cuttings, splitting and transplanting.
// People build the lists themselves; the app flags orders that haven't been started
// and ship within a chosen number of weeks. Marking a job done creates the lot.
import { useEffect, useMemo, useState } from "react";
import { api, fmtDate, fmtNum, num, supplierLabel, today, type Lists, type Lot, type OrderLine, type Task, type TaskKind } from "./api.ts";
import { History, LotTag, Modal } from "./parts.tsx";
import { usePref } from "./prefs.ts";
import { lotTrays } from "../../shared/plugProgram.ts";
import { spareTrays } from "./Allocate.tsx";

const KINDS: { kind: TaskKind; label: string; verb: string }[] = [
  { kind: "seeding", label: "Seeding", verb: "Seeded" },
  { kind: "cuttings", label: "Cuttings", verb: "Stuck" },
  { kind: "splitting", label: "Splitting", verb: "Split" },
  { kind: "transplanting", label: "Transplanting", verb: "Transplanted" },
];
const SIZES = ["18", "24", "32", "38", "50", "72", "102", "128", "288"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** Which lists an order line's propagation code can go on. b = both (seed or cuttings). */
const kindsForProp = (p: string | null): TaskKind[] =>
  p === "s" ? ["seeding"] : p === "c" ? ["cuttings"] : p === "sp" ? ["splitting"] : p === "b" ? ["seeding", "cuttings"] : ["seeding", "cuttings", "splitting"];
const PROP_NAMES: Record<string, string> = { s: "seed", c: "cuttings", sp: "split", b: "both (seed or cuttings)" };

const addDays = (d: string, days: number) => { const x = new Date(`${d}T12:00:00`); x.setDate(x.getDate() + days); return x.toLocaleDateString("en-CA"); };
/** Monday of the week a date falls in. */
const weekOf = (d: string) => { const x = new Date(`${d}T12:00:00`); x.setDate(x.getDate() - ((x.getDay() + 6) % 7)); return x.toLocaleDateString("en-CA"); };

export function ToDo({ lists }: { lists: Lists }) {
  const [kind, setKind] = usePref<TaskKind>("todo", "kind", "seeding");
  const [weeks, setWeeks] = usePref("todo", "weeks", 16);
  const [statusFilter, setStatusFilter] = usePref("todo", "status", "planned");
  const [allMethods, setAllMethods] = usePref("todo", "allMethods", false);
  const [tasks, setTasks] = useState<Task[] | null>(null);
  const [lines, setLines] = useState<OrderLine[]>([]);
  const [lots, setLots] = useState<Lot[]>([]);
  const [error, setError] = useState("");
  const [editing, setEditing] = useState<Partial<Task> | null>(null);
  const [finishing, setFinishing] = useState<Task | null>(null);
  const [hist, setHist] = useState<Task | null>(null);
  const [tag, setTag] = useState<Lot | null>(null);
  const [printing, setPrinting] = useState(false);

  const load = () => Promise.all([api.tasks(), api.orderLines(), api.lots()])
    .then(([t, l, lo]) => { setTasks(t); setLines(l); setLots(lo); }).catch((e) => setError(e.message));
  useEffect(() => { load(); }, []);

  useEffect(() => {
    if (!printing) return;
    const done = () => setPrinting(false);
    window.addEventListener("afterprint", done);
    setTimeout(() => window.print(), 50);
    return () => window.removeEventListener("afterprint", done);
  }, [printing]);

  const counts = useMemo(() => {
    const c: Record<string, number> = {};
    for (const t of tasks ?? []) if (t.status === "planned") c[t.kind] = (c[t.kind] ?? 0) + 1;
    return c;
  }, [tasks]);

  // Orders not started: ship within the window, trays still needed after lots and planned jobs.
  const notStarted = useMemo(() => {
    if (kind === "transplanting") return [];
    const cutoff = addDays(today(), Number(weeks) * 7);
    const planned = new Map<number, number>();
    for (const t of tasks ?? []) if (t.status === "planned" && t.order_line_id) planned.set(t.order_line_id, (planned.get(t.order_line_id) ?? 0) + (num(t.trays) ?? 0));
    return lines
      .filter((l) => !l.cancelled && l.customer_kind !== "internal" && l.shipment_status !== "shipped" && l.target_date <= cutoff)
      .filter((l) => allMethods || kindsForProp(l.prop_method).includes(kind))
      .map((l) => {
        const need = num(l.trays_needed) ?? 0;
        const onList = planned.get(l.id) ?? 0;
        return { line: l, need, covered: Number(l.trays_covered), onList, short: Math.round((need - Number(l.trays_covered) - onList) * 100) / 100 };
      })
      .filter((x) => x.short > 0)
      .sort((a, b) => a.line.target_date.localeCompare(b.line.target_date) || (a.line.plant ?? "").localeCompare(b.line.plant ?? ""));
  }, [lines, tasks, kind, weeks, allMethods]);

  // Spare trays already on the floor per plant: allocate those before starting more.
  const sparePerPlant = useMemo(() => {
    const lineSize = new Map(lines.map((l) => [l.id, l.size]));
    const m = new Map<number, number>();
    for (const t of lots) {
      if (!t.plant_id || !["growing", "saleable"].includes(t.status)) continue;
      const s = spareTrays(t, lineSize);
      if (s && s > 0.005) m.set(t.plant_id, (m.get(t.plant_id) ?? 0) + s);
    }
    return m;
  }, [lines, lots]);

  const shown = (tasks ?? []).filter((t) => t.kind === kind && (statusFilter === "all" || t.status === statusFilter));
  const K = KINDS.find((k) => k.kind === kind)!;

  async function cancel(t: Task) {
    try { await api.updateTask(t.id, { status: "cancelled" }); load(); } catch (e) { setError((e as Error).message); }
  }

  function addFromOrder(x: { line: OrderLine; short: number }) {
    const l = x.line;
    setEditing({
      kind: kindsForProp(l.prop_method).includes(kind) ? kind : kindsForProp(l.prop_method)[0], plant_id: l.plant_id ?? undefined, plant: l.plant ?? "",
      size: /^\d+$/.test(l.size) ? l.size : "72", trays: String(x.short), order_line_id: l.id,
      planned_for: weekOf(today()), for_label: `${l.customer} ${fmtDate(l.target_date)}`,
    });
  }

  return (
    <>
      <h1>To do</h1>
      <p className="sub">Build each list yourself. Below, the app shows orders that ship within your window and still need trays: not allotted from a lot and not on a list. If spare trays of that plant are already on the floor, allocate those first.</p>
      {error && <div className="banner err">{error}</div>}
      <div className="bar">
        {KINDS.map((k) => (
          <button key={k.kind} className={`btn ${kind === k.kind ? "primary" : ""}`} onClick={() => setKind(k.kind)}>
            {k.label}{counts[k.kind] ? ` (${counts[k.kind]})` : ""}
          </button>
        ))}
      </div>

      {kind !== "transplanting" && (
        <section className="card">
          <div className="bar" style={{ marginBottom: 8 }}>
            <h2 style={{ margin: 0, fontSize: 17, flex: "1 1 260px" }}>Not started yet <span className="muted">({notStarted.length} order lines)</span></h2>
            <label>Ships within (weeks)<input type="number" min={1} max={60} value={weeks} onChange={(e) => setWeeks(Number(e.target.value) || 16)} style={{ width: 90 }} /></label>
            <label className="check"><input type="checkbox" checked={allMethods} onChange={(e) => setAllMethods(e.target.checked)} /> All methods, not only {K.label.toLowerCase()}</label>
          </div>
          {notStarted.length === 0 ? <p className="muted">Nothing waiting. Every order shipping in the next {weeks} weeks has lots or is on a list.</p> : (
            <div className="scroll" style={{ maxHeight: 340, overflowY: "auto" }}>
              <table className="t">
                <thead><tr><th>Ships</th><th>Customer</th><th>Plant</th><th className="num">Size</th><th>Prop</th><th className="num">Trays needed</th><th className="num">Allotted</th><th className="num">On a list</th><th className="num">Still to start</th><th title="Lots of this plant with trays not allotted to any order">Spare on the floor</th><th></th></tr></thead>
                <tbody>
                  {notStarted.map((x) => (
                    <tr key={x.line.id}>
                      <td style={{ whiteSpace: "nowrap" }}>{fmtDate(x.line.target_date)}</td>
                      <td>{x.line.customer}</td>
                      <td>{x.line.plant}</td>
                      <td className="num">{x.line.size}</td>
                      <td title={PROP_NAMES[x.line.prop_method ?? ""] ?? ""}>{x.line.prop_method === "b" ? "b (both)" : x.line.prop_method}</td>
                      <td className="num">{fmtNum(x.need)}</td>
                      <td className="num">{fmtNum(x.covered) || "0"}</td>
                      <td className="num">{fmtNum(x.onList) || "0"}</td>
                      <td className="num"><span className="chip short">{fmtNum(x.short)}</span></td>
                      <td>{x.line.plant_id && sparePerPlant.get(x.line.plant_id) ? <span className="chip grow" title="Allocate these first on the Allocate screen">{fmtNum(sparePerPlant.get(x.line.plant_id))} trays: allocate first</span> : ""}</td>
                      <td style={{ whiteSpace: "nowrap" }}><button className="btn small" onClick={() => addFromOrder(x)}>Add to list</button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      <section className={`card ${printing ? "print-area" : ""}`} style={{ marginTop: 16 }}>
        <div className="bar" style={{ marginBottom: 8 }}>
          <h2 style={{ margin: 0, fontSize: 17, flex: "1 1 200px" }}>{K.label} list</h2>
          <label>Show
            <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
              <option value="planned">Planned (to do)</option><option value="done">Done</option><option value="cancelled">Cancelled</option><option value="all">All</option>
            </select>
          </label>
          <button className="btn" onClick={() => setPrinting(true)}>Print list</button>
          <button className="btn primary" onClick={() => setEditing({ kind, planned_for: weekOf(today()), size: kind === "transplanting" ? "72" : "128", trays: "1" })}>+ Add to list</button>
        </div>
        {!tasks && !error && <p>Loading…</p>}
        {tasks && shown.length === 0 && <p className="muted">Nothing here yet.</p>}
        {shown.length > 0 && (
          <div className="scroll">
            <table className="t">
              <thead><tr>
                <th>Week of</th><th>Plant</th>{kind === "transplanting" && <th>Lot</th>}<th className="num">Size</th><th className="num">Trays</th>
                <th>For</th>{kind === "cuttings" && <th>Supplier</th>}<th>Notes</th><th>Status</th><th className="noprint"></th>
              </tr></thead>
              <tbody>
                {shown.map((t) => (
                  <tr key={t.id} className={t.status === "cancelled" ? "cancelled" : ""}>
                    <td style={{ whiteSpace: "nowrap" }}>{t.planned_for ? fmtDate(t.planned_for) : <span className="muted">not set</span>}</td>
                    <td>{t.plant}</td>
                    {kind === "transplanting" && <td>{t.source_lot} <span className="muted">({t.source_size}s)</span></td>}
                    <td className="num">{kind === "transplanting" ? `→ ${t.size ?? ""}` : t.size}</td>
                    <td className="num">{fmtNum(t.trays)}</td>
                    <td>{t.for_label ?? <span className="muted">Extras</span>}</td>
                    {kind === "cuttings" && <td style={{ whiteSpace: "nowrap" }}>{supplierLabel(t.supplier, t.supplier_month)}</td>}
                    <td>{t.notes}</td>
                    <td>
                      {t.status === "planned" && <span className="chip warn">planned</span>}
                      {t.status === "done" && <span className="chip ok">{K.verb.toLowerCase()} {t.done_at ? fmtDate(t.done_at.slice(0, 10)) : ""}{t.lot_code ? ` · ${t.lot_code}` : ""}</span>}
                      {t.status === "cancelled" && <span className="chip none">cancelled</span>}
                    </td>
                    <td className="noprint">
                      <div className="actions">
                        {t.status === "planned" && <button className="btn small primary" onClick={() => setFinishing(t)}>Done</button>}
                        {t.status === "planned" && <button className="btn small" onClick={() => setEditing(t)}>Edit</button>}
                        {t.status === "planned" && <button className="btn small" onClick={() => cancel(t)}>Cancel</button>}
                        {t.status === "cancelled" && <button className="btn small" onClick={() => api.updateTask(t.id, { status: "planned" }).then(load)}>Put back</button>}
                        <button className="btn small" onClick={() => setHist(t)}>History</button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {editing && <EditTask task={editing} lists={lists} lines={lines} lots={lots} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); load(); }} />}
      {finishing && <FinishTask task={finishing} lists={lists} onClose={() => setFinishing(null)} onDone={(lot) => { setFinishing(null); load(); if (finishing.kind !== "transplanting") setTag(lot); }} />}
      {hist && <History entity="task" id={hist.id} title={`${hist.plant} (${hist.kind})`} onClose={() => setHist(null)} />}
      {tag && <LotTag lot={tag} onClose={() => setTag(null)} />}
    </>
  );
}

function EditTask({ task, lists, lines, lots, onClose, onSaved }: { task: Partial<Task>; lists: Lists; lines: OrderLine[]; lots: Lot[]; onClose: () => void; onSaved: () => void }) {
  const [kind, setKind] = useState<TaskKind>(task.kind ?? "seeding");
  const [plantName, setPlantName] = useState(task.plant ?? "");
  const [size, setSize] = useState(task.size ?? "128");
  const [trays, setTrays] = useState(task.trays ? String(Number(task.trays)) : "1");
  const [perCell, setPerCell] = useState(task.per_cell ? String(Number(task.per_cell)) : "");
  const [week, setWeek] = useState(task.planned_for ?? "");
  const [supplier, setSupplier] = useState(task.supplier_id ? String(task.supplier_id) : "");
  const [arrival, setArrival] = useState(task.supplier_month ?? "");
  const [forWho, setForWho] = useState(task.order_line_id ? `line:${task.order_line_id}` : task.customer_id ? `cust:${task.customer_id}` : "");
  const [sourceLot, setSourceLot] = useState(task.source_lot_id ? String(task.source_lot_id) : "");
  const [notes, setNotes] = useState(task.notes ?? "");
  const [error, setError] = useState("");

  const src = lots.find((l) => String(l.id) === sourceLot);
  const plant = kind === "transplanting"
    ? lists.plants.find((p) => p.id === src?.plant_id)
    : lists.plants.find((p) => p.name.toLowerCase() === plantName.trim().toLowerCase());
  const plantLines = lines.filter((l) => plant && l.plant_id === plant.id && !l.cancelled);
  const activeLots = lots.filter((l) => ["growing", "saleable"].includes(l.status) && (!plantName.trim() || (l.plant ?? "").toLowerCase().includes(plantName.trim().toLowerCase())));

  const arrivalOptions = useMemo(() => {
    const d = new Date();
    return Array.from({ length: 15 }, (_, i) => {
      const x = new Date(d.getFullYear(), d.getMonth() + i - 2, 1);
      return { value: x.toLocaleDateString("en-CA"), label: `${MONTHS[x.getMonth()]} ${x.getFullYear()}` };
    });
  }, []);

  async function save() {
    setError("");
    if (!plant) return setError(kind === "transplanting" ? "Pick the lot to transplant." : "Pick a plant from the list. Start typing its name.");
    if (kind === "cuttings" && supplier && !arrival) return setError("Pick the month the cuttings arrive, so everyone can see it.");
    const [k, id] = forWho.split(":");
    const body = {
      kind, plant_id: plant.id, size, trays: trays ? Number(trays) : null, per_cell: perCell ? Number(perCell) : null, planned_for: week || null,
      supplier_id: supplier ? Number(supplier) : null, supplier_month: kind === "cuttings" && arrival ? arrival : null,
      order_line_id: k === "line" ? Number(id) : null, customer_id: k === "cust" ? Number(id) : null,
      source_lot_id: kind === "transplanting" ? Number(sourceLot) : null, notes: notes || null,
    };
    try {
      if (task.id) await api.updateTask(task.id, body); else await api.createTask(body);
      onSaved();
    } catch (e) { setError((e as Error).message); }
  }

  return (
    <Modal title={task.id ? "Change this job" : "Add to a list"} onClose={onClose}>
      {error && <div className="banner err">{error}</div>}
      <div className="grid">
        <label className="field">List
          <select value={kind} onChange={(e) => setKind(e.target.value as TaskKind)}>{KINDS.map((k) => <option key={k.kind} value={k.kind}>{k.label}</option>)}</select>
        </label>
        <label className="field">Week of<input type="date" value={week} onChange={(e) => setWeek(e.target.value)} /></label>
        <label className="field" style={{ gridColumn: "span 2" }}>{kind === "transplanting" ? "Find plant" : "Plant"}
          <input list="todo-plants" value={plantName} onChange={(e) => { setPlantName(e.target.value); setForWho(""); }} placeholder="Start typing, e.g. Achillea" />
          <datalist id="todo-plants">{lists.plants.map((p) => <option key={p.id} value={p.name} />)}</datalist>
        </label>
        {kind === "transplanting" && (
          <label className="field" style={{ gridColumn: "span 2" }}>Lot to transplant
            <select value={sourceLot} onChange={(e) => { setSourceLot(e.target.value); const l = lots.find((x) => String(x.id) === e.target.value); if (l) setTrays(String(lotTrays(l))); }}>
              <option value="">Pick a lot</option>
              {activeLots.slice(0, 300).map((l) => <option key={l.id} value={l.id}>{l.lot_code}: {l.plant}, {fmtNum(lotTrays(l))} × {l.upsize_size ?? l.initial_size}</option>)}
            </select>
          </label>
        )}
        <label className="field">{kind === "transplanting" ? "Up to size" : "Tray size"}
          <select value={size} onChange={(e) => setSize(e.target.value)}>{SIZES.map((s) => <option key={s}>{s}</option>)}</select>
        </label>
        <label className="field">Trays<input type="number" min={0.25} step={0.25} value={trays} onChange={(e) => setTrays(e.target.value)} /></label>
        {kind !== "transplanting" && <label className="field">Per cell<input type="number" min={0} step={0.5} value={perCell} onChange={(e) => setPerCell(e.target.value)} placeholder="optional" /></label>}
        {kind === "cuttings" && (
          <>
            <label className="field">Supplier
              <select value={supplier} onChange={(e) => setSupplier(e.target.value)}>
                <option value="">Not set</option>
                {lists.suppliers.map((s) => <option key={s.id} value={s.id}>{s.code} ({s.full_name})</option>)}
              </select>
            </label>
            <label className="field">Cuttings arrive
              <select value={arrival} onChange={(e) => setArrival(e.target.value)}>
                <option value="">Pick month</option>
                {arrivalOptions.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
              </select>
            </label>
          </>
        )}
        {kind !== "transplanting" && (
          <label className="field" style={{ gridColumn: "span 2" }}>Grown for
            <select value={forWho} onChange={(e) => setForWho(e.target.value)}>
              <option value="">Extras (no order)</option>
              {plantLines.length > 0 && (
                <optgroup label="Orders for this plant">
                  {plantLines.map((l) => <option key={l.id} value={`line:${l.id}`}>{l.customer}, {fmtDate(l.target_date)}, {l.size}{/^\d+$/.test(l.size) ? "s" : ""}</option>)}
                </optgroup>
              )}
              <optgroup label="Customer, Stock or Orders">{lists.customers.map((c) => <option key={c.id} value={`cust:${c.id}`}>{c.name}</option>)}</optgroup>
            </select>
          </label>
        )}
      </div>
      <label className="field" style={{ marginTop: 14 }}>Notes<textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} /></label>
      <div className="row-end"><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" onClick={save}>Save</button></div>
    </Modal>
  );
}

function FinishTask({ task, lists, onClose, onDone }: { task: Task; lists: Lists; onClose: () => void; onDone: (lot: Lot) => void }) {
  const [date, setDate] = useState(today());
  const [trays, setTrays] = useState(task.trays ? String(Number(task.trays)) : "");
  const [size, setSize] = useState(task.size ?? "72");
  const [loc, setLoc] = useState("");
  const [notes, setNotes] = useState("");
  const [error, setError] = useState("");
  async function save() {
    try {
      const lot = await api.taskDone(task.id, { done_on: date, trays: Number(trays), size, location_id: loc ? Number(loc) : null, notes: notes || null });
      onDone(lot);
    } catch (e) { setError((e as Error).message); }
  }
  const transplant = task.kind === "transplanting";
  return (
    <Modal title={`Done: ${task.plant}`} onClose={onClose}>
      <p className="muted" style={{ marginTop: 0 }}>
        {transplant ? `This records the upsize on ${task.source_lot}.` : `This creates the lot${task.for_label ? `, grown for ${task.for_label}` : ""}, and gives you its tag to print.`} Change the numbers if what you actually did was different.
      </p>
      {error && <div className="banner err">{error}</div>}
      <div className="grid">
        <label className="field">Date done<input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></label>
        <label className="field">Trays<input type="number" min={0.25} step={0.25} value={trays} onChange={(e) => setTrays(e.target.value)} /></label>
        <label className="field">{transplant ? "Up to size" : "Tray size"}
          <select value={size} onChange={(e) => setSize(e.target.value)}>{SIZES.map((s) => <option key={s}>{s}</option>)}</select>
        </label>
        <label className="field">Location
          <select value={loc} onChange={(e) => setLoc(e.target.value)}>
            <option value="">Not recorded</option>
            {lists.locations.filter((l) => l.holds_plugs).map((l) => <option key={l.id} value={l.id}>{l.code}</option>)}
          </select>
        </label>
      </div>
      {!transplant && <label className="field" style={{ marginTop: 14 }}>Notes for the lot<textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} /></label>}
      <div className="row-end"><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" onClick={save}>{transplant ? "Save" : "Create lot and make tag"}</button></div>
    </Modal>
  );
}
