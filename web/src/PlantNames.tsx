// Plant names: the accepted name of every plant and all the other names it has gone by
// (former accepted names, spellings found in old records, synonyms), like the PlantAliases
// sheet in the Lead Time Database. Renames and merges keep history: records stay linked to
// the plant, and old names keep finding it.
import { HelpTip } from "./help/Help.tsx";
import { useEffect, useMemo, useState } from "react";
import { api, fmtDate, type Lists, type PlantAlias, type PlantNames as Catalogue } from "./api.ts";
import { Combo, type Option } from "./Combo.tsx";
import { FixNames, namesToFixCount } from "./FixNames.tsx";
import { plantNameProblem, suggestPlantName } from "./similar.ts";
import { usePref } from "./prefs.ts";
import { can } from "./auth.ts";
import { GrowingInfoSection } from "./GrowingInfo.tsx";
import { PlantListCard, PlantListTable } from "./PlantList.tsx";

const KIND_LABEL: Record<string, string> = { "former name": "Former accepted name", spelling: "Spelling in old records", synonym: "Synonym / trade name" };
const KIND_OPTS: Option[] = Object.entries(KIND_LABEL).map(([value, label]) => ({ value, label, keys: value[0] }));
const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

export function PlantNames({ lists, reloadLists }: { lists: Lists; reloadLists: () => Promise<unknown> }) {
  const fixCount = namesToFixCount(lists);
  const [view, setView] = usePref<"catalogue" | "list" | "fix">("plantnames", "view", fixCount ? "fix" : "catalogue");
  const [open, setOpen] = useState<number | null>(null); // plant clicked on the Plant list
  const list = view === "list" && can("per_plug", "view");
  return (
    <>
      <div className="page-head">
        <h1>Plant names<HelpTip id="namesHow" /></h1>
        <div className="pills" role="tablist">
          <button role="tab" aria-selected={view === "catalogue"} className={view === "catalogue" ? "on" : ""} onClick={() => setView("catalogue")}>All plant names</button>
          {can("per_plug", "view") && <button role="tab" aria-selected={list} className={list ? "on" : ""} onClick={() => setView("list")}>Plant list</button>}
          <button role="tab" aria-selected={view === "fix"} className={view === "fix" ? "on" : ""} onClick={() => setView("fix")}>To fix{fixCount > 0 && <span className="side-count">{fixCount}</span>}</button>
        </div>
      </div>
      {view === "fix" ? <FixNames lists={lists} reloadLists={reloadLists} />
        : list ? <PlantListTable lists={lists} reloadLists={reloadLists} onOpen={(id) => { setOpen(id); setView("catalogue"); }} />
        : <NameCatalogue lists={lists} reloadLists={reloadLists} start={open} />}
    </>
  );
}

function NameCatalogue({ lists, reloadLists, start }: { lists: Lists; reloadLists: () => Promise<unknown>; start: number | null }) {
  const [cat, setCat] = useState<Catalogue | null>(null);
  const [search, setSearch] = useState("");
  const [picked, setPicked] = useState<number | null>(start);
  const [error, setError] = useState("");
  const [flash, setFlash] = useState("");
  const load = () => api.plantNames().then(setCat).catch((e) => setError(e.message));
  useEffect(() => { load(); }, []);
  const refresh = async (msg: string) => { setFlash(msg); setError(""); await Promise.all([load(), reloadLists()]); };

  const byPlant = useMemo(() => {
    const m = new Map<number, PlantAlias[]>();
    for (const a of cat?.names ?? []) m.set(a.plant_id, [...(m.get(a.plant_id) ?? []), a]);
    return m;
  }, [cat]);
  const q = norm(search);
  const codeHit = (p: Lists["plants"][number]) => !!q && [p.code, ...(cat?.formerCodes ?? []).filter((f) => f.plant_id === p.id).map((f) => f.code)].some((c) => c && norm(c).startsWith(q));
  const listed = lists.plants.filter((p) => !q || norm(p.name).includes(q) || codeHit(p) || (byPlant.get(p.id) ?? []).some((a) => norm(a.alias).includes(q)));
  const plant = lists.plants.find((p) => p.id === picked);

  return (
    <>
      <p className="sub">One accepted name per plant. Old names, spellings and synonyms still find it, and history is never lost.</p>
      {error && <div className="banner err">{error}</div>}
      {flash && <div className="banner ok" onClick={() => setFlash("")}>{flash}</div>}
      <div className="alloc names">
        <aside>
          <label className="lbl" style={{ display: "block" }}>Search any name, old ones too<input autoFocus value={search} onChange={(e) => setSearch(e.target.value)} placeholder="e.g. dalmatian or DIGIDAP"
            onKeyDown={(e) => { if (e.key === "Enter" && listed[0]) setPicked(listed[0].id); }} /></label>
          <div className="muted" style={{ margin: "6px 0" }}>{listed.length} plants</div>
          <div className="plist">
            {listed.slice(0, 300).map((p) => {
              const others = (byPlant.get(p.id) ?? []).filter((a) => a.active);
              const hit = q && !norm(p.name).includes(q) ? others.find((a) => norm(a.alias).includes(q)) : null;
              return (
                <button key={p.id} className={`pitem ${p.id === picked ? "on" : ""}`} onClick={() => setPicked(p.id)}>
                  <span className="pname"><PlantName name={p.name} /></span>
                  <span className="pmeta">
                    {p.code ?? "no code yet"}
                    {others.length > 0 && !hit && <span>· {others.length} other name{others.length === 1 ? "" : "s"}</span>}
                    {hit && <span className="chip none">was “{hit.alias}”</span>}
                    {p.is_native && <span className="chip ok">native</span>}
                    {plantNameProblem(p.name) && <span className="chip warn">format</span>}
                    {p.needs_review && <span className="chip warn">new, to check</span>}
                  </span>
                </button>
              );
            })}
          </div>
        </aside>
        <section>
          {!plant ? <div className="empty">Pick a plant on the left.</div> : (
            <PlantPanel key={plant.id} plant={plant} names={byPlant.get(plant.id) ?? []} cat={cat} lists={lists} reloadLists={reloadLists}
              onError={setError} onDone={refresh} onMerged={(msg, into) => { setPicked(into); refresh(msg); }} />
          )}
        </section>
      </div>
    </>
  );
}

function PlantPanel({ plant, names, cat, lists, reloadLists, onError, onDone, onMerged }: {
  plant: Lists["plants"][number]; names: PlantAlias[]; cat: Catalogue | null; lists: Lists; reloadLists: () => Promise<unknown>;
  onError: (m: string) => void; onDone: (m: string) => Promise<void>; onMerged: (m: string, into: number) => void;
}) {
  const [name, setName] = useState(plant.name);
  const [native, setNative] = useState(plant.is_native);
  const [alias, setAlias] = useState("");
  const [kind, setKind] = useState("spelling");
  const [code, setCode] = useState(plant.code ?? "");
  const [into, setInto] = useState("");
  const [mergeKind, setMergeKind] = useState("spelling");
  const counts = cat?.counts.find((c) => c.plant_id === plant.id);
  const merged = cat?.merged.filter((m) => m.merged_into === plant.id) ?? [];
  const problem = plantNameProblem(name);
  const fix = suggestPlantName(name);
  const formerCodes = (cat?.formerCodes ?? []).filter((f) => f.plant_id === plant.id).map((f) => f.code);
  const others: Option[] = lists.plants.filter((p) => p.id !== plant.id).map((p) => ({ value: String(p.id), label: p.name }));
  const run = async (fn: () => Promise<unknown>, msg: string) => { try { await fn(); await onDone(msg); } catch (e) { onError((e as Error).message); } };

  return (
    <div className="plant-cards">
      <div className="plant-hero">
        <div>
          <div className="hero-code">{plant.code ?? "No plant code yet"}{plant.is_native ? " · NATIVE" : ""}</div>
          <h2><PlantName name={plant.name} /></h2>
          {merged.length > 0 && <div className="hero-sub">Merged in: {merged.map((m) => m.name).join(", ")}</div>}
        </div>
        {counts && (
          <div className="hero-stats">
            <div className="hero-stat"><b>{counts.order_lines}</b><span>order line{Number(counts.order_lines) === 1 ? "" : "s"}</span></div>
            <div className="hero-stat"><b>{counts.lots}</b><span>lot{Number(counts.lots) === 1 ? "" : "s"}</span></div>
            <div className="hero-stat"><b>{counts.lead_records}</b><span>lead time record{Number(counts.lead_records) === 1 ? "" : "s"}</span></div>
          </div>
        )}
      </div>

      <div className="pcard">
        <h3>Name and code</h3>
        <div className="name-code">
          <div>
            <label className="lbl" htmlFor="accepted-name">Accepted name</label>
            <div className="inrow">
              <input id="accepted-name" value={name} onChange={(e) => setName(e.target.value)} className={problem ? "invalid" : ""}
                onKeyDown={(e) => { if (e.key === "Enter" && !problem && name.trim() !== plant.name) run(() => api.fixPlant(plant.id, { name }), `Renamed to ${name}; “${plant.name}” is kept as a former name.`); }} />
              <button className="btn" disabled={!!problem || name.trim() === plant.name}
                onClick={() => run(() => api.fixPlant(plant.id, { name }), `Renamed to ${name}; “${plant.name}” is kept as a former name.`)}>Rename</button>
            </div>
            {problem
              ? <div className="hint" style={{ color: "#8a1f1f" }}>{problem}{fix && <> <button className="btn small" onClick={() => setName(fix)}>Use “{fix}”</button></>}</div>
              : <div className="hint">The old name is kept as a former name.</div>}
          </div>
          <div>
            <label className="lbl" htmlFor="plant-code">Plant code<HelpTip id="plantCode" /></label>
            <div className="inrow">
              <input id="plant-code" value={code} onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ""))} maxLength={12}
                style={{ fontWeight: 700, letterSpacing: ".04em" }} disabled={!can("plant_code", "edit")}
                onKeyDown={(e) => { if (e.key === "Enter" && code && code !== plant.code) run(() => api.fixPlant(plant.id, { code }), `Code changed to ${code}; ${plant.code} is kept as a former code.`); }} />
              {can("plant_code", "edit") && <button className="btn" disabled={!code || code === plant.code}
                onClick={() => run(() => api.fixPlant(plant.id, { code }), `Code changed to ${code}; ${plant.code} is kept as a former code.`)}>Change</button>}
            </div>
            <div className="hint">New lots: <b>{plant.code ?? code}-{String(new Date().getFullYear() % 100).padStart(2, "0")}-001</b>, -002 …</div>
            {formerCodes.length > 0 && <div className="hint">Former codes, still on older lots: {formerCodes.join(", ")}</div>}
          </div>
        </div>
        <label className="check" style={{ marginTop: 10 }}>
          <input type="checkbox" checked={native} onChange={(e) => { const v = e.target.checked; setNative(v); run(() => api.fixPlant(plant.id, { is_native: v }), `${plant.name}: ${v ? "native" : "not native"}.`); }} /> Native plant
          <span className="muted"> (shown beside the name, never part of it)</span>
        </label>
      </div>

      <div className="pcard">
        <h3>Other names</h3>
      {names.length === 0 ? <p className="muted">None yet.</p> : (
        <table className="t">
          <thead><tr><th>Name</th><th>Kind</th><th>Where it came from</th><th>Approved</th><th>Notes</th><th></th></tr></thead>
          <tbody>
            {names.map((a) => (
              <tr key={a.id} className={a.active ? "" : "cancelled"}>
                <td><b>{a.alias}</b></td>
                <td>
                  <select value={a.kind} onChange={(e) => run(() => api.updatePlantName(a.id, { kind: e.target.value }), `“${a.alias}” is now a ${KIND_LABEL[e.target.value].toLowerCase()}.`)}>
                    {KIND_OPTS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                  </select>
                </td>
                <td style={{ whiteSpace: "normal", maxWidth: 220 }} className="muted">{a.source}</td>
                <td className="muted" style={{ whiteSpace: "nowrap" }}>{a.approved_on ? fmtDate(a.approved_on.slice(0, 10)) : ""}{a.approved_by ? ` · ${a.approved_by}` : ""}</td>
                <td style={{ whiteSpace: "normal", maxWidth: 220 }}>
                  {a.notes}
                  {!a.active && <div className="muted">Off {a.deactivated_on ? fmtDate(a.deactivated_on.slice(0, 10)) : ""}{a.deactivated_by ? ` by ${a.deactivated_by}` : ""}{a.deactivated_reason ? `: ${a.deactivated_reason}` : ""}</div>}
                </td>
                <td style={{ whiteSpace: "nowrap" }}>
                  {a.active
                    ? <button className="btn small" title="Stops this name finding the plant; kept for the record" onClick={() => {
                        const why = window.prompt(`Why should “${a.alias}” stop pointing to ${plant.name}?`);
                        if (why !== null) run(() => api.updatePlantName(a.id, { active: false, reason: why }), `“${a.alias}” turned off.`);
                      }}>Turn off</button>
                    : <button className="btn small" onClick={() => run(() => api.updatePlantName(a.id, { active: true }), `“${a.alias}” turned back on.`)}>Turn on</button>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <div className="bar" style={{ marginTop: 8 }}>
        <label style={{ flex: 1 }}>Add another name<input value={alias} onChange={(e) => setAlias(e.target.value)} placeholder="e.g. a spelling from an old file"
          onKeyDown={(e) => { if (e.key === "Enter" && alias.trim()) run(() => api.addPlantName({ plant_id: plant.id, alias, kind }).then(() => setAlias("")), `Added “${alias}”.`); }} /></label>
        <label>Kind<Combo value={kind} options={KIND_OPTS} onChange={setKind} width={220} ariaLabel="Kind of name" /></label>
        <button className="btn" style={{ alignSelf: "end" }} disabled={!alias.trim()} onClick={() => run(() => api.addPlantName({ plant_id: plant.id, alias, kind }).then(() => setAlias("")), `Added “${alias}”.`)}>Add</button>
      </div>

      </div>

      {can("per_plug", "view") && <div className="pcard"><PlantListCard plant={plant} lists={lists} reloadLists={reloadLists} /></div>}

      {can("growing_info", "view") && <div className="pcard"><GrowingInfoSection plantId={plant.id} plantName={plant.name} /></div>}

      <details className="merge-strip">
        <summary><b>Same plant as another record?</b> Merge it into the one you keep.</summary>
        <p className="muted" style={{ margin: "10px 0" }}>Merging moves this plant's orders, lots, lead time records, Plant List sizes, growing info (only blanks get filled) and other names to the plant you pick. “{plant.name}” becomes one of its other names.</p>
      <div className="bar">
        <label style={{ flex: 1 }}>Merge into<Combo value={into} options={others} onChange={setInto} ariaLabel="Merge into" placeholder="Start typing the plant to keep" /></label>
        <label>Keep “{plant.name}” as<Combo value={mergeKind} options={KIND_OPTS} onChange={setMergeKind} width={220} ariaLabel="Keep old name as" /></label>
        <button className="btn" style={{ alignSelf: "end" }} disabled={!into} onClick={async () => {
          const target = lists.plants.find((p) => String(p.id) === into);
          if (!target || !window.confirm(`Merge ${plant.name} into ${target.name}? Everything moves to ${target.name}.`)) return;
          try {
            const r = await api.mergePlant(plant.id, { into: target.id, kind: mergeKind });
            onMerged(`Merged ${plant.name} into ${target.name}${r.moved.length ? ` (moved ${r.moved.join(", ")})` : ""}.`, target.id);
          } catch (e) { onError((e as Error).message); }
        }}>Merge</button>
      </div>
      </details>
    </div>
  );
}

/** "Genus species- Cultivar" with the botanical part in italics, the way plant catalogues write it. */
export function PlantName({ name }: { name: string }) {
  const cut = name.indexOf("- ");
  if (cut < 0) return <i>{name}</i>;
  return <><i>{name.slice(0, cut)}</i> {name.slice(cut + 2)}</>;
}
