// Order entry: replaces the Liner Sales "Add plug order" form. Keyboard only:
// customer, ship date, then spreadsheet-style lines (plant, size, plugs, prop, notes).
// Lines go onto the customer's existing order for that date if there is one.
import { useMemo, useRef, useState } from "react";
import { api, fmtDate, fmtNum, type Lists, type OrderLine } from "./api.ts";
import { Combo, DateBox, type ComboHandle, type Option } from "./Combo.tsx";
import { Modal } from "./parts.tsx";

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

export function NewOrder({ lists, lines, start, onClose, onSaved }: {
  lists: Lists; lines: OrderLine[]; start?: { customer_id: number; target_date: string } | null;
  onClose: () => void; onSaved: (msg: string) => void;
}) {
  const [customer, setCustomer] = useState(start ? String(start.customer_id) : "");
  const [date, setDate] = useState(start?.target_date ?? "");
  const [kind, setKind] = useState("");
  const [dateNote, setDateNote] = useState("");
  const [rows, setRows] = useState<Row[]>([blankRow()]);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const custRef = useRef<ComboHandle>(null);
  const dateRef = useRef<HTMLDivElement>(null);
  const plantRefs = useRef(new Map<number, ComboHandle>());

  const customers = useMemo<Option[]>(() => lists.customers.filter((c) => c.kind !== "marker").map((c) => ({ value: String(c.id), label: c.name })), [lists]);
  const plants = useMemo<Option[]>(() => lists.plants.map((p) => ({ value: String(p.id), label: p.name })), [lists]);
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
  /** Prop for a plant and size: Plant List first, then the last order for it. */
  function propFor(plantId: number, size: string): string {
    const ps = sizesBy.get(plantId)?.get(size);
    if (ps?.prop) return ps.prop.toLowerCase();
    const prev = [...lines].reverse().find((l) => l.plant_id === plantId && l.size === size && l.prop_method);
    return prev?.prop_method ?? "";
  }
  function perPlug(plantId: number, size: string, prop: string): string {
    const ps = sizesBy.get(plantId)?.get(size);
    if (!ps) return "";
    if (prop === "sp") return "1";
    // Some Plant List rows keep the number in the other column, so fall back to it.
    const v = prop === "c" ? ps.per_cutting ?? ps.per_seed : ps.per_seed ?? ps.per_cutting;
    return v === null || v === undefined ? "" : fmtNum(v);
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
    <Modal title="New order" onClose={onClose} wide>
      <div onKeyDown={(e) => {
        if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); save(e.shiftKey); }
      }}>
        <p className="muted" style={{ marginTop: 0 }}>
          Tab or Enter moves on. Plugs can be typed as trays: <b>5t</b> = 5 trays. Enter on the last box of a line starts a new line.
          <b> Ctrl+Enter</b> saves; <b>Ctrl+Shift+Enter</b> saves and starts another order.
        </p>
        {error && <div className="banner err">{error}</div>}
        <div className="grid" style={{ gridTemplateColumns: "2fr 1.2fr 1.2fr 2fr" }}>
          <label className="field">Customer
            <Combo ref={custRef} value={customer} options={customers} onChange={setCustomer} ariaLabel="Customer" placeholder="Start typing"
              onEnter={() => dateRef.current?.querySelector("input")?.focus()} />
          </label>
          <label className="field">Ship date
            <div ref={dateRef}><DateBox value={date} onChange={setDate} future ariaLabel="Ship date" onEnter={() => rows[0] && plantRefs.current.get(rows[0].key)?.focus()} /></div>
          </label>
          <label className="field">Date type
            <Combo value={kind || joining?.kind || ""} options={DATE_KINDS} onChange={setKind} ariaLabel="Date type" placeholder="f, w, a or n" />
          </label>
          <label className="field">Date note <span className="muted">(optional)</span>
            <input value={dateNote} onChange={(e) => setDateNote(e.target.value)} placeholder={joining?.note ?? "e.g. any time in April"} />
          </label>
        </div>
        {cust && theirs.length > 0 && (
          <div className="muted" style={{ margin: "8px 0" }}>
            {cust.name}'s orders:{" "}
            {theirs.map((t) => (
              <button key={t.date} className={`btn small ${t.date === date ? "primary" : ""}`} style={{ marginRight: 4 }} onClick={() => setDate(t.date)}>
                {fmtDate(t.date)} ({t.lines.length})
              </button>
            ))}
          </div>
        )}
        {joining && <div className="banner info">These lines will be added to {cust?.name}'s {fmtDate(date)} order, which has {joining.lines.length} lines already.</div>}

        <div className="scroll" style={{ marginTop: 10 }}>
          <table className="t order-entry" onKeyDown={(e) => {
            // Enter moves to the next box, like Tab (the Notes box starts a new line).
            const t = e.target as HTMLElement;
            if (e.key !== "Enter" || e.ctrlKey || e.metaKey || t.tagName !== "INPUT" || t.dataset.last) return;
            const boxes = [...e.currentTarget.querySelectorAll<HTMLInputElement>("input")];
            const i = boxes.indexOf(t as HTMLInputElement);
            e.preventDefault();
            setTimeout(() => { boxes[i + 1]?.focus(); boxes[i + 1]?.select(); }, 0);
          }}>
            <thead><tr><th>#</th><th style={{ minWidth: 300 }}>Plant</th><th>Size</th><th className="num">Plugs</th><th>Prop</th><th className="num" title="From Plant List Reference">#/ plug</th><th style={{ minWidth: 200 }}>Notes</th><th></th></tr></thead>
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
                        onChange={(v) => update(r.key, { plant: v })} ariaLabel={`Plant, line ${i + 1}`} placeholder="Start typing a plant" />
                      {dup && <div className="dupnote">Already on this order: {dup.qty_plugs.toLocaleString("en-US")} plugs</div>}
                    </td>
                    <td><Combo value={r.size} options={sizeOptions(pid)} onChange={(v) => update(r.key, { size: v })} ariaLabel={`Size, line ${i + 1}`} width={90} /></td>
                    <td className="num">
                      <input className={r.qty && q === null ? "invalid" : ""} value={r.qty} onChange={(e) => update(r.key, { qty: e.target.value })}
                        aria-label={`Plugs, line ${i + 1}`} style={{ width: 90, textAlign: "right" }} placeholder="144 or 2t" />
                      {q !== null && /t/i.test(r.qty) && <div className="muted" style={{ fontSize: 11 }}>{q.toLocaleString("en-US")} plugs</div>}
                    </td>
                    <td><Combo value={r.prop} options={PROPS} onChange={(v) => update(r.key, { prop: v })} ariaLabel={`Prop, line ${i + 1}`} width={70} /></td>
                    <td className="num muted">{pid ? perPlug(pid, r.size, r.prop) : ""}</td>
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
