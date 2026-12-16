// Backups: making a copy of the database, testing that a copy really restores, restoring one,
// and the health check. Used by the Backups tab (backups.ts) and by the command-line tools
// (scripts/backup-now.ts, scripts/restore.ts) for when the app screen can't be opened.
//
// The copies are ordinary PostgreSQL "custom format" dumps (erp-YYYY-MM-DD.dump), the same files
// the nightly "backup" container writes (scripts/backup.sh). Every action adds one line to
// backup-log.jsonl in the same folder, so the health check sees nightly copies, manual copies,
// tests and restores in one place.
import { spawn } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, statSync, statfsSync, unlinkSync, writeFileSync, accessSync, constants } from "node:fs";
import { basename, join } from "node:path";
import { tmpdir } from "node:os";
import pg from "pg";

export const BACKUP_DIR = process.env.BACKUP_PATH ?? (existsSync("/backups") ? "/backups" : join(process.cwd(), "backups"));
/** Where the folder is on the server itself (BACKUP_DIR in .env), shown on the screen. */
export const BACKUP_HOST_DIR = process.env.BACKUP_HOST_DIR ?? BACKUP_DIR;
const DB_URL = process.env.DATABASE_URL ?? "postgres://erp:erp@localhost:5432/erp";
const LOG = () => join(BACKUP_DIR, "backup-log.jsonl");
const FILE_RE = /^erp-[A-Za-z0-9_.-]+\.dump$/;
const DAY = 86_400_000;

export type LogKind = "nightly" | "manual" | "before-restore" | "test" | "restore";
export type LogEntry = { at: string; kind: LogKind; ok: boolean; file?: string; size?: number; by?: string; message?: string; counts?: Record<string, number> };
export type BackupFile = { name: string; size: number; modified: string; kind: "nightly" | "manual" | "before-restore" };
export type Problem = { level: "bad" | "warn"; text: string; fix: string };
export type Health = { status: "ok" | "warn" | "bad"; problems: Problem[]; newest: BackupFile | null; lastTest: LogEntry | null; freeBytes: number | null };

// ---------- the folder and the log ----------

export function listBackups(): BackupFile[] {
  if (!existsSync(BACKUP_DIR)) return [];
  return readdirSync(BACKUP_DIR)
    .filter((n) => FILE_RE.test(n))
    .map((name) => {
      const st = statSync(join(BACKUP_DIR, name));
      const kind = name.includes("before-restore") ? "before-restore" : name.includes("manual") ? "manual" : "nightly";
      return { name, size: st.size, modified: st.mtime.toISOString(), kind } as BackupFile;
    })
    .sort((a, b) => b.modified.localeCompare(a.modified));
}

export function readLog(limit = 200): LogEntry[] {
  if (!existsSync(LOG())) return [];
  const out: LogEntry[] = [];
  for (const line of readFileSync(LOG(), "utf8").split("\n")) {
    if (!line.trim()) continue;
    try { out.push(JSON.parse(line)); } catch { /* a half-written line: skip it */ }
  }
  return out.slice(-limit).reverse();
}

function log(e: Omit<LogEntry, "at">): LogEntry {
  const entry = { at: new Date().toISOString(), ...e };
  try { appendFileSync(LOG(), JSON.stringify(entry) + "\n"); } catch { /* the health check reports an unwritable folder */ }
  return entry;
}

/** Only plain backup file names from the backups folder, never a path somewhere else. */
export function backupPath(name: string): string {
  const n = basename(String(name ?? ""));
  if (!FILE_RE.test(n) || n !== name) throw Object.assign(new Error("That isn't a backup file name."), { statusCode: 400 });
  const p = join(BACKUP_DIR, n);
  if (!existsSync(p)) throw Object.assign(new Error(`${n} isn't in the backups folder.`), { statusCode: 404 });
  return p;
}

// ---------- running the PostgreSQL tools ----------

function run(cmd: string, args: string[]): Promise<{ code: number; err: string }> {
  return new Promise((resolve) => {
    const child = spawn(cmd, args, { stdio: ["ignore", "ignore", "pipe"] });
    let err = "";
    child.stderr!.on("data", (d) => { err += d; });
    child.on("error", (e) => resolve({ code: 127, err: (e as NodeJS.ErrnoException).code === "ENOENT" ? `${cmd} isn't installed here.` : e.message }));
    child.on("close", (code) => resolve({ code: code ?? 1, err }));
  });
}

/** Strip the database password out of any message before it's shown or logged. */
const scrub = (s: string) => s.replace(/postgres(ql)?:\/\/[^@\s]*@/g, "postgres://…@").trim().split("\n").filter(Boolean).slice(-6).join("\n");

function urlFor(db: string): string {
  const u = new URL(DB_URL);
  u.pathname = "/" + db;
  return u.toString();
}

export async function toolsInstalled(): Promise<boolean> {
  const r = await run("pg_dump", ["--version"]);
  return r.code === 0;
}

// One backup action at a time (a test restore and a real restore must never overlap).
let busy: string | null = null;
async function exclusive<T>(what: string, fn: () => Promise<T>): Promise<T> {
  if (busy) throw Object.assign(new Error(`Please wait: ${busy} is still running.`), { statusCode: 409 });
  busy = what;
  try { return await fn(); } finally { busy = null; }
}

// ---------- make a copy ----------

// File names use greenhouse time (Toronto), whatever clock the server runs on.
const stamp = () => {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone: "America/Toronto", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" })
    .formatToParts(new Date()).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}-${p.hour}${p.minute}${p.second}`;
};

async function dump(kind: "manual" | "before-restore", by?: string): Promise<LogEntry> {
  mkdirSync(BACKUP_DIR, { recursive: true });
  // Never overwrite an existing copy (it may be the very one about to be restored).
  let name = `erp-${stamp()}-${kind}.dump`;
  for (let i = 2; existsSync(join(BACKUP_DIR, name)); i++) name = `erp-${stamp()}-${kind}-${i}.dump`;
  const final = join(BACKUP_DIR, name);
  const tmp = final + ".part";
  const r = await run("pg_dump", ["-Fc", "-d", DB_URL, "-f", tmp]);
  if (r.code !== 0) {
    try { unlinkSync(tmp); } catch { /* nothing to clean up */ }
    return log({ kind, ok: false, by, message: scrub(r.err) || `pg_dump stopped (code ${r.code})` });
  }
  // A copy that can't even be listed is no copy at all.
  const list = await run("pg_restore", ["--list", tmp]);
  if (list.code !== 0) {
    try { unlinkSync(tmp); } catch { /* nothing to clean up */ }
    return log({ kind, ok: false, by, message: "The copy was made but can't be read back: " + scrub(list.err) });
  }
  renameSync(tmp, final);
  return log({ kind, ok: true, by, file: name, size: statSync(final).size });
}

export const backupNow = (by?: string) => exclusive("a backup", () => dump("manual", by));

// ---------- test a copy: restore it into a scratch database, count, throw it away ----------

const COUNTS: [string, string][] = [
  ["Order lines", "order_lines"], ["Lots", "lots"], ["Plants", "plants"], ["Customers", "customers"],
  ["Spray records", "spray_applications"], ["People", "app_users"],
];

async function countRows(url: string): Promise<Record<string, number>> {
  const c = new pg.Client({ connectionString: url });
  await c.connect();
  try {
    const out: Record<string, number> = {};
    for (const [label, table] of COUNTS) {
      try { out[label] = Number((await c.query(`SELECT COUNT(*)::int AS n FROM ${table}`)).rows[0].n); } catch { /* table not in this copy yet */ }
    }
    return out;
  } finally { await c.end(); }
}

export const liveCounts = () => countRows(DB_URL);

export function testBackup(name: string, by?: string): Promise<LogEntry & { live?: Record<string, number> }> {
  const file = backupPath(name);
  return exclusive("a backup test", async () => {
    const scratch = "erp_restore_test";
    const admin = new pg.Client({ connectionString: DB_URL });
    await admin.connect();
    try {
      await admin.query(`DROP DATABASE IF EXISTS ${scratch} WITH (FORCE)`);
      await admin.query(`CREATE DATABASE ${scratch}`);
      const r = await run("pg_restore", ["--no-owner", "--exit-on-error", "-d", urlFor(scratch), file]);
      if (r.code !== 0) return log({ kind: "test", ok: false, by, file: name, message: scrub(r.err) || `pg_restore stopped (code ${r.code})` });
      const counts = await countRows(urlFor(scratch));
      if (!counts["Plants"] && !counts["Order lines"] && !counts["Lots"])
        return log({ kind: "test", ok: false, by, file: name, counts, message: "The copy restored, but it has no plants, orders or lots in it." });
      return { ...log({ kind: "test", ok: true, by, file: name, counts }), live: await liveCounts().catch(() => undefined) };
    } catch (e) {
      return log({ kind: "test", ok: false, by, file: name, message: scrub((e as Error).message) });
    } finally {
      await admin.query(`DROP DATABASE IF EXISTS ${scratch} WITH (FORCE)`).catch(() => {});
      await admin.end();
    }
  });
}

// ---------- restore a copy over the live data ----------

/**
 * Replaces everything in the app's database with the copy. A safety copy of the current data is
 * made first (erp-…-before-restore.dump), so a restore can itself be undone. The whole restore runs
 * as one transaction: if anything goes wrong, nothing changes. Afterwards any newer database
 * changes (migrations) are applied again, so an older copy works with this version of the app.
 */
export function restoreBackup(name: string, by: string | undefined, migrate: () => Promise<void>): Promise<LogEntry & { safety?: string }> {
  const file = backupPath(name);
  return exclusive("a restore", async () => {
    const safety = await dump("before-restore", by);
    if (!safety.ok) return log({ kind: "restore", ok: false, by, file: name, message: `Stopped before changing anything: the safety copy of today's data failed (${safety.message}).` });
    // Turn the copy into SQL first. If the copy is damaged this stops here, before anything changes.
    const sql = join(tmpdir(), `greenhouse-restore-${process.pid}.sql`);
    const prefix = join(tmpdir(), `greenhouse-restore-${process.pid}-start.sql`);
    try {
      const read = await run("pg_restore", ["--no-owner", "--exit-on-error", "-f", sql, file]);
      if (read.code !== 0) return log({ kind: "restore", ok: false, by, file: name, message: "Nothing was changed: this copy can't be read (it may be damaged). " + scrub(read.err) });
      writeFileSync(prefix, "SET client_min_messages = warning;\nDROP SCHEMA public CASCADE;\nCREATE SCHEMA public;\n");
      // Wipe and reload as ONE transaction: if any line fails, the database is left exactly as it was.
      const r = await run("psql", ["-X", "-q", "-v", "ON_ERROR_STOP=1", "--single-transaction", "-d", DB_URL, "-f", prefix, "-f", sql]);
      if (r.code !== 0) return log({ kind: "restore", ok: false, by, file: name, message: "Nothing was changed. " + (scrub(r.err) || `psql stopped (code ${r.code})`) });
    } finally {
      for (const f of [sql, prefix]) { try { unlinkSync(f); } catch { /* already gone */ } }
    }
    try { await migrate(); } catch (e) {
      return log({ kind: "restore", ok: false, by, file: name, message: "The copy was restored, but bringing it up to date failed: " + scrub((e as Error).message) });
    }
    return { ...log({ kind: "restore", ok: true, by, file: name, counts: await liveCounts().catch(() => undefined) }), safety: safety.file };
  });
}

// ---------- health check ----------

export async function health(now = new Date()): Promise<Health> {
  const problems: Problem[] = [];
  const files = listBackups().filter((f) => f.kind !== "before-restore");
  const newest = files[0] ?? null;
  const entries = readLog();
  const lastTest = entries.find((e) => e.kind === "test") ?? null;
  let freeBytes: number | null = null;

  if (!(await toolsInstalled())) problems.push({ level: "bad", text: "The backup tools aren't installed in the app.", fix: "Rebuild the app: docker compose up -d --build" });
  try { accessSync(BACKUP_DIR, constants.W_OK); } catch {
    problems.push({ level: "bad", text: "The app can't write to the backups folder.", fix: "Check that BACKUP_DIR in the .env file points at a folder that exists." });
  }
  try { const s = statfsSync(BACKUP_DIR); freeBytes = s.bavail * s.bsize; } catch { /* folder missing: reported above */ }

  if (!newest) problems.push({ level: "bad", text: "There are no backup copies yet.", fix: "Press Back up now, then Test it." });
  else {
    const age = now.getTime() - new Date(newest.modified).getTime();
    if (age > 2 * DAY) problems.push({ level: "bad", text: `The newest copy is ${Math.floor(age / DAY)} days old. The nightly copies seem to have stopped.`, fix: "Check that the backup container is running: docker compose up -d" });
    const prev = files.find((f) => f !== newest && f.kind === "nightly");
    if (prev && newest.size < prev.size / 2) problems.push({ level: "warn", text: "The newest copy is less than half the size of the one before.", fix: "Test the newest copy to make sure nothing is missing." });
  }
  const lastFail = entries.find((e) => e.kind !== "test" && e.kind !== "restore");
  if (lastFail && !lastFail.ok) problems.push({ level: "bad", text: `The last backup failed: ${lastFail.message ?? "no reason given"}`, fix: "Press Back up now to try again. If it fails again, see the restore guide (docs/RESTORE.md)." });

  if (!lastTest) problems.push({ level: "warn", text: "No copy has been tested yet.", fix: "Press Test on the newest copy. It doesn't change any data." });
  else if (!lastTest.ok) problems.push({ level: "bad", text: `The last test failed (${lastTest.file}).`, fix: "Test another copy. If they all fail, ask for help before relying on them." });
  else if (now.getTime() - new Date(lastTest.at).getTime() > 30 * DAY) problems.push({ level: "warn", text: "No copy has been tested in the last 30 days.", fix: "Press Test on the newest copy. It doesn't change any data." });

  // BACKUP_OFFSITE=yes in .env says another tool already copies the folder away (e.g. Synology Cloud Sync).
  const offsite = /^(yes|true|1)$/i.test(process.env.BACKUP_OFFSITE ?? "");
  if (!offsite && (/^\.{0,2}\/?backups\/?$/.test(BACKUP_HOST_DIR) || BACKUP_HOST_DIR === "/backups"))
    problems.push({ level: "warn", text: "The copies are only on the same machine as the app. If it breaks, they're lost with it.", fix: "Set BACKUP_DIR in the .env file to a folder that syncs to OneDrive/SharePoint, or copy the folder off-site (e.g. Synology Cloud Sync) and add BACKUP_OFFSITE=yes to .env." });
  if (freeBytes !== null && freeBytes < 1024 ** 3) problems.push({ level: "warn", text: "Less than 1 GB of space is left in the backups folder.", fix: "Free up space on that drive." });

  const status = problems.some((p) => p.level === "bad") ? "bad" : problems.length ? "warn" : "ok";
  return { status, problems, newest, lastTest, freeBytes };
}
