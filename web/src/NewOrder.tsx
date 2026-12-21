// Order entry: replaces the Liner Sales "Add plug order" form. Keyboard only:
// customer, ship date, then spreadsheet-style lines (plant, size, plugs, prop, notes).
// Lines go onto the customer's existing order for that date if there is one.
import { HelpTip } from "./help/Help.tsx";
import { can } from "./auth.ts";
import { useMemo, useRef, useState } from "react";
import { api, fmtDate, fmtNum, type Lists, type Lot, type OrderLine } from "./api.ts";
import { lookAlikes, plantNameProblem, suggestPlantName } from "./similar.ts";
import { Combo, DateBox, type ComboHandle, type Option } from "./Combo.tsx";
import { Modal, OtherUnit, Unit } from "./parts.tsx";

const SIZES = ["72", "50", "38", "32", "24", "18", "128", "288", "FLEX"];
const PROPS: Option[] = [
  { value: "s", label: "s", hint: "seed", keys: "s seed" },
  { value: "c", label: "c", hint: "cuttings", keys: "c cuttings" },
  { value: "b", label: "b", hint: "both (seed or cuttings)", keys: "b both" },
  { value: "sp", label: "sp", hint: "split", keys: "sp split" },
];
const DATE_KINDS: Option[] = [
  { value: "fixed", label: "Fixed date", keys: "f" },
  { value: "window", label: "Window", keys: "w" },
  { value: "after frost", label: "After last frost", keys: "a" },
  { value: "not set", label: "Not set", keys: "n" },
];

type Row = { key: number; plant: string; size: string; qty: string; prop: string; notes: string };
let nextKey = 1;
const blankRow = (size = "72"): Row => ({ key: nextKey++, plant: "", size, qty: "", prop: "", notes: "" });

/** Plugs typed as a number, or as trays: "5t" or "5 trays" = 5 trays of the size. */
export function parseQty(text: string, size: string): number | null {
  const s = text.trim().toLowerCase().replace(/,/g, "");
  if (!s) return null;
  const m = s.match(/^(\d+(?:\.\d+)?)\s*(t|tr|tray|trays)?$/);
  if (!m) return null;
  const n = Number(m[1]);
  if (m[2]) { const cells = /^\d+$/.test(size) ? Number(size) : null; return cells ? Math.round(n * cells) : null; }
  return Number.isInteger(n) ? n : null;
}

type Adding = { kind: "plant" | "customer"; text: string; rowKey?: number };
const METHOD_PROP: Record<string, string> = { seed: "s", cuttings: "c", split: "sp" };

export function NewOrder({ lists, lines, lots, reloadLists, start, onClose, onSaved }: {
  lists: Lists; lines: OrderLine[]; lots: Lot[]; reloadLists: () => Promise<unknown>; start?: { customer_id: number; target_date: string } | null;
  onClose: () => void; onSaved: (msg: string) => void;
}) {
  const [customer, setCustomer] = useState(start ? String(start.customer_id) : "");
  const [date, setDate] = useState(start?.target_date ?? "");
  const [kind, setKind] = useState("");
  const [dateNote, setDateNote] = useState("");
  const [rows, setRows] = useState<Row[]>([blankRow()]);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [adding, setAdding] = useState<Adding | null>(null);
  const custRef = useRef<ComboHandle>(null);
  const dateRef = useRef<HTMLDivElement>(null);
  const plantRefs = useRef(new Map<number, ComboHandle>());

  const customers = useMemo<Option[]>(() => lists.customers.filter((c) => c.kind !== "marker").map((c) => ({ value: String(c.id), label: c.name, hint: c.needs_review ? "new, to check" : undefined })), [lists]);
  const aliasesOf = useMemo(() => {
    const m = new Map<number, string[]>();
    for (const a of lists.plantAliases ?? []) m.set(a.plant_id, [...(m.get(a.plant_id) ?? []), a.alias]);
    return m;
  }, [lists]);
  const plants = useMemo<Option[]>(() => lists.plants.map((p) => ({ value: String(p.id), label: p.name, keys: (aliasesOf.get(p.id) ?? []).join(" "), hint: p.needs_review ? "new, to check" : undefined })), [lists, aliasesOf]);
  const sizesBy = useMemo(() => {
    const m = new Map<number, Map<string, Lists["plantSizes"][number]>>();
    for (const s of lists.plantSizes) { if (!m.has(s.plant_id)) m.set(s.plant_id, new Map()); m.get(s.plant_id)!.set(s.size, s); }
    return m;
  }, [lists]);
  const cust = lists.customers.find((c) => String(c.id) === customer);

  // The customer's open orders, and the one these lines will join.
  const theirs = useMemo(() => {
    const m = new Map<string, { date: string; lines: OrderLine[]; kind: string; note: string | null }>();
    for (const l of lines) if (cust && l.customer_id === cust.id && l.shipment_status !== "cancelled") {
      if (!m.has(l.target_date)) m.set(l.target_date, { date: l.target_date, lines: [], kind: l.date_kind, note: l.date_note });
      m.get(l.target_date)!.lines.push(l);
    }
    return [...m.values()].sort((a, b) => a.date.localeCompare(b.date));
  }, [lines, cust]);
  const joining = theirs.find((x) => x.date === date);

  const sizeOptions = (plantId: number | null): Option[] => {
    const own = plantId ? [...(sizesBy.get(plantId)?.keys() ?? [])] : [];
    const all = [...new Set([...own, ...SIZES])];
    return all.map((s) => ({ value: s, label: s, hint: own.includes(s) ? "in Plant List" : undefined }));
  };
  /** Prop for a plant and size: Plant List first, then past orders, then how its lots were started. */
  function propFor(plantId: number, size: string): string {
    const ps = sizesBy.get(plantId)?.get(size);
    if (ps?.prop) return ps.prop.toLowerCase();
    const past = [...lines].reverse();
    const prev = past.find((l) => l.plant_id === plantId && l.size === size && l.prop_method) ?? past.find((l) => l.plant_id === plantId && l.prop_method);
    if (prev?.prop_method) return prev.prop_method;
    const other = [...(sizesBy.get(plantId)?.values() ?? [])].find((x) => x.prop);
    if (other?.prop) return other.prop.toLowerCase();
    const lot = [...lots].filter((t) => t.plant_id === plantId && t.method).sort((a, b) => (b.started_on ?? "").localeCompare(a.started_on ?? ""))[0];
    return lot?.method ? METHOD_PROP[lot.method] ?? "" : "";
  }
  /** #/ per plug: this size in the Plant List, else another size of the plant, else what its lots were started at. */
  function perPlug(plantId: number, size: string, prop: string): { v: string; from?: string } {
    if (prop === "sp") return { v: "1" };
    // Some Plant List rows keep the number in the other column, so fall back to it.
    const pick = (ps: Lists["plantSizes"][number] | undefined) => (ps ? (prop === "c" ? ps.per_cutting ?? ps.per_seed : ps.per_seed ?? ps.per_cutting) : null);
    const own = pick(sizesBy.get(plantId)?.get(size));
    if (own !== null && own !== undefined) return { v: fmtNum(own) };
    for (const [sz, ps] of sizesBy.get(plantId) ?? []) { const x = pick(ps); if (x !== null && x !== undefined) return { v: fmtNum(x), from: `Plant List, ${sz}` }; }
    const lot = [...lots].filter((t) => t.plant_id === plantId && Number(t.start_per_cell ?? t.per_cell) > 0).sort((a, b) => (b.started_on ?? "").localeCompare(a.started_on ?? ""))[0];
    if (lot) return { v: fmtNum(lot.start_per_cell ?? lot.per_cell), from: `started at this in ${lot.lot_code}` };
    return { v: "" };
  }
  const dupOf = (r: Row) => {
    if (!r.plant || !date) return null;
    return joining?.lines.find((l) => !l.cancelled && String(l.plant_id) === r.plant && l.size === r.size) ?? null;
  };

  const update = (key: number, patch: Partial<Row>) => setRows((rs) => rs.map((r) => {
    if (r.key !== key) return r;
    const n = { ...r, ...patch };
    // A new plant or size fills in the prop (it can still be changed).
    if ((patch.plant !== undefined || patch.size !== undefined) && n.plant) n.prop = propFor(Number(n.plant), n.size) || n.prop;
    return n;
  }));
  function addRowAfter(key: number) {
    const i = rows.findIndex((r) => r.key === key);
    if (i === rows.length - 1) {
      const nr = blankRow(rows[i].size);
      setRows([...rows, nr]);
      setTimeout(() => plantRefs.current.get(nr.key)?.focus(), 0);
    } else plantRefs.current.get(rows[i + 1].key)?.focus();
  }
  const removeRow = (key: number) => setRows((rs) => (rs.length === 1 ? [blankRow()] : rs.filter((r) => r.key !== key)));

  const filled = rows.filter((r) => r.plant || r.qty.trim());
  const totalPlugs = filled.reduce((s, r) => s + (parseQty(r.qty, r.size) ?? 0), 0);

  async function save(another: boolean) {
    setError("");
    if (!customer) { custRef.current?.focus(); return setError("Pick the customer."); }
    if (!date) return setError("Type the ship date.");
    if (!filled.length) return setError("Add at least one line.");
    for (const [i, r] of filled.entries()) {
      if (!r.plant) return setError(`Line ${i + 1}: pick the plant.`);
      if (parseQty(r.qty, r.size) === null) return setError(`Line ${i + 1}: type the plugs (or trays, like 5t).`);
    }
    const dups = filled.filter(dupOf);
    if (dups.length && !window.confirm(`${dups.length} line${dups.length === 1 ? " is" : "s are"} already on this order (same plant and size). Add anyway?`)) return;
    setSaving(true);
    try {
      const res = await api.createOrder({
        customer_id: Number(customer), target_date: date, date_kind: kind || undefined, date_note: dateNote || null,
        lines: filled.map((r) => ({ plant_id: Number(r.plant), size: r.size, qty_plugs: parseQty(r.qty, r.size), prop_method: r.prop || null, production_notes: r.notes || null })),
      });
      const msg = `Saved: ${cust?.name}, ships ${fmtDate(date)}, ${filled.length} line${filled.length === 1 ? "" : "s"} (${totalPlugs.toLocaleString("en-US")} plugs)${res.new_shipment ? "" : ", added to the existing order"}.`;
      if (another) {
        setRows([blankRow()]); setCustomer(""); setDate(""); setKind(""); setDateNote("");
        setError(""); onSaved(msg);
        setTimeout(() => custRef.current?.focus(), 0);
      } else { onSaved(msg); onClose(); }
    } catch (e) { setError((e as Error).message); }
    setSaving(false);
  }

  return (
    <Modal title="New order" onClose={onClose} wide help="newOrder">
      <div onKeyDown={(e) => {
        if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); save(e.shiftKey); }
      }}>
        <p className="muted" style={{ marginTop: 0 }}>
          Quantities are in <Unit of="plugs" />. To type trays instead, add a t: <b>5t</b> = 5 trays of the line's size. The other unit shows under the box.
        </p>
        {error && <div className="banner err">{error}</div>}
        <div className="grid" style={{ gridTemplateColumns: "2fr 1.2fr 1.2fr 2fr" }}>
          <label className="field">Customer
            <Combo ref={custRef} value={customer} options={customers} onChange={setCustomer} ariaLabel="Customer" placeholder="Start typing"
              onCreate={can("add_on_the_spot") ? (text) => setAdding({ kind: "customer", text }) : undefined} createLabel="new customer"
              onEnter={() => dateRef.current?.querySelector("input")?.focus()} />
          </label>
          <label className="field">Ship date
            <div ref={dateRef}><DateBox value={date} onChange={setDate} future ariaLabel="Ship date" onEnter={() => rows[0] && plantRefs.current.get(rows[0].key)?.focus()} /></div>
            {cust && theirs.length > 0 && (
              <span className="their-dates">
                Already has:{" "}
                {theirs.map((t) => (
                  <button key={t.date} tabIndex={-1} className={`linkish ${t.date === date ? "on" : ""}`} onClick={(e) => { e.preventDefault(); setDate(t.date); }}>
                    {fmtDate(t.date).replace(/, \d{4}$/, "")} ({t.lines.length})
                  </button>
                ))}
              </span>
            )}
          </label>
          <label className="field" title="Fixed = ships that day; Window = around then (say the range in the note); After last frost; Not set"><span>Date type<HelpTip id="ordersDateType" /></span>
            <Combo value={kind || joining?.kind || ""} options={DATE_KINDS} onChange={setKind} ariaLabel="Date type" placeholder="f, w, a or n" />
          </label>
          <label className="field">Date note <span className="muted">(optional)</span>
            <input value={dateNote} onChange={(e) => setDateNote(e.target.value)} placeholder={joining?.note ?? "e.g. any time in April"} />
          </label>
        </div>
        {adding && (
          <AddNew lists={lists} adding={adding} aliasesOf={aliasesOf} onCancel={() => setAdding(null)}
            onPicked={async (id, isNew) => {
              if (isNew) await reloadLists();
              if (adding.kind === "customer") { setCustomer(String(id)); setTimeout(() => dateRef.current?.querySelector("input")?.focus(), 0); }
              else if (adding.rowKey) { update(adding.rowKey, { plant: String(id) }); setTimeout(() => plantRefs.current.get(adding.rowKey!)?.focus(), 0); }
              setAdding(null);
            }} />
        )}
        {joining && <div className="banner info">These lines will be added to {cust?.name}'s {fmtDate(date)} order, which has {joining.lines.length} lines already.</div>}

        <div className="scroll" style={{ marginTop: 10 }}>
          <table className="t order-entry" onKeyDown={(e) => {
            // Like a spreadsheet: Enter moves to the next box (like Tab; the Notes box starts a new line).
            // Left arrow at the start of a box goes back one box, right arrow at the end goes on one.
            const t = e.target as HTMLElement;
            if (t.tagName !== "INPUT" || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
            const box = t as HTMLInputElement;
            const boxes = [...e.currentTarget.querySelectorAll<HTMLInputElement>("input")];
            const i = boxes.indexOf(box);
            const go = (j: number) => { e.preventDefault(); setTimeout(() => { boxes[j]?.focus(); boxes[j]?.select(); }, 0); };
            const all = box.selectionStart === 0 && box.selectionEnd === box.value.length;
            const listOpen = box.getAttribute("aria-expanded") === "true"; // a pick list is showing: arrows belong to it
            if (e.key === "Enter" && !t.dataset.last) return go(i + 1);
            if (listOpen) return;
            if (e.key === "ArrowLeft" && i > 0 && (all || (box.selectionStart === 0 && box.selectionEnd === 0))) return go(i - 1);
            if (e.key === "ArrowRight" && i < boxes.length - 1 && (all || (box.selectionStart === box.value.length && box.selectionEnd === box.value.length))) return go(i + 1);
          }}>
            <thead><tr><th>#</th><th style={{ minWidth: 300 }}>Plant</th><th>Size</th><th className="num">Qty <Unit of="plugs" /></th><th>Prop</th><th className="num" title="From Plant List Reference">#/ plug</th><th style={{ minWidth: 200 }}>Notes</th><th></th></tr></thead>
            <tbody>
              {rows.map((r, i) => {
                const pid = r.plant ? Number(r.plant) : null;
                const q = parseQty(r.qty, r.size);
                const dup = dupOf(r);
                return (
                  <tr key={r.key} className={dup ? "dup" : ""}>
                    <td className="muted">{i + 1}</td>
                    <td>
                      <Combo ref={(h) => { if (h) plantRefs.current.set(r.key, h); else plantRefs.current.delete(r.key); }} value={r.plant} options={plants}
                        onChange={(v) => update(r.key, { plant: v })} ariaLabel={`Plant, line ${i + 1}`} placeholder="Start typing a plant"
                        onCreate={can("add_on_the_spot") ? (text) => setAdding({ kind: "plant", text, rowKey: r.key }) : undefined} createLabel="new plant" />
                      {dup && <div className="dupnote">Already on this order: {dup.qty_plugs.toLocaleString("en-US")} plugs</div>}
                    </td>
                    <td><Combo value={r.size} options={sizeOptions(pid)} onChange={(v) => update(r.key, { size: v })} ariaLabel={`Size, line ${i + 1}`} width={90} /></td>
                    <td className="num">
                      <input className={r.qty && q === null ? "invalid" : ""} value={r.qty} onChange={(e) => update(r.key, { qty: e.target.value })}
                        aria-label={`Plugs, line ${i + 1}`} style={{ width: 90, textAlign: "right" }} placeholder="144 or 2t" />
                      <OtherUnit plugs={q} size={r.size} typedTrays={/t/i.test(r.qty)} />
                    </td>
                    <td><Combo value={r.prop} options={PROPS} onChange={(v) => update(r.key, { prop: v })} ariaLabel={`Prop, line ${i + 1}`} width={70} /></td>
                    <td className="num muted">{pid ? (() => { const x = perPlug(pid, r.size, r.prop); return x.from ? <i title={`From past records: ${x.from}`}>{x.v}*</i> : x.v; })() : ""}</td>
                    <td>
                      <input data-last="1" value={r.notes} onChange={(e) => update(r.key, { notes: e.target.value })} aria-label={`Notes, line ${i + 1}`} style={{ width: "100%" }}
                        onKeyDown={(e) => { if (e.key === "Enter" && !e.ctrlKey && !e.metaKey) { e.preventDefault(); addRowAfter(r.key); } }} />
                    </td>
                    <td><button className="btn small" tabIndex={-1} title="Remove this line" onClick={() => removeRow(r.key)}>×</button></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <div className="row-end" style={{ justifyContent: "space-between", alignItems: "center" }}>
          <span className="muted">{filled.length} line{filled.length === 1 ? "" : "s"} · {totalPlugs.toLocaleString("en-US")} plugs</span>
          <span>
            <button className="btn" onClick={() => setRows([...rows, blankRow(rows[rows.length - 1]?.size)])}>+ Line</button>{" "}
            <button className="btn" onClick={onClose}>Close</button>{" "}
            <button className="btn" disabled={saving} onClick={() => save(true)}>Save and start another</button>{" "}
            <button className="btn primary" disabled={saving} onClick={() => save(false)}>Save order</button>
          </span>
        </div>
      </div>
    </Modal>
  );
}

/** Adds a plant or customer on the spot, after showing look-alike names that may be the same one misspelled. */
function AddNew({ lists, adding, aliasesOf, onCancel, onPicked }: {
  lists: Lists; adding: Adding; aliasesOf: Map<number, string[]>; onCancel: () => void; onPicked: (id: number, isNew: boolean) => void;
}) {
  const plant = adding.kind === "plant";
  const [name, setName] = useState(adding.text);
  const [native, setNative] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const alikes = useMemo(() => plant
    ? lookAlikes(name, lists.plants, (p) => [p.name, ...(aliasesOf.get(p.id) ?? [])]).map((x) => ({ id: x.item.id, name: x.item.name, via: x.matched !== x.item.name ? x.matched : "", score: x.score }))
    : lookAlikes(name, lists.customers, (c) => [c.name], 0.7).map((x) => ({ id: x.item.id, name: x.item.name, via: "", score: x.score })), [name, plant, lists, aliasesOf]);
  const problem = plant ? plantNameProblem(name) : null;
  const fixed = plant ? suggestPlantName(name) : null;
  const first = useRef<HTMLInputElement>(null);
  async function add() {
    setBusy(true); setError("");
    try {
      const row = plant ? await api.addPlant({ name, is_native: native }) : await api.addCustomer({ name });
      onPicked(row.id, true);
    } catch (e) { setError((e as Error).message); }
    setBusy(false);
  }
  return (
    <div className="addnew" onKeyDown={(e) => { if (e.key === "Escape") { e.stopPropagation(); onCancel(); } }}>
      <b>Add a new {plant ? "plant" : "customer"}</b>
      {error && <div className="banner err">{error}</div>}
      <div className="bar" style={{ marginTop: 6 }}>
        <label style={{ flex: 1 }}>Name<input ref={first} autoFocus value={name} onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter" && !e.ctrlKey) { e.preventDefault(); e.stopPropagation(); if (problem) return; if (!alikes.length || window.confirm(`Add "${name}" even though it looks like ${alikes[0].name}?`)) add(); } }} /></label>
        {plant && <label className="check"><input type="checkbox" checked={native} onChange={(e) => setNative(e.target.checked)} /> Native</label>}
      </div>
      {problem && (
        <div className="banner err" style={{ margin: "6px 0" }}>
          {problem}{fixed && <> <button className="btn small" onClick={() => setName(fixed)}>Use “{fixed}”</button></>}
        </div>
      )}
      {alikes.length > 0 ? (
        <div style={{ marginTop: 6 }}>
          <span className="chip warn">Looks like {alikes.length === 1 ? "this one" : "one of these"}. Is it a misspelling?</span>
          <div style={{ marginTop: 4 }}>
            {alikes.map((a) => (
              <button key={a.id} className="btn small" style={{ margin: "0 6px 4px 0" }} onClick={() => onPicked(a.id, false)}>
                Use {a.name}{a.via ? ` (old spelling: ${a.via})` : ""}
              </button>
            ))}
          </div>
        </div>
      ) : <div className="muted" style={{ marginTop: 4 }}>No similar {plant ? "plants" : "customers"} found.</div>}
      <div className="row-end" style={{ marginTop: 6 }}>
        <button className="btn" onClick={onCancel}>Cancel</button>
        <button className="btn primary" disabled={busy || name.trim().length < 2 || !!problem} onClick={add}>Add {plant ? "plant" : "customer"}{alikes.length ? " anyway" : ""}</button>
      </div>
      <div className="muted" style={{ fontSize: 12 }}>It's added right away and marked "new, to check" so someone can confirm the spelling{plant ? " and fill in its Plant List sizes" : ""} later.</div>
    </div>
  );
}
