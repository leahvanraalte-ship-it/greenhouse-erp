// Plug seasons (Dec 1 to Nov 30). Every season stays in the app (Leah, Dec 15 2026).
// Inventories (Inventory.tsx) are taken whenever needed, usually mid-September (end of season,
// leftovers get a home) and November/December (winter). After the winter count a Grower, the Owner
// or the Administrator closes the season by hand with the guided steps: its finished records become read-only, totals
// are saved, and an Excel copy goes to the backups folder. Anything still open carries forward.
// Spray and test records are one ongoing log and don't follow seasons.
import { HelpTip } from "./help/Help.tsx";
import { useEffect, useState, type ReactElement } from "react";
import { api, fmtDate, fmtNum, type Inventory, type Lists, type LooseEnds, type SeasonRow, type SeasonSummary } from "./api.ts";
import { InventoryScreen, NewInventory } from "./Inventory.tsx";
import { can } from "./auth.ts";
import { Modal, Unit } from "./parts.tsx";
import { useAutoRefresh } from "./refresh.ts";
import { SEASON_RUNS } from "./season.ts";

const n = (v: number) => Math.round(v).toLocaleString("en-US");

export function Seasons({ lists }: { lists: Lists }) {
  const [rows, setRows] = useState<SeasonRow[] | null>(null);
  const [error, setError] = useState("");
  const [flash, setFlash] = useState("");
  const [closing, setClosing] = useState<SeasonRow | null>(null);
  const [reopening, setReopening] = useState<SeasonRow | null>(null);
  const [viewing, setViewing] = useState<SeasonRow | null>(null);
  const [inventories, setInventories] = useState<Inventory[]>([]);
  const [openInv, setOpenInv] = useState<number | null>(null);
  const [starting, setStarting] = useState(false);
  const load = () => {
    api.seasons().then(setRows).catch((e) => setError(e.message));
    api.inventories().then(setInventories).catch(() => setInventories([]));
  };
  useEffect(() => { load(); }, []);
  useAutoRefresh(load);
  const mayClose = can("new_season");

  return (
    <>
      <h1>Plug seasons<HelpTip id="seasonsHow" /></h1>
      <p className="sub">A plug season runs {SEASON_RUNS}. On December 1 the app moves to the new season by itself, and unfinished orders, lots and to-dos carry over.
        Once a season is over, the growers count the trays left (inventory) and then it's closed: its finished records become read-only and an Excel copy is saved to the backups folder.
        Spray and test records are one ongoing log and aren't split by season.</p>
      {error && <div className="banner err">{error}</div>}
      {flash && <div className="banner ok" onClick={() => setFlash("")}>{flash}</div>}
      {!rows && !error && <p>Loading…</p>}
      {rows && (
        <div className="scroll">
          <table className="t">
            <thead>
              <tr>
                <th>Season</th><th>Dates</th><th className="num">Order lines</th><th className="num" title="Customer orders, not Millgrove">Ordered <Unit of="plugs" /></th><th className="num">Shipped <Unit of="plugs" /></th>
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
      <h2 style={{ marginTop: 24 }}>Inventories</h2>
      <p className="sub">Counts of the trays on the floor, usually mid-September (end of season: give each leftover a home) and November/December (winter: what moved outside,
        became stock plants or was dumped). Close the season after the winter count.</p>
      {can("tray_log") && rows && <button className="btn primary" onClick={() => setStarting(true)}>+ Take an inventory</button>}
      {inventories.length > 0 && (
        <div className="scroll" style={{ marginTop: 8 }}>
          <table className="t">
            <thead><tr><th>Inventory</th><th>Started</th><th className="num">Lots counted</th><th className="num">Still to count</th><th className="num">Differences <Unit of="trays" /></th><th>Status</th><th></th></tr></thead>
            <tbody>
              {inventories.map((i) => (
                <tr key={i.id}>
                  <td><b>{i.name}</b></td>
                  <td>{fmtDate(i.started_on)} by {i.started_by}</td>
                  <td className="num">{n(i.counted)}</td>
                  <td className="num">{i.finished_at ? "" : n(i.not_counted)}</td>
                  <td className="num">{i.differences ? `${i.differences} lots (${i.difference_trays > 0 ? "+" : ""}${fmtNum(i.difference_trays)} trays)` : ""}</td>
                  <td>{i.finished_at ? <span className="chip ok">Finished</span> : <span className="chip short">Counting</span>}</td>
                  <td><button className="btn small" onClick={() => setOpenInv(i.id)}>{i.finished_at ? "Open" : "Count"}</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {starting && rows && <NewInventory seasons={rows} onClose={() => setStarting(false)} onStarted={(inv) => { setStarting(false); setOpenInv(inv.id); load(); }} />}
      {openInv !== null && <InventoryScreen id={openInv} lists={lists} onClose={() => { setOpenInv(null); load(); }} />}
      {closing && <CloseSeason season={closing} lists={lists} inventories={inventories.filter((i) => i.start_year === closing.start_year)} reload={load} onClose={() => setClosing(null)} onDone={(msg) => { setClosing(null); setFlash(msg); load(); }} />}
      {reopening && <ReopenSeason season={reopening} onClose={() => setReopening(null)} onDone={(msg) => { setReopening(null); setFlash(msg); load(); }} />}
      {viewing && <SeasonTotals season={viewing} onClose={() => setViewing(null)} />}
    </>
  );
}

function CloseSeason({ season, lists, inventories, reload, onClose, onDone }: {
  season: SeasonRow; lists: Lists; inventories: Inventory[]; reload: () => void; onClose: () => void; onDone: (msg: string) => void;
}) {
  const [loose, setLoose] = useState<LooseEnds | null>(null);
  const [notes, setNotes] = useState("");
  const [withoutCount, setWithoutCount] = useState(false);
  const [counting, setCounting] = useState<number | null>(null);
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
  const [step, setStep] = useState(0);
  if (counting !== null) return <InventoryScreen id={counting} lists={lists} onClose={() => { setCounting(null); loadLoose(); reload(); }} />;
  const startWinter = async () => {
    try { const inv = await api.newInventory("winter", season.start_year); reload(); setCounting(inv.id); } catch (e: any) { setError(e.message); }
  };
  const STEPS = ["Start", "Orders", "Inventory", "To-dos", "Close"];
  const nav = (
    <div className="actions" style={{ marginTop: 14 }}>
      {step > 0 && <button className="btn" onClick={() => setStep(step - 1)}>← Back</button>}
      {step < STEPS.length - 1 && <button className="btn primary" disabled={!loose} onClick={() => setStep(step + 1)}>Next →</button>}
      {step === STEPS.length - 1 && <button className="btn primary" disabled={!loose || busy || (notCounted > 0 && !withoutCount)} onClick={save}>{busy ? "Closing…" : `Close ${season.label}`}</button>}
      <button className="btn" onClick={onClose}>{step === STEPS.length - 1 ? "Cancel" : "Finish later"}</button>
    </div>
  );
  const table = (rows: ReactElement[]) => <div className="scroll" style={{ maxHeight: 280 }}><table className="t"><tbody>{rows}</tbody></table></div>;
  return (
    <Modal title={`Close the ${season.label} season`} onClose={onClose} wide help="closeSeason">
      <div className="steps" style={{ display: "flex", gap: 6, marginBottom: 12, flexWrap: "wrap" }}>
        {STEPS.map((s, i) => (
          <button key={s} className={`btn small ${i === step ? "primary" : ""}`} onClick={() => setStep(i)}>{i + 1}. {s}</button>
        ))}
      </div>
      {error && <div className="banner err">{error}</div>}
      {!loose && !error && <p>Checking the season…</p>}

      {step === 0 && <>
        <p>This walks you through closing {season.label} ({fmtDate(season.start)} to {fmtDate(season.end)}). You can stop at any step and come back later; nothing is closed until the last step.</p>
        <ol>
          <li><b>Orders:</b> check the order lines that aren't fully shipped. Ship or cancel any that are really done; the rest carry over.</li>
          <li><b>Inventory:</b> the winter count (Nov/Dec) of every lot from this season still on the floor, and what moved outside, became stock plants or was dumped. The app corrects each lot to your count.</li>
          <li><b>To-dos:</b> check the seeding, cuttings and transplanting still planned.</li>
          <li><b>Close:</b> finished records become read-only, totals are saved, and an Excel copy goes to the backups folder.</li>
        </ol>
        <p className="muted">Everything still open (orders, lots with trays, planned to-dos) carries into the next season and stays editable, so delayed jobs aren't lost. Nothing is deleted, and a closed season can be reopened.</p>
      </>}

      {step === 1 && loose && <>
        <h3>Step 2: Orders not fully shipped ({loose.lines.length})</h3>
        {loose.lines.length === 0 ? <div className="banner ok">Every order line in {season.label} is shipped or cancelled.</div> : <>
          <p>These carry over to the next season. If one was actually shipped or won't happen, fix it on the <b>Orders</b> tab (Ship this order, or Edit → Cancel this line), then come back. Delayed jobs can stay as they are.</p>
          {table(loose.lines.map((l) => (
            <tr key={l.id}><td>{fmtDate(l.target_date)} · {l.customer}</td><td>{l.plant}</td><td>{l.size}s</td><td className="num">{fmtNum(l.shipped)} of {fmtNum(l.qty_plugs)} shipped</td></tr>)))}
          <button className="btn small" style={{ marginTop: 6 }} onClick={loadLoose}>Check again</button>
        </>}
      </>}

      {step === 2 && loose && <>
        <h3>Step 3: Inventory count</h3>
        <p>Inventories for {season.label}: {inventories.length === 0 ? "none yet." : ""}</p>
        {inventories.length > 0 && <ul>{inventories.map((i) => (
          <li key={i.id}>{i.name}, started {fmtDate(i.started_on)}: {i.counted} lots counted{i.finished_at ? ", finished" : ""}{" "}
            <button className="btn small" onClick={() => setCounting(i.id)}>Open</button></li>))}</ul>}
        {can("tray_log") && !inventories.some((i) => i.kind === "winter") && <p><button className="btn primary" onClick={startWinter}>Start the winter inventory</button></p>}
        {loose.lots.length === 0 ? <div className="banner ok">No lots from {season.label} are on the floor, so there's nothing to count.</div> : <>
          <div className={`banner ${notCounted ? "err" : "ok"}`}>
            {notCounted
              ? <>{notCounted} of {loose.lots.length} lots haven't been counted yet.</>
              : <>All {loose.lots.length} lots counted. {diffs.length ? `${diffs.length} differed from the app and were corrected (${n(counted.reduce((t, l) => t + l.count!.counted - l.count!.before, 0))} trays overall).` : "Every count matched the app."}</>}
          </div>
          <p>Walk the houses and type the trays left for each lot (0 if it's gone). Each count is saved in the lot's tray log so the app matches the floor; lots counted at 0 are finished.
            The inventory's Leftovers list is where lots with no order get a home (allot, move outside, stock plants, dump).</p>
          {!can("tray_log") && <p className="muted">Counting needs the Tray log permission.</p>}
          {diffs.length > 0 && <>
            <h4 style={{ marginTop: 12 }}>Differences to reconcile</h4>
            <p className="muted">Lots where the floor didn't match the app. Look for missed tray log entries (shipped, dumped, potted up) if a difference seems large.</p>
            {table(diffs.map((l) => (
              <tr key={l.id}><td>{l.lot_code}</td><td>{l.plant}</td><td className="num">app {fmtNum(l.count!.before)}</td><td className="num">counted {fmtNum(l.count!.counted)}</td>
                <td className="num"><b>{l.count!.counted - l.count!.before > 0 ? "+" : ""}{fmtNum(l.count!.counted - l.count!.before)}</b></td></tr>)))}
          </>}
        </>}
      </>}

      {step === 3 && loose && <>
        <h3>Step 4: To-dos still planned ({loose.tasks.length})</h3>
        {loose.tasks.length === 0 ? <div className="banner ok">No planned to-dos left in {season.label}.</div> : <>
          <p>These carry over. Mark any that were done, or cancel ones that won't happen, on the <b>To do</b> tab.</p>
          {table(loose.tasks.map((t) => (
            <tr key={t.id}><td>{fmtDate(t.planned_for)} · {t.kind}</td><td>{t.plant}</td><td>{t.size ? `${t.size}s` : ""}</td><td className="num">{t.trays ? `${fmtNum(t.trays)} trays` : ""}</td></tr>)))}
          <button className="btn small" style={{ marginTop: 6 }} onClick={loadLoose}>Check again</button>
        </>}
      </>}

      {step === 4 && loose && <>
        <h3>Step 5: Close {season.label}</h3>
        <ul>
          <li>{loose.lines.length} order lines, {floorLots.length} lots with trays and {loose.tasks.length} to-dos carry into the next season, still editable.</li>
          <li>Inventory: {loose.lots.length - notCounted} of {loose.lots.length} lots counted{diffs.length ? `, ${diffs.length} corrected` : ""}.</li>
          <li>Shipped and cancelled order lines, finished lots and done to-dos become read-only.</li>
          <li>Totals (customers, varieties, genera, inventory) are saved and an Excel copy goes to the backups folder.</li>
        </ul>
        {notCounted > 0 && (
          <label className="check" style={{ display: "block", marginTop: 8 }}>
            <input type="checkbox" checked={withoutCount} onChange={(e) => setWithoutCount(e.target.checked)} /> Close without a full count ({notCounted} lots not counted)
          </label>
        )}
        <label style={{ display: "block", marginTop: 10 }}>Note (optional)
          <input value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="e.g. Closed after the December count" style={{ width: "100%" }} />
        </label>
      </>}
      {nav}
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
    <Modal title={`Reopen ${season.label}`} onClose={onClose} help="seasons">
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
        <thead><tr><th></th><th className="num">Shipped <Unit of="plugs" /></th><th className="num">Ordered <Unit of="plugs" /></th></tr></thead>
        <tbody>{list.slice(0, 10).map((x) => <tr key={x.name}><td>{x.name}</td><td className="num">{n(x.shipped)}</td><td className="num">{n(x.ordered)}</td></tr>)}</tbody>
      </table>
    </div>
  );
  return (
    <Modal title={`${season.label} totals, saved when it was closed`} onClose={onClose} wide help="seasons">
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

