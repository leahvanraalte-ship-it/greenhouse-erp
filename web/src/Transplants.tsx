// "Needs transplanting": lots allotted to orders with bigger plugs than the lot is in now
// (e.g. 72s allotted to a 38 order). Shown on the Transplanting list so the move-up
// doesn't get forgotten, with a transplant-by date and one click to add it to the list.
import { Unit } from "./parts.tsx";
import { useEffect, useMemo, useState } from "react";
import { api, fmtDate, fmtNum, today, type Lot, type OrderLine, type Task, type TransplantLead } from "./api.ts";
import { lotTrays } from "../../shared/plugProgram.ts";
import { addDays, weekOf } from "./StartSummary.tsx";
import { cellsOf, fmtInt, unshipped } from "./plants.ts";

const ACTIVE = ["growing", "saleable"];
const upQuarter = (n: number) => Math.ceil(n * 4 - 1e-6) / 4;

export type TransplantNeed = {
  key: string; lot: Lot; fromSize: string; toSize: string; plugs: number;
  traysUsed: number; traysMade: number; lines: { line: OrderLine; plugs: number }[];
  firstShip: string; by: string; byNote: string; planned: Task | null;
};

export const lotSize = (t: Lot) => t.current_size ?? t.upsize_size ?? t.initial_size;

/** True when a lot in `lotSz` cells has to be moved up to fill an order in `lineSz` cells. */
export function needsMoveUp(lotSz: string | null, lineSz: string | null): boolean {
  const a = cellsOf(lotSz), b = cellsOf(lineSz);
  return !!a && !!b && b < a;
}

export function transplantNeeds(lots: Lot[], lines: OrderLine[], tasks: Task[], lead: TransplantLead | null): TransplantNeed[] {
  const lineMap = new Map(lines.map((l) => [l.id, l]));
  const out = new Map<string, TransplantNeed>();
  for (const t of lots) {
    if (!ACTIVE.includes(t.status)) continue;
    const from = lotSize(t);
    for (const a of t.allocations) {
      const l = a.order_line_id ? lineMap.get(a.order_line_id) : undefined;
      if (!l || l.cancelled || unshipped(l) <= 0 || !needsMoveUp(from, l.size)) continue;
      const plugs = Math.min(Number(a.plugs) || (Number(a.trays) || 0) * (cellsOf(l.size) ?? 0), unshipped(l));
      if (plugs <= 0) continue;
      const key = `${t.id}|${l.size}`;
      let n = out.get(key);
      if (!n) out.set(key, (n = { key, lot: t, fromSize: from!, toSize: l.size, plugs: 0, traysUsed: 0, traysMade: 0, lines: [], firstShip: l.target_date, by: "", byNote: "", planned: null }));
      n.plugs += plugs;
      n.lines.push({ line: l, plugs });
      if (l.target_date < n.firstShip) n.firstShip = l.target_date;
    }
  }
  for (const n of out.values()) {
    // One cell of the small tray becomes one bigger plug.
    n.traysUsed = Math.min(lotTrays(n.lot), upQuarter(n.plugs / cellsOf(n.fromSize)!));
    n.traysMade = upQuarter(n.plugs / cellsOf(n.toSize)!);
    n.lines.sort((a, b) => a.line.target_date.localeCompare(b.line.target_date));
    const hist = lead?.bySize[n.toSize];
    const days = hist?.days ?? lead?.defaultDays ?? 42;
    n.by = addDays(n.firstShip, -days);
    n.byNote = hist ? `${Math.round(days / 7)} weeks before the first ship date: the usual time from transplant to saleable for ${n.toSize}s (${hist.n} past lots)`
      : `${Math.round(days / 7)} weeks before the first ship date (not enough past ${n.toSize} lots to work it out yet)`;
    n.planned = tasks.find((x) => x.kind === "transplanting" && x.status === "planned" && x.source_lot_id === n.lot.id && x.size === n.toSize) ?? null;
  }
  return [...out.values()].sort((a, b) => a.by.localeCompare(b.by) || (a.lot.plant ?? "").localeCompare(b.lot.plant ?? ""));
}

export function NeedsTransplanting({ lots, lines, tasks, onAdded }: { lots: Lot[]; lines: OrderLine[]; tasks: Task[]; onAdded: () => void }) {
  const [lead, setLead] = useState<TransplantLead | null>(null);
  const [error, setError] = useState("");
  const [showPlanned, setShowPlanned] = useState(false);
  useEffect(() => { api.transplantLead().then(setLead, (e) => setError(e.message)); }, []);
  const needs = useMemo(() => transplantNeeds(lots, lines, tasks, lead), [lots, lines, tasks, lead]);
  const shown = needs.filter((n) => showPlanned || !n.planned);
  const now = today();

  async function add(n: TransplantNeed) {
    try {
      const forWho = n.lines.map((x) => `${x.line.customer} ${fmtDate(x.line.target_date)} (${fmtInt(x.plugs)})`).join(", ");
      await api.createTask({
        kind: "transplanting", plant_id: n.lot.plant_id, source_lot_id: n.lot.id, size: n.toSize, trays: n.traysMade,
        planned_for: weekOf(n.by < now ? now : n.by), order_line_id: n.lines[0].line.id, covers: forWho,
        notes: `${fmtNum(n.traysUsed)} trays of ${n.fromSize} → ${fmtNum(n.traysMade)} trays of ${n.toSize}, transplant by ${fmtDate(n.by)}`,
      });
      onAdded();
    } catch (e) { setError((e as Error).message); }
  }

  return (
    <section className="card" style={{ marginTop: 16 }}>
      <div className="bar" style={{ marginBottom: 8 }}>
        <h2 style={{ margin: 0, fontSize: 17, flex: "1 1 200px" }}>Needs transplanting</h2>
        <label style={{ flexDirection: "row", alignItems: "center", gap: 6, display: "flex" }}><input type="checkbox" style={{ width: "auto" }} checked={showPlanned} onChange={(e) => setShowPlanned(e.target.checked)} /> Also show ones already on the list</label>
      </div>
      <p className="muted" style={{ marginTop: 0 }}>Lots allotted to orders with bigger plugs than the lot is in now. Each one comes off this list once its job is on the Transplanting list, and the order stays covered.</p>
      {error && <div className="banner err">{error}</div>}
      {shown.length === 0 ? <p className="muted">Nothing waiting: no lot is allotted to an order with bigger plugs.</p> : (
        <div className="scroll">
          <table className="t">
            <thead><tr><th>Transplant by</th><th>Plant</th><th>Lot</th><th className="num">Move up <Unit of="trays" /></th><th className="num">For orders <Unit of="plugs" /></th><th>For</th><th></th></tr></thead>
            <tbody>
              {shown.map((n) => (
                <tr key={n.key}>
                  <td style={{ whiteSpace: "nowrap" }} title={n.byNote}>
                    <span className={`chip ${n.by < now ? "bad" : n.by <= addDays(now, 14) ? "warn" : "none"}`}>{n.by < now ? "late · " : ""}{fmtDate(n.by)}</span>
                  </td>
                  <td>{n.lot.plant}</td>
                  <td>{n.lot.lot_code} <span className="muted">({fmtNum(lotTrays(n.lot))} trays of {n.fromSize})</span></td>
                  <td className="num" style={{ whiteSpace: "nowrap" }}>{fmtNum(n.traysUsed)} × {n.fromSize} → {fmtNum(n.traysMade)} × {n.toSize}</td>
                  <td className="num">{fmtInt(n.plugs)}</td>
                  <td>{n.lines.map((x) => <div key={x.line.id}>{x.line.customer} <span className="muted">ships {fmtDate(x.line.target_date)} · {fmtInt(x.plugs)} plugs</span></div>)}</td>
                  <td>{n.planned ? <span className="chip ok">on the list{n.planned.planned_for ? `, week of ${fmtDate(n.planned.planned_for)}` : ""}</span>
                    : <button className="btn small primary" onClick={() => add(n)}>Add to list</button>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
