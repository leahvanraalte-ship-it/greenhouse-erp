// To-do lists: seeding, cuttings, splitting and transplanting.
// People build the lists themselves; the app flags orders that haven't been started
// and ship within a chosen number of weeks. Marking a job done creates the lot.
import { HelpTip } from "./help/Help.tsx";
import { can } from "./auth.ts";
import { useEffect, useMemo, useState } from "react";
import { activeLocations, api, fmtDate, fmtNum, num, supplierLabel, today, type Lists, type Lot, type OrderLine, type Task, type TaskKind } from "./api.ts";
import { History, LotTag, Modal, SearchBox, Unit } from "./parts.tsx";
import { matchesSearch } from "../../shared/search.ts";
import { usePref } from "./prefs.ts";
import { useAutoRefresh, useFollow } from "./refresh.ts";
import { lotTrays } from "../../shared/plugProgram.ts";
import { StartSummary, kindsForProp, takePct, weekOf } from "./StartSummary.tsx";
import { cellsOf, fmtInt, perPlug, plugsFromPlants, stillNeeds } from "./plants.ts";
import { NeedsTransplanting } from "./Transplants.tsx";
import { workDate } from "./work.ts";

const KINDS: { kind: TaskKind; label: string; verb: string }[] = [
  { kind: "seeding", label: "Seeding", verb: "Seeded" },
  { kind: "cuttings", label: "Cuttings", verb: "Stuck" },
  { kind: "splitting", label: "Splitting", verb: "Split" },
  { kind: "transplanting", label: "Transplanting", verb: "Transplanted" },
];
const SIZES = ["18", "24", "32", "38", "50", "72", "102", "128", "288"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function ToDo({ lists, reloadLists }: { lists: Lists; reloadLists: () => void }) {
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
  useAutoRefresh(load);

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

  const [search, setSearch] = useState("");
  const shown = (tasks ?? []).filter((t) => t.kind === kind && (statusFilter === "all" || t.status === statusFilter)
    && matchesSearch(search, t.plant, t.size, t.supplier, t.supplier_month, t.for_label, t.covers, t.lot_code, t.source_lot, t.notes, t.created_by, t.planned_for && fmtDate(t.planned_for)));
  const K = KINDS.find((k) => k.kind === kind)!;

  async function cancel(t: Task) {
    try { await api.updateTask(t.id, { status: "cancelled", expected_version: t.row_version }); load(); } catch (e) { setError((e as Error).message); }
  }

  return (
    <>
      <h1>To do</h1>
      <p className="sub">Build each list yourself. "What needs starting" shows plants with orders shipping within your window that still need plugs, after spare trays on the floor and jobs already on a list.</p>
      {error && <div className="banner err">{error}</div>}
      <div className="bar">
        {KINDS.map((k) => (
          <button key={k.kind} className={`btn ${kind === k.kind ? "primary" : ""}`} onClick={() => setKind(k.kind)}>
            {k.label}{counts[k.kind] ? ` (${counts[k.kind]})` : ""}
          </button>
        ))}
      </div>

      {kind !== "transplanting" && tasks && (
        <StartSummary kind={kind} lists={lists} lines={lines} lots={lots} tasks={tasks} weeks={Number(weeks)} setWeeks={setWeeks}
          allMethods={allMethods} setAllMethods={setAllMethods} onAdded={load} reloadLists={reloadLists} />
      )}
      {kind === "transplanting" && tasks && <NeedsTransplanting lots={lots} lines={lines} tasks={tasks} onAdded={load} />}

      <section className={`card ${printing ? "print-area" : ""}`} style={{ marginTop: 16 }}>
        <div className="bar" style={{ marginBottom: 8 }}>
          <h2 style={{ margin: 0, fontSize: 17, flex: "1 1 200px" }}>{K.label} list<HelpTip id="todoLists" /></h2>
          <SearchBox value={search} onChange={setSearch} label={`Search the ${K.label.toLowerCase()} list`} placeholder="Search the list: plant, size, supplier, customer, notes…" />
          <label>Show
            <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
              <option value="planned">Planned (to do)</option><option value="done">Done</option><option value="cancelled">Cancelled</option><option value="all">All</option>
            </select>
          </label>
          <button className="btn" onClick={() => setPrinting(true)}>Print list</button>
          {can("todo") && <button className="btn primary" onClick={() => setEditing({ kind, planned_for: weekOf(today()), size: kind === "transplanting" ? "72" : "128", trays: "1" })}>+ Add to list</button>}
        </div>
        {!tasks && !error && <p>Loading…</p>}
        {tasks && shown.length === 0 && <p className="muted">Nothing here yet.</p>}
        {shown.length > 0 && (
          <div className="scroll">
            <table className="t">
              <thead><tr>
                <th>Week of</th><th>Plant</th>{kind === "transplanting" && <th>Lot</th>}<th className="num">Size</th><th className="num"><Unit of="trays" /></th>
                <th>For</th>{kind === "cuttings" && <th>Supplier</th>}<th>Notes</th><th>Status</th><th className="noprint"></th>
              </tr></thead>
              <tbody>
                {shown.map((t) => (
                  <tr key={t.id} className={t.status === "cancelled" ? "cancelled" : ""}>
                    <td style={{ whiteSpace: "nowrap" }}>{t.planned_for ? fmtDate(t.planned_for) : <span className="muted">not set</span>}</td>
                    <td>{t.plant}</td>
                    {kind === "transplanting" && <td>{t.source_lot} <span className="muted">({t.source_size}s)</span></td>}
                    <td className="num" style={{ whiteSpace: "nowrap" }}>{kind === "transplanting" ? `→ ${t.size ?? ""}` : t.size}{num(t.per_cell) ? `, ${fmtNum(t.per_cell)} per` : ""}</td>
                    <td className="num">{fmtNum(t.trays)}</td>
                    <td>{t.for_label ?? t.covers ?? <span className="muted">Extras</span>}</td>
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
                        {t.status === "cancelled" && <button className="btn small" onClick={() => api.updateTask(t.id, { status: "planned", expected_version: t.row_version }).then(load, (e) => setError((e as Error).message))}>Put back</button>}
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

      {editing && <EditTask task={(editing.id && tasks?.find((x) => x.id === editing.id)) || editing} lists={lists} lines={lines} lots={lots} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); load(); }} />}
      {finishing && <FinishTask task={tasks?.find((x) => x.id === finishing.id) ?? finishing} lists={lists} lines={lines} lots={lots} onClose={() => setFinishing(null)} onDone={(lot) => { setFinishing(null); load(); if (finishing.kind !== "transplanting") setTag(lot); }} />}
      {hist && <History entity="task" id={hist.id} title={`${hist.plant} (${hist.kind})`} onClose={() => setHist(null)} />}
      {tag && <LotTag lot={tag} onClose={() => setTag(null)} />}
    </>
  );
}

function EditTask({ task, lists, lines, lots, onClose, onSaved }: { task: Partial<Task>; lists: Lists; lines: OrderLine[]; lots: Lot[]; onClose: () => void; onSaved: () => void }) {
  const [kind, setKind] = useState<TaskKind>(task.kind ?? "seeding");
  const [plantName, setPlantName] = useFollow(task.plant ?? "");
  const [size, setSize] = useFollow(task.size ?? "128");
  const [trays, setTrays] = useFollow(task.trays ? String(Number(task.trays)) : "1");
  const [perCell, setPerCell] = useFollow(task.per_cell ? String(Number(task.per_cell)) : "");
  const [week, setWeek] = useFollow(task.planned_for ?? "");
  const [supplier, setSupplier] = useFollow(task.supplier_id ? String(task.supplier_id) : "");
  const [arrival, setArrival] = useFollow(task.supplier_month ?? "");
  const [forWho, setForWho] = useFollow(task.order_line_id ? `line:${task.order_line_id}` : task.customer_id ? `cust:${task.customer_id}` : "");
  const [sourceLot, setSourceLot] = useFollow(task.source_lot_id ? String(task.source_lot_id) : "");
  const [notes, setNotes] = useFollow(task.notes ?? "");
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
      if (task.id) await api.updateTask(task.id, { ...body, expected_version: task.row_version }); else await api.createTask(body);
      onSaved();
    } catch (e) { setError((e as Error).message); }
  }

  return (
    <Modal title={task.id ? "Change this job" : "Add to a list"} onClose={onClose} item={task.id ? `task:${task.id}` : undefined} help="todo">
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
              {activeLots.slice(0, 300).map((l) => <option key={l.id} value={l.id}>{l.lot_code}: {l.plant}, {fmtNum(lotTrays(l))} trays of {l.current_size ?? l.upsize_size ?? l.initial_size}</option>)}
            </select>
          </label>
        )}
        <label className="field">{kind === "transplanting" ? "Up to size" : "Tray size"}
          <select value={size} onChange={(e) => setSize(e.target.value)}>{SIZES.map((s) => <option key={s}>{s}</option>)}</select>
        </label>
        <label className="field"><span>{kind === "transplanting" ? <><Unit of="trays" /> made</> : <>How many <Unit of="trays" /></>}</span><input type="number" min={0.25} step={0.25} value={trays} onChange={(e) => setTrays(e.target.value)} /></label>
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

function FinishTask({ task, lists, lines, lots, onClose, onDone }: { task: Task; lists: Lists; lines: OrderLine[]; lots: Lot[]; onClose: () => void; onDone: (lot: Lot) => void }) {
  const transplant = task.kind === "transplanting";
  const [date, setDate] = useState(today());
  const [trays, setTrays] = useState(task.trays ? String(Number(task.trays)) : "");
  const [size, setSize] = useState(task.size ?? "72");
  const [perCell, setPerCell] = useState(task.per_cell ? String(Number(task.per_cell)) : "1");
  const [loc, setLoc] = useState("");
  // Transplanting: how many trays of the lot were used; the rest stays as the old lot.
  const src = transplant ? lots.find((l) => l.id === task.source_lot_id) : undefined;
  const srcSize = src ? (src.current_size ?? src.upsize_size ?? src.initial_size) : null;
  const srcTrays = src ? lotTrays(src) : 0;
  const guessUsed = () => {
    const a = cellsOf(srcSize), b = cellsOf(task.size);
    if (!src || !a || !b || !task.trays) return srcTrays;
    return Math.min(srcTrays, Math.ceil((Number(task.trays) * b) / a * 4 - 1e-6) / 4);
  };
  const [used, setUsed] = useState(() => String(guessUsed()));
  const [notes, setNotes] = useState("");
  const [error, setError] = useState("");
  const method = task.kind === "seeding" ? "seed" : "cuttings";
  const take = takePct(lists, task.plant_id, task.kind);
  const expected = (Number(trays) || 0) * (cellsOf(size) ?? 0) * (Number(perCell) || 1) * (take / 100);

  // Orders for this plant still short of plugs, earliest first.
  const open = useMemo(() => lines
    .filter((l) => l.plant_id === task.plant_id && !l.cancelled && l.customer_kind !== "internal" && stillNeeds(l) > 0)
    .sort((a, b) => a.target_date.localeCompare(b.target_date)), [lines, task.plant_id]);
  const earliestFirst = () => {
    let plants = expected;
    const out: Record<number, string> = {};
    // A job made for one order goes to that order first.
    const ordered = task.order_line_id ? [...open.filter((l) => l.id === task.order_line_id), ...open.filter((l) => l.id !== task.order_line_id)] : open;
    for (const l of ordered) {
      const give = Math.max(0, Math.min(stillNeeds(l), plugsFromPlants(plants, l, method)));
      out[l.id] = give ? String(give) : "";
      plants -= give * perPlug(l, method);
    }
    return out;
  };
  // Starts blank: allotting is done by hand on Allocate (Leah, Dec 17). Fill earliest first is there as a quick option.
  const [fills, setFills] = useState<Record<number, string>>({});
  const usedPlants = open.reduce((s, l) => s + (Number(fills[l.id]) || 0) * perPlug(l, method), 0);
  // Shown to users in trays, not plants.
  const perTray = (cellsOf(size) ?? 0) * (Number(perCell) || 1) * (take / 100);
  const usedTrays = perTray > 0 ? usedPlants / perTray : 0;
  const trayCount = Number(trays) || 0;
  const fmtTrays = (n: number) => fmtNum(Math.round(n * 4) / 4);

  async function save() {
    try {
      const lot = await api.taskDone(task.id, {
        expected_version: task.row_version,
        done_on: date, trays: Number(trays), trays_used: transplant && src ? Number(used) : undefined, size, per_cell: Number(perCell) || null, location_id: loc ? Number(loc) : null, notes: notes || null,
        fills: transplant ? undefined : open.filter((l) => Number(fills[l.id]) > 0).map((l) => ({ order_line_id: l.id, plugs: Number(fills[l.id]) })),
      });
      onDone(lot);
    } catch (e) { setError((e as Error).message); }
  }

  return (
    <Modal title={`Done: ${task.plant}`} onClose={onClose} item={`task:${task.id}`} help="todo">
      <p className="muted" style={{ marginTop: 0 }}>
        {transplant ? `This records the upsize on ${task.source_lot}.` : "This creates the lot and gives you its tag to print."} Change the numbers if what you actually did was different.
      </p>
      {error && <div className="banner err">{error}</div>}
      {transplant && src && Number(used) > srcTrays + 0.001 && <div className="banner err">{src.lot_code} only has {fmtNum(srcTrays)} trays of {srcSize}s.</div>}
      {transplant && src && Number(used) > 0 && Number(used) < srcTrays - 0.001 && (
        <p className="muted">The {fmtNum(Number(used))} trays moved up become a new lot, and the orders needing the bigger plugs go with them. The other {fmtNum(srcTrays - Number(used))} trays stay as {src.lot_code} in {srcSize}s.</p>
      )}
      <div className="grid">
        <label className="field">Date done<input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></label>
        {transplant && src && (
          <label className="field"><span><Unit of="trays" /> of {srcSize}s used <span className="muted">(of {fmtNum(srcTrays)})</span></span>
            <input type="number" min={0.25} max={srcTrays} step={0.25} value={used} onChange={(e) => setUsed(e.target.value)} />
          </label>
        )}
        <label className="field"><span>{transplant ? <><Unit of="trays" /> made</> : <>How many <Unit of="trays" /></>}</span><input type="number" min={0.25} step={0.25} value={trays} onChange={(e) => setTrays(e.target.value)} /></label>
        <label className="field">{transplant ? "Up to size" : "Tray size"}
          <select value={size} onChange={(e) => setSize(e.target.value)}>{SIZES.map((s) => <option key={s}>{s}</option>)}</select>
        </label>
        <label className="field">{transplant ? "Per plug (2 = 2 per cell)" : task.kind === "seeding" ? "Seeds per cell" : "Cuttings per cell"}
          <input type="number" min={0.5} step={0.5} value={perCell} onChange={(e) => setPerCell(e.target.value)} />
        </label>
        <label className="field">Location
          <select value={loc} onChange={(e) => setLoc(e.target.value)}>
            <option value="">Not recorded</option>
            {activeLocations(lists).filter((l) => l.holds_plugs).map((l) => <option key={l.id} value={l.id}>{l.code}</option>)}
          </select>
        </label>
      </div>
      {!transplant && (
        <>
          <p style={{ marginBottom: 6 }}>
            <b>{fmtTrays(trayCount)} {trayCount === 1 ? "tray" : "trays"} of {size}</b>{take < 100 ? `, planned at ${take}% ${task.kind === "seeding" ? "germination" : "rooting"}` : ""}.
            {" "}Leave these blank to allot the trays later on the Allocate screen, or type plugs for an order now. <b>Fill earliest first</b> fills them in for you.
          </p>
          {open.length === 0 ? <p className="muted">No orders for this plant are short. The lot will be spare until you allot it on Allocate.</p> : (
            <table className="t">
              <thead><tr><th>Ships</th><th>Customer</th><th className="num">Size</th><th className="num">Still needs <Unit of="plugs" /></th><th className="num">From this lot <Unit of="plugs" /></th></tr></thead>
              <tbody>
                {open.map((l) => (
                  <tr key={l.id}>
                    <td style={{ whiteSpace: "nowrap" }}>{fmtDate(l.target_date)}</td>
                    <td>{l.customer}</td>
                    <td className="num">{l.size} <span className="muted">({fmtNum(perPlug(l, method))}/plug)</span></td>
                    <td className="num">{fmtInt(stillNeeds(l))}</td>
                    <td className="num"><input type="number" min={0} value={fills[l.id] ?? ""} onChange={(e) => setFills({ ...fills, [l.id]: e.target.value })} style={{ width: 90, textAlign: "right" }} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          <div className="row-end" style={{ justifyContent: "space-between", alignItems: "center" }}>
            <span className={usedPlants > expected + 0.5 ? "chip bad" : "muted"}>Uses about {fmtTrays(usedTrays)} of {fmtTrays(trayCount)} trays{usedPlants > expected + 0.5 ? ": more than you have" : `, ${fmtTrays(Math.max(0, trayCount - usedTrays))} spare`}</span>
            <span style={{ display: "flex", gap: 6 }}>
              {Object.values(fills).some((v) => Number(v) > 0) && <button className="btn small" onClick={() => setFills({})}>Clear</button>}
              <button className="btn small" onClick={() => setFills(earliestFirst())}>Fill earliest first</button>
            </span>
          </div>
          <label className="field" style={{ marginTop: 14 }}>Notes for the lot<textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} /></label>
        </>
      )}
      <div className="row-end"><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" onClick={save}>{transplant ? "Save" : "Create lot and make tag"}</button></div>
    </Modal>
  );
}
