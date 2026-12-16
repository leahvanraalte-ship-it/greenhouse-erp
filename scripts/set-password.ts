// Gives someone a temporary password from the command line (for when nobody can sign in).
//   npm run set-password -- leah
// Prints the temporary password. The person picks their own the first time they sign in.
import { randomInt } from "node:crypto";
import { pool } from "../server/src/db.ts";
import { hashPassword } from "../server/src/auth.ts";

const username = (process.argv[2] ?? "leah").trim().toLowerCase();
const words = ["fern", "hosta", "phlox", "aster", "sedum", "iris", "peony", "salvia", "yarrow", "heuchera"];
const temp = `${words[randomInt(words.length)]}-${words[randomInt(words.length)]}-${randomInt(100, 1000)}`;
const res = await pool.query(
  "UPDATE app_users SET password_hash = $1, must_change_password = TRUE, password_set_at = now(), active = TRUE WHERE lower(username) = $2 RETURNING name",
  [await hashPassword(temp), username],
);
if (!res.rowCount) {
  const all = await pool.query("SELECT username FROM app_users ORDER BY username");
  console.error(`No one has the username "${username}". Usernames: ${all.rows.map((r) => r.username).join(", ")}`);
  process.exitCode = 1;
} else {
  await pool.query("INSERT INTO change_log (changed_by, entity, entity_id, field, old_value, new_value, reason) SELECT 'command line', 'user', id, NULL, NULL, NULL, 'Temporary password set from the command line' FROM app_users WHERE lower(username) = $1", [username]);
  console.log(`\n  Username:            ${username}\n  Temporary password:  ${temp}\n\n  Sign in with these, then pick your own password.\n`);
}
await pool.end();
