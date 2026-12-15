// Ship this order: one screen for the whole shipment. Each line starts filled with what's
// left to ship; untick a line or type a smaller number for a partial shipment.
// On save, the plugs come off the lots allotted to each line (oldest lot first).
//   ↑ ↓ move between lines · Space ticks / unticks · Ctrl+Enter ships
import { useEffect, useMemo, useRef, useState } from "react";
import { api, fmtDate, fmtNum, num, today, type Lot, type OrderLine } from "./api.ts";
import { DateBox } from "./Combo.tsx";
import { Modal } from "./parts.tsx";

const cellsOf = (size: string | null | undefined) => (size && /^\d+$/.test(size) ? Number(size) : null);

/** Which lots the plugs would come from: the line's allotments, oldest lot first. */
export function shipPlan(line: OrderLine, lots: Lot[], plugs: number) {
  const parts: { lot: Lot; plugs: number; trays: number | null }[] = [];
  let left = plugs;
  const allotted = lots
    .flatMap((lot) => lot.allocations.filter((a) => a.order_line_id === line.id && (num(a.plugs) ?? 0) > 0).map((a) => ({ lot, plugs: Number(a.plugs) })))
    .sort((a, b) => (a.lot.started_on ?? "9").localeCompare(b.lot.started_on ?? "9") || a.lot.id - b.lot.id);
  for (const a of allotted) {
    if (left <= 0.001) break;
    const take = Math.min(left, a.plugs);
    const cells = cellsOf(a.lot.current_size) ?? cellsOf(line.size);
    parts.push({ lot: a.lot, plugs: take, trays: cells ? Math.round((take / cells) * 100) / 100 : null });
    left -= take;
  }
  return { parts, notFromLots: Math.max(0, Math.round(left * 10) / 10) };
}

export function ShipOrder({ lines, lots, onClose, onSaved }: { lines: OrderLine[]; lots: Lot[]; onClose: () => void; onSaved: (msg: string) => void }) {
  const s = lines[0];
  const open = lines.filter((l) => !l.cancelled);
  const remaining = (l: OrderLine) => Math.max(0, l.qty_plugs - Number(l.shipped_plugs ?? 0));
  const [date, setDate] = useState(today());
  const [qty, setQty] = useState<Record<number, string>>(() => Object.fromEntries(open.map((l) => [l.id, remaining(l) ? String(remaining(l)) : ""])));
  const [ticked, setTicked] = useState<Record<number, boolean>>(() => Object.fromEntries(open.map((l) => [l.id, remaining(l) > 0])));
  const [notes, setNotes] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const inputs = useRef<Record<number, HTMLInputElement | null>>({});
  const shippable = open.filter((l) => remaining(l) > 0);
  useEffect(() => { if (shippable[0]) inputs.current[shippable[0].id]?.focus(); }, []);

  const plugsFor = (l: OrderLine) => (ticked[l.id] ? Number(qty[l.id]) || 0 : 0);
  const totalPlugs = open.reduce((n, l) => n + plugsFor(l), 0);
  const plans = useMemo(() => new Map(open.map((l) => [l.id, shipPlan(l, lots, plugsFor(l))])), [open, lots, qty, ticked]);
  const notCovered = open.filter((l) => (plans.get(l.id)?.notFromLots ?? 0) > 0).length;
  const allTicked = shippable.every((l) => ticked[l.id]);

  function setAll(on: boolean) {
    setTicked(Object.fromEntries(open.map((l) => [l.id, on && remaining(l) > 0])));
    if (on) setQty((q) => ({ ...q, ...Object.fromEntries(shippable.map((l) => [l.id, q[l.id] || String(remaining(l))])) }));
  }
  function toggle(l: OrderLine) {
    setTicked((t) => ({ ...t, [l.id]: !t[l.id] }));
    if (!ticked[l.id] && !qty[l.id]) setQty((q) => ({ ...q, [l.id]: String(remaining(l)) }));
  }

  async function save() {
    setError("");
    const body = open.filter((l) => plugsFor(l) > 0).map((l) => ({ order_line_id: l.id, plugs: plugsFor(l), expected_version: l.row_version }));
    if (!body.length) return setError("Nothing ticked to ship.");
    setSaving(true);
    try {
      const r = await api.shipOrder(s.shipment_id, { shipped_on: date, notes: notes || null, lines: body });
      const lotsTouched = r.report.reduce((n, x) => n + x.lots.length, 0);
      onSaved(`Shipped ${fmtNum(totalPlugs)} plugs on ${body.length} ${body.length === 1 ? "line" : "lines"} for ${s.customer} (${fmtDate(date)}). ${lotsTouched} ${lotsTouched === 1 ? "lot" : "lots"} updated. The order is now ${r.status === "shipped" ? "fully shipped" : "partly shipped"}.`);
    } catch (e) { setError((e as Error).message); } finally { setSaving(false); }
  }

  // Ctrl+Enter ships from anywhere in the box.
  const saveRef = useRef(save);
  saveRef.current = save;
  useEffect(() => {
    const h = (e: KeyboardEvent) => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); saveRef.current(); } };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, []);

  function onKeyDown(e: React.KeyboardEvent) {
    if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) return;
    const t = e.target as HTMLElement;
    const id = Number(t.dataset.line);
    if (!id) return;
    const i = shippable.findIndex((l) => l.id === id);
    if (e.key === "ArrowDown" || e.key === "ArrowUp" || (e.key === "Enter" && !e.ctrlKey)) {
      e.preventDefault();
      const next = shippable[i + (e.key === "ArrowUp" ? -1 : 1)];
      if (next) { inputs.current[next.id]?.focus(); inputs.current[next.id]?.select(); }
    }
    if (e.key === " ") { e.preventDefault(); toggle(shippable[i]); }
  }

  return (
    <Modal title={`Ship ${s.customer} · ${fmtDate(s.target_date)}`} onClose={onClose} item={`shipment:${s.shipment_id}`} wide>
      <div onKeyDown={onKeyDown}>
        <p className="muted">Each line is filled with what's left to ship. For a partial shipment, untick lines (Space) or type fewer plugs. ↑ ↓ move between lines, Ctrl+Enter ships. The plugs come off the lots allotted to each line, oldest lot first.</p>
        {error && <div className="banner err">{error}</div>}
        <div className="bar" style={{ marginBottom: 8 }}>
          <label>Ship date<DateBox value={date} onChange={setDate} width={150} /></label>
          <label style={{ flex: "1 1 260px" }}>Note (optional)<input value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Truck 1 of 2" /></label>
          <button className="btn small" style={{ alignSelf: "end", marginBottom: 6 }} onClick={() => setAll(!allTicked)}>{allTicked ? "Untick all" : "Tick all"}</button>
        </div>
        <div className="scroll" style={{ maxHeight: "55vh", overflow: "auto" }}>
          <table className="t dense ship">
            <thead>
              <tr>
                <th>Plant</th><th className="num">Size</th><th className="num">Ordered</th><th className="num">Shipped before</th>
                <th></th><th className="num">Ship now</th><th>Comes off these lots</th>
              </tr>
            </thead>
            <tbody>
              {open.map((l) => {
                const left = remaining(l);
                const plan = plans.get(l.id)!;
                const over = plugsFor(l) > left;
                return (
                  <tr key={l.id} className={left === 0 ? "closed" : ""}>
                    <td>{l.plant}</td>
                    <td className="num">{l.size}</td>
                    <td className="num">{fmtNum(l.qty_plugs)}</td>
                    <td className="num">{Number(l.shipped_plugs) > 0 ? fmtNum(l.shipped_plugs) : ""}</td>
                    {left === 0 ? <td colSpan={3}><span className="chip ok">✓ all shipped</span> <span className="muted">{fmtDate(l.last_shipped_on)}</span></td> : <>
                      <td><input type="checkbox" checked={!!ticked[l.id]} onChange={() => toggle(l)} tabIndex={-1} aria-label={`Ship ${l.plant}`} /></td>
                      <td className="num">
                        <input ref={(el) => { inputs.current[l.id] = el; }} data-line={l.id} className={`shipqty ${over ? "invalid" : ""}`} inputMode="numeric"
                          value={ticked[l.id] ? qty[l.id] ?? "" : ""} placeholder="0"
                          onFocus={(e) => e.target.select()}
                          onChange={(e) => {
                            const v = e.target.value.replace(/[^0-9.]/g, "");
                            setQty((q) => ({ ...q, [l.id]: v }));
                            setTicked((t) => ({ ...t, [l.id]: Number(v) > 0 }));
                          }} />
                        {over && <div className="over-note">more than the {fmtNum(left)} left</div>}
                      </td>
                      <td className="plan">
                        {plan.parts.map((p) => <span key={p.lot.id} className="planlot">{p.lot.lot_code} <span className="muted">{p.trays !== null ? `${fmtNum(p.trays)} × ${p.lot.current_size}` : `${fmtNum(p.plugs)} plugs`}</span></span>)}
                        {plan.notFromLots > 0 && <span className="chip warn" title="No lot is allotted to these plugs, so no lot's trays will go down. Allot them in Allocate first if you want lots updated.">{fmtNum(plan.notFromLots)} plugs not allotted to a lot</span>}
                      </td>
                    </>}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {notCovered > 0 && <p className="muted">{notCovered} {notCovered === 1 ? "line has" : "lines have"} plugs not allotted to any lot. They're still recorded as shipped, but no lot's trays go down for them.</p>}
        <div className="row-end">
          <span className="muted" style={{ alignSelf: "center" }}>{fmtNum(totalPlugs)} plugs on {open.filter((l) => plugsFor(l) > 0).length} lines</span>
          <button className="btn" onClick={onClose}>Cancel</button>
          <button className="btn primary" disabled={saving} onClick={save}>Ship {fmtNum(totalPlugs)} plugs</button>
        </div>
      </div>
    </Modal>
  );
}
