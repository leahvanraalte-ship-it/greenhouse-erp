// npm run backup-now: makes a backup copy right away (same as "Back up now" on the Backups tab).
import { pool } from "../server/src/db.ts";
import { BACKUP_HOST_DIR, backupNow } from "../server/src/backupCore.ts";

const r = await backupNow("command line");
console.log(r.ok ? `Backup OK: ${r.file} (in ${BACKUP_HOST_DIR})` : `Backup FAILED: ${r.message}`);
await pool.end();
process.exit(r.ok ? 0 : 1);
