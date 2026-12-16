// npm run restore -- <backup file name>
// For when the Backups tab can't be opened. Lists the copies when no name is given.
// A safety copy of the current data is made first, so this can be undone the same way.
import { pool } from "../server/src/db.ts";
import { BACKUP_HOST_DIR, listBackups, restoreBackup } from "../server/src/backupCore.ts";
import { runMigrations } from "../server/src/migrations.ts";

const name = process.argv[2];
if (!name) {
  const files = listBackups();
  console.log(files.length ? `Backup copies in ${BACKUP_HOST_DIR} (newest first):` : `No backup copies found in ${BACKUP_HOST_DIR}.`);
  for (const f of files.slice(0, 20)) console.log(`  ${f.name}   ${(f.size / 1024 / 1024).toFixed(1)} MB`);
  if (files.length) console.log("\nTo restore one:  npm run restore -- <name>");
  await pool.end();
  process.exit(files.length ? 0 : 1);
}
console.log(`Restoring ${name}. This replaces ALL the app's data with that copy...`);
try {
  const r = await restoreBackup(name, "command line", () => runMigrations(pool));
  if (r.ok) {
    console.log(`Restore OK from ${name}.`);
    if (r.safety) console.log(`The data from before the restore was saved as ${r.safety}.`);
    if (r.counts) console.log(Object.entries(r.counts).map(([k, v]) => `  ${k}: ${v}`).join("\n"));
  } else console.log(`Restore FAILED: ${r.message}`);
  await pool.end();
  process.exit(r.ok ? 0 : 1);
} catch (e) {
  console.log(`Restore FAILED: ${(e as Error).message}`);
  await pool.end();
  process.exit(1);
}
