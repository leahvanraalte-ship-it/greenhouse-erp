// Names to fix: plants whose names break the "Genus species- Cultivar" rule, plus plants
// and customers added while entering an order that still need a spelling check.
// Renaming a plant keeps its old name as an alias, so imports and searches still find it.
import { HelpTip } from "./help/Help.tsx";
import { useMemo, useState } from "react";
import { api, type Lists } from "./api.ts";
import { lookAlikes, plantNameProblem, suggestPlantName } from "./similar.ts";

type Item = { kind: "plant" | "customer"; id: number; name: string; problem: string | null; isNew: boolean; suggest: string; alike: string[]; native?: boolean };

/** How many names are waiting (cheap: for the tab label). */
export const namesToFixCount = (lists: Lists) =>
  lists.plants.filter((p) => p.needs_review || plantNameProblem(p.name)).length + lists.customers.filter((c) => c.needs_review).length;

export function namesToFix(lists: Lists): Item[] {
  const out: Item[] = [];
  for (const p of lists.plants) {
    const problem = plantNameProblem(p.name);
    if (!problem && !p.needs_review) continue;
    const others = lists.plants.filter((x) => x.id !== p.id);
    out.push({ kind: "plant", id: p.id, name: p.name, problem, isNew: !!p.needs_review, suggest: suggestPlantName(p.name) ?? p.name, native: p.is_native,
      alike: lookAlikes(p.name, others, (x) => [x.name], 0.8, 3).map((x) => x.item.name) });
  }
  for (const c of lists.customers) if (c.needs_review) {
    const others = lists.customers.filter((x) => x.id !== c.id);
    out.push({ kind: "customer", id: c.id, name: c.name, problem: null, isNew: true, suggest: c.name, alike: lookAlikes(c.name, others, (x) => [x.name], 0.7, 3).map((x) => x.item.name) });
  }
  return out.sort((a, b) => Number(b.isNew) - Number(a.isNew) || a.kind.localeCompare(b.kind) || a.name.localeCompare(b.name));
}

export function FixNames({ lists, reloadLists }: { lists: Lists; reloadLists: () => Promise<unknown> }) {
  const items = useMemo(() => namesToFix(lists), [lists]);
  const [typed, setTyped] = useState<Record<string, string>>({});
  const [error, setError] = useState("");
  const [done, setDone] = useState("");

  async function save(it: Item, keepAsIs = false) {
    const k = `${it.kind}:${it.id}`;
    const name = keepAsIs ? it.name : (typed[k] ?? it.suggest).trim();
    if (it.kind === "plant" && plantNameProblem(name)) return setError(`${name}: ${plantNameProblem(name)}`);
    try {
      setError("");
      const body = { name, needs_review: false };
      if (it.kind === "plant") await api.fixPlant(it.id, body); else await api.fixCustomer(it.id, body);
      setDone(name === it.name ? `${name} checked.` : `Renamed ${it.name} → ${name} (the old name still finds it).`);
      await reloadLists();
      // Move on to the next box.
      setTimeout(() => document.querySelector<HTMLInputElement>(".fixnames input")?.focus(), 50);
    } catch (e) { setError((e as Error).message); }
  }

  const [nativeNow, setNativeNow] = useState<Record<number, boolean>>({});
  async function setNative(it: Item, native: boolean) {
    setNativeNow((m) => ({ ...m, [it.id]: native })); // ticks at once; the list catches up after saving
    try { setError(""); await api.fixPlant(it.id, { is_native: native }); setDone(`${it.name}: ${native ? "native" : "not native"}.`); await reloadLists(); }
    catch (e) { setError((e as Error).message); }
  }

  return (
    <>
      <h1>Plant names to fix<HelpTip id="fixNamesHow" /></h1>
      <p className="sub">
        Plant names must be "Genus species- Cultivar" (genus capitalized, species lower case, a dash and a space before the cultivar; no brackets).
        Each row has a suggested name you can change. Enter saves it and moves to the next. Renamed plants keep their old name as an alias, so old spellings still find them.
      </p>
      {error && <div className="banner err">{error}</div>}
      {done && <div className="banner ok">{done}</div>}
      {items.length === 0 ? <p className="muted">Nothing to fix. 🎉</p> : (
        <div className="scroll">
          <table className="t fixnames">
            <thead><tr><th></th><th>Now</th><th>What's wrong</th><th style={{ minWidth: 340 }}>Fixed name</th><th>Native</th><th></th></tr></thead>
            <tbody>
              {items.map((it) => {
                const k = `${it.kind}:${it.id}`;
                const v = typed[k] ?? it.suggest;
                const p = it.kind === "plant" ? plantNameProblem(v) : null;
                return (
                  <tr key={k}>
                    <td><span className={`chip ${it.kind === "plant" ? "grow" : "none"}`}>{it.kind}</span></td>
                    <td><b>{it.name}</b>{it.alike.length > 0 && <div className="muted" style={{ fontSize: 12 }}>Looks like: {it.alike.join(", ")}</div>}</td>
                    <td style={{ maxWidth: 320, whiteSpace: "normal" }}>{it.problem ?? (it.isNew ? "Added while entering an order: check the spelling" : "")}</td>
                    <td>
                      <input value={v} onChange={(e) => setTyped({ ...typed, [k]: e.target.value })} style={{ width: "100%" }} className={p ? "invalid" : ""}
                        onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); save(it); } }} aria-label={`Fixed name for ${it.name}`} />
                      {p && <div className="muted" style={{ fontSize: 12, color: "#8a1f1f" }}>{p}</div>}
                    </td>
                    <td>{it.kind === "plant" && (
                      <label className="check"><input type="checkbox" checked={nativeNow[it.id] ?? !!it.native} onChange={(e) => setNative(it, e.target.checked)} aria-label={`${it.name} is native`} /> Native</label>)}</td>
                    <td style={{ whiteSpace: "nowrap" }}>
                      <button className="btn small primary" disabled={!!p} onClick={() => save(it)}>{v.trim() === it.name ? "It's right" : "Save name"}</button>
                      {!it.problem && v.trim() !== it.name && <> <button className="btn small" onClick={() => save(it, true)}>Keep as is</button></>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
