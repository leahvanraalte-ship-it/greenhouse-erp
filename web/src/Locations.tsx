// Locations tab: the one list of places in the greenhouse that lots, the tray log, inventories
// and spray records pick from. Add places (one or a run like C16-C20), rename them, say which hold
// plugs, or switch off ones no longer used. Server side: server/src/locations.ts.
import { useEffect, useMemo, useRef, useState } from "react";
import { api, fmtDate, type Lists, type LocationRow, type Lot } from "./api.ts";
import { can } from "./auth.ts";
import { Combo } from "./Combo.tsx";
import { HelpTip } from "./help/Help.tsx";
import { History, Modal, SearchBox, Unit } from "./parts.tsx";
import { matchesSearch } from "../../shared/search.ts";
import { useAutoRefresh, useFollow } from "./refresh.ts";
import { usePaneActive } from "./tabs.tsx";
import { parseCodes, tidyCode } from "../../shared/locations.ts";

const ON_FLOOR = ["growing", "saleable", "stock plants"];
const fmtTrays = (n: number) => (Math.round(n * 100) / 100).toLocaleString("en-US");

export function Locations({ reloadLists }: { lists: Lists; reloadLists: () => Promise<void> }) {
  const [rows, setRows] = useState<LocationRow[] | null>(null);
  const [lots, setLots] = useState<Lot[]>([]);
  const [error, setError] = useState("");
  const [done, setDone] = useState("");
  const [search, setSearch] = useState("");
  const [plugsOnly, setPlugsOnly] = useState(false);
  const [showOff, setShowOff] = useState(false);
  const [open, setOpen] = useState<number | "new" | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const paneActive = usePaneActive();
  const mayEdit = can("locations", "edit");
  const seeLots = can("lots_tab", "view");
  const seeSprays = can("spray_tab", "view");

  const load = async () => {
    try {
      const [r, l] = await Promise.all([api.locations(), seeLots ? api.lots() : Promise.resolve([] as Lot[])]);
      setRows(r); setLots(l); setError("");
    } catch (e) { setError((e as Error).message); }
  };
  useEffect(() => { load(); }, []);
  useAutoRefresh(load);

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (!paneActive() || document.querySelector(".modal")) return;
      const typing = /^(INPUT|TEXTAREA|SELECT)$/.test((e.target as HTMLElement).tagName);
      if (e.key === "/" && !typing) { e.preventDefault(); searchRef.current?.focus(); searchRef.current?.select(); return; }
      if (typing || e.ctrlKey || e.altKey || e.metaKey) return;
      if (e.key.toLowerCase() === "n" && mayEdit) { e.preventDefault(); setOpen("new"); }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [mayEdit]);

  // What's standing in each place now.
  const here = useMemo(() => {
    const m = new Map<number, { lots: Lot[]; trays: number }>();
    for (const l of lots) {
      if (!l.location_id || !ON_FLOOR.includes(l.status)) continue;
      const x = m.get(l.location_id) ?? { lots: [], trays: 0 };
      x.lots.push(l); x.trays += Math.max(0, Number(l.current_trays ?? 0));
      m.set(l.location_id, x);
    }
    return m;
  }, [lots]);

  // Ctrl+F is handled by SearchBox. Search also finds a place by the plants or lots standing there now.
  const shown = (rows ?? []).filter((r) => (showOff || r.active) && (!plugsOnly || r.holds_plugs)
    && matchesSearch(search, r.code, r.kind, r.notes, ...(here.get(r.id)?.lots ?? []).flatMap((l) => [l.plant, l.lot_code])));
  const areas = [...new Set((rows ?? []).map((r) => r.kind))];
  const offCount = (rows ?? []).filter((r) => !r.active).length;
  const cols = 4 + (seeLots ? 2 : 0) + (seeSprays ? 1 : 0);

  const openRow = (rows ?? []).find((r) => r.id === open);

  const saved = async (msg: string) => { setOpen(null); setDone(msg); await Promise.all([load(), reloadLists().catch(() => {})]); };

  return (
    <>
      <h1>Locations<HelpTip id="locationsHow" /></h1>
      <p className="sub">Every place in the greenhouse. Lots, the tray log, inventories and spray records all pick from this list.</p>
      {error && <div className="banner err">{error}</div>}
      {done && <div className="banner ok" onClick={() => setDone("")}>{done}</div>}
      <div className="bar">
        <SearchBox value={search} onChange={setSearch} inputRef={searchRef} placeholder="Search places: name, area, notes or a plant growing there" />
        <label className="check"><input type="checkbox" checked={plugsOnly} onChange={(e) => setPlugsOnly(e.target.checked)} /> Holds plugs only</label>
        {offCount > 0 && <label className="check"><input type="checkbox" checked={showOff} onChange={(e) => setShowOff(e.target.checked)} /> Show switched-off places ({offCount})</label>}
        <span className="muted" style={{ alignSelf: "center" }}>{shown.length} {shown.length === 1 ? "place" : "places"}</span>
        {mayEdit && <button className="btn primary" style={{ marginLeft: "auto" }} onClick={() => setOpen("new")}>+ Add locations</button>}
      </div>
      {!rows && !error && <p>Loading…</p>}
      {rows && (
        <div className="scroll">
          <table className="t">
            <thead><tr>
              <th>Name</th><th>Holds plugs</th>
              {seeLots && <><th className="num">Lots there now</th><th className="num"><Unit of="trays" /> there now</th></>}
              {seeSprays && <th>Last sprayed</th>}
              <th>Notes</th><th></th>
            </tr></thead>
            <tbody>
              {shown.length === 0 && <tr><td colSpan={cols} className="muted">{rows.length ? "Nothing matches that." : "No locations yet."}</td></tr>}
              {areas.map((a) => {
                const mine = shown.filter((r) => r.kind === a);
                if (!mine.length) return null;
                return [
                  <tr className="group" key={`g${a}`}><td colSpan={cols}>{a}</td></tr>,
                  ...mine.map((r) => {
                    const x = here.get(r.id);
                    return (
                      <tr key={r.id} onDoubleClick={() => setOpen(r.id)}>
                        <td><b>{r.code}</b>{!r.active && <> <span className="chip none">switched off</span></>}</td>
                        <td>{r.holds_plugs ? <span className="chip ok">Yes</span> : ""}</td>
                        {seeLots && <><td className="num">{x ? x.lots.length : ""}</td><td className="num">{x ? fmtTrays(x.trays) : ""}</td></>}
                        {seeSprays && <td>{r.last_sprayed ? fmtDate(r.last_sprayed) : ""}</td>}
                        <td>{r.notes}</td>
                        <td className="num"><button className="btn small" aria-label={`${mayEdit ? "Change" : "Open"} ${r.code}`} onClick={() => setOpen(r.id)}>{mayEdit ? "Change" : "Open"}</button></td>
                      </tr>
                    );
                  }),
                ];
              })}
            </tbody>
          </table>
        </div>
      )}
      {open === "new" && <AddLocations areas={areas} onClose={() => setOpen(null)} onSaved={saved} />}
      {openRow && (
        <OneLocation key={openRow.id} row={openRow} areas={areas} lots={seeLots ? here.get(openRow.id)?.lots ?? [] : null} mayEdit={mayEdit} onClose={() => setOpen(null)} onSaved={saved} onStale={load} />
      )}
    </>
  );
}

function AreaBox({ value, areas, onChange }: { value: string; areas: string[]; onChange: (v: string) => void }) {
  const all = value && !areas.includes(value) ? [...areas, value] : areas;
  return <Combo value={value} options={all.map((a) => ({ value: a, label: a }))} onChange={onChange} onCreate={onChange} createLabel="new area" placeholder="Range aisle" ariaLabel="Area" />;
}

function AddLocations({ areas, onClose, onSaved }: { areas: string[]; onClose: () => void; onSaved: (msg: string) => void }) {
  const [codes, setCodes] = useState("");
  const [kind, setKind] = useState("");
  const [plugs, setPlugs] = useState(false);
  const [notes, setNotes] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const parsed = codes.trim() ? parseCodes(codes) : null;
  const n = parsed && "codes" in parsed ? parsed.codes.length : 0;
  const save = async () => {
    if (busy) return;
    setBusy(true); setError("");
    try {
      const r = await api.addLocations({ codes, kind, holds_plugs: plugs, notes });
      onSaved(`Added ${r.added.join(", ")}.`);
    } catch (e) { setError((e as Error).message); setBusy(false); }
  };
  return (
    <Modal title="Add locations" onClose={onClose} help="locations">
      <form onSubmit={(e) => { e.preventDefault(); save(); }}>
        <div className="grid">
          <label className="field">Name<input autoFocus value={codes} onChange={(e) => setCodes(e.target.value)} placeholder="C16, or several: C16-C20" /></label>
          <label className="field">Area<AreaBox value={kind} areas={areas} onChange={setKind} /></label>
          <label className="field">Notes (optional)<input value={notes} onChange={(e) => setNotes(e.target.value)} /></label>
          <label className="check"><input type="checkbox" checked={plugs} onChange={(e) => setPlugs(e.target.checked)} /> Holds plugs</label>
        </div>
        {parsed && "error" in parsed && <p className="muted">{parsed.error}</p>}
        {n > 1 && <p className="muted">Adds {n} places: {(parsed as { codes: string[] }).codes.join(", ")}</p>}
        {error && <div className="banner err">{error}</div>}
        <div className="row-end">
          <button type="button" className="btn" onClick={onClose}>Cancel</button>
          <button className="btn primary" disabled={busy || !n || !kind}>{n > 1 ? `Add ${n} locations` : "Add location"}</button>
        </div>
      </form>
    </Modal>
  );
}

function OneLocation({ row, areas, lots, mayEdit, onClose, onSaved, onStale }: {
  row: LocationRow; areas: string[]; lots: Lot[] | null; mayEdit: boolean; onClose: () => void; onSaved: (msg: string) => void; onStale: () => void;
}) {
  // Boxes not touched yet follow the saved values if someone else changes them first.
  const [code, setCode] = useFollow(row.code);
  const [kind, setKind] = useFollow(row.kind);
  const [plugs, setPlugs] = useFollow(row.holds_plugs);
  const [notes, setNotes] = useFollow(row.notes ?? "");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [history, setHistory] = useState(false);
  const save = async (body: object, msg: string) => {
    if (busy) return;
    setBusy(true); setError("");
    try { await api.updateLocation(row.id, { ...body, expected_version: row.row_version }); onSaved(msg); }
    catch (e) { setError((e as Error).message); setBusy(false); onStale(); }
  };
  if (history) return <History entity="location" id={row.id} title={row.code} onClose={() => setHistory(false)} />;
  return (
    <Modal title={row.code} onClose={onClose} item={`location:${row.id}`} help="locations">
      <form onSubmit={(e) => { e.preventDefault(); if (mayEdit) save({ code, kind, holds_plugs: plugs, notes }, `${tidyCode(code)} saved.`); }}>
        {mayEdit ? (
          <div className="grid">
            <label className="field">Name<input autoFocus value={code} onChange={(e) => setCode(e.target.value)} /></label>
            <label className="field">Area<AreaBox value={kind} areas={areas} onChange={setKind} /></label>
            <label className="field">Notes<input value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Formerly 14" /></label>
            <label className="check"><input type="checkbox" checked={plugs} onChange={(e) => setPlugs(e.target.checked)} /> Holds plugs</label>
          </div>
        ) : <p>{row.kind}{row.holds_plugs ? ", holds plugs" : ""}{row.notes ? `. ${row.notes}` : ""}</p>}
        {lots && (
          <>
            <h3>There now</h3>
            {lots.length === 0 ? <p className="muted">No lots are recorded here.</p> : (
              <div className="scroll" style={{ maxHeight: 260 }}>
                <table className="t">
                  <thead><tr><th>Lot</th><th>Plant</th><th>Size</th><th className="num"><Unit of="trays" /></th></tr></thead>
                  <tbody>{lots.map((l) => <tr key={l.id}><td>{l.lot_code}</td><td>{l.plant}</td><td>{l.current_size}</td><td className="num">{fmtTrays(Number(l.current_trays ?? 0))}</td></tr>)}</tbody>
                </table>
              </div>
            )}
          </>
        )}
        {error && <div className="banner err">{error}</div>}
        <div className="row-end">
          {can("history", "view") && <button type="button" className="btn" onClick={() => setHistory(true)}>History</button>}
          {mayEdit && (row.active
            ? <button type="button" className="btn" disabled={busy} onClick={() => save({ active: false }, `${row.code} is switched off. It stays on old records.`)}>Switch off</button>
            : <button type="button" className="btn" disabled={busy} onClick={() => save({ active: true }, `${row.code} is back in the pick lists.`)}>Switch back on</button>)}
          <button type="button" className="btn" onClick={onClose}>{mayEdit ? "Cancel" : "Close"}</button>
          {mayEdit && <button className="btn primary" disabled={busy || !code.trim() || !kind}>Save</button>}
        </div>
      </form>
    </Modal>
  );
}
