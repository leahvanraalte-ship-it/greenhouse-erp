// Backups tab: health check, the list of copies, Back up now, Test a copy, Restore a copy.
// The work itself is in backupCore.ts. Permissions: "backups" (see/back up/test) and
// "backup_restore" (restore), in permissions.ts.
import type { FastifyInstance, FastifyRequest } from "fastify";
import { pool } from "./db.ts";
import { BACKUP_HOST_DIR, backupNow, health, listBackups, readLog, restoreBackup, testBackup } from "./backupCore.ts";
import { runMigrations } from "./migrations.ts";

export function registerBackupRoutes(app: FastifyInstance, who: (req: FastifyRequest) => string) {
  app.get("/api/backups", async () => ({
    folder: BACKUP_HOST_DIR,
    files: listBackups(),
    log: readLog(50),
    health: await health(),
  }));

  // Just the health, for the warning at the top of the app.
  app.get("/api/backups/health", async () => {
    const h = await health();
    return { status: h.status, problems: h.problems.length };
  });

  app.post("/api/backups/run", async (req) => backupNow(who(req)));

  app.post<{ Body: { file: string } }>("/api/backups/test", async (req) => testBackup(req.body?.file, who(req)));

  app.post<{ Body: { file: string; confirm: string } }>("/api/backups/restore", async (req) => {
    const by = who(req);
    if (String(req.body?.confirm ?? "").trim().toUpperCase() !== "RESTORE")
      throw Object.assign(new Error("Type RESTORE to confirm."), { statusCode: 400 });
    return restoreBackup(req.body.file, by, () => runMigrations(pool, (m) => app.log.info(m)));
  });
}
