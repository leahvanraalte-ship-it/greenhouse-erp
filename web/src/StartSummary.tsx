// "What needs starting": one row per plant, for orders shipping within the chosen window.
// The person decides how to start it; the app shows a few ways (1 x 128 at 2 per,
// 2 x 128 at 1 per, 1 x 288 at 1 per, saved ones) and what each would make.
import { HelpTip, Term } from "./help/Help.tsx";
import { Fragment, useEffect, useMemo, useState } from "react";
import { api, fmtDate, fmtNum, num, today, type LineStartBy, type Lists, type Lot, type OrderLine, type Task, type TaskKind } from "./api.ts";
import { StartByChips } from "./StartBy.tsx";
import { usePref } from "./prefs.ts";
import { cellsOf, fmtInt, perPlug, sparePlants, stillNeeds } from "./plants.ts";
import { Unit } from "./parts.tsx";
import { shortDate } from "../../shared/plugProgram.ts";
import { can } from "./auth.ts";

const SIZES = ["18", "24", "32", "38", "50", "72", "102", "128", "288"];
const ACTIVE = ["growing", "saleable"];

/** Which lists an order line's propagation code can go on. b = both (seed or cuttings). */
export const kindsForProp = (p: string | null): TaskKind[] =>
  p === "s" ? ["seeding"] : p === "c" ? ["cuttings"] : p === "sp" ? ["splitting"] : p === "b" ? ["seeding", "cuttings"] : ["seeding", "cuttings", "splitting"];
export const PROP_NAMES: Record<string, string> = { s: "seed", c: "cuttings", sp: "split", b: "both (seed or cuttings)" };

export const addDays = (d: string, days: number) => { const x = new Date(`${d}T12:00:00`); x.setDate(x.getDate() + days); return x.toLocaleDateString("en-CA"); };
/** Monday of the week a date falls in. */
export const weekOf = (d: string) => { const x = new Date(`${d}T12:00:00`); x.setDate(x.getDate() - ((x.getDay() + 6) % 7)); return x.toLocaleDateString("en-CA"); };

/** Expected take % for a plant: its own figure, else the default for seed or cuttings. */
export function takePct(lists: Lists, plantId: number, kind: TaskKind): number {
  const p = lists.plants.find((x) => x.id === plantId);
  const seed = kind === "seeding";
  const own = num(seed ? p?.take_seed_pct : p?.take_cutting_pct);
  return own ?? (Number(lists.settings[seed ? "take_seed_pct" : "take_cutting_pct"]) || 100);
}

/** Plants a planned job should give. */
export function taskPlants(lists: Lists, t: Pick<Task, "kind" | "plant_id" | "size" | "trays" | "per_cell">): number {
  const cells = cellsOf(t.size) ?? 0;
  return (num(t.trays) ?? 0) * cells * (num(t.per_cell) || 1) * (takePct(lists, t.plant_id, t.kind) / 100);
}

const LEAD_METHOD: Record<TaskKind, string> = { seeding: "Seed", cuttings: "Cuttings", splitting: "Split", transplanting: "" };

/** Plants -> plugs for a row, using its orders' average #/ per plug (people think in plugs, not plants). */
const asPlugs = (r: Row, plants: number) => {
  const plugs = r.lines.reduce((s, x) => s + x.short, 0);
  return r.plantsNeeded > 0 ? (plants * plugs) / r.plantsNeeded : plants;
};

export type StartRow = Row;
type Row = {
  plantId: number; plant: string; lines: { line: OrderLine; short: number; per: number; startBy: LineStartBy | null }[];
  startBy: LineStartBy | null; // earliest start-by among its orders, for this list's method
  plantsNeeded: number; spare: number; planned: number; toStart: number;
};

/** One row per plant: its orders still short (that `include` keeps), spare trays on the floor, jobs already on a list,
 *  and what's still to start. Used by To do > What needs starting and by Plug Program > Add to to do list. */
export function buildStartRows({ kind, lists, lines, lots, tasks, startBy, include }: {
  kind: TaskKind; lists: Lists; lines: OrderLine[]; lots: Lot[]; tasks: Task[]; startBy: Record<number, LineStartBy[]> | null;
  include: (l: OrderLine, sb: LineStartBy | null) => boolean;
}): StartRow[] {
  const method = kind === "seeding" ? "seed" : "cuttings";
  const lineMap = new Map(lines.map((l) => [l.id, l]));
  const by = new Map<number, Row>();
  const lineStart = (l: OrderLine) => (startBy?.[l.id] ?? []).find((x) => x.method === LEAD_METHOD[kind] && x.lastStart) ?? null;
  for (const l of lines) {
    if (l.cancelled || l.customer_kind === "internal" || l.shipment_status === "shipped" || !l.plant_id) continue;
    const sb = lineStart(l);
    if (!include(l, sb)) continue;
    const short = stillNeeds(l);
    if (short <= 0) continue;
    let r = by.get(l.plant_id);
    if (!r) by.set(l.plant_id, (r = { plantId: l.plant_id, plant: l.plant ?? "?", lines: [], startBy: null, plantsNeeded: 0, spare: 0, planned: 0, toStart: 0 }));
    const per = perPlug(l, method);
    r.lines.push({ line: l, short, per, startBy: sb });
    if (sb && (!r.startBy || sb.lastStart! < r.startBy.lastStart!)) r.startBy = sb;
    r.plantsNeeded += short * per;
  }
  for (const t of lots) {
    const r = t.plant_id ? by.get(t.plant_id) : undefined;
    if (!r || !ACTIVE.includes(t.status)) continue;
    r.spare += Math.max(0, sparePlants(t, lineMap) ?? 0);
  }
  for (const t of tasks) {
    const r = by.get(t.plant_id);
    if (!r || t.status !== "planned" || t.kind === "transplanting") continue;
    // A job can cover Millgrove too; only the customers' part counts here.
    r.planned += Math.max(0, taskPlants(lists, t) - (num(t.internal_plants) ?? 0));
  }
  for (const r of by.values()) {
    r.lines.sort((a, b) => a.line.target_date.localeCompare(b.line.target_date));
    r.toStart = Math.max(0, Math.round(r.plantsNeeded - r.spare - r.planned));
  }
  // Soonest start-by first; plants with no start-by (not enough history) go by ship date after them.
  const firstDate = (r: Row) => r.startBy?.lastStart ?? r.lines[0].line.target_date;
  return [...by.values()].sort((a, b) => firstDate(a).localeCompare(firstDate(b)) || a.plant.localeCompare(b.plant));
}

export function StartSummary({ kind, lists, lines, lots, tasks, weeks, setWeeks, allMethods, setAllMethods, onAdded, reloadLists }: {
  kind: TaskKind; lists: Lists; lines: OrderLine[]; lots: Lot[]; tasks: Task[]; weeks: number; setWeeks: (n: number) => void;
  allMethods: boolean; setAllMethods: (b: boolean) => void; onAdded: () => void; reloadLists: () => void;
}) {
  const [onlyToStart, setOnlyToStart] = useState(true);
  const [open, setOpen] = useState<number | null>(null);
  const [startBy, setStartBy] = useState<Record<number, LineStartBy[]> | null>(null);
  const [byStart, setByStart] = usePref("todo", "includeByStart", true);
  useEffect(() => { api.startBy().then(setStartBy).catch(() => setStartBy({})); }, []);

  const rows = useMemo(() => {
    const cutoff = addDays(today(), weeks * 7);
    return buildStartRows({ kind, lists, lines, lots, tasks, startBy,
      include: (l, sb) => (l.target_date <= cutoff || !!(byStart && sb?.lastStart && sb.lastStart <= cutoff)) && (allMethods || kindsForProp(l.prop_method).includes(kind)) });
  }, [lines, lots, tasks, weeks, allMethods, kind, lists, startBy, byStart]);

  const shown = onlyToStart ? rows.filter((r) => r.toStart > 0) : rows;
  const millgrove = useMemo(() => lines.filter((l) => l.customer_kind === "internal"), [lines]);

  return (
    <section className="card">
      <div className="bar" style={{ marginBottom: 8 }}>
        <h2 style={{ margin: 0, fontSize: 17, flex: "1 1 260px" }}>What needs starting <span className="muted">({shown.length} plants)</span></h2>
        <label><span>Ships within (weeks)<HelpTip id="todoWindow" /></span><input type="number" min={1} max={60} value={weeks} onChange={(e) => setWeeks(Number(e.target.value) || 16)} style={{ width: 90 }} /></label>
        <label className="check" title="Uses the start-by dates from the lead time history"><input type="checkbox" checked={byStart} onChange={(e) => setByStart(e.target.checked)} /> Also later orders that must start within this time</label>
        <label className="check"><input type="checkbox" checked={onlyToStart} onChange={(e) => setOnlyToStart(e.target.checked)} /> Only plants still to start</label>
        <label className="check"><input type="checkbox" checked={allMethods} onChange={(e) => setAllMethods(e.target.checked)} /> All prop codes</label>
      </div>
      <p className="muted" style={{ marginTop: 0 }}>
        Counts are in <Unit of="plugs" />. Spare trays on the floor and jobs already on a list are taken off (worked out with each order's #/ from Plant List Reference
        and expected germination).
        <Term id="startBy">Start by</Term> = the last possible start date from your lead time history (grade A to E shows how much history it's based on); the list is sorted by it.
        Click a plant to see the orders and ways to start it.
      </p>
      {shown.length === 0 ? <p className="muted">Nothing to start for orders shipping in the next {weeks} weeks.</p> : (
        <div className="scroll" style={{ maxHeight: 560, overflowY: "auto" }}>
          <table className="t">
            <thead><tr>
              <th>Plant</th><th title="Last possible start date for the earliest order, from the lead time history">Start by</th><th>First ship</th><th>Still needed <Unit of="plugs" /></th>
              <th className="num">Spare on floor <Unit of="plugs" /></th><th className="num">On a list <Unit of="plugs" /></th><th className="num">Still to start <Unit of="plugs" /></th><th></th>
            </tr></thead>
            <tbody>
              {shown.map((r) => (
                <Fragment key={r.plantId}>
                  <tr style={{ cursor: "pointer" }} onClick={() => setOpen(open === r.plantId ? null : r.plantId)}>
                    <td><b>{r.plant}</b></td>
                    <td>{startBy ? <StartByChips list={r.startBy ? [r.startBy] : []} quiet={r.toStart <= 0} /> : "…"}</td>
                    <td style={{ whiteSpace: "nowrap" }}>{fmtDate(r.lines[0].line.target_date)}</td>
                    <td>{summarizeSizes(r)}</td>
                    <td className="num">{r.spare >= 1 ? <span className="chip grow" title="Plugs' worth of spare trays on the floor: allocate these first on the Allocate screen">{fmtInt(asPlugs(r, r.spare))}</span> : "0"}</td>
                    <td className="num">{fmtInt(asPlugs(r, r.planned)) || "0"}</td>
                    <td className="num">{r.toStart > 0 ? <span className="chip short">{fmtInt(asPlugs(r, r.toStart))}</span> : <span className="chip ok">covered</span>}</td>
                    <td><button className="btn small">{open === r.plantId ? "Close" : "Ways to start"}</button></td>
                  </tr>
                  {open === r.plantId && (
                    <tr><td colSpan={8} style={{ background: "#fafbf9" }}>
                      <StartOptions r={r} kind={kind} lists={lists} tasks={tasks} millgrove={millgrove} onAdded={() => { setOpen(null); onAdded(); }} reloadLists={reloadLists} />
                    </td></tr>
                  )}
                </Fragment>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function summarizeSizes(r: Row) {
  const m = new Map<string, { plugs: number; per: number }>();
  for (const x of r.lines) {
    const k = `${x.line.size}|${x.per}`;
    const v = m.get(k) ?? { plugs: 0, per: x.per };
    v.plugs += x.short;
    m.set(k, v);
  }
  return [...m.entries()].map(([k, v]) => `${fmtInt(v.plugs)} in ${k.split("|")[0]}s (${fmtNum(v.per)}/plug)`).join(", ");
}

const MONTH_NAMES = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const monthOf = (d: string) => MONTH_NAMES[Number(d.slice(5, 7)) - 1];
/** Final tray sizes people pick for Millgrove plugs (the app doesn't choose; 38 is just the first one shown). */
const MG_SIZES = ["38", "50", "72", "32", "24", "18", "102", "128"];

type MgPick = { on: boolean; size: string; trays: string; double: boolean; plugs: string };
const mgPlugsNeeded = (l: OrderLine, p: MgPick) => stillNeeds(l) * (p.double && p.size === "72" ? 2 : 1);
const mgSuggestTrays = (l: OrderLine, p: MgPick) => Math.max(1, Math.ceil(mgPlugsNeeded(l, p) / (cellsOf(p.size) ?? 38) - 1e-9));
const mgTrays = (l: OrderLine, p: MgPick) => (p.trays !== "" && Number(p.trays) > 0 ? Number(p.trays) : mgSuggestTrays(l, p));

export function StartOptions({ r: baseIn, kind, lists, onAdded, reloadLists, orderLineId, tasks, millgrove, suggestMonth, pickLineId }: {
  r: Row; kind: TaskKind; lists: Lists; onAdded: () => void; reloadLists: () => void; orderLineId?: number;
  /** Jobs already on the lists, to show what's planned for this plant and who it's for. */
  tasks?: Task[];
  /** Millgrove (internal) order lines, to offer adding Millgrove's need to the same job. */
  millgrove?: OrderLine[];
  /** Suggest Millgrove's need in this month (yyyy-mm). Default: the months of the customer orders. */
  suggestMonth?: string;
  /** A Millgrove line to tick from the start (clicked on the Plug Program). */
  pickLineId?: number;
}) {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const seed = kind === "seeding";
  const method = seed ? "seed" : "cuttings";

  // Final #/ per plug, editable here. Keyed by the order's size (Millgrove: FLEX). A change counts for this
  // window; "Remember" also saves it for the plant and size (Plant List Reference).
  const [perOv, setPerOv] = useState<Record<string, number>>({});
  const [perAsk, setPerAsk] = useState<{ size: string; per: number } | null>(null);
  const [perNote, setPerNote] = useState("");
  const perFor = (size: string, dflt: number) => perOv[size] ?? dflt;
  const adjLines = baseIn.lines.map((x) => ({ ...x, per: perFor(x.line.size, x.per) }));
  const perDelta = adjLines.reduce((n, x, i) => n + x.short * (x.per - baseIn.lines[i].per), 0);
  const base: Row = { ...baseIn, lines: adjLines, plantsNeeded: baseIn.plantsNeeded + perDelta, toStart: Math.max(0, baseIn.toStart + perDelta) };

  // ---- Millgrove's need for this plant: same month as the customer order ticked, the next one shown, the rest on request.
  const mgOpen = useMemo(() => (millgrove ?? [])
    .filter((l) => l.plant_id === base.plantId && !l.cancelled && l.shipment_status !== "shipped" && stillNeeds(l) > 0)
    .sort((a, b) => a.target_date.localeCompare(b.target_date)), [millgrove, base.plantId]);
  const months = useMemo(() => new Set(suggestMonth ? [suggestMonth] : base.lines.map((x) => x.line.target_date.slice(0, 7))), [suggestMonth, base.lines]);
  const suggested = mgOpen.filter((l) => l.id === pickLineId || months.has(l.target_date.slice(0, 7)));
  const nextOne = suggested.length ? [] : mgOpen.filter((l) => l.target_date >= today().slice(0, 7)).slice(0, 1);
  // Millgrove months a planned job for this plant already covers (jobs record it in their "for" text).
  const listedMonths = new Set((tasks ?? []).filter((t) => t.status === "planned" && t.plant_id === base.plantId && t.internal_plants)
    .flatMap((t) => [...(t.covers ?? "").matchAll(/Millgrove (\w{3}):/g)].map((m) => m[1])));
  const [mgAll, setMgAll] = useState(false);
  const [picks, setPicks] = useState<Record<number, MgPick>>(() =>
    Object.fromEntries(suggested.map((l) => [l.id, { on: l.id === pickLineId || !listedMonths.has(monthOf(l.target_date)), size: "38", trays: "", double: true, plugs: "" }])));
  const pickOf = (l: OrderLine): MgPick => picks[l.id] ?? { on: false, size: "38", trays: "", double: true, plugs: "" };
  const setPick = (l: OrderLine, ch: Partial<MgPick>) => setPicks((p) => ({ ...p, [l.id]: { ...pickOf(l), ...ch } }));
  const shownMg = mgAll ? mgOpen : mgOpen.filter((l) => suggested.includes(l) || nextOne.includes(l) || pickOf(l).on);
  // Seeding: Millgrove counts in plugs, the tray size is picked later at transplant. Cuttings and splits
  // start in their final tray, so there you pick Millgrove's tray (38, 50, 72...).
  const byTray = kind !== "seeding";
  const mgPlugsTyped = (l: OrderLine, p: MgPick) => (p.plugs !== "" && Number(p.plugs) > 0 ? Number(p.plugs) : stillNeeds(l));
  const mgChosen = mgOpen.filter((l) => pickOf(l).on).map((l) => {
    const p = pickOf(l);
    if (!byTray) return { line: l, short: mgPlugsTyped(l, p), per: perFor(l.size, perPlug(l, method)), startBy: null, mg: { trays: 0, size: "", double: false, orig: l.size } };
    const trays = mgTrays(l, p);
    return { line: { ...l, size: p.size }, short: trays * (cellsOf(p.size) ?? 0), per: perFor(l.size, perPlug(l, method)), startBy: null, mg: { trays, size: p.size, double: p.double && p.size === "72", orig: l.size } };
  });
  const mgPlants = mgChosen.reduce((s, x) => s + x.short * x.per, 0);
  // The row the ways to start are worked out for: the customers' orders plus the Millgrove months ticked.
  const r: Row = { ...base, lines: [...base.lines, ...mgChosen].sort((a, b) => a.line.target_date.localeCompare(b.line.target_date)), plantsNeeded: base.plantsNeeded + mgPlants, toStart: Math.max(0, base.toStart) + mgPlants };

  const take = takePct(lists, r.plantId, kind);
  const [takeEdit, setTakeEdit] = useState(String(take));
  const sbDate = r.startBy?.lastStart ?? null;
  const [week, setWeek] = useState(sbDate && sbDate > today() ? weekOf(sbDate) : weekOf(today()));
  const [cTrays, setCTrays] = useState("");
  const [remember, setRemember] = useState(true);
  // Extra trays on top of what the orders need (Leah, Dec 21: make extras quick to add, and nudge when there are few).
  const [extra, setExtra] = useState(0);
  const need = Math.max(r.toStart, 0);
  const roundTrays = (t: number) => (seed ? Math.max(1, Math.ceil(t - 1e-9)) : Math.max(0.5, Math.ceil(t * 2 - 1e-9) / 2));
  const makes = (size: string, per: number, trays: number) => trays * (cellsOf(size) ?? 0) * per * (take / 100);

  // A few ways to start it, plus any saved for this plant.
  const lineKey = r.lines.map((x) => `${x.line.id}:${x.line.size}:${x.per}`).join(",");
  const options = useMemo(() => {
    const out: { size: string; per: number; saved?: boolean }[] = [];
    const maxPer = r.lines.length ? Math.max(...r.lines.map((x) => x.per)) : 1;
    if (seed) {
      out.push({ size: "128", per: Math.ceil(maxPer) });
      out.push({ size: "128", per: maxPer > 1 ? 1 : 2 });
      out.push({ size: "288", per: 1 });
    } else {
      for (const x of r.lines) if (cellsOf(x.line.size)) out.push({ size: x.line.size, per: x.per });
    }
    for (const m of lists.plantMethods.filter((m) => m.plant_id === r.plantId && m.kind === kind)) out.push({ size: m.tray_size, per: Number(m.seeds_per_cell), saved: true });
    const seen = new Set<string>();
    return out.filter((o) => { const k = `${o.size}|${o.per}`; if (seen.has(k)) return false; seen.add(k); return true; });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lineKey, lists, kind, seed]);

  // "Your own" starts as the first suggestion (for cuttings and splits, the order's own size).
  const [cSize, setCSize] = useState(() => options[0]?.size ?? (seed ? "128" : cellsOf(r.lines[0]?.line.size) ? r.lines[0].line.size : "72"));
  const [cPer, setCPer] = useState(() => String(options[0]?.per ?? 1));
  const traysFor = (size: string, per: number) => roundTrays(need / ((cellsOf(size) ?? 1) * per * (take / 100)) || 0) + extra;
  const baseTraysFor = (size: string, per: number) => traysFor(size, per) - extra;

  /** What the job is for, in plain words: each customer order, then Millgrove's months. */
  const coversText = () => [
    ...base.lines.map((x) => `${x.line.customer} ${shortDate(x.line.target_date)}: ${fmtInt(x.short)} plugs${cellsOf(x.line.size) ? ` in ${x.line.size}s` : ""}`),
    ...mgChosen.map((x) => `Millgrove ${monthOf(x.line.target_date)}: ${x.mg.size ? `${fmtNum(x.mg.trays)} ${x.mg.trays === 1 ? "tray" : "trays"} of ${x.mg.size}${x.mg.double ? " (doubled up)" : ""}` : `${fmtInt(x.short)} plugs`}`),
  ].join("; ") + (extra > 0 ? `; plus ${extra} extra ${extra === 1 ? "tray" : "trays"}` : "");

  async function add(size: string, per: number, trays: number, saveIt = false) {
    setBusy(true); setError("");
    try {
      if (saveIt) await api.saveMethod({ plant_id: r.plantId, kind, tray_size: size, seeds_per_cell: per });
      await api.createTask({
        kind, plant_id: r.plantId, size, trays, per_cell: per, planned_for: week || null, order_line_id: orderLineId ?? null,
        covers: coversText(), internal_plants: mgPlants > 0 ? Math.round(mgPlants * 10) / 10 : null,
      });
      if (saveIt) reloadLists();
      onAdded();
    } catch (e) { setError((e as Error).message); setBusy(false); }
  }

  async function saveTake() {
    const v = Number(takeEdit);
    if (!(v > 0 && v <= 100)) return setError("Take % must be between 1 and 100.");
    try {
      await api.updatePlant(r.plantId, seed ? { take_seed_pct: v } : { take_cutting_pct: v });
      reloadLists();
    } catch (e) { setError((e as Error).message); }
  }

  const customTrays = cTrays ? Number(cTrays) : traysFor(cSize, Number(cPer) || 1);

  const plugsLabel = (n: number) => `${fmtInt(Math.max(0, asPlugs(r, n)))} plugs`;
  const ownMakes = makes(cSize, Number(cPer) || 1, customTrays);
  // Few extras? With the first way to start and no extra trays, are we less than one tray of the order's size over?
  const first = options[0];
  const orderCells = cellsOf(base.lines[0]?.line.size) ?? 72;
  const baseExtraPlugs = first ? asPlugs(r, makes(first.size, first.per, baseTraysFor(first.size, first.per)) - need) : 0;
  const fewExtras = !!first && need > 0 && baseExtraPlugs < orderCells;

  return (
    <div className="startopts">
      {error && <div className="banner err">{error}</div>}
      {tasks && <OnTheList tasks={tasks} plantId={r.plantId} plant={r.plant} />}
      {mgOpen.length > 0 && (
        <div className="so-mg">
          <div className="so-mg-head">
            <b>Add Millgrove too?</b>
            <span className="muted">{byTray
              ? "Millgrove's plugs are ready by the 1st of the month. Tick a month to add it to this job, and pick the tray it will be stuck in."
              : "Millgrove's plugs are ready by the 1st of the month. Tick a month to add it to this seeding; the trays below then cover customers and Millgrove together. You pick 38s or 50s later, when you transplant."}</span>
          </div>
          <table className="t so-table">
            <thead><tr><th></th><th>Millgrove</th><th className="num">Still needs <Unit of="plugs" /></th><th>Make</th>{byTray && <th className="muted">Or</th>}</tr></thead>
            <tbody>
              {shownMg.map((l) => {
                const p = pickOf(l);
                const sug = mgSuggestTrays(l, p);
                const alt = ["38", "50"].filter((z) => z !== p.size).map((z) => {
                  const q = { ...p, size: z, trays: "" };
                  return { z, t: mgSuggestTrays(l, q) };
                });
                return (
                  <tr key={l.id} className={p.on ? "on" : ""}>
                    <td><input type="checkbox" aria-label={`Add Millgrove ${monthOf(l.target_date)}`} checked={p.on} onChange={(e) => setPick(l, { on: e.target.checked })} /></td>
                    <td className="nw"><b>{monthOf(l.target_date)} 1</b>{months.has(l.target_date.slice(0, 7)) && <span className="chip grow" style={{ marginLeft: 6 }}>same month</span>}
                      {listedMonths.has(monthOf(l.target_date)) && <span className="chip short" style={{ marginLeft: 6 }} title="A job on a to-do list already mentions Millgrove for this month (see above)">on a to-do list</span>}</td>
                    <td className="num">{fmtInt(stillNeeds(l))}</td>
                    {!byTray ? (() => {
                      // Its share of the seeding, in seed trays, using the first way to start (e.g. 128s at 3 per cell).
                      const way = options[0] ?? { size: "128", per: 1 };
                      const share = (mgPlugsTyped(l, p) * perFor(l.size, perPlug(l, method))) / ((cellsOf(way.size) ?? 128) * way.per * (take / 100));
                      return (
                        <td className="so-own">
                          <b>Adds about {fmtNum(Math.round(share * 10) / 10)} {Math.round(share * 10) / 10 === 1 ? "tray" : "trays"} of {way.size} at {fmtNum(way.per)} per cell</b>
                          <div className="muted so-mg-sub">
                            for <input type="number" min={1} step={1} value={p.plugs} placeholder={fmtInt(stillNeeds(l))} onChange={(e) => setPick(l, { plugs: e.target.value, on: true })} aria-label="Plugs for Millgrove" style={{ width: 72, padding: "2px 4px" }} /> <Unit of="plugs" /> at {fmtNum(perFor(l.size, perPlug(l, method)))} per plug (type more for extras)
                          </div>
                        </td>
                      );
                    })() : <>
                    <td className="nw so-own">
                      <input type="number" min={0.5} step={0.5} value={p.trays} placeholder={fmtNum(sug)} onChange={(e) => setPick(l, { trays: e.target.value, on: true })} aria-label="Trays for Millgrove" style={{ width: 60 }} />{" "}
                      <Unit of="trays" /> of{" "}
                      <select value={p.size} onChange={(e) => setPick(l, { size: e.target.value, trays: "", on: true })} aria-label="Millgrove tray size">{MG_SIZES.map((z) => <option key={z}>{z}</option>)}</select>
                      {p.size === "72" && (
                        <label className="check so-double"><input type="checkbox" checked={p.double} onChange={(e) => setPick(l, { double: e.target.checked, trays: "" })} /> Double up (2 per gallon)</label>
                      )}
                      <div className="muted so-mg-sub">Suggested: {fmtNum(sug)} {sug === 1 ? "tray" : "trays"} of {p.size} = {fmtInt(mgTrays(l, p) * (cellsOf(p.size) ?? 0))} plugs{p.size === "72" && p.double ? ", for " + fmtInt(Math.floor(mgTrays(l, p) * 36)) + " gallons" : ""}</div>
                    </td>
                    <td className="nw">{alt.map((a) => (
                      <button key={a.z} type="button" className="btn small" onClick={() => setPick(l, { size: a.z, trays: "", on: true })}>{a.t} {a.t === 1 ? "tray" : "trays"} of {a.z}</button>
                    ))}</td>
                    </>}
                  </tr>
                );
              })}
            </tbody>
          </table>
          {mgOpen.length > shownMg.length && <button type="button" className="btn small" onClick={() => setMgAll(true)}>Show later Millgrove months ({mgOpen.length - shownMg.length})</button>}
          {mgAll && mgOpen.length > suggested.length + nextOne.length && <button type="button" className="btn small" onClick={() => setMgAll(false)}>Show fewer</button>}
          {byTray ? <SizeTotals base={base} mg={mgChosen} /> : mgChosen.length > 0 && (
            <div className="so-totals"><span className="chip grow">This seeding: {fmtInt(base.lines.reduce((n, x) => n + x.short, 0))} plugs for customers + {fmtInt(mgChosen.reduce((n, x) => n + x.short, 0))} plugs for Millgrove</span></div>
          )}
        </div>
      )}
      {r.lines.length === 0 ? <p className="muted">Tick a Millgrove month above to see ways to start it.</p> : <>
      <div className="so-head">
        <div><span className="muted">Still to start</span> <b>{plugsLabel(need)}</b></div>
        {sbDate && <div><span className="muted">Start by</span> <b>{fmtDate(sbDate)}</b> <span className="muted">({r.startBy!.working} days, grade {r.startBy!.grade})</span></div>}
        <label className="so-inline">Week of <input type="date" value={week} onChange={(e) => setWeek(e.target.value)} /></label>
        <label className="so-inline">Expected {seed ? "germination" : "rooting"}
          <input type="number" min={1} max={100} value={takeEdit} onChange={(e) => setTakeEdit(e.target.value)} style={{ width: 64 }} />%
          {Number(takeEdit) !== take && <button className="btn small" onClick={saveTake}>Save</button>}
        </label>
      </div>
      <div className="so-extra">
        <span>Extra <Unit of="trays" />:</span>
        <button type="button" className="btn small" disabled={extra <= 0} onClick={() => setExtra(Math.max(0, extra - 1))} aria-label="One less extra tray">−</button>
        <b>{extra}</b>
        <button type="button" className={`btn small ${fewExtras && extra === 0 ? "primary" : ""}`} onClick={() => setExtra(extra + 1)}>+1 extra tray</button>
        {extra > 0 ? <span className="muted">Added to every way below.</span>
          : fewExtras ? <span className="so-nudge">{baseExtraPlugs < 1 ? "No extras yet" : `Only ${fmtInt(baseExtraPlugs)} extra plugs`} for this plant. Add an extra tray?</span>
          : <span className="muted">Each way below already has a few extras.</span>}
      </div>
      <table className="t so-table">
        <thead><tr><th>Way to start</th><th className="num">Makes about <Unit of="plugs" /></th><th className="num">Extra <Unit of="plugs" /></th><th></th></tr></thead>
        <tbody>
          {options.map((o) => {
            const trays = traysFor(o.size, o.per);
            const m = makes(o.size, o.per, trays);
            return (
              <tr key={`${o.size}|${o.per}`}>
                <td className="nw"><b>{fmtNum(trays)} {trays === 1 ? "tray" : "trays"} of {o.size}</b>, {fmtNum(o.per)} per cell {o.saved && <span className="chip none">saved</span>}</td>
                <td className="num nw">{fmtInt(asPlugs(r, m))}</td>
                <td className="num nw">{fmtInt(asPlugs(r, m - need))}</td>
                <td className="nw"><button className="btn small primary" disabled={busy} onClick={() => add(o.size, o.per, trays)}>Add</button></td>
              </tr>
            );
          })}
          <tr className="so-own">
            <td className="nw">
              <span className="muted">Your own:</span>{" "}
              <input type="number" min={0.25} step={seed ? 1 : 0.25} value={cTrays} placeholder={fmtNum(customTrays)} onChange={(e) => setCTrays(e.target.value)} aria-label="Trays" style={{ width: 64 }} />{" "}
              <Unit of="trays" /> of{" "}
              <select value={cSize} onChange={(e) => setCSize(e.target.value)} aria-label="Tray size">{SIZES.map((x) => <option key={x}>{x}</option>)}</select>,{" "}
              <input type="number" min={0.5} step={0.5} value={cPer} onChange={(e) => setCPer(e.target.value)} aria-label="Per cell" style={{ width: 56 }} /> per cell
              <label className="check so-remember"><input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} /> Remember for this plant</label>
            </td>
            <td className="num nw">{fmtInt(asPlugs(r, ownMakes))}</td>
            <td className="num nw">{fmtInt(asPlugs(r, ownMakes - need))}</td>
            <td className="nw"><button className="btn small primary" disabled={busy || !(customTrays > 0)} onClick={() => add(cSize, Number(cPer) || 1, customTrays, remember)}>Add</button></td>
          </tr>
        </tbody>
      </table>
      <div className="so-sub">Adds to the <b>{kind}</b> list. Orders this covers, earliest first. Click a <b>#/ per plug</b> to change it.</div>
      {perAsk && (
        <div className="banner info so-perask">
          You changed the #/ for <b>{r.plant}, {perAsk.size === "FLEX" ? "Millgrove (FLEX)" : `${perAsk.size}s`}</b> to <b>{fmtNum(perAsk.per)} per plug</b> {seed ? "from seed" : "from cuttings"}.
          {" "}Remember it for this plant and size, or just this time?
          <div className="row-end" style={{ justifyContent: "flex-start", marginTop: 6 }}>
            {can("per_plug", "edit") && <button type="button" className="btn small primary" onClick={async () => {
              try { await api.savePerPlug({ plant_id: r.plantId, size: perAsk.size, method, per: perAsk.per }); setPerNote(`Saved: ${fmtNum(perAsk.per)} per plug for ${perAsk.size === "FLEX" ? "FLEX" : `${perAsk.size}s`}.`); setPerAsk(null); }
              catch (e) { setError((e as Error).message); }
            }}>Remember for this plant and size</button>}
            <button type="button" className="btn small" onClick={() => { setPerNote(`Just this time: ${fmtNum(perAsk.per)} per plug.`); setPerAsk(null); }}>Just this time</button>
          </div>
        </div>
      )}
      {perNote && <p className="muted" style={{ margin: "0 0 6px" }}>{perNote}</p>}
      <table className="t so-table">
        <thead><tr><th>Ships</th><th>Customer</th><th>Size</th><th>Prop</th><th className="num">Still needed <Unit of="plugs" /></th><th className="num" title="Seeds or cuttings per plug">#/ per plug</th><th>Start by</th></tr></thead>
        <tbody>
          {r.lines.map((x) => (
            <tr key={x.line.id}>
              <td className="nw">{fmtDate(x.line.target_date)}</td>
              <td>{x.line.customer}</td>
              <td className="nw">{cellsOf(x.line.size) ? `${x.line.size}s` : "any size"}</td>
              <td title={PROP_NAMES[x.line.prop_method ?? ""] ?? ""}>{x.line.prop_method === "b" ? "b (both)" : x.line.prop_method}</td>
              <td className="num">{fmtInt(x.short)}</td>
              <td className="num">
                {(() => {
                  const key = "mg" in x ? (x as { mg: { orig: string } }).mg.orig : x.line.size;
                  return <PerBox per={x.per} label={`#/ per plug for ${x.line.customer} ${x.line.size}`} onSet={(v) => {
                    if (v === x.per) return;
                    setPerOv((o) => ({ ...o, [key]: v })); setPerAsk({ size: key, per: v }); setPerNote("");
                  }} />;
                })()}
                {x.line.per_seed === null && x.line.per_cutting === null && !(x.line.size in perOv) ? <span className="muted" title="Not in Plant List Reference; counted as 1"> ?</span> : ""}
              </td>
              <td className="nw">{x.startBy ? <StartByChips list={[x.startBy]} line={x.line} /> : <span className="muted">no history</span>}</td>
            </tr>
          ))}
        </tbody>
      </table>
      </>}
    </div>
  );
}

/** Everything already on a to-do list for this plant: which list, what size, and who it's for. */
function OnTheList({ tasks, plantId, plant }: { tasks: Task[]; plantId: number; plant: string }) {
  const here = tasks.filter((t) => t.status === "planned" && t.plant_id === plantId);
  if (!here.length) return <p className="muted so-onlist-none">Nothing for {plant} is on a to-do list yet.</p>;
  const LIST: Record<TaskKind, string> = { seeding: "Seeding", cuttings: "Cuttings", splitting: "Splitting", transplanting: "Transplanting" };
  return (
    <div className="so-onlist">
      <div className="so-sub"><b>Already on the to-do list for {plant}</b></div>
      <table className="t so-table">
        <thead><tr><th>List</th><th>Job <Unit of="trays" /></th><th>Week of</th><th>For</th></tr></thead>
        <tbody>
          {here.map((t) => (
            <tr key={t.id}>
              <td>{LIST[t.kind]}</td>
              <td className="nw">{t.trays ? fmtNum(Number(t.trays)) : "?"} {Number(t.trays) === 1 ? "tray" : "trays"} of {t.size ?? "?"}{num(t.per_cell) && Number(t.per_cell) !== 1 ? `, ${fmtNum(t.per_cell)} per cell` : ""}</td>
              <td className="nw">{t.planned_for ? fmtDate(t.planned_for) : <span className="muted">not set</span>}</td>
              <td>{t.covers || t.for_label || <span className="muted">not said</span>}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** "In 38s: 5 trays (2 for customers, 3 for Millgrove)", so the whole job can be seen at once. */
function SizeTotals({ base, mg }: { base: Row; mg: { short: number; line: OrderLine; mg: { trays: number; size: string } }[] }) {
  if (!mg.length) return null;
  const by = new Map<string, { cust: number; mg: number }>();
  for (const x of base.lines) {
    const c = cellsOf(x.line.size);
    if (!c) continue;
    const v = by.get(x.line.size) ?? { cust: 0, mg: 0 };
    v.cust += x.short / c;
    by.set(x.line.size, v);
  }
  for (const x of mg) {
    const v = by.get(x.mg.size) ?? { cust: 0, mg: 0 };
    v.mg += x.mg.trays;
    by.set(x.mg.size, v);
  }
  const tr = (n: number) => `${fmtNum(Math.round(n * 10) / 10)} ${Math.round(n * 10) / 10 === 1 ? "tray" : "trays"}`;
  return (
    <div className="so-totals">
      {[...by.entries()].map(([size, v]) => (
        <span key={size} className="chip grow">In {size}s: {tr(v.cust + v.mg)}{v.cust > 0 && v.mg > 0 ? ` (${tr(v.cust)} for customers, ${tr(v.mg)} for Millgrove)` : v.mg > 0 ? " for Millgrove" : " for customers"}</span>
      ))}
    </div>
  );
}

/** A small #/ box: shows the number, type a new one and press Enter or click away. */
function PerBox({ per, label, onSet }: { per: number; label: string; onSet: (v: number) => void }) {
  const [v, setV] = useState(fmtNum(per));
  useEffect(() => { setV(fmtNum(per)); }, [per]);
  const done = () => { const n = Number(v); if (n > 0 && n <= 20) onSet(n); else setV(fmtNum(per)); };
  return <input className="perbox" type="number" min={0.5} max={20} step={0.5} value={v} aria-label={label}
    onChange={(e) => setV(e.target.value)} onBlur={done} onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }} />;
}
