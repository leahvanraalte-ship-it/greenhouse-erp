// Plug seasons (Sept 1 to Aug 31). Every season stays in the app (Leah, Dec 15 2026).
// After a season ends, the Owner or Administrator closes it: its finished records become
// read-only, totals are saved, and an Excel copy goes to the backups folder. Anything still
// open carries forward. Everyone can look at past seasons and download them.
import { useEffect, useState } from "react";
import { api, fmtDate, fmtNum, type LooseEnds, type SeasonRow, type SeasonSummary } from "./api.ts";
import { can } from "./auth.ts";
import { Modal } from "./parts.tsx";
import { useAutoRefresh } from "./refresh.ts";

const n = (v: number) => Math.round(v).toLocaleString("en-US");

export function Seasons() {
  const [rows, setRows] = useState<SeasonRow[] | null>(null);
  const [error, setError] = useState("");
  const [flash, setFlash] = useState("");
  const [closing, setClosing] = useState<SeasonRow | null>(null);
  const [reopening, setReopening] = useState<SeasonRow | null>(null);
  const [viewing, setViewing] = useState<SeasonRow | null>(null);
  const load = () => api.seasons().then(setRows).catch((e) => setError(e.message));
  useEffect(() => { load(); }, []);
  useAutoRefresh(load);
  const mayClose = can("new_season");

  return (
    <>
      <h1>Plug seasons</h1>
      <p className="sub">A plug season runs September 1 to August 31. On September 1 the app moves to the new season by itself, and unfinished orders, lots and to-dos carry over.
        {mayClose ? " Once a season is over and tidied up, close it: its finished records become read-only and an Excel copy is saved to the backups folder." : ""}</p>
      {error && <div className="banner err">{error}</div>}
      {flash && <div className="banner ok" onClick={() => setFlash("")}>{flash}</div>}
      {!rows && !error && <p>Loading…</p>}
      {rows && (
        <div className="scroll">
          <table className="t">
            <thead>
              <tr>
                <th>Season</th><th>Dates</th><th className="num">Order lines</th><th className="num" title="Customer orders, not Millgrove">Plugs ordered</th><th className="num">Plugs shipped</th>
                <th className="num">Lots</th><th className="num">Spray records</th><th>Status</th><th></th>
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
                  <td className="num">{n(r.spray_records)}</td>
                  <td style={{ whiteSpace: "nowrap" }}>
                    {r.closed_at ? <span className="chip none" title={r.notes ?? ""}>🔒 Closed {fmtDate(r.closed_at.slice(0, 10))} by {r.closed_by}</span>
                      : r.ended ? <span className="chip short">Over, not closed yet</span>
                      : r.current ? <span className="chip ok">Open</span> : <span className="chip">Coming up</span>}
                  </td>
                  <td>
                    <div className="actions" style={{ flexWrap: "nowrap" }}>
                      {r.closed_at && <button className="btn small" onClick={() => setViewing(r)}>Totals</button>}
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
    </>
  );
}

function CloseSeason({ season, onClose, onDone }: { season: SeasonRow; onClose: () => void; onDone: (msg: string) => void }) {
  const [loose, setLoose] = useState<LooseEnds | null>(null);
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => { api.looseEnds(season.start_year).then(setLoose).catch((e) => setError(e.message)); }, [season.start_year]);
  const save = async () => {
    setBusy(true); setError("");
    try {
      const r = await api.closeSeason(season.start_year, notes);
      onDone(`${season.label} is closed.${r.saved_to ? " An Excel copy was saved to the backups folder." : ""}`);
    } catch (e: any) { setError(e.message); setBusy(false); }
  };
  const count = loose ? loose.lines.length + loose.lots.length + loose.tasks.length : 0;
  return (
    <Modal title={`Close the ${season.label} season`} onClose={onClose} wide>
      <p>Closing makes the season's finished records read-only: shipped and cancelled order lines, lots that are shipped, dumped or potted up,
        done to-dos and spray records. Totals are saved and an Excel copy goes to the backups folder. Nothing is deleted, and the Owner can reopen it.</p>
      {error && <div className="banner err">{error}</div>}
      {!loose && !error && <p>Checking for loose ends…</p>}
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
                {loose.lots.length > 0 && <tr className="group"><td colSpan={4}>Lots still on the floor ({loose.lots.length})</td></tr>}
                {loose.lots.map((l) => (
                  <tr key={`t${l.id}`}><td>{l.lot_code} · {l.status}</td><td>{l.plant}</td><td>{l.size}s</td>
                    <td className="num">{fmtNum(l.trays)} trays{l.location ? ` · ${l.location}` : ""}</td></tr>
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
        <input value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="e.g. Closed after the October count" style={{ width: "100%" }} />
      </label>
      <div className="actions" style={{ marginTop: 12 }}>
        <button className="btn primary" disabled={!loose || busy} onClick={save}>{busy ? "Closing…" : `Close ${season.label}`}</button>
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
          <div style={{ display: "flex", gap: 16, flexWrap: "wrap" }}>
            {top("Top customers", s.customers)}{top("Top varieties", s.varieties)}{top("Top genera", s.genera)}
          </div>
        </>
      )}
    </Modal>
  );
}
