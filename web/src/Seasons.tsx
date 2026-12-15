// Plug seasons (Dec 1 to Nov 30). Every season stays in the app (Leah, Dec 15 2026).
// After a season ends the growers count the plugs left (inventory) so the app can be reconciled,
// then the Owner or Administrator closes it by hand: its finished records become read-only, totals
// are saved, and an Excel copy goes to the backups folder. Anything still open carries forward.
// Spray and test records are one ongoing log and don't follow seasons.
import { useEffect, useRef, useState } from "react";
import { api, fmtDate, fmtNum, type LooseEnds, type SeasonRow, type SeasonSummary } from "./api.ts";
import { can } from "./auth.ts";
import { Modal } from "./parts.tsx";
import { useAutoRefresh } from "./refresh.ts";
import { SEASON_RUNS } from "./season.ts";

const n = (v: number) => Math.round(v).toLocaleString("en-US");

export function Seasons() {
  const [rows, setRows] = useState<SeasonRow[] | null>(null);
  const [error, setError] = useState("");
  const [flash, setFlash] = useState("");
  const [closing, setClosing] = useState<SeasonRow | null>(null);
  const [reopening, setReopening] = useState<SeasonRow | null>(null);
  const [viewing, setViewing] = useState<SeasonRow | null>(null);
  const [counting, setCounting] = useState<SeasonRow | null>(null);
  const load = () => api.seasons().then(setRows).catch((e) => setError(e.message));
  useEffect(() => { load(); }, []);
  useAutoRefresh(load);
  const mayClose = can("new_season");

  return (
    <>
      <h1>Plug seasons</h1>
      <p className="sub">A plug season runs {SEASON_RUNS}. On December 1 the app moves to the new season by itself, and unfinished orders, lots and to-dos carry over.
        Once a season is over, the growers count the plugs left (inventory) and then it's closed: its finished records become read-only and an Excel copy is saved to the backups folder.
        Spray and test records are one ongoing log and aren't split by season.</p>
      {error && <div className="banner err">{error}</div>}
      {flash && <div className="banner ok" onClick={() => setFlash("")}>{flash}</div>}
      {!rows && !error && <p>Loading…</p>}
      {rows && (
        <div className="scroll">
          <table className="t">
            <thead>
              <tr>
                <th>Season</th><th>Dates</th><th className="num">Order lines</th><th className="num" title="Customer orders, not Millgrove">Plugs ordered</th><th className="num">Plugs shipped</th>
                <th className="num">Lots</th><th>Status</th><th></th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.start_year}>
                  <td><b>{r.label}</b>{r.current && <span className="chip ok" style={{ marginLeft: 6 }}>this season</span>}</td>
                  <td style={{ whiteSpace: "nowrap" }}>{fmtDate(r.start)} to {fmtDate(r.end)}</td>
                  <td className="num">{n(r.order_lines)}{r.open_lines > 0 && <span className="muted"> ({n(r.open_lines)} open)</span>}</td>
                  <td className="num">{n(r.plugs_ordered)}</td>
                  <td className="num">{n(r.plugs_shipped)}</td>
                  <td className="num">{n(r.lots)}{r.open_lots > 0 && <span className="muted"> ({n(r.open_lots)} on the floor)</span>}</td>
                  <td style={{ whiteSpace: "nowrap" }}>
                    {r.closed_at ? <span className="chip none" title={r.notes ?? ""}>🔒 Closed {fmtDate(r.closed_at.slice(0, 10))} by {r.closed_by}</span>
                      : r.ended ? <span className="chip short">Over, not closed yet</span>
                      : r.current ? <span className="chip ok">Open</span> : <span className="chip">Coming up</span>}
                  </td>
                  <td>
                    <div className="actions" style={{ flexWrap: "nowrap" }}>
                      {r.closed_at && <button className="btn small" onClick={() => setViewing(r)}>Totals</button>}
                      {r.ended && !r.closed_at && can("tray_log") && <button className="btn small" onClick={() => setCounting(r)}>Inventory count</button>}
                      {can("export") && <a className="btn small" href={`/api/seasons/${r.start_year}/archive.xlsx`}>Download Excel</a>}
                      {mayClose && r.ended && !r.closed_at && <button className="btn small primary" onClick={() => setClosing(r)}>Close season…</button>}
                      {mayClose && r.closed_at && <button className="btn small" onClick={() => setReopening(r)}>Reopen…</button>}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {closing && <CloseSeason season={closing} onClose={() => setClosing(null)} onDone={(msg) => { setClosing(null); setFlash(msg); load(); }} />}
      {reopening && <ReopenSeason season={reopening} onClose={() => setReopening(null)} onDone={(msg) => { setReopening(null); setFlash(msg); load(); }} />}
      {viewing && <SeasonTotals season={viewing} onClose={() => setViewing(null)} />}
      {counting && <InventoryCount season={counting} onClose={() => { setCounting(null); load(); }} />}
    </>
  );
}

function CloseSeason({ season, onClose, onDone }: { season: SeasonRow; onClose: () => void; onDone: (msg: string) => void }) {
  const [loose, setLoose] = useState<LooseEnds | null>(null);
  const [notes, setNotes] = useState("");
  const [withoutCount, setWithoutCount] = useState(false);
  const [counting, setCounting] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const loadLoose = () => api.looseEnds(season.start_year).then(setLoose).catch((e) => setError(e.message));
  useEffect(() => { loadLoose(); }, [season.start_year]);
  const save = async () => {
    setBusy(true); setError("");
    try {
      const r = await api.closeSeason(season.start_year, notes, withoutCount);
      onDone(`${season.label} is closed.${r.saved_to ? " An Excel copy was saved to the backups folder." : ""}`);
    } catch (e: any) { setError(e.message); setBusy(false); }
  };
  const floorLots = loose ? loose.lots.filter((l) => !l.count || l.count.counted > 0) : [];
  const count = loose ? loose.lines.length + floorLots.length + loose.tasks.length : 0;
  const notCounted = loose ? loose.lots.filter((l) => !l.count).length : 0;
  const counted = loose ? loose.lots.filter((l) => l.count) : [];
  const diffs = counted.filter((l) => Math.abs(l.count!.counted - l.count!.before) > 0.001);
  if (counting) return <InventoryCount season={season} onClose={() => { setCounting(false); loadLoose(); }} />;
  return (
    <Modal title={`Close the ${season.label} season`} onClose={onClose} wide>
      <p>Closing makes the season's finished records read-only: shipped and cancelled order lines, lots that are shipped, dumped or potted up,
        and done to-dos. Totals are saved and an Excel copy goes to the backups folder. Nothing is deleted, and the Owner can reopen it.</p>
      {error && <div className="banner err">{error}</div>}
      {!loose && !error && <p>Checking for loose ends…</p>}
      {loose && loose.lots.length > 0 && (
        <div className={`banner ${notCounted ? "err" : "ok"}`}>
          <b>1. Inventory:</b>{" "}
          {notCounted
            ? <>{notCounted} of {loose.lots.length} lots still on the floor haven't been counted. Growers count the trays left so the app can be reconciled before closing.{" "}
                {can("tray_log") && <button className="btn small" onClick={() => setCounting(true)}>Take the inventory</button>}</>
            : <>All {loose.lots.length} lots counted. {diffs.length ? `${diffs.length} differed from the app (now corrected in each lot's tray log): ${n(counted.reduce((t, l) => t + l.count!.counted - l.count!.before, 0))} trays overall.` : "Every count matched the app."}{" "}
                {can("tray_log") && <button className="btn small" onClick={() => setCounting(true)}>Review counts</button>}</>}
        </div>
      )}
      {loose && count === 0 && <div className="banner ok">No loose ends: everything in {season.label} is shipped, finished or cancelled.</div>}
      {loose && count > 0 && (
        <>
          <p><b>These are still open and will carry forward</b> into the next season, staying editable. If any should have been finished (shipped, dumped, cancelled),
            fix them first on the Orders, Lots or To do tabs.</p>
          <div className="scroll" style={{ maxHeight: 300 }}>
            <table className="t">
              <tbody>
                {loose.lines.length > 0 && <tr className="group"><td colSpan={4}>Order lines not fully shipped ({loose.lines.length})</td></tr>}
                {loose.lines.map((l) => (
                  <tr key={`l${l.id}`}><td>{fmtDate(l.target_date)} · {l.customer}</td><td>{l.plant}</td><td>{l.size}s</td>
                    <td className="num">{fmtNum(l.shipped)} of {fmtNum(l.qty_plugs)} shipped</td></tr>
                ))}
                {floorLots.length > 0 && <tr className="group"><td colSpan={4}>Lots still on the floor ({floorLots.length})</td></tr>}
                {floorLots.map((l) => (
                  <tr key={`t${l.id}`}><td>{l.lot_code} · {l.status}</td><td>{l.plant}</td><td>{l.size}s</td>
                    <td className="num">{fmtNum(l.trays)} {l.trays === 1 ? "tray" : "trays"}{l.location ? ` · ${l.location}` : ""}</td></tr>
                ))}
                {loose.tasks.length > 0 && <tr className="group"><td colSpan={4}>To-dos still planned ({loose.tasks.length})</td></tr>}
                {loose.tasks.map((t) => (
                  <tr key={`k${t.id}`}><td>{fmtDate(t.planned_for)} · {t.kind}</td><td>{t.plant}</td><td>{t.size ? `${t.size}s` : ""}</td>
                    <td className="num">{t.trays ? `${fmtNum(t.trays)} trays` : ""}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
      <label style={{ display: "block", marginTop: 10 }}>Note (optional)
        <input value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="e.g. Closed after the December count" style={{ width: "100%" }} />
      </label>
      {notCounted > 0 && (
        <label className="check" style={{ display: "block", marginTop: 8 }}>
          <input type="checkbox" checked={withoutCount} onChange={(e) => setWithoutCount(e.target.checked)} /> Close without a full count ({notCounted} lots not counted)
        </label>
      )}
      <div className="actions" style={{ marginTop: 12 }}>
        <button className="btn primary" disabled={!loose || busy || (notCounted > 0 && !withoutCount)} onClick={save}>{busy ? "Closing…" : `Close ${season.label}`}</button>
        <button className="btn" onClick={onClose}>Cancel</button>
      </div>
    </Modal>
  );
}

function ReopenSeason({ season, onClose, onDone }: { season: SeasonRow; onClose: () => void; onDone: (msg: string) => void }) {
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");
  const save = async () => {
    try { await api.reopenSeason(season.start_year, reason); onDone(`${season.label} is open again. Close it again once the fix is made.`); }
    catch (e: any) { setError(e.message); }
  };
  return (
    <Modal title={`Reopen ${season.label}`} onClose={onClose}>
      <p>Reopening lets people change {season.label}'s records again. It's logged with your name and reason.</p>
      {error && <div className="banner err">{error}</div>}
      <label style={{ display: "block" }}>Why?
        <input autoFocus value={reason} onChange={(e) => setReason(e.target.value)} onKeyDown={(e) => e.key === "Enter" && save()}
          placeholder="e.g. Fix a shipped quantity for CBV" style={{ width: "100%" }} />
      </label>
      <div className="actions" style={{ marginTop: 12 }}>
        <button className="btn primary" disabled={!reason.trim()} onClick={save}>Reopen</button>
        <button className="btn" onClick={onClose}>Cancel</button>
      </div>
    </Modal>
  );
}

function SeasonTotals({ season, onClose }: { season: SeasonRow; onClose: () => void }) {
  const [s, setS] = useState<SeasonSummary | null | undefined>(undefined);
  useEffect(() => { api.seasonSummary(season.start_year).then(setS).catch(() => setS(null)); }, [season.start_year]);
  const top = (title: string, list: SeasonSummary["customers"]) => (
    <div style={{ flex: 1, minWidth: 220 }}>
      <h3>{title}</h3>
      <table className="t">
        <thead><tr><th></th><th className="num">Shipped</th><th className="num">Ordered</th></tr></thead>
        <tbody>{list.slice(0, 10).map((x) => <tr key={x.name}><td>{x.name}</td><td className="num">{n(x.shipped)}</td><td className="num">{n(x.ordered)}</td></tr>)}</tbody>
      </table>
    </div>
  );
  return (
    <Modal title={`${season.label} totals, saved when it was closed`} onClose={onClose} wide>
      {s === undefined && <p>Loading…</p>}
      {s === null && <p>No totals were saved for this season.</p>}
      {s && (
        <>
          <p>{n(s.plugs_shipped)} of {n(s.plugs_ordered)} plugs ordered were shipped · {n(s.lots)} lots · {n(s.trays_dumped)} trays dumped.
            Carried forward: {s.carried_forward.order_lines} order lines, {s.carried_forward.lots} lots, {s.carried_forward.tasks} to-dos.
            Closed {fmtDate(s.closed_on)} by {s.closed_by}.</p>
          {s.inventory && <p>Inventory: {s.inventory.lots_counted} lots counted{s.inventory.lots_not_counted ? `, ${s.inventory.lots_not_counted} not counted` : ""}.
            The app had {n(s.inventory.trays_in_app)} trays, the count found {n(s.inventory.trays_counted)}
            {s.inventory.differences.length ? ` (${s.inventory.differences.length} lots differed: ${s.inventory.differences.slice(0, 8).map((d) => `${d.lot_code} ${fmtNum(d.before)}→${fmtNum(d.counted)}`).join(", ")}${s.inventory.differences.length > 8 ? " …" : ""})` : ", all matching"}.</p>}
          <div style={{ display: "flex", gap: 16, flexWrap: "wrap" }}>
            {top("Top customers", s.customers)}{top("Top varieties", s.varieties)}{top("Top genera", s.genera)}
          </div>
        </>
      )}
    </Modal>
  );
}

/** The inventory count before closing: one row per lot still on the floor; type the trays counted, Enter saves and moves down. */
function InventoryCount({ season, onClose }: { season: SeasonRow; onClose: () => void }) {
  const [loose, setLoose] = useState<LooseEnds | null>(null);
  const [typed, setTyped] = useState<Record<number, string>>({});
  const [error, setError] = useState("");
  const [saving, setSaving] = useState<number | null>(null);
  const [search, setSearch] = useState("");
  const boxes = useRef<Record<number, HTMLInputElement | null>>({});
  const load = () => api.looseEnds(season.start_year).then(setLoose).catch((e) => setError(e.message));
  useEffect(() => { load(); }, [season.start_year]);
  const lots = (loose?.lots ?? []).filter((l) => !search || `${l.lot_code} ${l.plant} ${l.location ?? ""}`.toLowerCase().includes(search.toLowerCase()));
  const busy = useRef(new Set<number>());
  const save = async (id: number, next?: number) => {
    const v = typed[id];
    const lot = loose?.lots.find((l) => l.id === id);
    const same = v !== undefined && !!lot?.count && Number(v) === lot.count.counted;
    // Nothing typed, the same number already saved, or this row is saving right now: just move on.
    if (v === undefined || v.trim() === "" || busy.current.has(id) || same) {
      if (same) setTyped((t) => { const c = { ...t }; delete c[id]; return c; });
      if (next !== undefined) boxes.current[next]?.focus();
      return;
    }
    busy.current.add(id);
    setSaving(id); setError("");
    try {
      await api.countLot(season.start_year, id, v.trim());
      setTyped((t) => { const c = { ...t }; delete c[id]; return c; });
      await load();
      if (next !== undefined) boxes.current[next]?.focus();
    } catch (e: any) { setError(e.message); }
    busy.current.delete(id);
    setSaving(null);
  };
  const done = (loose?.lots ?? []).filter((l) => l.count).length;
  return (
    <Modal title={`Inventory count to close ${season.label}`} onClose={onClose} wide>
      <p>Count the trays left of each lot on the floor and type the number (0 if it's gone). Enter saves and moves down. Each count goes in the lot's tray log,
        so the app now matches the floor. Counted lots with trays left carry forward into the next season.</p>
      {error && <div className="banner err">{error}</div>}
      <div className="bar">
        <label>Find<input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Lot, plant or location" /></label>
        <span className="muted" style={{ alignSelf: "end", marginBottom: 6 }}>{loose ? `${done} of ${loose.lots.length} lots counted` : "Loading…"}</span>
      </div>
      <div className="scroll" style={{ maxHeight: "55vh" }}>
        <table className="t">
          <thead><tr><th>Lot</th><th>Plant</th><th>Size</th><th>Location</th><th className="num">Trays in the app</th><th className="num">Counted</th><th className="num">Difference</th></tr></thead>
          <tbody>
            {lots.map((l, i) => {
              const before = l.count ? l.count.before : l.trays;
              const shown = typed[l.id] ?? (l.count ? String(l.count.counted) : "");
              const diff = shown.trim() === "" ? null : Number(shown) - before;
              return (
                <tr key={l.id}>
                  <td>{l.lot_code}</td><td>{l.plant}</td><td>{l.size}s</td><td>{l.location ?? ""}</td>
                  <td className="num">{fmtNum(before)}</td>
                  <td className="num">
                    <input ref={(el) => { boxes.current[l.id] = el; }} style={{ width: 70, textAlign: "right" }} inputMode="decimal" value={shown}
                      disabled={saving === l.id}
                      onChange={(e) => setTyped((t) => ({ ...t, [l.id]: e.target.value }))}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || (e.key === "ArrowDown")) { e.preventDefault(); save(l.id, lots[i + 1]?.id); }
                        if (e.key === "ArrowUp") { e.preventDefault(); boxes.current[lots[i - 1]?.id]?.focus(); }
                      }}
                      onBlur={() => typed[l.id] !== undefined && save(l.id)} />
                    {l.count && typed[l.id] === undefined && <span title={`Counted by ${l.count.by}`}> ✓</span>}
                  </td>
                  <td className="num">{diff === null || isNaN(diff) ? "" : Math.abs(diff) < 0.001 ? "matches" : <b>{diff > 0 ? "+" : ""}{fmtNum(diff)}</b>}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div className="actions" style={{ marginTop: 12 }}><button className="btn primary" onClick={onClose}>Done for now</button></div>
    </Modal>
  );
}
