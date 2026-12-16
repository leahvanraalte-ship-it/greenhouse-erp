// Backups tab: is the app's data safely copied? Health check, Back up now, Test a copy (restores it
// into a throw-away database and counts what's inside, without touching real data), and Restore.
// Server side: server/src/backupCore.ts. The step-by-step for when the app won't open: docs/RESTORE.md.
import { useEffect, useState } from "react";
import { api, type BackupFile, type BackupLog, type BackupsView } from "./api.ts";
import { can } from "./auth.ts";
import { HelpTip, Term } from "./help/Help.tsx";
import { Modal } from "./parts.tsx";
import { useAutoRefresh } from "./refresh.ts";

const when = (iso: string) => new Date(iso).toLocaleString("en-CA", { timeZone: "America/Toronto", dateStyle: "medium", timeStyle: "short" });
const mb = (n: number) => (n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`);
const KIND: Record<BackupLog["kind"], string> = {
  nightly: "Nightly copy", manual: "Back up now", "before-restore": "Safety copy before a restore", test: "Test", restore: "Restore",
};
const FILE_KIND: Record<BackupFile["kind"], string> = { nightly: "nightly", manual: "made by hand", "before-restore": "safety copy" };

function Counts({ counts, live }: { counts?: Record<string, number>; live?: Record<string, number> }) {
  if (!counts) return null;
  return (
    <table className="t" style={{ width: "auto", marginTop: 8 }}>
      <thead><tr><th></th><th className="num">In the copy</th>{live && <th className="num">In the app now</th>}</tr></thead>
      <tbody>
        {Object.entries(counts).map(([k, v]) => (
          <tr key={k}><td>{k}</td><td className="num">{v.toLocaleString("en-US")}</td>{live && <td className="num">{(live[k] ?? 0).toLocaleString("en-US")}</td>}</tr>
        ))}
      </tbody>
    </table>
  );
}

export function Backups() {
  const [view, setView] = useState<BackupsView | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  const [result, setResult] = useState<(BackupLog & { live?: Record<string, number> }) | null>(null);
  const [restoring, setRestoring] = useState<BackupFile | null>(null);
  const load = () => api.backups().then((v) => { setView(v); setError(""); }).catch((e) => setError(e.message));
  useEffect(() => { load(); }, []);
  useAutoRefresh(load);
  const mayRun = can("backups", "edit");
  const mayRestore = can("backup_restore");

  const act = async (label: string, fn: () => Promise<BackupLog & { live?: Record<string, number> }>) => {
    setBusy(label); setResult(null); setError("");
    try { setResult(await fn()); } catch (e) { setError((e as Error).message); }
    setBusy(""); load();
  };

  const h = view?.health;
  return (
    <>
      <h1>Backups<HelpTip id="backupsHow" /></h1>
      <p className="sub">Every night the app saves a full copy of its data. Copies are kept for 30 days.
        A <Term id="testRestore">test</Term> proves a copy really works, without changing anything.</p>
      {error && <div className="banner err">{error}</div>}
      {!view && !error && <p>Loading…</p>}

      {h && (
        <div className={`banner ${h.status === "ok" ? "ok" : h.status === "warn" ? "info" : "err"}`}>
          <b>{h.status === "ok" ? "Backups look healthy." : h.status === "warn" ? "Backups are working, but something needs a look:" : "Backups need attention:"}</b>
          {h.newest && <div>Newest copy: {when(h.newest.modified)} ({mb(h.newest.size)}).
            {h.lastTest && <> Last test: {when(h.lastTest.at)}, {h.lastTest.ok ? "passed" : "failed"}.</>}</div>}
          {h.problems.length > 0 && (
            <ul style={{ margin: "6px 0 0", paddingLeft: 20 }}>
              {h.problems.map((p, i) => <li key={i}>{p.text} <span className="muted">What to do: {p.fix}</span></li>)}
            </ul>
          )}
        </div>
      )}

      {view && (
        <>
          <p className="muted">Folder on the server: <b>{view.folder}</b>{h?.freeBytes != null && <> · {mb(h.freeBytes)} free</>}</p>
          {mayRun && (
            <p>
              <button className="btn primary" disabled={!!busy} onClick={() => act("Making a copy…", api.backupNow)}>Back up now</button>{" "}
              {busy && <span className="muted">{busy} This can take a minute.</span>}
            </p>
          )}
          {result && (
            <div className={`banner ${result.ok ? "ok" : "err"}`} onClick={() => setResult(null)}>
              <b>{KIND[result.kind]}: {result.ok ? "done" : "failed"}.</b>{" "}
              {result.kind === "manual" && result.ok && <>Saved as {result.file}. </>}
              {result.kind === "test" && result.ok && <>{result.file} restored into a throw-away copy and everything below was found in it. Nothing in the app changed.</>}
              {result.message}
              {result.kind === "test" && <Counts counts={result.counts} live={result.live} />}
            </div>
          )}

          <h2>Copies</h2>
          {view.files.length === 0 ? <p className="muted">No copies yet.</p> : (
            <div className="scroll">
              <table className="t">
                <thead><tr><th>Saved</th><th>Kind</th><th className="num">Size</th><th>File</th><th></th></tr></thead>
                <tbody>
                  {view.files.map((f) => (
                    <tr key={f.name}>
                      <td style={{ whiteSpace: "nowrap" }}>{when(f.modified)}</td>
                      <td>{FILE_KIND[f.kind]}</td>
                      <td className="num">{mb(f.size)}</td>
                      <td className="muted">{f.name}</td>
                      <td style={{ whiteSpace: "nowrap" }}>
                        {mayRun && <button className="btn small" disabled={!!busy} onClick={() => act(`Testing ${f.name}…`, () => api.testBackup(f.name))}>Test</button>}{" "}
                        {mayRestore && <button className="btn small" disabled={!!busy} onClick={() => setRestoring(f)}>Restore…</button>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <h2>What happened</h2>
          {view.log.length === 0 ? <p className="muted">Nothing yet.</p> : (
            <div className="scroll">
              <table className="t">
                <thead><tr><th>When</th><th>What</th><th>Result</th><th>Copy</th><th>By</th><th>Details</th></tr></thead>
                <tbody>
                  {view.log.map((e, i) => (
                    <tr key={i}>
                      <td style={{ whiteSpace: "nowrap" }}>{when(e.at)}</td>
                      <td>{KIND[e.kind] ?? e.kind}</td>
                      <td><span className={`chip ${e.ok ? "ok" : "bad"}`}>{e.ok ? "OK" : "Failed"}</span></td>
                      <td className="muted">{e.file}</td>
                      <td>{e.by ?? (e.kind === "nightly" ? "automatic" : "")}</td>
                      <td className="muted">{e.message ?? (e.counts ? Object.entries(e.counts).map(([k, v]) => `${k} ${v}`).join(", ") : "")}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
      {restoring && <RestoreDialog file={restoring} onClose={() => setRestoring(null)} />}
    </>
  );
}

function RestoreDialog({ file, onClose }: { file: BackupFile; onClose: () => void }) {
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState<(BackupLog & { safety?: string }) | null>(null);
  const go = async () => {
    setBusy(true); setError("");
    try {
      const r = await api.restoreBackup(file.name, typed);
      if (r.ok) setDone(r); else setError(r.message ?? "The restore failed. Nothing was changed.");
    } catch (e) { setError((e as Error).message); }
    setBusy(false);
  };
  if (done) return (
    <Modal title="Restore finished" onClose={() => location.reload()} help="restore">
      <p>The app's data is now as it was on <b>{when(file.modified)}</b>.</p>
      {done.safety && <p>The data from just before the restore was saved as <b>{done.safety}</b>. If you restored the wrong copy, restore that one to put things back.</p>}
      <Counts counts={done.counts} />
      <p className="muted">Anyone else using the app should reload their screen. Sign-ins and passwords are also back to how they were in that copy, so you may need to sign in again.</p>
      <p><button className="btn primary" onClick={() => location.reload()}>Reload the app</button></p>
    </Modal>
  );
  return (
    <Modal title="Restore a backup" onClose={busy ? () => {} : onClose} help="restore">
      <p><b>This replaces ALL the app's data</b> (orders, lots, spray records, people, everything) with the copy from <b>{when(file.modified)}</b>
        Anything entered after that time will be gone from the app.</p>
      <p>Before anything changes, the app saves a safety copy of today's data, so you can undo this by restoring that copy.
        Ask everyone to stop entering things until it's done.</p>
      <p className="muted">Not sure the copy is good? Close this and press <b>Test</b> on it first.</p>
      <label>Type <b>RESTORE</b> to confirm{" "}
        <input autoFocus value={typed} onChange={(e) => setTyped(e.target.value)} disabled={busy}
          onKeyDown={(e) => e.key === "Enter" && typed.trim().toUpperCase() === "RESTORE" && !busy && go()} />
      </label>
      {error && <div className="banner err" style={{ marginTop: 10 }}>{error}</div>}
      <p style={{ marginTop: 12 }}>
        <button className="btn" onClick={onClose} disabled={busy}>Cancel</button>{" "}
        <button className="btn primary" disabled={busy || typed.trim().toUpperCase() !== "RESTORE"} onClick={go}>{busy ? "Restoring… (about a minute)" : "Restore this copy"}</button>
      </p>
    </Modal>
  );
}

/** A small warning in the top bar when backups need attention (people who may see the Backups tab only). */
export function BackupWarning({ onOpen }: { onOpen: () => void }) {
  const [status, setStatus] = useState<"ok" | "warn" | "bad">("ok");
  const load = () => { if (can("backups", "view")) api.backupHealth().then((h) => setStatus(h.status)).catch(() => {}); };
  useEffect(() => { load(); const t = setInterval(load, 30 * 60_000); return () => clearInterval(t); }, []);
  if (status !== "bad") return null;
  return <button className="chip bad" style={{ border: 0, cursor: "pointer", marginRight: 8 }} onClick={onOpen} title="Open the Backups tab">Backups need attention</button>;
}
