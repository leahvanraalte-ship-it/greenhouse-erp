// Applies any SQL files in db/migrations that haven't run yet, in name order.
import { pool } from "../server/src/db.ts";
import { runMigrations } from "../server/src/migrations.ts";

await runMigrations(pool);
await pool.end();
