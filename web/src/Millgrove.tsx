// Millgrove: our own retail side's plug needs for the season, like the "Millgrove 2027" sheet in
// Liner Sales (Leah, Dec 18 2026). Every plant is listed (amounts often come later). Sales and growers
// type the rough number for the year and the monthly amounts (gallons, ready by the 1st); the
// status and what's allotted fill in by themselves from Allocate. Changed amounts stay flagged until
// someone presses "Dealt with". The amounts are Millgrove order lines, so Plug Program, To do and
// Allocate show them too (only the plants with amounts).
import { useEffect, useMemo, useState } from "react";
import { HelpTip } from "./help/Help.tsx";
import { can } from "./auth.ts";
import { api, fmtNum, type Lists, type Lot, type MillgrovePlant, type MillgroveView, type OrderLine } from "./api.ts";
import { Combo } from "./Combo.tsx";
import { Unit } from "./parts.tsx";
import { STATUS, effectiveStatus } from "../../shared/statuses.ts";
import { allocPlants, traysOf } from "./plants.ts";
import { lotSize } from "./Transplants.tsx";
import { usePref } from "./prefs.ts";
import { useAutoRefresh } from "./refresh.ts";
import { seasonStarting } from "./season.ts";
import { AddToTodo } from "./PlugProgram.tsx";

const MONTH_NAMES = ["Feb", "Mar", "Apr", "May", "Jun", "Additional"];
const CAT_ORDER: Record<string, number> = { Perennial: 0, Grass: 1, Groundcover: 2 };
/** One row: a plant (and product, when a plant has two rows, e.g. 1gal and 2gal). key = row id, or "p<plant id>" for amounts with no row yet. */
type Row = { key: string; plant_id: number; plant: string; product: string; category: string | null; info: MillgrovePlant | null };
const fmtInt = (n: number) => Math.round(n).toLocaleString("en-US");

export function Millgrove({ lists, reloadLists }: { lists: Lists; reloadLists: () => void }) {
  const [view, setView] = useState<MillgroveView | null>(null);
  const [allLines, setAllLines] = useState<OrderLine[]>([]);
  const [lots, setLots] = useState<Lot[]>([]);
  const [season, setSeason] = useState<number | undefined>(undefined);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [show, setShow] = usePref("millgrove", "show", "all");
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [adding, setAdding] = useState<OrderLine | null>(null);
  const [addPlant, setAddPlant] = useState("");
  const edit = can("millgrove", "edit");
  const canTodo = can("todo");

  const load = () => Promise.all([api.millgrove(season), api.orderLines(), api.lots()])
    .then(([v, l, t]) => { setView(v); setAllLines(l); setLots(t); })
    .catch((e) => setError(e.message));
  useEffect(() => { load(); }, [season]); // eslint-disable-line react-hooks/exhaustive-deps
  useAutoRefresh(load);

  const lineMap = useMemo(() => new Map(allLines.map((l) => [l.id, l])), [allLines]);
  /** Which row a line belongs to: its own row, else the plant's only (or plain) row, else a row of its own. */
  const rowKeyOf = useMemo(() => {
    const byPlant = new Map<number, MillgrovePlant[]>();
    for (const p of view?.plants ?? []) byPlant.set(p.plant_id, [...(byPlant.get(p.plant_id) ?? []), p]);
    return (l: OrderLine) => {
      if (l.millgrove_row_id) return String(l.millgrove_row_id);
      const rs = byPlant.get(l.plant_id ?? 0) ?? [];
      const r = rs.find((x) => x.product === "") ?? rs[0];
      return r ? String(r.id) : `p${l.plant_id}`;
    };
  }, [view]);
  /** Millgrove's line for a row and month (cancelled ones too: they can still carry a "changed" flag). */
  const byCell = useMemo(() => {
    const m = new Map<string, OrderLine>();
    for (const l of view?.lines ?? []) {
      const k = `${rowKeyOf(l)}|${l.target_date.slice(0, 10)}`;
      const had = m.get(k);
      if (!had || (had.cancelled && !l.cancelled)) m.set(k, l);
    }
    return m;
  }, [view, rowKeyOf]);
  const byCellIds = useMemo(() => new Set((view?.lines ?? []).map((l) => l.id)), [view]);
  /** Trays of each size allotted to a line, from the lots (Allocate decides these). */
  const allotted = useMemo(() => {
    const out = new Map<number, Map<string, number>>();
    for (const t of lots) {
      for (const a of t.allocations) {
        if (!a.order_line_id || !byCellIds.has(a.order_line_id)) continue;
        const tr = traysOf(t, allocPlants(t, a, lineMap));
        if (tr === null) continue;
        const sizes = out.get(a.order_line_id) ?? new Map<string, number>();
        const sz = lotSize(t) ?? "?";
        sizes.set(sz, (sizes.get(sz) ?? 0) + tr);
        out.set(a.order_line_id, sizes);
      }
    }
    return out;
  }, [lots, lineMap, byCellIds]);

  const rows: Row[] = useMemo(() => {
    if (!view) return [];
    const seen = new Map<string, Row>();
    for (const p of view.plants) seen.set(String(p.id), { key: String(p.id), plant_id: p.plant_id, plant: p.plant, product: p.product, category: p.category, info: p });
    for (const l of view.lines) {
      const k = rowKeyOf(l);
      if (l.plant_id && !seen.has(k)) seen.set(k, { key: k, plant_id: l.plant_id, plant: l.plant ?? "", product: "", category: null, info: null });
    }
    return [...seen.values()].sort((a, b) => (CAT_ORDER[a.category ?? ""] ?? 0) - (CAT_ORDER[b.category ?? ""] ?? 0) || a.plant.localeCompare(b.plant) || a.product.localeCompare(b.product));
  }, [view, rowKeyOf]);

  const months = view?.months ?? [];
  const qtyOf = (r: Row, m: string) => { const l = byCell.get(`${r.key}|${m}`); return l && !l.cancelled ? l.qty_plugs : 0; };
  const totalOf = (r: Row) => months.reduce((s, m) => s + qtyOf(r, m), 0);
  /** Why a row needs a look: the year doesn't add up, or an amount was changed. */
  const problem = (r: Row): string | null => {
    const total = totalOf(r);
    const i = r.info;
    if (i?.est_qty !== null && i?.est_qty !== undefined && i.est_qty !== total) return `Doesn't add up: the year says ${fmtInt(i.est_qty)}, the months add up to ${fmtInt(total)}.`;
    if (i?.est_word === "STOCK" && total > 0) return "Marked STOCK (not growing it this year) but it has amounts.";
    return null;
  };
  const changed = (r: Row) => months.some((m) => byCell.get(`${r.key}|${m}`)?.changed_at);

  const q = search.trim().toLowerCase();
  const shown = rows.filter((r) => {
    if (q && !r.plant.toLowerCase().includes(q) && !(r.info?.planning_notes ?? "").toLowerCase().includes(q) && !(r.info?.production_notes ?? "").toLowerCase().includes(q) && !(r.info?.supplier_note ?? "").toLowerCase().includes(q)) return false;
    if (show === "amounts") return totalOf(r) > 0;
    if (show === "look") return !!problem(r) || changed(r);
    return true;
  });
  const lookCount = rows.filter((r) => problem(r) || changed(r)).length;

  async function savePlant(r: Row, field: "est" | "planning_notes" | "production_notes" | "supplier_note", value: string, k: string) {
    const drop = () => setDraft((d) => { const n = { ...d }; delete n[k]; return n; });
    const old = field === "est" ? String(r.info?.est_qty ?? r.info?.est_word ?? "") : (r.info?.[field] ?? "");
    if (value.trim() === old.trim()) return drop();
    try {
      setError("");
      await api.saveMillgrovePlant({ season: view!.season, plant_id: r.plant_id, row_id: r.info?.id, [field]: value, expected_version: r.info?.row_version });
      await load();
    } catch (e) { setError((e as Error).message); }
    drop();
  }
  async function saveAmount(r: Row, m: string, value: string, k: string) {
    const drop = () => setDraft((d) => { const n = { ...d }; delete n[k]; return n; });
    const clean = value.replace(/,/g, "").trim();
    const before = qtyOf(r, m);
    if ((clean === "" ? 0 : Number(clean)) === before && /^\d*$/.test(clean)) return drop();
    try {
      setError("");
      const l = byCell.get(`${r.key}|${m}`);
      await api.saveMillgroveAmount({ season: view!.season, plant_id: r.plant_id, row_id: r.info?.id, month: m, qty: clean, expected_version: l?.row_version });
      await load();
    } catch (e) { setError((e as Error).message); }
    drop();
  }
  async function dealt(l: OrderLine) {
    try { await api.millgroveDealt(l.id); await load(); } catch (e) { setError((e as Error).message); }
  }
  async function addOne() {
    const id = Number(addPlant);
    if (!id) return;
    if (rows.some((r) => r.plant_id === id)) { setSearch(lists.plants.find((p) => p.id === id)?.name ?? ""); setAddPlant(""); return; }
    try { await api.saveMillgrovePlant({ season: view!.season, plant_id: id }); setAddPlant(""); await load(); } catch (e) { setError((e as Error).message); }
  }

  // Enter / arrows move like a spreadsheet; Escape puts the old value back.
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
  const box = (k: string, saved: string, ri: number, ci: number, onSave: (v: string) => void, props: Partial<React.InputHTMLAttributes<HTMLInputElement>> = {}) => (
    <input value={k in draft ? draft[k] : saved} data-cell={`${ri}:${ci}`} data-key={k} disabled={!edit} title={saved || undefined}
      onChange={(e) => setDraft((d) => ({ ...d, [k]: e.target.value }))} onFocus={(e) => e.target.select()}
      onBlur={(e) => { if (k in draft) onSave(e.target.value); }} onKeyDown={(e) => onKey(e, ri, ci)} {...props} />
  );

  const seasons = [...new Set([...(view?.seasons ?? []), view?.season ?? 0])].filter(Boolean).sort();
  const monthTotals = months.map((m) => rows.reduce((s, r) => s + qtyOf(r, m), 0));
  const plantOptions = useMemo(() => lists.plants.map((p) => ({ value: String(p.id), label: p.name })), [lists]);

  return (
    <>
      <h1>Millgrove<HelpTip id="millgroveHow" /></h1>
      <p className="sub">
        Millgrove's plug needs for the season, in <Unit of="plugs" /> (gallons), ready by the 1st of each month. Every plant is listed, so amounts can be added later.
        The status letter and the trays under each amount fill in from Allocate. Only plants with amounts show on Plug Program, To do and Allocate.
      </p>
      {error && <div className="banner err">{error}</div>}
      <div className="bar">
        <label>Search<input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Plant or notes" /></label>
        {seasons.length > 1 && can("past_seasons", "view") && (
          <label>Season<select value={view?.season ?? ""} onChange={(e) => setSeason(Number(e.target.value))}>
            {seasons.map((y) => <option key={y} value={y}>{seasonStarting(y).label}</option>)}
          </select></label>
        )}
        <div className="seg" role="group" aria-label="Show">
          {[["all", "All plants"], ["amounts", "With amounts"], ["look", `Needs a look${lookCount ? ` (${lookCount})` : ""}`]].map(([v, t]) => (
            <button key={v} type="button" className={show === v ? "on" : ""} aria-pressed={show === v} onClick={() => setShow(v)}>{t}</button>
          ))}
        </div>
        {edit && (
          <label>Add a plant<span style={{ display: "flex", gap: 6 }}>
            <Combo value={addPlant} options={plantOptions} onChange={setAddPlant} onEnter={addOne} ariaLabel="Add a plant" placeholder="Start typing" width={240} />
            <button type="button" className="btn" disabled={!addPlant} onClick={addOne}>Add</button>
          </span></label>
        )}
      </div>
      {!view && !error && <p>Loading…</p>}
      {view && (
        <div className="pp-wrap">
          <table className="pp mgp">
            <thead>
              <tr>
                <th className="stick">Plant</th>
                <th title="Rough number for the whole year, or STOCK (enough stock, not growing it), TBS (dividing gallons in winter) or ??">Year <Unit of="plugs" /><HelpTip id="millgroveYear" /></th>
                <th>Prop</th>
                <th>Planning notes</th>
                <th title="Plants per gallon (FLEX in Plant List Reference)">#/</th>
                {months.map((m, i) => <th key={m} className="mgm">{MONTH_NAMES[i]} <Unit of="plugs" /><div className="muted">{i < 5 ? `${MONTH_NAMES[i]} 1` : "Jul 1"}</div></th>)}
                <th>Total <Unit of="plugs" /></th>
                <th>Production notes</th>
                <th>Supplier</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((r, ri) => {
                const i = r.info;
                const total = totalOf(r);
                const prob = problem(r);
                const per = i ? i.per_plug ?? (i.prop === "s" ? i.per_seed ?? i.per_cutting : i.per_cutting ?? i.per_seed) : null;
                return (
                  <tr key={r.key} className={i?.est_word === "STOCK" || i?.est_word === "TBS" ? "mg-quiet" : ""}>
                    <td className="stick">{r.plant}{r.product && <span className="chip grow" style={{ marginLeft: 6 }}>{r.product}</span>}</td>
                    <td className="mg-est">{box(`${r.key}|est`, String(i?.est_qty ?? i?.est_word ?? ""), ri, 0, (v) => savePlant(r, "est", v, `${r.key}|est`), { inputMode: "text", "aria-label": `Year for ${r.plant}` })}</td>
                    <td className="c">{i?.prop ?? ""}</td>
                    <td className="mg-note">{box(`${r.key}|pn`, i?.planning_notes ?? "", ri, 1, (v) => savePlant(r, "planning_notes", v, `${r.key}|pn`), { "aria-label": `Planning notes for ${r.plant}` })}</td>
                    <td className="c">{per ? fmtNum(per) : ""}</td>
                    {months.map((m, mi) => {
                      const k = `${r.key}|${m}`;
                      const l = byCell.get(k);
                      const qty = qtyOf(r, m);
                      const eff = l && !l.cancelled ? effectiveStatus(l) : { code: null, auto: false };
                      const look = eff.code ? STATUS.get(eff.code) : undefined;
                      const sizes = l ? allotted.get(l.id) : undefined;
                      return (
                        <td key={m} className={`mg-amt ${l?.changed_at ? "changed" : ""}`}>
                          <div className="mg-in">
                            {box(k, qty ? String(qty) : "", ri, 2 + mi, (v) => saveAmount(r, m, v, k), { inputMode: "numeric", "aria-label": `${r.plant} ${MONTH_NAMES[mi]}` })}
                            {look && eff.code !== "-" && <span className="stchip" style={{ background: look.bg, color: look.fg }} title={look.label}>{eff.code}</span>}
                          </div>
                          {sizes && [...sizes].map(([size, tr]) => <div key={size} className="mg-tr">{fmtNum(tr)} {tr === 1 ? "tray" : "trays"} of {size}</div>)}
                          {l && qty > 0 && canTodo && <button type="button" className="mg-todo" onClick={() => setAdding(l)} title="Add this to a to-do list">+ to do</button>}
                          {l?.changed_at && (
                            <div className="mg-chg" title={`Changed by ${l.changed_by ?? "someone"}`}>
                              was {fmtInt(l.changed_from ?? 0)}
                              {edit && <button type="button" onClick={() => dealt(l)}>Dealt with</button>}
                            </div>
                          )}
                        </td>
                      );
                    })}
                    <td className={`tot ${prob ? "mg-off" : ""}`} title={prob ?? undefined}>{total ? fmtInt(total) : ""}{prob && <span className="chip warn" style={{ marginLeft: 4 }}>!</span>}</td>
                    <td className="mg-note">{box(`${r.key}|xn`, i?.production_notes ?? "", ri, 8, (v) => savePlant(r, "production_notes", v, `${r.key}|xn`), { "aria-label": `Production notes for ${r.plant}` })}</td>
                    <td className="mg-sup">{box(`${r.key}|sn`, i?.supplier_note ?? "", ri, 9, (v) => savePlant(r, "supplier_note", v, `${r.key}|sn`), { "aria-label": `Supplier for ${r.plant}` })}</td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot>
              <tr>
                <td className="stick"><b>Total</b></td><td colSpan={4}></td>
                {monthTotals.map((t, i) => <td key={i} className="tot">{fmtInt(t)}</td>)}
                <td className="tot">{fmtInt(monthTotals.reduce((a, b) => a + b, 0))}</td><td colSpan={2}></td>
              </tr>
            </tfoot>
          </table>
          {shown.length === 0 && <p className="muted" style={{ padding: 12 }}>{show === "look" ? "Nothing needs a look: every year adds up and no amounts were changed." : "No plants match."}</p>}
        </div>
      )}
      {adding && <AddToTodo line={adding} lines={allLines} lots={lots} lists={lists} reloadLists={reloadLists}
                            onClose={() => setAdding(null)} onAdded={() => { setAdding(null); load(); }} />}
    </>
  );
}

