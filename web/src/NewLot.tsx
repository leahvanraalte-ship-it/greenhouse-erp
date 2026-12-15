// New lot entry row: type straight across like a spreadsheet row, never touching the mouse.
// Enter or Tab moves to the next box, Ctrl+Enter saves from anywhere, Ctrl+D copies the
// box's value from the last lot entered, Esc clears the row.
import { useEffect, useMemo, useRef, useState } from "react";
import { api, fmtDate, fmtNum, num, type Lists, type Lot, type OrderLine } from "./api.ts";
import { Combo, DateBox, type ComboHandle, type Option } from "./Combo.tsx";
import { useWork, workDate, workMode } from "./work.ts";

export const SIZES = ["18", "24", "32", "38", "50", "72", "102", "128", "288"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export const METHOD_OPTIONS: Option[] = [
  { value: "seed", label: "Seed", keys: "s" },
  { value: "cuttings", label: "Cuttings", keys: "c" },
  { value: "split", label: "Split", keys: "sp" },
];
export const sizeOptions: Option[] = SIZES.map((s) => ({ value: s, label: s }));

export function plantOptions(lists: Lists): Option[] {
  return lists.plants.map((p) => ({ value: String(p.id), label: p.name, hint: p.is_native ? "native" : undefined }));
}
export function supplierOptions(lists: Lists): Option[] {
  return lists.suppliers.map((s) => ({ value: String(s.id), label: s.code, hint: s.full_name === s.code ? undefined : s.full_name }));
}
export function locationOptions(lists: Lists): Option[] {
  return lists.locations.map((l) => ({ value: String(l.id), label: l.code, hint: l.holds_plugs ? undefined : l.kind, group: l.holds_plugs ? "Plug areas" : "Other areas" }));
}
/** Plants per plug for this plant at this size, from Plant List Reference. */
export function perPlug(lists: Lists, plantId: number | undefined, size: string, method: string): number | null {
  const ps = lists.plantSizes.find((x) => x.plant_id === plantId && x.size === size);
  if (!ps) return null;
  return num(method === "seed" ? ps.per_seed : ps.per_cutting) ?? num(ps.per_seed) ?? num(ps.per_cutting);
}

type Row = {
  plant: string; started: string; method: string; supplier: string; arrival: string; size: string;
  trays: string; perCell: string; location: string; forWho: string; notes: string;
};
const FIELDS: (keyof Row)[] = ["plant", "started", "method", "supplier", "arrival", "size", "trays", "perCell", "location", "forWho", "notes"];
const blankRow = (): Row => ({ plant: "", started: workDate(), method: workMode() === "cuttings" ? "cuttings" : "seed", supplier: "", arrival: "", size: "128", trays: "", perCell: "", location: "", forWho: "", notes: "" });

export function NewLotRow({ lists, lines, lastLot, focusSignal, onSaved }: {
  lists: Lists; lines: OrderLine[]; lastLot: Lot | null; focusSignal: number; onSaved: (lot: Lot) => void;
}) {
  const [row, setRow] = useState<Row>(blankRow);
  const [error, setError] = useState("");
  const [similar, setSimilar] = useState<Lot[] | null>(null);
  const [saving, setSaving] = useState(false);
  const refs = useRef<Partial<Record<keyof Row, ComboHandle | HTMLInputElement | null>>>({});
  const wrap = useRef<HTMLDivElement>(null);
  const set = (k: keyof Row, v: string) => { setRow((r) => ({ ...r, [k]: v })); setSimilar(null); setError(""); };

  const plant = lists.plants.find((p) => String(p.id) === row.plant);
  const isCuttings = row.method === "cuttings";
  const fieldsNow = FIELDS.filter((f) => f !== "arrival" || isCuttings);
  const focus = (k: keyof Row) => {
    const el = refs.current[k];
    if (el && "select" in el) { el.focus(); (el as HTMLInputElement).select(); } else el?.focus();
    if (!el) wrap.current?.querySelector<HTMLInputElement>(`[data-f="${k}"] input`)?.focus();
  };
  const next = (k: keyof Row) => () => {
    const i = fieldsNow.indexOf(k);
    if (i === fieldsNow.length - 1) save(); else focus(fieldsNow[i + 1]);
  };
  useEffect(() => { if (focusSignal) focus("plant"); }, [focusSignal]);
  // The work bar's date and job set the row's start date and method.
  const work = useWork();
  useEffect(() => { setRow((r) => ({ ...r, started: work.date })); }, [work.date]);
  useEffect(() => {
    if (work.mode === "seeding") { setRow((r) => ({ ...r, method: "seed", size: r.method === "seed" ? r.size : "128", arrival: "" })); setTimeout(() => focus("plant"), 0); }
    if (work.mode === "cuttings") { setRow((r) => ({ ...r, method: "cuttings" })); setTimeout(() => focus("plant"), 0); }
  }, [work.mode]);

  const suggestedPer = perPlug(lists, plant?.id, row.size, row.method);

  const arrivalOptions = useMemo<Option[]>(() => {
    const d = new Date();
    return Array.from({ length: 16 }, (_, i) => {
      const x = new Date(d.getFullYear(), d.getMonth() + i - 4, 1);
      return { value: x.toLocaleDateString("en-CA"), label: `${MONTHS[x.getMonth()]} ${x.getFullYear()}`, keys: MONTHS[x.getMonth()].toLowerCase() };
    });
  }, []);

  const forOptions = useMemo<Option[]>(() => {
    const open = lines.filter((l) => plant && l.plant_id === plant.id && !l.cancelled);
    return [
      { value: "", label: "Extras (no order yet)", keys: "x extras" },
      ...open.map((l) => {
        const left = Math.max(l.qty_plugs - (num(l.shipped_plugs) ?? 0) - (num(l.plugs_covered) ?? 0), 0);
        return { value: `line:${l.id}`, label: `${l.customer}, ${fmtDate(l.target_date)}, ${l.size}`, hint: `needs ${fmtNum(left)} plugs`, group: "Orders for this plant" };
      }),
      ...lists.customers.map((c) => ({ value: `cust:${c.id}`, label: c.name, group: "Customer, no specific order" })),
    ];
  }, [lines, plant, lists.customers]);

  /** Ctrl+D: copy this box from the last lot entered. */
  function copyDown(k: keyof Row) {
    const l = lastLot;
    if (!l) return;
    const sup = lists.suppliers.find((s) => s.code === l.supplier);
    const v: Partial<Row> = {
      plant: l.plant_id ? String(l.plant_id) : "", started: l.started_on ?? "", method: l.method ?? "", supplier: sup ? String(sup.id) : "",
      arrival: l.supplier_month ?? "", size: l.initial_size ?? "", trays: l.flats ? String(Number(l.flats)) : "",
      perCell: l.start_per_cell ? String(Number(l.start_per_cell)) : "", location: l.location_id ? String(l.location_id) : "", notes: l.notes ?? "",
    };
    if (k in v) set(k, v[k] ?? "");
  }

  async function save(force = false) {
    setError("");
    if (!plant) { focus("plant"); return setError("Pick a plant. Start typing its name."); }
    if (!row.started) { focus("started"); return setError("Enter the start date."); }
    if (!(Number(row.trays) > 0)) { focus("trays"); return setError("How many trays?"); }
    if (isCuttings && row.supplier && !row.arrival) { focus("arrival"); return setError("Pick the month the cuttings arrived, so everyone can see it."); }
    if (!force && similar === null) {
      const found = await api.similarLots(plant.id, row.started, row.size).catch(() => []);
      if (found.length) { setSimilar(found); return; }
    }
    const [kind, id] = row.forWho.split(":");
    setSaving(true);
    try {
      const lot = await api.createLot({
        plant_id: plant.id, started_on: row.started, method: row.method || null, supplier_id: row.supplier ? Number(row.supplier) : null,
        supplier_month: isCuttings && row.arrival ? row.arrival : null, initial_size: row.size, flats: Number(row.trays),
        per_cell: row.perCell ? Number(row.perCell) : suggestedPer, location_id: row.location ? Number(row.location) : null, notes: row.notes || null,
        order_line_id: kind === "line" ? Number(id) : null, customer_id: kind === "cust" ? Number(id) : null,
      });
      // Keep what's usually the same for a day's planting; clear the rest.
      setRow((r) => ({ ...blankRow(), started: r.started, method: r.method, supplier: r.supplier, arrival: r.arrival, size: r.size, location: r.location }));
      setSimilar(null);
      onSaved(lot);
      setTimeout(() => focus("plant"), 0);
    } catch (e) { setError((e as Error).message); } finally { setSaving(false); }
  }

  function onKeyDown(e: React.KeyboardEvent) {
    const k = (e.target as HTMLElement).closest<HTMLElement>("[data-f]")?.dataset.f as keyof Row | undefined;
    if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); save(similar !== null); return; }
    if (e.key.toLowerCase() === "d" && (e.ctrlKey || e.metaKey) && k) { e.preventDefault(); copyDown(k); return; }
    if (e.key === "Escape" && !e.defaultPrevented) {
      e.preventDefault();
      setRow((r) => ({ ...blankRow(), started: r.started, method: r.method, supplier: r.supplier, arrival: r.arrival, size: r.size, location: r.location }));
      setSimilar(null); setError(""); focus("plant");
    }
  }

  const cell = (k: keyof Row, label: string, el: React.ReactNode, w: number | string) => (
    <label className="nl-cell" data-f={k} style={{ width: w }}>
      <span>{label}</span>{el}
    </label>
  );
  const numBox = (k: "trays" | "perCell", placeholder?: string) => (
    <input ref={(el) => { refs.current[k] = el; }} inputMode="decimal" value={row[k]} placeholder={placeholder}
      onChange={(e) => set(k, e.target.value.replace(/[^0-9.]/g, ""))}
      onFocus={(e) => e.target.select()}
      onKeyDown={(e) => { if (e.key === "Enter" && !e.ctrlKey && !e.metaKey) { e.preventDefault(); next(k)(); } }} />
  );
  const combo = (k: keyof Row, options: Option[], placeholder?: string) => (
    <Combo ref={(h) => { refs.current[k] = h; }} value={row[k]} options={options} onChange={(v) => set(k, v)} onEnter={next(k)} placeholder={placeholder} ariaLabel={k} />
  );

  return (
    <div className="nl" ref={wrap} onKeyDown={onKeyDown}>
      <div className="nl-head">
        <b>New lot</b>
        <span className="muted">Enter or Tab: next box · Ctrl+Enter: save · Ctrl+D: copy from the last lot · Esc: clear · Alt+↓: show the list</span>
      </div>
      <div className="nl-row">
        {cell("plant", "Plant", combo("plant", useMemo(() => plantOptions(lists), [lists]), "Start typing, e.g. aqu can"), 250)}
        {cell("started", "Started", <DateBox value={row.started} onChange={(v) => set("started", v)} onEnter={next("started")} ariaLabel="Started" />, 115)}
        {cell("method", "Method", combo("method", METHOD_OPTIONS), 100)}
        {cell("supplier", "Supplier", combo("supplier", useMemo(() => [{ value: "", label: "Not recorded" }, ...supplierOptions(lists)], [lists])), 120)}
        {isCuttings && cell("arrival", "Arrived", combo("arrival", arrivalOptions, "Month"), 100)}
        {cell("size", "Size", combo("size", sizeOptions), 70)}
        {cell("trays", "Trays", numBox("trays"), 70)}
        {cell("perCell", "#/cell", numBox("perCell", suggestedPer !== null ? String(suggestedPer) : ""), 65)}
        {cell("location", "Where", combo("location", useMemo(() => [{ value: "", label: "Not recorded" }, ...locationOptions(lists)], [lists])), 100)}
        {cell("forWho", "Grown for", combo("forWho", forOptions), 180)}
        {cell("notes", "Notes", <input ref={(el) => { refs.current.notes = el; }} value={row.notes} onChange={(e) => set("notes", e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter" && !e.ctrlKey) { e.preventDefault(); save(similar !== null); } }} />, 150)}
        <button className="btn primary small nl-save" disabled={saving} onClick={() => save(similar !== null)}>Save</button>
      </div>
      {plant && suggestedPer !== null && !row.perCell && <div className="muted nl-tip">#/cell left blank uses {fmtNum(suggestedPer)} from the Plant List for {row.size}s.</div>}
      {error && <div className="banner err nl-msg">{error}</div>}
      {similar && (
        <div className="banner info nl-msg">
          This looks like a lot that's already entered: {similar.map((s) => `${s.lot_code} (${s.plant}, ${s.initial_size}s × ${fmtNum(s.flats)}, started ${fmtDate(s.started_on)}, by ${s.created_by ?? "import"})`).join("; ")}.
          {" "}Press <kbd>Ctrl</kbd>+<kbd>Enter</kbd> again to save it anyway, or <kbd>Esc</kbd> to clear.
        </div>
      )}
    </div>
  );
}
