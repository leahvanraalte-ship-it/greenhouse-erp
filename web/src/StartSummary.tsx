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
    r.planned += taskPlants(lists, t);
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
                      <StartOptions r={r} kind={kind} lists={lists} onAdded={() => { setOpen(null); onAdded(); }} reloadLists={reloadLists} />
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

export function StartOptions({ r, kind, lists, onAdded, reloadLists, orderLineId }: { r: Row; kind: TaskKind; lists: Lists; onAdded: () => void; reloadLists: () => void; orderLineId?: number }) {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const take = takePct(lists, r.plantId, kind);
  const [takeEdit, setTakeEdit] = useState(String(take));
  const sbDate = r.startBy?.lastStart ?? null;
  const [week, setWeek] = useState(sbDate && sbDate > today() ? weekOf(sbDate) : weekOf(today()));
  const [cTrays, setCTrays] = useState("");
  const [remember, setRemember] = useState(true);
  const seed = kind === "seeding";
  const need = Math.max(r.toStart, 0);
  const roundTrays = (t: number) => (seed ? Math.max(1, Math.ceil(t - 1e-9)) : Math.max(0.5, Math.ceil(t * 2 - 1e-9) / 2));
  const makes = (size: string, per: number, trays: number) => trays * (cellsOf(size) ?? 0) * per * (take / 100);

  // A few ways to start it, plus any saved for this plant.
  const options = useMemo(() => {
    const out: { size: string; per: number; saved?: boolean }[] = [];
    const maxPer = Math.max(...r.lines.map((x) => x.per));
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
  }, [r, lists, kind, seed]);

  // "Your own" starts as the first suggestion (for cuttings and splits, the order's own size).
  const [cSize, setCSize] = useState(() => options[0]?.size ?? (seed ? "128" : cellsOf(r.lines[0]?.line.size) ? r.lines[0].line.size : "72"));
  const [cPer, setCPer] = useState(() => String(options[0]?.per ?? 1));
  const traysFor = (size: string, per: number) => roundTrays(need / ((cellsOf(size) ?? 1) * per * (take / 100)) || 0);

  async function add(size: string, per: number, trays: number, saveIt = false) {
    setBusy(true); setError("");
    try {
      if (saveIt) await api.saveMethod({ plant_id: r.plantId, kind, tray_size: size, seeds_per_cell: per });
      const plugs = r.lines.reduce((s, x) => s + x.short, 0);
      await api.createTask({
        kind, plant_id: r.plantId, size, trays, per_cell: per, planned_for: week || null, order_line_id: orderLineId ?? null,
        covers: `${r.lines.length} order${r.lines.length === 1 ? "" : "s"}, ${fmtInt(plugs)} plugs, first ${fmtDate(r.lines[0].line.target_date)}`,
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

  return (
    <div className="startopts">
      {error && <div className="banner err">{error}</div>}
      <div className="so-head">
        <div><span className="muted">Still to start</span> <b>{plugsLabel(need)}</b></div>
        {sbDate && <div><span className="muted">Start by</span> <b>{fmtDate(sbDate)}</b> <span className="muted">({r.startBy!.working} days, grade {r.startBy!.grade})</span></div>}
        <label className="so-inline">Week of <input type="date" value={week} onChange={(e) => setWeek(e.target.value)} /></label>
        <label className="so-inline">Expected {seed ? "germination" : "rooting"}
          <input type="number" min={1} max={100} value={takeEdit} onChange={(e) => setTakeEdit(e.target.value)} style={{ width: 64 }} />%
          {Number(takeEdit) !== take && <button className="btn small" onClick={saveTake}>Save</button>}
        </label>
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
      <div className="so-sub">Adds to the <b>{kind}</b> list. Orders this covers, earliest first:</div>
      <table className="t so-table">
        <thead><tr><th>Ships</th><th>Customer</th><th>Size</th><th>Prop</th><th className="num">Still needed <Unit of="plugs" /></th><th className="num" title="Seeds or cuttings per plug">#/ per plug</th><th>Start by</th></tr></thead>
        <tbody>
          {r.lines.map((x) => (
            <tr key={x.line.id}>
              <td className="nw">{fmtDate(x.line.target_date)}</td>
              <td>{x.line.customer}</td>
              <td className="nw">{x.line.size}s</td>
              <td title={PROP_NAMES[x.line.prop_method ?? ""] ?? ""}>{x.line.prop_method === "b" ? "b (both)" : x.line.prop_method}</td>
              <td className="num">{fmtInt(x.short)}</td>
              <td className="num">{fmtNum(x.per)}{x.line.per_seed === null && x.line.per_cutting === null ? <span className="muted" title="Not in Plant List Reference; counted as 1"> ?</span> : ""}</td>
              <td className="nw">{x.startBy ? <StartByChips list={[x.startBy]} line={x.line} /> : <span className="muted">no history</span>}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
