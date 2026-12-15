// Ship this order: one screen for the whole shipment. "Ship everything that's left" (on by
// default) fills every line; change a few, or turn it off and type just what went out.
// On save, the plugs come off the lots allotted to each line (oldest lot first), then off
// the variety's spare trays on the floor.  ↑ ↓ move between lines · Ctrl+Enter ships
import { useEffect, useMemo, useRef, useState } from "react";
import { api, fmtDate, fmtNum, num, today, type Lot, type OrderLine } from "./api.ts";
import { DateBox } from "./Combo.tsx";
import { Modal } from "./parts.tsx";
import { workDate } from "./work.ts";

const cellsOf = (size: string | null | undefined) => (size && /^\d+$/.test(size) ? Number(size) : null);

/** Which lots the plugs would come from: the line's allotments (oldest lot first), then, for
 * plugs not allotted to a lot, the variety's spare plugs on the floor (same size first).
 * `used` carries plugs already taken from each lot by earlier lines of this shipment. */
export function shipPlan(line: OrderLine, lots: Lot[], plugs: number, used = new Map<number, number>()) {
  const parts: { lot: Lot; plugs: number; trays: number | null; spare: boolean }[] = [];
  let left = plugs;
  const allotted = lots
    .flatMap((lot) => lot.allocations.filter((a) => a.order_line_id === line.id && (num(a.plugs) ?? 0) > 0).map((a) => ({ lot, plugs: Number(a.plugs) })))
    .sort((a, b) => (a.lot.started_on ?? "9").localeCompare(b.lot.started_on ?? "9") || a.lot.id - b.lot.id);
  for (const a of allotted) {
    if (left <= 0.001) break;
    const take = Math.min(left, a.plugs);
    const cells = cellsOf(a.lot.current_size) ?? cellsOf(line.size);
    parts.push({ lot: a.lot, plugs: take, trays: cells ? Math.round((take / cells) * 100) / 100 : null, spare: false });
    left -= take;
  }
  if (left > 0.001) {
    const floor = lots
      .filter((l) => l.plant_id === line.plant_id && (l.status === "growing" || l.status === "saleable") && Number(l.current_trays) > 0)
      .sort((a, b) => Number(b.current_size === line.size) - Number(a.current_size === line.size) || (a.started_on ?? "9").localeCompare(b.started_on ?? "9") || a.id - b.id);
    for (const l of floor) {
      if (left <= 0.001) break;
      const cells = cellsOf(l.current_size);
      // Same size or a bigger plug (a 38 can go out as a 72); a 128 seed tray can't fill a 72.
      if (!cells || (cellsOf(line.size) && cells > cellsOf(line.size)!)) continue;
      const allottedPlugs = l.allocations.reduce((n, a) => n + (a.order_line_id ? Number(a.plugs ?? 0) : 0), 0);
      const spare = Math.round(Number(l.current_trays) * cells - allottedPlugs) - (used.get(l.id) ?? 0); // whole plugs (trays kept to 2 decimals)
      if (spare <= 0.001) continue;
      const take = Math.min(left, spare);
      used.set(l.id, (used.get(l.id) ?? 0) + take);
      parts.push({ lot: l, plugs: take, trays: Math.round((take / cells) * 100) / 100, spare: true });
      left -= take;
    }
  }
  return { parts, short: Math.max(0, Math.round(left * 10) / 10) };
}

export function ShipOrder({ lines, lots, onClose, onSaved }: { lines: OrderLine[]; lots: Lot[]; onClose: () => void; onSaved: (msg: string) => void }) {
  const s = lines[0];
  const open = lines.filter((l) => !l.cancelled);
  const remaining = (l: OrderLine) => Math.max(0, l.qty_plugs - Number(l.shipped_plugs ?? 0));
  const shippable = open.filter((l) => remaining(l) > 0);
  const anyShipped = open.some((l) => Number(l.shipped_plugs) > 0);
  const fillAll = () => Object.fromEntries(shippable.map((l) => [l.id, String(remaining(l))]));
  const [date, setDate] = useState(workDate);
  const [everything, setEverything] = useState(true);
  const [qty, setQty] = useState<Record<number, string>>(fillAll);
  const [notes, setNotes] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const inputs = useRef<Record<number, HTMLInputElement | null>>({});
  useEffect(() => { if (shippable[0]) inputs.current[shippable[0].id]?.focus(); }, []);

  const plugsFor = (l: OrderLine) => Number(qty[l.id]) || 0;
  const going = open.filter((l) => plugsFor(l) > 0);
  const totalPlugs = going.reduce((n, l) => n + plugsFor(l), 0);
  const plans = useMemo(() => {
    const used = new Map<number, number>();
    return new Map(open.map((l) => [l.id, shipPlan(l, lots, plugsFor(l), used)]));
  }, [open, lots, qty]);
  const shortLines = open.filter((l) => (plans.get(l.id)?.short ?? 0) > 0);
  const overLines = open.filter((l) => plugsFor(l) > remaining(l));

  function setEverythingTo(on: boolean) {
    setEverything(on);
    setQty(on ? fillAll() : {});
    setTimeout(() => { if (shippable[0]) { inputs.current[shippable[0].id]?.focus(); inputs.current[shippable[0].id]?.select(); } }, 0);
  }

  async function save() {
    setError("");
    if (!going.length) return setError("Nothing to ship yet: type the plugs that went out.");
    if (shortLines.length) return setError(`Not enough on the floor for ${shortLines.map((l) => l.plant).join(", ")}. Check those lots on the Lots screen first.`);
    setSaving(true);
    try {
      const r = await api.shipOrder(s.shipment_id, { shipped_on: date, notes: notes || null,
        lines: going.map((l) => ({ order_line_id: l.id, plugs: plugsFor(l), expected_version: l.row_version })) });
      const lotsTouched = r.report.reduce((n, x) => n + x.lots.length, 0);
      onSaved(`Shipped ${fmtNum(totalPlugs)} plugs on ${going.length} ${going.length === 1 ? "line" : "lines"} for ${s.customer} (${fmtDate(date)}). ${lotsTouched} ${lotsTouched === 1 ? "lot" : "lots"} updated. The order is now ${r.status === "shipped" ? "fully shipped" : "partly shipped"}.`);
    } catch (e) { setError((e as Error).message); } finally { setSaving(false); }
  }

  // Ctrl+Enter ships from anywhere in the box.
  const saveRef = useRef(save);
  saveRef.current = save;
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); saveRef.current(); }
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, []);

  function onKeyDown(e: React.KeyboardEvent) {
    if (e.altKey && e.key.toLowerCase() === "e") { e.preventDefault(); setEverythingTo(!everything); return; }
    const id = Number((e.target as HTMLElement).dataset.line);
    if (!id) return;
    const i = shippable.findIndex((l) => l.id === id);
    if (e.key === "ArrowDown" || e.key === "ArrowUp" || (e.key === "Enter" && !e.ctrlKey && !e.metaKey)) {
      e.preventDefault();
      const next = shippable[i + (e.key === "ArrowUp" ? -1 : 1)];
      if (next) { inputs.current[next.id]?.focus(); inputs.current[next.id]?.select(); }
    }
  }

  return (
    <Modal title={`Ship ${s.customer} · ${fmtDate(s.target_date)}`} onClose={onClose} item={`shipment:${s.shipment_id}`} wide>
      <div onKeyDown={onKeyDown}>
        {error && <div className="banner err">{error}</div>}
        <div className="bar" style={{ marginBottom: 8 }}>
          <label>Ship date<DateBox value={date} onChange={setDate} width={150} /></label>
          <label className="check ship-all"><input type="checkbox" checked={everything} onChange={(e) => setEverythingTo(e.target.checked)} />
            Ship everything that's left <span className="muted">(Alt+E)</span></label>
          <label style={{ flex: "1 1 220px" }}>Note (optional)<input value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Truck 1 of 2" /></label>
        </div>
        <p className="muted" style={{ marginTop: 0 }}>
          {everything
            ? "Every line is filled in. Change the few that went out short (type 0 for a line that didn't go)."
            : "Type the plugs for just the lines that went out. Blank lines stay on the order."}
          {" "}↑ ↓ or Enter move between lines, Ctrl+Enter ships.
        </p>
        <div className="scroll" style={{ maxHeight: "55vh", overflow: "auto" }}>
          <table className="t dense ship">
            <thead>
              <tr>
                <th>Plant</th><th className="num">Size</th><th className="num">Ordered</th>
                {anyShipped && <th className="num" title="Plugs of this line that went out on an earlier shipment">Already shipped</th>}
                <th className="num">Shipping now</th><th>Comes off these lots</th>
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
                    {anyShipped && <td className="num">{Number(l.shipped_plugs) > 0 ? fmtNum(l.shipped_plugs) : ""}</td>}
                    {left === 0 ? <td colSpan={2}><span className="chip ok">✓ all shipped</span> <span className="muted">{fmtDate(l.last_shipped_on)}</span></td> : <>
                      <td className="num">
                        <input ref={(el) => { inputs.current[l.id] = el; }} data-line={l.id} className={`shipqty ${over || plan.short ? "invalid" : ""}`} inputMode="numeric"
                          value={qty[l.id] ?? ""} placeholder="0"
                          onFocus={(e) => e.target.select()}
                          onChange={(e) => setQty((q) => ({ ...q, [l.id]: e.target.value.replace(/[^0-9.]/g, "") }))} />
                        {over && <div className="over-note">more than the {fmtNum(left)} left</div>}
                      </td>
                      <td className="plan">
                        {plan.parts.map((p) => (
                          <span key={p.lot.id} className="planlot" title={p.spare ? "Not allotted to this order beforehand: taken from this lot's spare trays" : "Allotted to this order"}>
                            {p.lot.lot_code} <span className="muted">{p.trays !== null ? `${fmtNum(p.trays)} × ${p.lot.current_size}` : `${fmtNum(p.plugs)} plugs`}{p.spare ? " (spare)" : ""}</span>
                          </span>
                        ))}
                        {plan.short > 0 && <span className="chip bad">not enough on the floor: {fmtNum(plan.short)} plugs short</span>}
                      </td>
                    </>}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {shortLines.length > 0 && <p className="over-note">{shortLines.length} {shortLines.length === 1 ? "line" : "lines"} can't ship: the Lots screen has no trays left for them. Check those lots first, or ship fewer.</p>}
        {overLines.length > 0 && <p className="muted">{overLines.length} {overLines.length === 1 ? "line ships" : "lines ship"} more than ordered.</p>}
        <div className="row-end">
          <span className="muted" style={{ alignSelf: "center" }}>{fmtNum(totalPlugs)} plugs on {going.length} of {shippable.length} lines</span>
          <button className="btn" onClick={onClose}>Cancel</button>
          <button className="btn primary" disabled={saving || shortLines.length > 0} onClick={save}>Ship {fmtNum(totalPlugs)} plugs</button>
        </div>
      </div>
    </Modal>
  );
}
