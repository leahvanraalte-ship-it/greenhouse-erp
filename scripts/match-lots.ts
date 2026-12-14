// Links lots that are only tied to a customer to that customer's order lines.
// Usage: npm run match-lots   (safe to run again; see scripts/import/match.ts)
import { pool } from "../server/src/db.ts";
import { matchLots } from "./import/match.ts";

const client = await pool.connect();
try {
  await client.query("BEGIN");
  const report = await matchLots(client);
  await client.query("COMMIT");
  console.log(report);
} catch (e) {
  await client.query("ROLLBACK");
  throw e;
} finally {
  client.release();
  await pool.end();
}
