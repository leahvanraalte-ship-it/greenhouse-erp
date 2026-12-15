// Plug seasons (Dec 1 to Nov 30). Every season stays in the app (Leah, Dec 15 2026).
// After a season ends the growers count the plugs left (inventory) so the app can be reconciled,
// then the Owner or Administrator closes it by hand: its finished records become read-only, totals
// are saved, and an Excel copy goes to the backups folder. Anything still open carries forward.
// Spray and test records are one ongoing log and don't follow seasons.
import { HelpTip } from "./help/Help.tsx";
import { useEffect, useRef, useState, type ReactElement } from "react";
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
      <h1>Plug seasons<HelpTip id="seasonsHow" /></h1>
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
  const [step, setStep] = useState(0);
  if (counting) return <InventoryCount season={season} onClose={() => { setCounting(false); loadLoose(); }} />;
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
          <li><b>Inventory:</b> walk the floor and count the trays left in every lot from this season. The app corrects each lot to your count.</li>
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
        {loose.lots.length === 0 ? <div className="banner ok">No lots from {season.label} are on the floor, so there's nothing to count.</div> : <>
          <div className={`banner ${notCounted ? "err" : "ok"}`}>
            {notCounted
              ? <>{notCounted} of {loose.lots.length} lots haven't been counted yet.</>
              : <>All {loose.lots.length} lots counted. {diffs.length ? `${diffs.length} differed from the app and were corrected (${n(counted.reduce((t, l) => t + l.count!.counted - l.count!.before, 0))} trays overall).` : "Every count matched the app."}</>}
          </div>
          <p>Open the count list, walk the houses, and type the trays left for each lot (0 if it's gone). Each count is saved in the lot's tray log so the app matches the floor; lots counted at 0 are finished.</p>
          {can("tray_log") ? <button className="btn primary" onClick={() => setCounting(true)}>{notCounted ? "Open the count list" : "Review counts"}</button>
            : <p className="muted">Counting needs the Tray log permission.</p>}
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
        <thead><tr><th></th><th className="num">Shipped</th><th className="num">Ordered</th></tr></thead>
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
    <Modal title={`Inventory count to close ${season.label}`} onClose={onClose} wide help="closeSeason">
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
