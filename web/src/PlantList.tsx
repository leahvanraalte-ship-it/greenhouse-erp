// The Plant list: like Plant List Reference in Liner Sales. For each plant: its preferred prop type
// (seed, cuttings, both or split), its category, and the #/ (plants per plug) for each size, from seed
// and from cuttings. Typed like a spreadsheet; each box saves when you leave it.
import { useMemo, useState, type KeyboardEvent } from "react";
import { api, type Lists } from "./api.ts";
import { can } from "./auth.ts";
import { usePref } from "./prefs.ts";
import { HelpTip, Term } from "./help/Help.tsx";
import { SearchBox } from "./parts.tsx";
import { PlantName } from "./PlantNames.tsx";

type Plant = Lists["plants"][number];
type Size = Lists["plantSizes"][number];
type Method = "seed" | "cuttings";

export const PROP_LABEL: Record<string, string> = { s: "Seed", c: "Cuttings", b: "Both", sp: "Split" };
const CATEGORIES = ["Perennial", "Grass", "Groundcover"];
const MAIN_SIZES = ["72", "50", "38", "FLEX"];
const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const show = (v: string | null | undefined) => (v === null || v === undefined ? "" : String(Number(v)));

/** Tray sizes from smallest cell to largest, FLEX last. */
const bySize = (a: string, b: string) => (Number(b) || 0) - (Number(a) || 0) || a.localeCompare(b);

/** Which #/ boxes a plant gets: the ones for its prop type, plus any other that already holds a number. */
function methodsFor(plant: Plant, z: Size | undefined): Method[] {
  const out: Method[] = plant.prop === "s" ? ["seed"] : plant.prop === "c" || plant.prop === "sp" ? ["cuttings"] : ["seed", "cuttings"];
  if (!out.includes("seed") && z?.per_seed) out.unshift("seed");
  if (!out.includes("cuttings") && z?.per_cutting) out.push("cuttings");
  return out;
}

/** A tray size on the plant's list with no #/ filled in for its prop type. */
const missingAt = (plant: Plant, z: Size) =>
  plant.prop === "b" ? !z.per_seed || !z.per_cutting : !z.per_seed && !z.per_cutting;

function useSaver(reloadLists: () => Promise<unknown>) {
  const [error, setError] = useState("");
  const run = async (what: () => Promise<unknown>) => {
    try { setError(""); await what(); await reloadLists(); return true; } catch (e) { setError((e as Error).message); return false; }
  };
  return { error, run };
}

/** One #/ box. Saves on leaving it; Escape puts the old number back; anything but a number up to 20 turns red. */
function PerBox({ plant, size, method, saved, tag, missing, disabled, run, cell, onKey }: {
  plant: Plant; size: string; method: Method; saved: string; tag: string; missing: boolean; disabled: boolean;
  run: (what: () => Promise<unknown>) => Promise<boolean>; cell?: string; onKey?: (e: KeyboardEvent<HTMLInputElement>) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const v = draft ?? saved;
  const ok = v.trim() === "" || (Number(v) > 0 && Number(v) <= 20);
  const how = method === "seed" ? "seed" : plant.prop === "sp" ? "splits" : "cuttings";
  const save = async () => {
    if (draft === null || !ok) return;
    if (draft.trim() === saved) return setDraft(null);
    await run(() => api.savePerPlug({ plant_id: plant.id, size, method, per: draft.trim() === "" ? null : Number(draft) }));
    setDraft(null);
  };
  return (
    <label className="per-box" title={`${plant.name}, ${size}: ${how} per plug`}>
      {tag && <span>{tag}</span>}
      <input inputMode="decimal" value={v} disabled={disabled} data-cell={cell} aria-label={`${plant.name}, ${size}, ${how} per plug`}
        className={!ok ? "invalid" : missing ? "missing" : ""} onChange={(e) => setDraft(e.target.value)} onFocus={(e) => e.target.select()} onBlur={save}
        onKeyDown={(e) => { if (e.key === "Escape") { setDraft(null); return; } onKey?.(e); if (e.key === "Enter" && !e.defaultPrevented) save(); }} />
    </label>
  );
}

const PropPick = ({ plant, disabled, run }: { plant: Plant; disabled: boolean; run: (w: () => Promise<unknown>) => Promise<boolean> }) => (
  <select value={plant.prop ?? ""} disabled={disabled} className={plant.prop ? "" : "missing"} aria-label={`${plant.name}, prop type`}
    onChange={(e) => run(() => api.savePlantList(plant.id, { prop: e.target.value }))}>
    <option value="">–</option>
    {Object.entries(PROP_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
  </select>
);
const CategoryPick = ({ plant, disabled, run }: { plant: Plant; disabled: boolean; run: (w: () => Promise<unknown>) => Promise<boolean> }) => (
  <select value={plant.category ?? ""} disabled={disabled} aria-label={`${plant.name}, category`} onChange={(e) => run(() => api.savePlantList(plant.id, { category: e.target.value }))}>
    <option value="">–</option>
    {CATEGORIES.map((c) => <option key={c}>{c}</option>)}
  </select>
);

function useSizes(lists: Lists) {
  return useMemo(() => {
    const m = new Map<number, Map<string, Size>>();
    for (const z of lists.plantSizes) { if (!m.has(z.plant_id)) m.set(z.plant_id, new Map()); m.get(z.plant_id)!.set(z.size, z); }
    return m;
  }, [lists.plantSizes]);
}

type Show = "all" | "noprop" | "noper" | "unlisted";
const PAGE = 100;

/** The whole list, one row per plant. */
export function PlantListTable({ lists, reloadLists, onOpen }: { lists: Lists; reloadLists: () => Promise<unknown>; onOpen: (id: number) => void }) {
  const edit = can("per_plug", "edit");
  const { error, run } = useSaver(reloadLists);
  const [search, setSearch] = useState("");
  const [prop, setProp] = usePref<string>("plantnames", "list.prop", "");
  const [cat, setCat] = usePref<string>("plantnames", "list.category", "");
  const [only, setOnly] = usePref<Show>("plantnames", "list.show", "all");
  const [limit, setLimit] = useState(PAGE);
  const sizes = useSizes(lists);
  const columns = useMemo(() => [...new Set([...MAIN_SIZES, ...lists.plantSizes.map((z) => z.size)])].sort(bySize), [lists.plantSizes]);
  const aliases = useMemo(() => {
    const m = new Map<number, string>();
    for (const a of lists.plantAliases) m.set(a.plant_id, `${m.get(a.plant_id) ?? ""} ${norm(a.alias)}`);
    return m;
  }, [lists.plantAliases]);

  const is: Record<Show, (p: Plant) => boolean> = {
    all: () => true,
    noprop: (p) => !p.prop,
    noper: (p) => [...(sizes.get(p.id)?.values() ?? [])].some((z) => missingAt(p, z)),
    unlisted: (p) => !p.prop && !sizes.has(p.id),
  };
  const words = norm(search).split(" ").filter(Boolean);
  const inFilters = lists.plants.filter((p) => {
    const hay = `${norm(p.name)} ${norm(p.code ?? "")}${aliases.get(p.id) ?? ""}`;
    return words.every((w) => hay.includes(w)) && (!prop || p.prop === prop) && (!cat || p.category === cat);
  });
  const rows = inFilters.filter(is[only]);
  const shown = rows.slice(0, limit);

  // Enter and the arrows move like a spreadsheet (leaving a box saves it).
  const onKey = (ri: number, ci: number) => (e: KeyboardEvent<HTMLInputElement>) => {
    const el = e.currentTarget, table = el.closest("table")!;
    const go = (dr: number, dc: number) => {
      for (let r = ri + dr, c = ci + dc; r >= 0 && r < shown.length && c >= 0 && c < columns.length * 2; r += dr, c += dc) {
        // The next row may have only the other box for this size (seed or cuttings).
        const next = table.querySelector<HTMLInputElement>(`input[data-cell="${r}:${c}"]`)
          ?? (dr ? table.querySelector<HTMLInputElement>(`input[data-cell="${r}:${c ^ 1}"]`) : null);
        if (next) { e.preventDefault(); next.focus(); return; }
      }
    };
    if (e.key === "Enter" || e.key === "ArrowDown") go(1, 0);
    else if (e.key === "ArrowUp") go(-1, 0);
    else if (e.key === "ArrowRight" && (el.selectionEnd ?? 0) >= el.value.length) go(0, 1);
    else if (e.key === "ArrowLeft" && (el.selectionStart ?? 0) === 0) go(0, -1);
  };
  const reset = <T,>(f: (v: T) => void) => (v: T) => { f(v); setLimit(PAGE); };

  return (
    <>
      <p className="sub">How each plant is usually started, and how many seeds, cuttings or splits go in each finished plug.<HelpTip id="plantListHow" /></p>
      {error && <div className="banner err">{error}</div>}
      <div className="bar">
        <SearchBox value={search} onChange={reset(setSearch)} autoFocus label="Search the plant list" placeholder="Any name or plant code…" />
        <label>Prop<select value={prop} onChange={(e) => reset(setProp)(e.target.value)}>
          <option value="">All</option>{Object.entries(PROP_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
        </select></label>
        <label>Category<select value={cat} onChange={(e) => reset(setCat)(e.target.value)}>
          <option value="">All</option>{CATEGORIES.map((c) => <option key={c}>{c}</option>)}
        </select></label>
        <label>Show<select value={only} onChange={(e) => reset(setOnly)(e.target.value as Show)}>
          <option value="all">All plants</option>
          <option value="noper">A size with no #/ ({inFilters.filter(is.noper).length})</option>
          <option value="noprop">No prop type ({inFilters.filter(is.noprop).length})</option>
          <option value="unlisted">Nothing filled in ({inFilters.filter(is.unlisted).length})</option>
        </select></label>
      </div>
      <div className="muted" style={{ margin: "6px 0" }}>{rows.length} plants</div>
      <div className="scroll">
        <table className="t plant-list">
          <thead>
            <tr><th rowSpan={2}>Plant</th><th rowSpan={2}>Category</th><th rowSpan={2}><Term id="prop">Prop</Term></th><th colSpan={columns.length} className="c"><Term id="seedsPer">#/</Term> per plug, by size</th></tr>
            <tr>{columns.map((c) => <th key={c} className="c">{c === "FLEX" ? <Term id="flex">FLEX</Term> : c}</th>)}</tr>
          </thead>
          <tbody>
            {shown.map((p, ri) => (
              <tr key={p.id}>
                <td><button className="link" onClick={() => onOpen(p.id)}><PlantName name={p.name} /></button></td>
                <td><CategoryPick plant={p} disabled={!edit} run={run} /></td>
                <td><PropPick plant={p} disabled={!edit} run={run} /></td>
                {columns.map((size, i) => {
                  const z = sizes.get(p.id)?.get(size);
                  const ms = methodsFor(p, z);
                  return (
                    <td key={size} className="c per-cell">
                      {ms.map((m) => (
                        <PerBox key={m} plant={p} size={size} method={m} saved={show(m === "seed" ? z?.per_seed : z?.per_cutting)} tag={ms.length > 1 ? (m === "seed" ? "s" : p.prop === "sp" ? "sp" : "c") : ""}
                          missing={!!z && missingAt(p, z) && !(m === "seed" ? z.per_seed : z.per_cutting)} disabled={!edit} run={run} cell={`${ri}:${i * 2 + (m === "seed" ? 0 : 1)}`} onKey={onKey(ri, i * 2 + (m === "seed" ? 0 : 1))} />
                      ))}
                    </td>
                  );
                })}
              </tr>
            ))}
            {rows.length === 0 && <tr><td colSpan={3 + columns.length} className="muted">No plants match.</td></tr>}
          </tbody>
        </table>
      </div>
      {rows.length > limit && <div className="bar" style={{ marginTop: 8 }}>
        <button className="btn" onClick={() => setLimit(limit + PAGE)}>Show {Math.min(PAGE, rows.length - limit)} more</button>
        <button className="btn" onClick={() => setLimit(rows.length)}>Show all {rows.length}</button>
      </div>}
    </>
  );
}

/** The same boxes for one plant, on its page. */
export function PlantListCard({ plant, lists, reloadLists }: { plant: Plant; lists: Lists; reloadLists: () => Promise<unknown> }) {
  const edit = can("per_plug", "edit");
  const { error, run } = useSaver(reloadLists);
  const mine = useSizes(lists).get(plant.id);
  const sizes = [...new Set([...MAIN_SIZES, ...(mine?.keys() ?? [])])].sort(bySize);
  const all = sizes.map((s) => methodsFor(plant, mine?.get(s)));
  const rows = (["seed", "cuttings"] as const).filter((m) => all.some((x) => x.includes(m)));
  return (
    <>
      <h3>Prop type and #/<HelpTip id="plantListHow" /></h3>
      {error && <div className="banner err">{error}</div>}
      <div className="bar">
        <label>Usually started from<PropPick plant={plant} disabled={!edit} run={run} /></label>
        <label>Category<CategoryPick plant={plant} disabled={!edit} run={run} /></label>
      </div>
      <table className="t plant-list" style={{ width: "auto", marginTop: 8 }}>
        <thead><tr><th><Term id="seedsPer">#/</Term> per plug</th>{sizes.map((s) => <th key={s} className="c">{s === "FLEX" ? <Term id="flex">FLEX</Term> : s}</th>)}</tr></thead>
        <tbody>
          {rows.map((m) => (
            <tr key={m}>
              <td>{m === "seed" ? "From seed" : plant.prop === "sp" ? "From splits" : "From cuttings"}</td>
              {sizes.map((s) => {
                const z = mine?.get(s);
                const v = m === "seed" ? z?.per_seed : z?.per_cutting;
                return <td key={s} className="c"><PerBox plant={plant} size={s} method={m} saved={show(v)} tag="" missing={!!z && missingAt(plant, z) && !v} disabled={!edit} run={run} /></td>;
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}
