// Taking an inventory (Leah, Dec 15 2026): count the trays left of every lot on the floor from this
// season or older, then give each leftover a home. Usually mid-September (end of season) and
// November/December (winter). Each count corrects the lot in the app (a "counted" tray log line).
import { matchesSearch } from "../../shared/search.ts";
import { useEffect, useRef, useState } from "react";
import { activeLocations, api, fmtDate, fmtNum, type Inventory, type InventoryLot, type Lists } from "./api.ts";
import { can } from "./auth.ts";
import { Modal, SearchBox, Unit } from "./parts.tsx";
import { workDate } from "./work.ts";
import { LOSS_REASONS } from "../../shared/lossReasons.ts";
import { HelpTip } from "./help/Help.tsx";

const KIND_HELP: Record<string, string> = {
  "end of season": "Mid-September: count the old plugs, then give each leftover a home (allot it, keep it, stock plants, dump).",
  winter: "November/December: count the older plugs again and record what moved outside, became stock plants or was dumped. Close the season after this one.",
  other: "A count at any other time.",
};

export function InventoryScreen({ id, lists, onClose }: { id: number; lists: Lists; onClose: () => void }) {
  const [data, setData] = useState<{ inventory: Inventory; lots: InventoryLot[] } | null>(null);
  const [view, setView] = useState<"count" | "leftovers">("count");
  const [error, setError] = useState("");
  const load = () => api.inventory(id).then(setData).catch((e) => setError(e.message));
  useEffect(() => { load(); }, [id]);
  const inv = data?.inventory;
  const lots = data?.lots ?? [];
  const counted = lots.filter((l) => l.count).length;
  const leftovers = lots.filter((l) => l.trays > 0 && l.allotted.length === 0 && ["growing", "saleable"].includes(l.status));
  return (
    <Modal title={inv ? `Inventory: ${inv.name}` : "Inventory"} onClose={onClose} wide help="inventory">
      {inv && <p className="sub" style={{ marginTop: 0 }}>{KIND_HELP[inv.kind]} Started {fmtDate(inv.started_on)} by {inv.started_by}.
        {inv.finished_at ? ` Marked finished by ${inv.finished_by}.` : ""}</p>}
      {error && <div className="banner err" onClick={() => setError("")}>{error}</div>}
      <div className="subtabs" style={{ display: "flex", gap: 6, marginBottom: 10 }}>
        <button className={`btn small ${view === "count" ? "primary" : ""}`} onClick={() => setView("count")}>1. Count ({counted} of {lots.length})</button>
        <button className={`btn small ${view === "leftovers" ? "primary" : ""}`} onClick={() => setView("leftovers")}>2. Leftovers ({leftovers.length})</button>
      </div>
      {!data && !error && <p>Loading…</p>}
      {data && view === "count" && <CountList inv={data.inventory} lots={lots} reload={load} setError={setError} />}
      {data && view === "leftovers" && <Leftovers lots={leftovers} lists={lists} reload={load} setError={setError} onAllot={onClose} />}
      <div className="actions" style={{ marginTop: 12 }}>
        {inv && can("tray_log") && (inv.finished_at
          ? <button className="btn" onClick={() => api.finishInventory(inv.id, false).then(load)}>Reopen this inventory</button>
          : <button className="btn" onClick={() => api.finishInventory(inv.id, true).then(load)} title="All counts are in">Mark finished</button>)}
        <button className="btn primary" onClick={onClose}>Done for now</button>
      </div>
    </Modal>
  );
}

/** One row per lot, sorted by location so you can walk the houses. Type the trays, Enter saves and moves down. */
function CountList({ inv, lots, reload, setError }: { inv: Inventory; lots: InventoryLot[]; reload: () => Promise<unknown>; setError: (s: string) => void }) {
  const [typed, setTyped] = useState<Record<number, string>>({});
  const [search, setSearch] = useState("");
  const [onlyLeft, setOnlyLeft] = useState(false);
  const boxes = useRef<Record<number, HTMLInputElement | null>>({});
  const busy = useRef(new Set<number>());
  const shown = lots.filter((l) => (!onlyLeft || !l.count) && matchesSearch(search, l.lot_code, l.plant, l.location));
  const editable = can("tray_log") && !inv.finished_at;
  const save = async (id: number, next?: number) => {
    const v = typed[id];
    const lot = lots.find((l) => l.id === id);
    const same = v !== undefined && !!lot?.count && Number(v) === lot.count.counted;
    if (v === undefined || v.trim() === "" || busy.current.has(id) || same) {
      if (same) setTyped((t) => { const c = { ...t }; delete c[id]; return c; });
      if (next !== undefined) boxes.current[next]?.focus();
      return;
    }
    busy.current.add(id);
    try {
      await api.countLot(inv.id, id, v.trim());
      setTyped((t) => { const c = { ...t }; delete c[id]; return c; });
      await reload();
      if (next !== undefined) boxes.current[next]?.focus();
    } catch (e: any) { setError(e.message); }
    busy.current.delete(id);
  };
  let lastLoc: string | null | undefined;
  return (
    <>
      <p>Type the <Unit of="trays" /> left of each lot (0 if it's gone). It saves as you go. Each count corrects the lot in the app.</p>
      <div className="bar">
        <SearchBox value={search} onChange={setSearch} label="Find a lot" placeholder="Find: lot, plant, location…" />
        <label className="check"><input type="checkbox" checked={onlyLeft} onChange={(e) => setOnlyLeft(e.target.checked)} /> Only lots not counted yet</label>
      </div>
      <div className="scroll" style={{ maxHeight: "50vh" }}>
        <table className="t">
          <thead><tr><th>Lot</th><th>Plant</th><th>Size</th><th>Season</th><th className="num">In the app <Unit of="trays" /></th><th className="num">Counted <Unit of="trays" /></th><th className="num">Difference <Unit of="trays" /></th></tr></thead>
          <tbody>
            {shown.map((l, i) => {
              const before = l.count ? l.count.before : l.trays;
              const val = typed[l.id] ?? (l.count ? String(l.count.counted) : "");
              const diff = val.trim() === "" ? null : Number(val) - before;
              const header = l.location !== lastLoc ? <tr className="group" key={`g${l.id}`}><td colSpan={7}>{l.location ?? "No location"}</td></tr> : null;
              lastLoc = l.location;
              return [header,
                <tr key={l.id}>
                  <td>{l.lot_code}</td><td>{l.plant}</td><td>{l.size}s</td><td className="muted">{l.season}</td>
                  <td className="num">{fmtNum(before)}</td>
                  <td className="num">
                    {editable ? <input ref={(el) => { boxes.current[l.id] = el; }} style={{ width: 70, textAlign: "right" }} inputMode="decimal" value={val}
                      onChange={(e) => setTyped((t) => ({ ...t, [l.id]: e.target.value }))}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === "ArrowDown") { e.preventDefault(); save(l.id, shown[i + 1]?.id); }
                        if (e.key === "ArrowUp") { e.preventDefault(); boxes.current[shown[i - 1]?.id]?.focus(); }
                      }}
                      onBlur={() => typed[l.id] !== undefined && save(l.id)} /> : l.count ? fmtNum(l.count.counted) : ""}
                    {l.count && typed[l.id] === undefined && <span title={`Counted by ${l.count.by}`}> ✓</span>}
                  </td>
                  <td className="num">{diff === null || isNaN(diff) ? "" : Math.abs(diff) < 0.001 ? "matches" : <b>{diff > 0 ? "+" : ""}{fmtNum(diff)}</b>}</td>
                </tr>];
            })}
          </tbody>
        </table>
      </div>
    </>
  );
}

/** Lots with trays left and no order waiting for them: give each one a home. */
function Leftovers({ lots, lists, reload, setError, onAllot }: { lots: InventoryLot[]; lists: Lists; reload: () => Promise<unknown>; setError: (s: string) => void; onAllot: () => void }) {
  const [moving, setMoving] = useState<number | null>(null);
  const [loc, setLoc] = useState("");
  const [dumping, setDumping] = useState<number | null>(null);
  // Leftovers are usually extras nobody needs, so the reason starts at Cleanup cull.
  const [reason, setReason] = useState("cleanup");
  const [why, setWhy] = useState("");
  const act = async (l: InventoryLot, kind: "stock plants" | "dumped" | "moved") => {
    try {
      await api.addEvent(l.id, { kind, happened_on: workDate(), trays: kind === "moved" ? null : l.trays, location_id: kind === "moved" ? Number(loc) : null,
        notes: kind === "moved" ? "Leftover after the count" : kind === "dumped" ? (why.trim() || "Leftover after the count") : null,
        loss_reason: kind === "dumped" ? reason : null, expected_version: l.row_version });
      setMoving(null); setLoc(""); setDumping(null); setWhy("");
      await reload();
    } catch (e: any) { setError(e.message); }
  };
  const allot = (l: InventoryLot) => { onAllot(); window.dispatchEvent(new CustomEvent("open-allocate", { detail: l.plant })); };
  return (
    <>
      <p>These lots have trays left but no order waiting for them. Give each one a home: allot it to a remaining or next-year order, move it (e.g. outside for the winter),
        make it stock plants, or dump it. Anything you keep as is stays on the floor as extras.</p>
      {lots.length === 0 && <div className="banner ok">No leftovers: every lot with trays is allotted to an order.</div>}
      {lots.length > 0 && (
        <div className="scroll" style={{ maxHeight: "50vh" }}>
          <table className="t">
            <thead><tr><th>Lot</th><th>Plant</th><th>Size</th><th className="num"><Unit of="trays" /></th><th>Where</th><th></th></tr></thead>
            <tbody>
              {lots.map((l) => (
                <tr key={l.id}>
                  <td>{l.lot_code}</td><td>{l.plant}</td><td>{l.size}s</td><td className="num"><b>{fmtNum(l.trays)}</b></td><td>{l.location ?? ""}</td>
                  <td>
                    {dumping === l.id ? (
                      <div className="actions" style={{ flexWrap: "nowrap" }}>
                        <select autoFocus value={reason} onChange={(e) => setReason(e.target.value)} aria-label="Why dump it">
                          {LOSS_REASONS.map((r) => <option key={r.value} value={r.value}>{r.label}</option>)}
                        </select>
                        <HelpTip id="lossReason" />
                        <input value={why} onChange={(e) => setWhy(e.target.value)} placeholder={reason === "other" ? "Required: say why" : "Note (optional)"}
                          onKeyDown={(e) => { if (e.key === "Enter" && !(reason === "other" && !why.trim())) act(l, "dumped"); if (e.key === "Escape") setDumping(null); }} />
                        <button className="btn small primary" disabled={reason === "other" && !why.trim()} onClick={() => act(l, "dumped")}>Dump {fmtNum(l.trays)} trays</button>
                        <button className="btn small" onClick={() => setDumping(null)}>Cancel</button>
                      </div>
                    ) : moving === l.id ? (
                      <div className="actions" style={{ flexWrap: "nowrap" }}>
                        <select autoFocus value={loc} onChange={(e) => setLoc(e.target.value)}>
                          <option value="">Move to…</option>
                          {activeLocations(lists).map((x) => <option key={x.id} value={x.id}>{x.code}{x.holds_plugs ? "" : ` (${x.kind})`}</option>)}
                        </select>
                        <button className="btn small primary" disabled={!loc} onClick={() => act(l, "moved")}>Move</button>
                        <button className="btn small" onClick={() => setMoving(null)}>Cancel</button>
                      </div>
                    ) : (
                      <div className="actions" style={{ flexWrap: "nowrap" }}>
                        {can("allocate") && <button className="btn small primary" onClick={() => allot(l)} title="Open Allocate for this plant">Allot…</button>}
                        {can("tray_log") && <>
                          <button className="btn small" onClick={() => { setMoving(l.id); setLoc(""); setDumping(null); }}>Move…</button>
                          <button className="btn small" onClick={() => act(l, "stock plants")} title="All trays become stock plants and leave plug inventory">Stock plants</button>
                        </>}
                        {can("dump_trays") && <button className="btn small" onClick={() => { setDumping(l.id); setMoving(null); setReason("cleanup"); setWhy(""); }}>Dump…</button>}
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

/** Start an inventory: which kind, and which season it's for. */
export function NewInventory({ seasons, onClose, onStarted }: { seasons: { start_year: number; label: string; closed_at: string | null }[]; onClose: () => void; onStarted: (inv: Inventory) => void }) {
  const m = Number(new Date().toLocaleDateString("en-CA", { timeZone: "America/Toronto" }).slice(5, 7));
  const open = seasons.filter((s) => !s.closed_at);
  // Dec-Feb: the winter count is usually for the season that just ended.
  const [year, setYear] = useState(String((m <= 2 ? open.find((s) => !s.closed_at && seasons.indexOf(s) > 0) : open[0])?.start_year ?? open[0]?.start_year ?? ""));
  const [kind, setKind] = useState(m >= 8 && m <= 10 ? "end of season" : m >= 11 || m <= 2 ? "winter" : "other");
  const [error, setError] = useState("");
  const start = async () => {
    try { onStarted(await api.newInventory(kind, Number(year))); } catch (e: any) { setError(e.message); }
  };
  return (
    <Modal title="Take an inventory" onClose={onClose} help="inventory">
      {error && <div className="banner err">{error}</div>}
      <label className="field">Which inventory
        <select value={kind} onChange={(e) => setKind(e.target.value)}>
          <option value="end of season">End of season (mid-September)</option>
          <option value="winter">Winter (November/December)</option>
          <option value="other">Other count</option>
        </select>
      </label>
      <p className="muted">{KIND_HELP[kind]}</p>
      <label className="field">For the season
        <select value={year} onChange={(e) => setYear(e.target.value)}>
          {open.map((s) => <option key={s.start_year} value={s.start_year}>{s.label}</option>)}
        </select>
      </label>
      <p className="muted">It lists every lot on the floor from that season or older. Next year's crop (started from September on, or grown for next season's orders) isn't included.</p>
      <div className="actions" style={{ marginTop: 12 }}>
        <button className="btn primary" disabled={!year} onClick={start}>Start counting</button>
        <button className="btn" onClick={onClose}>Cancel</button>
      </div>
    </Modal>
  );
}
