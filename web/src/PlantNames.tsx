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

const KIND_LABEL: Record<string, string> = { "former name": "Former accepted name", spelling: "Spelling in old records", synonym: "Synonym / trade name" };
const KIND_OPTS: Option[] = Object.entries(KIND_LABEL).map(([value, label]) => ({ value, label, keys: value[0] }));
const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

export function PlantNames({ lists, reloadLists }: { lists: Lists; reloadLists: () => Promise<unknown> }) {
  const fixCount = namesToFixCount(lists);
  const [view, setView] = usePref<"catalogue" | "fix">("plantnames", "view", fixCount ? "fix" : "catalogue");
  return (
    <>
      <div className="bar" style={{ marginBottom: 0 }}>
        <button className={`btn ${view === "catalogue" ? "primary" : ""}`} onClick={() => setView("catalogue")}>All plant names</button>
        <button className={`btn ${view === "fix" ? "primary" : ""}`} onClick={() => setView("fix")}>To fix{fixCount ? ` (${fixCount})` : ""}</button>
      </div>
      {view === "fix" ? <FixNames lists={lists} reloadLists={reloadLists} /> : <NameCatalogue lists={lists} reloadLists={reloadLists} />}
    </>
  );
}

function NameCatalogue({ lists, reloadLists }: { lists: Lists; reloadLists: () => Promise<unknown> }) {
  const [cat, setCat] = useState<Catalogue | null>(null);
  const [search, setSearch] = useState("");
  const [picked, setPicked] = useState<number | null>(null);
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
      <h1>Plant names<HelpTip id="namesHow" /></h1>
      <p className="sub">
        Each plant has one accepted name ("Genus species- Cultivar") and can have other names: former accepted names, spellings found in old records, and synonyms.
        Any of them finds the plant when importing or searching. Renaming or merging never loses history: orders, lots and lead time records stay with the plant.
      </p>
      {error && <div className="banner err">{error}</div>}
      {flash && <div className="banner ok" onClick={() => setFlash("")}>{flash}</div>}
      <div className="alloc">
        <aside>
          <label style={{ display: "block" }}>Search names (old ones too)<input autoFocus value={search} onChange={(e) => setSearch(e.target.value)} placeholder="e.g. dalmatian or DIGIDAP"
            onKeyDown={(e) => { if (e.key === "Enter" && listed[0]) setPicked(listed[0].id); }} /></label>
          <div className="muted" style={{ margin: "6px 0" }}>{listed.length} plants</div>
          <div className="plist">
            {listed.slice(0, 300).map((p) => {
              const others = (byPlant.get(p.id) ?? []).filter((a) => a.active);
              const hit = q && !norm(p.name).includes(q) ? others.find((a) => norm(a.alias).includes(q)) : null;
              return (
                <button key={p.id} className={`pitem ${p.id === picked ? "on" : ""}`} onClick={() => setPicked(p.id)}>
                  <span>{p.name}{p.code && <span className="muted"> · {p.code}</span>}</span>
                  <span className="badges">
                    {hit && <span className="chip none">was “{hit.alias}”</span>}
                    {others.length > 0 && !hit && <span className="chip grow">{others.length} other name{others.length === 1 ? "" : "s"}</span>}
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
            <PlantPanel key={plant.id} plant={plant} names={byPlant.get(plant.id) ?? []} cat={cat} lists={lists}
              onError={setError} onDone={refresh} onMerged={(msg, into) => { setPicked(into); refresh(msg); }} />
          )}
        </section>
      </div>
    </>
  );
}

function PlantPanel({ plant, names, cat, lists, onError, onDone, onMerged }: {
  plant: Lists["plants"][number]; names: PlantAlias[]; cat: Catalogue | null; lists: Lists;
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
  const others: Option[] = lists.plants.filter((p) => p.id !== plant.id).map((p) => ({ value: String(p.id), label: p.name }));
  const run = async (fn: () => Promise<unknown>, msg: string) => { try { await fn(); await onDone(msg); } catch (e) { onError((e as Error).message); } };

  return (
    <div className="card">
      <h2 style={{ marginTop: 0 }}>{plant.name}</h2>
      <p className="muted" style={{ marginTop: 0 }}>
        {counts ? `${counts.order_lines} order lines · ${counts.lots} lots · ${counts.lead_records} lead time records` : ""}
        {merged.length > 0 && ` · merged in: ${merged.map((m) => m.name).join(", ")}`}
      </p>

      <h3>Plant code<HelpTip id="plantCode" /></h3>
      <div className="bar">
        <input value={code} onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ""))} style={{ width: 160 }} aria-label="Plant code" maxLength={12}
          disabled={!can("plant_rename", "edit")}
          onKeyDown={(e) => { if (e.key === "Enter" && code && code !== plant.code) run(() => api.fixPlant(plant.id, { code }), `Code changed to ${code}; ${plant.code} is kept as a former code.`); }} />
        {can("plant_rename", "edit") && <button className="btn" disabled={!code || code === plant.code}
          onClick={() => run(() => api.fixPlant(plant.id, { code }), `Code changed to ${code}; ${plant.code} is kept as a former code.`)}>Change code</button>}
        <span className="muted">New lots: {plant.code ?? code}-{String(new Date().getFullYear() % 100).padStart(2, "0")}-001, -002 …</span>
      </div>
      {(cat?.formerCodes ?? []).filter((f) => f.plant_id === plant.id).length > 0 && (
        <div className="muted" style={{ fontSize: 12 }}>Former codes (older lots still carry them; no other plant can use them): {(cat?.formerCodes ?? []).filter((f) => f.plant_id === plant.id).map((f) => f.code).join(", ")}</div>
      )}

      {can("growing_info", "view") && <GrowingInfoSection plantId={plant.id} plantName={plant.name} />}

      <h3>Accepted name</h3>
      <div className="bar">
        <input value={name} onChange={(e) => setName(e.target.value)} style={{ flex: 1, minWidth: 320 }} className={problem ? "invalid" : ""} aria-label="Accepted name"
          onKeyDown={(e) => { if (e.key === "Enter" && !problem && name.trim() !== plant.name) run(() => api.fixPlant(plant.id, { name }), `Renamed to ${name}; “${plant.name}” is kept as a former name.`); }} />
        <button className="btn primary" disabled={!!problem || name.trim() === plant.name}
          onClick={() => run(() => api.fixPlant(plant.id, { name }), `Renamed to ${name}; “${plant.name}” is kept as a former name.`)}>Rename</button>
      </div>
      {problem && <div className="muted" style={{ color: "#8a1f1f" }}>{problem}{fix && <> <button className="btn small" onClick={() => setName(fix)}>Use “{fix}”</button></>}</div>}
      <label className="check" style={{ display: "block", margin: "6px 0" }}>
        <input type="checkbox" checked={native} onChange={(e) => { const v = e.target.checked; setNative(v); run(() => api.fixPlant(plant.id, { is_native: v }), `${plant.name}: ${v ? "native" : "not native"}.`); }} /> Native
        <span className="muted"> (shown next to the name, never part of it)</span>
      </label>
      <div className="muted" style={{ fontSize: 12 }}>The old name is kept below as a former accepted name, so history and old records still find this plant.</div>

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

      <h3>Same plant as another record?</h3>
      <p className="muted" style={{ marginTop: 0 }}>Merging moves this plant's orders, lots, lead time records, Plant List sizes, growing info (only blanks get filled) and other names to the plant you pick. “{plant.name}” becomes one of its other names.</p>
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
    </div>
  );
}
