// Lots: one row per lot, entered once. Status closes a lot when it leaves the floor.
import { useEffect, useMemo, useState } from "react";
import { api, fmtDate, fmtNum, num, supplierLabel, today, type Lists, type Lot, type OrderLine } from "./api.ts";
import { History, LotTag, Modal } from "./parts.tsx";
import { usePref } from "./prefs.ts";
import { sparePlants } from "./plants.ts";

const STATUSES = ["growing", "saleable", "shipped", "dumped", "potted up", "closed"];
const CLOSED = ["shipped", "dumped", "potted up", "closed"];
const statusChip = (s: string) => (s === "saleable" ? "ok" : s === "growing" ? "grow" : "none");

export function Lots({ lists, openCode, onOpened }: { lists: Lists; openCode: string; onOpened: () => void }) {
  const [lots, setLots] = useState<Lot[] | null>(null);
  const [lines, setLines] = useState<OrderLine[]>([]);
  const [error, setError] = useState("");
  const lineMap = useMemo(() => new Map(lines.map((x) => [x.id, x])), [lines]);
  const [search, setSearch] = useState(openCode);
  const [savedStatus, setSavedStatus] = usePref("lots", "status", "open");
  const [status, setStatusNow] = useState(openCode ? "" : savedStatus);
  const setStatus = (v: string) => { setStatusNow(v); setSavedStatus(v); };
  const [checkOnly, setCheckOnly] = useState(false);
  const [location, setLocation] = usePref("lots", "location", "");
  const [updating, setUpdating] = useState<Lot | null>(null);
  const [moving, setMoving] = useState<Lot | null>(null);
  const [hist, setHist] = useState<Lot | null>(null);
  const [tag, setTag] = useState<Lot | null>(null);

  const load = () => Promise.all([api.lots(), api.orderLines()]).then(([l, o]) => { setLots(l); setLines(o); }).catch((e) => setError(e.message));
  useEffect(() => { load(); }, []);
  useEffect(() => {
    if (!openCode || !lots) return;
    const lot = lots.find((l) => l.lot_code === openCode);
    if (lot) setUpdating(lot);
    onOpened();
  }, [openCode, lots]);

  const shown = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (lots ?? []).filter((l) =>
      (!status || (status === "open" ? !CLOSED.includes(l.status) : l.status === status)) &&
      (!checkOnly || l.needs_check) &&
      (!location || l.location === location) &&
      (!q || `${l.lot_code} ${l.plant} ${l.allocations.map((a) => a.label).join(" ")}`.toLowerCase().includes(q)));
  }, [lots, search, status, checkOnly, location]);

  const toCheck = (lots ?? []).filter((l) => l.needs_check).length;

  return (
    <>
      <h1>Lots</h1>
      <p className="sub">One row per lot, entered once. Mark a lot shipped, dumped or potted up when it leaves the floor.</p>
      {error && <div className="banner err">{error}</div>}
      {toCheck > 0 && (
        <div className="banner info">
          {toCheck} lots need a quick check. The reason is under each "check" tag.{" "}
          <button className="btn small" onClick={() => { setCheckOnly(true); setStatusNow(""); }}>Show them</button>
        </div>
      )}
      <div className="bar">
        <label>Search<input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Lot, plant or customer" /></label>
        <label>Status
          <select value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="open">On the floor</option>
            <option value="">All</option>
            {STATUSES.map((s) => <option key={s} value={s}>{s[0].toUpperCase() + s.slice(1)}</option>)}
          </select>
        </label>
        <label>Location
          <select value={location} onChange={(e) => setLocation(e.target.value)}>
            <option value="">All</option>
            {lists.locations.map((l) => <option key={l.id}>{l.code}</option>)}
          </select>
        </label>
        <label className="check"><input type="checkbox" checked={checkOnly} onChange={(e) => setCheckOnly(e.target.checked)} /> Needs checking only</label>
      </div>
      {!lots && !error && <p>Loading…</p>}
      {lots && (
        <div className="scroll">
          <table className="t">
            <thead>
              <tr>
                <th>Lot</th><th>Plant</th><th>Started</th><th>Method</th><th>Supplier</th><th className="num">Size</th>
                <th className="num">Trays</th><th className="num">Left</th><th>Where</th><th>Status</th><th>Grown for</th><th></th>
              </tr>
            </thead>
            <tbody>
              {shown.map((l) => (
                <tr key={l.id}>
                  <td style={{ fontWeight: 600, whiteSpace: "nowrap" }}>{l.lot_code}</td>
                  <td>{l.plant}</td>
                  <td style={{ whiteSpace: "nowrap" }}>{fmtDate(l.started_on)}</td>
                  <td>{l.method}</td>
                  <td style={{ whiteSpace: "nowrap" }}>{supplierLabel(l.supplier, l.supplier_month)}</td>
                  <td className="num">{l.upsize_size ? `${l.initial_size}→${l.upsize_size}` : l.initial_size}</td>
                  <td className="num">{fmtNum(l.flats)}</td>
                  <td className="num">{fmtNum(l.trays_remaining)}</td>
                  <td>{l.location}</td>
                  <td>
                    <span className={`chip ${statusChip(l.status)}`}>{l.status}</span>
                    {(sparePlants(l, lineMap) ?? 0) < -0.5 && <> <span className="chip bad" title="More plants allotted to orders than this lot is expected to have">over-allotted</span></>}
                    {l.needs_check && <> <span className="chip warn" title={l.check_reason ?? ""}>check</span>{l.check_reason && <div className="muted" style={{ marginTop: 4, maxWidth: 260 }}>{l.check_reason}</div>}</>}
                  </td>
                  <td>{l.allocations.map((a) => `${a.label}${a.trays ? ` (${fmtNum(a.trays)})` : ""}`).join(", ") || <span className="muted">Not allotted yet{l.intended_customer ? ` (Master Records: ${l.intended_customer})` : ""}</span>}</td>
                  <td>
                    <div className="actions">
                      <button className="btn small" onClick={() => setUpdating(l)}>Update</button>
                      <button className="btn small" onClick={() => setMoving(l)}>Grown for</button>
                      <button className="btn small" onClick={() => setHist(l)}>History{Number(l.changes) ? ` (${l.changes})` : ""}</button>
                      <button className="btn small" onClick={() => setTag(l)}>Tag</button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {shown.length === 0 && <p style={{ padding: 14 }} className="muted">No lots match these filters.</p>}
        </div>
      )}
      {updating && <UpdateLot lot={updating} lists={lists} onClose={() => setUpdating(null)} onSaved={() => { setUpdating(null); load(); }} />}
      {moving && <MoveTrays lot={moving} lists={lists} lines={lines} onClose={() => setMoving(null)} onSaved={() => { setMoving(null); load(); }} />}
      {hist && <History entity="lot" id={hist.id} title={`${hist.lot_code}, ${hist.plant}`} onClose={() => setHist(null)} />}
      {tag && <LotTag lot={tag} onClose={() => setTag(null)} />}
    </>
  );
}

function UpdateLot({ lot, lists, onClose, onSaved }: { lot: Lot; lists: Lists; onClose: () => void; onSaved: () => void }) {
  const [status, setStatus] = useState(lot.status);
  const [loc, setLoc] = useState(lot.location_id ? String(lot.location_id) : "");
  const [left, setLeft] = useState(lot.trays_remaining ?? "");
  const [notes, setNotes] = useState(lot.notes ?? "");
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");
  async function save() {
    try {
      await api.updateLot(lot.id, {
        status, location_id: loc ? Number(loc) : null, trays_remaining: left === "" ? null : Number(left), notes, reason,
        ...(status === "saleable" && !lot.saleable_on ? { saleable_on: today() } : {}),
      });
      onSaved();
    } catch (e) { setError((e as Error).message); }
  }
  return (
    <Modal title={`${lot.lot_code}: ${lot.plant}`} onClose={onClose}>
      {error && <div className="banner err">{error}</div>}
      {lot.needs_check && <div className="banner info">{lot.check_reason ? `To check: ${lot.check_reason}. ` : ""}Saving this confirms the lot's state and clears the "check" flag.</div>}
      <div className="grid">
        <label className="field">Status
          <select value={status} onChange={(e) => setStatus(e.target.value)}>
            {STATUSES.map((s) => <option key={s}>{s}</option>)}
          </select>
        </label>
        <label className="field">Location
          <select value={loc} onChange={(e) => setLoc(e.target.value)}>
            <option value="">Not recorded</option>
            {lists.locations.map((l) => <option key={l.id} value={l.id}>{l.code}{l.holds_plugs ? "" : ` (${l.kind})`}</option>)}
          </select>
        </label>
        <label className="field">Trays left<input type="number" step="0.25" min={0} value={left} onChange={(e) => setLeft(e.target.value)} /></label>
      </div>
      <label className="field" style={{ marginTop: 14 }}>Notes<textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} /></label>
      <label className="field" style={{ marginTop: 14 }}>Why the change? (optional)<input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Dumped 2 trays, poor germination" /></label>
      <div className="row-end"><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" onClick={save}>Save</button></div>
    </Modal>
  );
}

function MoveTrays({ lot, lists, lines, onClose, onSaved }: { lot: Lot; lists: Lists; lines: OrderLine[]; onClose: () => void; onSaved: () => void }) {
  const [from, setFrom] = useState(lot.allocations[0] ? String(lot.allocations[0].id) : "");
  const [to, setTo] = useState("");
  const [trays, setTrays] = useState(String(num(lot.trays_remaining) || num(lot.flats) || ""));
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");
  const options = lines.filter((l) => l.plant_id === lot.plant_id && !l.cancelled);
  async function save() {
    if (!to) return setError("Pick where the trays are going.");
    const [kind, id] = to.split(":");
    try {
      await api.allocate({
        lot_id: lot.id, from_allocation_id: from ? Number(from) : null, trays: Number(trays), reason,
        order_line_id: kind === "line" ? Number(id) : null, customer_id: kind === "cust" ? Number(id) : null,
      });
      onSaved();
    } catch (e) { setError((e as Error).message); }
  }
  return (
    <Modal title={`Who ${lot.lot_code} is grown for`} onClose={onClose}>
      {error && <div className="banner err">{error}</div>}
      <p className="muted">Move trays to a specific order line, or to a customer. The order's history shows the move.</p>
      <div className="grid">
        <label className="field">Take trays from
          <select value={from} onChange={(e) => setFrom(e.target.value)}>
            <option value="">Nowhere (adding)</option>
            {lot.allocations.map((a) => <option key={a.id} value={a.id}>{a.label}{a.trays ? ` (${fmtNum(a.trays)} trays)` : ""}</option>)}
          </select>
        </label>
        <label className="field">Trays<input type="number" step="0.25" min={0.25} value={trays} onChange={(e) => setTrays(e.target.value)} /></label>
      </div>
      <label className="field" style={{ marginTop: 14 }}>Grow them for
        <select value={to} onChange={(e) => setTo(e.target.value)}>
          <option value="">Pick…</option>
          {options.length > 0 && (
            <optgroup label={`Order lines for ${lot.plant}`}>
              {options.map((l) => {
                const need = num(l.trays_needed);
                const left = need === null ? null : Math.max(need - (num(l.trays_covered) ?? 0), 0);
                return <option key={l.id} value={`line:${l.id}`}>{l.customer}, {fmtDate(l.target_date)}, {l.size}s{left !== null ? ` (needs ${fmtNum(left)} more)` : ""}</option>;
              })}
            </optgroup>
          )}
          <optgroup label="Customer, no specific line yet">
            {lists.customers.map((c) => <option key={c.id} value={`cust:${c.id}`}>{c.name}</option>)}
          </optgroup>
        </select>
      </label>
      <label className="field" style={{ marginTop: 14 }}>Why? (optional)<input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Moved to cover CBV's April order" /></label>
      <div className="row-end"><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" onClick={save}>Save</button></div>
    </Modal>
  );
}
