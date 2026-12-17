// Applies any SQL files in db/migrations that haven't run yet, in name order.
// Used by `npm run migrate` (on every app start) and after restoring an older backup.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type pg from "pg";
import { fillPlantCodes } from "./plantCodes.ts";

const dir = join(import.meta.dirname, "..", "..", "db", "migrations");

export async function runMigrations(pool: pg.Pool, say: (msg: string) => void = console.log) {
  await pool.query("CREATE TABLE IF NOT EXISTS schema_migrations (name TEXT PRIMARY KEY, applied_at TIMESTAMPTZ DEFAULT now())");
  const done = new Set((await pool.query("SELECT name FROM schema_migrations")).rows.map((r) => r.name));
  for (const file of readdirSync(dir).filter((f) => f.endsWith(".sql")).sort()) {
    if (done.has(file)) continue;
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      await client.query(readFileSync(join(dir, file), "utf8"));
      await client.query("INSERT INTO schema_migrations (name) VALUES ($1)", [file]);
      await client.query("COMMIT");
      say(`applied ${file}`);
    } catch (e) {
      await client.query("ROLLBACK");
      throw e;
    } finally {
      client.release();
    }
  }
  // Plants added since the last start (or by an import) get their code.
  const filled = await fillPlantCodes(pool);
  if (filled) say(`gave ${filled} plant${filled === 1 ? "" : "s"} a code`);
}
