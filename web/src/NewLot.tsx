// New lot: entered once; the order it's grown for updates automatically.
import { useEffect, useMemo, useState } from "react";
import { api, fmtDate, fmtNum, num, today, type Lists, type Lot, type OrderLine } from "./api.ts";
import { LotTag } from "./parts.tsx";

const SIZES = ["18", "24", "32", "38", "50", "72", "102", "128", "288"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function NewLot({ lists, onSaved }: { lists: Lists; onSaved: () => void }) {
  const [lines, setLines] = useState<OrderLine[]>([]);
  const [plantName, setPlantName] = useState("");
  const [started, setStarted] = useState(today());
  const [method, setMethod] = useState("cuttings");
  const [supplier, setSupplier] = useState("");
  const [arrival, setArrival] = useState("");
  const [size, setSize] = useState("72");
  const [trays, setTrays] = useState("1");
  const [perCell, setPerCell] = useState("1");
  const [loc, setLoc] = useState("");
  const [forWho, setForWho] = useState("");
  const [notes, setNotes] = useState("");
  const [error, setError] = useState("");
  const [saved, setSaved] = useState<Lot | null>(null);

  useEffect(() => { api.orderLines().then(setLines).catch((e) => setError(e.message)); }, []);
  const plant = lists.plants.find((p) => p.name.toLowerCase() === plantName.trim().toLowerCase());
  const openLines = useMemo(() => lines.filter((l) => plant && l.plant_id === plant.id && !l.cancelled), [lines, plant]);

  // Arrival month choices: this month and the next 12.
  const arrivalOptions = useMemo(() => {
    const d = new Date();
    return Array.from({ length: 13 }, (_, i) => {
      const x = new Date(d.getFullYear(), d.getMonth() + i - 3, 1);
      return { value: x.toLocaleDateString("en-CA"), label: `${MONTHS[x.getMonth()]} ${x.getFullYear()}` };
    });
  }, []);

  async function save() {
    setError("");
    if (!plant) return setError("Pick a plant from the list. Start typing its name.");
    if (method === "cuttings" && supplier && !arrival) return setError("Pick the month these cuttings arrived, so everyone can see it.");
    const [kind, id] = forWho.split(":");
    try {
      const lot = await api.createLot({
        plant_id: plant.id, started_on: started, method, supplier_id: supplier ? Number(supplier) : null,
        supplier_month: method === "cuttings" && arrival ? arrival : null, initial_size: size, flats: Number(trays),
        per_cell: perCell ? Number(perCell) : null, location_id: loc ? Number(loc) : null, notes: notes || null,
        order_line_id: kind === "line" ? Number(id) : null, customer_id: kind === "cust" ? Number(id) : null,
      });
      setSaved(lot);
    } catch (e) { setError((e as Error).message); }
  }

  return (
    <>
      <h1>New lot</h1>
      <p className="sub">Enter it once. The order it's grown for updates automatically, and you get a tag to print.</p>
      {error && <div className="banner err">{error}</div>}
      <div className="scroll" style={{ padding: 18 }}>
        <div className="grid">
          <label className="field" style={{ gridColumn: "span 2" }}>Plant
            <input list="plants" value={plantName} onChange={(e) => { setPlantName(e.target.value); setForWho(""); }} placeholder="Start typing, e.g. Achillea" />
            <datalist id="plants">{lists.plants.map((p) => <option key={p.id} value={p.name} />)}</datalist>
          </label>
          <label className="field">Start date<input type="date" value={started} onChange={(e) => setStarted(e.target.value)} /></label>
          <label className="field">Method
            <select value={method} onChange={(e) => setMethod(e.target.value)}>
              <option value="seed">Seed</option><option value="cuttings">Cuttings</option><option value="split">Split</option>
            </select>
          </label>
          <label className="field">Supplier
            <select value={supplier} onChange={(e) => setSupplier(e.target.value)}>
              <option value="">Not recorded</option>
              {lists.suppliers.map((s) => <option key={s.id} value={s.id}>{s.code} ({s.full_name})</option>)}
            </select>
          </label>
          {method === "cuttings" && (
            <label className="field">Cuttings arrived
              <select value={arrival} onChange={(e) => setArrival(e.target.value)}>
                <option value="">Pick month</option>
                {arrivalOptions.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
              </select>
            </label>
          )}
          <label className="field">Plug size
            <select value={size} onChange={(e) => setSize(e.target.value)}>{SIZES.map((s) => <option key={s}>{s}</option>)}</select>
          </label>
          <label className="field">Trays<input type="number" min={0.25} step={0.25} value={trays} onChange={(e) => setTrays(e.target.value)} /></label>
          <label className="field">Per cell<input type="number" min={0} step={0.5} value={perCell} onChange={(e) => setPerCell(e.target.value)} /></label>
          <label className="field">Location
            <select value={loc} onChange={(e) => setLoc(e.target.value)}>
              <option value="">Not recorded</option>
              {lists.locations.filter((l) => l.holds_plugs).map((l) => <option key={l.id} value={l.id}>{l.code}</option>)}
            </select>
          </label>
          <label className="field" style={{ gridColumn: "span 2" }}>Grown for
            <select value={forWho} onChange={(e) => setForWho(e.target.value)}>
              <option value="">Extras (no order yet)</option>
              {openLines.length > 0 && (
                <optgroup label="Order lines for this plant">
                  {openLines.map((l) => {
                    const need = num(l.trays_needed);
                    const left = need === null ? null : Math.max(need - (num(l.trays_covered) ?? 0), 0);
                    return <option key={l.id} value={`line:${l.id}`}>{l.customer}, {fmtDate(l.target_date)}, {l.size}s{left !== null ? ` (needs ${fmtNum(left)} more trays)` : ""}</option>;
                  })}
                </optgroup>
              )}
              <optgroup label="Customer or marker, no specific line">
                {lists.customers.map((c) => <option key={c.id} value={`cust:${c.id}`}>{c.name}</option>)}
              </optgroup>
            </select>
          </label>
        </div>
        <label className="field" style={{ marginTop: 14 }}>Notes<textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} /></label>
        <div className="row-end">
          <button className="btn primary" onClick={save}>Save lot and make tag</button>
        </div>
        {plant && openLines.length === 0 && <p className="muted">No order lines for {plant.name} yet. You can still save it as extras or for a customer.</p>}
      </div>
      {saved && <LotTag lot={saved} onClose={() => { setSaved(null); onSaved(); }} />}
    </>
  );
}
