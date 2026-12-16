// Transplanting mode: work through a stack of transplant tags.
//   Find the lot by its code, or by the variety and sow date ("echi white dec 9"), Enter.
//   The transplant box opens beside every order for that variety (Millgrove too), where the
//   plugs from this lot can be moved between orders before saving. Save, and you're back here.
import { Unit } from "./parts.tsx";
import { useEffect, useMemo, useRef, useState } from "react";
import { api, fmtDate, fmtNum, type Lists, type Lot, type OrderLine } from "./api.ts";
import { Combo, type ComboHandle, type Option } from "./Combo.tsx";
import { Transplant, transplantSize } from "./Lots.tsx";
import { useAutoRefresh } from "./refresh.ts";

const OPEN = ["growing", "saleable"];
const shortDate = (d: string | null | undefined) => (d ? fmtDate(d).replace(/, \d{4}$/, "") : "");

export function Transplanting({ lists }: { lists: Lists }) {
  const [lots, setLots] = useState<Lot[] | null>(null);
  const [lines, setLines] = useState<OrderLine[]>([]);
  const [error, setError] = useState("");
  const [pick, setPick] = useState("");
  const [openId, setOpenId] = useState<number | null>(null);
  const [done, setDone] = useState<string[]>([]);
  const finder = useRef<ComboHandle>(null);
  const load = () => Promise.all([api.lots(), api.orderLines()]).then(([l, o]) => { setLots(l); setLines(o); }).catch((e) => setError(e.message));
  useEffect(() => { load(); }, []);
  useAutoRefresh(load);
  useEffect(() => { if (lots && !openId) finder.current?.focus(); }, [!!lots, openId]);

  const lineMap = useMemo(() => new Map(lines.map((l) => [l.id, l])), [lines]);
  const options = useMemo<Option[]>(() => (lots ?? [])
    .filter((l) => OPEN.includes(l.status) && Number(l.current_trays) > 0.001)
    .sort((a, b) => (b.started_on ?? "").localeCompare(a.started_on ?? ""))
    .map((l) => {
      const [y, m, d] = (l.started_on ?? "0-0-0").split("-").map(Number);
      return {
        value: String(l.id), label: `${l.lot_code}  ${l.plant ?? "?"}`,
        hint: `sown ${shortDate(l.started_on)} · ${fmtNum(l.current_trays)} trays of ${l.current_size}${l.location ? ` · ${l.location}` : ""}`,
        keys: `${l.lot_code.replace("L-", "")} ${m}/${d} ${y}-${m}-${d} ${l.current_size}s`,
      };
    }), [lots]);
  const lot = openId ? lots?.find((l) => l.id === openId) ?? null : null;

  function open(id: string) { setPick(id); if (id) setOpenId(Number(id)); }
  function closed() { setOpenId(null); setPick(""); setTimeout(() => finder.current?.focus(), 0); }

  return (
    <>
      <h1>Transplanting</h1>
      <p className="sub">Type the lot number from the tag, or the variety and the sow date (e.g. <i>echi white dec 9</i>), then Enter.
        The transplant box opens next to every order for that variety, so you can change where its plugs go before you save.</p>
      {error && <div className="banner err">{error}</div>}
      {!lots && !error && <p>Loading…</p>}
      {lots && (
        <div className="tp-find">
          <label className="field" style={{ maxWidth: 640 }}>Lot
            <Combo ref={finder} value={pick} options={options} onChange={open} placeholder="L-0379, or echinacea white swan dec 9" />
          </label>
          {done.length > 0 && <p className="muted">Done this session: {done.join(" · ")}</p>}
        </div>
      )}
      {lot && lots && (
        <Transplant key={lot.id} lot={lot} lots={lots} lists={lists} startSize={transplantSize(lot, lineMap)}
          side={<VarietyOrders lot={lot} lots={lots} lines={lines} onChanged={load} />}
          onClose={closed}
          onSaved={(r) => {
            setDone((d) => [...d, `${r.transplanted.lot_code} → ${fmtNum(r.transplanted.current_trays)} trays of ${r.transplanted.current_size}`]);
            load(); closed();
          }} />
      )}
    </>
  );
}

/** Every open order for the lot's variety, Millgrove included, with the plugs this lot covers.
 * Type in "From this lot" to change it; Enter or Tab saves that cell. */
function VarietyOrders({ lot, lots, lines, onChanged }: { lot: Lot; lots: Lot[]; lines: OrderLine[]; onChanged: () => void }) {
  const [error, setError] = useState("");
  const rows = lines
    .filter((l) => l.plant_id === lot.plant_id && !l.cancelled && l.qty_plugs > Number(l.shipped_plugs ?? 0))
    .sort((a, b) => a.target_date.localeCompare(b.target_date) || a.customer.localeCompare(b.customer));
  const fromLot = (l: OrderLine) => lot.allocations.filter((a) => a.order_line_id === l.id).reduce((n, a) => n + Number(a.plugs ?? 0), 0);
  const otherLots = (l: OrderLine) => lots.filter((x) => x.id !== lot.id && x.allocations.some((a) => a.order_line_id === l.id && Number(a.plugs) > 0)).map((x) => x.lot_code);
  async function setCell(l: OrderLine, raw: string, old: number) {
    const v = raw.trim() === "" ? 0 : Number(raw.replace(/,/g, ""));
    if (!(v >= 0)) return setError("Type a number of plugs, or leave it empty for none.");
    if (v === old) return;
    try {
      setError("");
      await api.setAllocation({ lot_id: lot.id, order_line_id: l.id, amount: v, reason: "Changed while transplanting", expected_version: lot.row_version });
      onChanged();
    } catch (e) { setError((e as Error).message); }
  }
  const total = rows.reduce((n, l) => n + fromLot(l), 0);
  return (
    <>
      <h3 style={{ margin: "0 0 4px" }}>Orders for {lot.plant}</h3>
      <p className="muted" style={{ marginTop: 0 }}>Counts here are in <Unit of="plugs" /> (the orders' unit). Plugs from {lot.lot_code} are under "From this lot". Change one and press Enter to move this lot's plugs to another order.</p>
      {error && <div className="banner err">{error}</div>}
      {rows.length === 0 ? <p className="muted">No open orders for this variety: it's all extras.</p> : (
        <table className="t dense tp-orders">
          <thead><tr><th>Customer</th><th>Ships</th><th className="num">Size</th><th className="num">Ordered <Unit of="plugs" /></th><th className="num">Still needs <Unit of="plugs" /></th><th className="num">From this lot <Unit of="plugs" /></th><th>Other lots</th></tr></thead>
          <tbody>
            {rows.map((l) => {
              const mine = fromLot(l);
              const needs = Math.max(0, l.qty_plugs - Number(l.shipped_plugs ?? 0) - Number(l.plugs_covered ?? 0));
              return (
                <tr key={l.id} className={l.customer_kind === "internal" ? "mg" : ""}>
                  <td>{l.customer}</td><td className="nw">{shortDate(l.target_date)}</td><td className="num">{l.size}</td>
                  <td className="num">{fmtNum(l.qty_plugs - Number(l.shipped_plugs ?? 0))}</td>
                  <td className="num">{needs > 0 ? <span className="chip short">{fmtNum(needs)}</span> : <span className="chip ok">covered</span>}</td>
                  <td className="num"><input className="tp-cell" key={`${l.id}:${mine}`} defaultValue={mine ? String(mine) : ""} inputMode="numeric"
                    aria-label={`Plugs from ${lot.lot_code} for ${l.customer} ${l.target_date}`}
                    onBlur={(e) => setCell(l, e.target.value, mine)}
                    onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); e.stopPropagation(); (e.target as HTMLInputElement).blur(); } }} /></td>
                  <td className="muted">{otherLots(l).join(", ")}</td>
                </tr>
              );
            })}
          </tbody>
          <tfoot><tr><td colSpan={5}>This lot covers</td><td className="num"><b>{fmtNum(total)}</b> plugs</td><td /></tr></tfoot>
        </table>
      )}
    </>
  );
}
