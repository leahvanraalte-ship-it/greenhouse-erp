// "Someone changed this while you had it open": compares the version a screen loaded
// with the record's version now. Call it after the record is locked (SELECT ... FOR UPDATE).
import { pool } from "./db.ts";

type Client = { query: typeof pool.query };
const TZ = process.env.APP_TZ ?? "America/Toronto";

const FIELD_NAMES: Record<string, string> = {
  qty_plugs: "plugs", production_notes: "notes", status: "status", target_date: "ship date", date_kind: "date type", date_note: "date note",
  trays_remaining: "trays left", location_id: "location", saleable_on: "saleable date", notes: "notes",
};

export async function checkVersion(db: Client, table: "order_lines" | "shipments" | "lots" | "tasks" | "millgrove_plants" | "locations", entity: string, id: number, expected: unknown) {
  if (expected === undefined || expected === null || expected === "") return;
  const [row] = (await db.query(`SELECT row_version FROM ${table} WHERE id = $1`, [id])).rows;
  if (!row || Number(row.row_version) === Number(expected)) return;
  const [c] = (await db.query(
    "SELECT changed_by, changed_at, field, old_value, new_value FROM change_log WHERE entity = $1 AND entity_id = $2 ORDER BY id DESC LIMIT 1",
    [entity, id],
  )).rows;
  let who = "Someone else";
  if (c) {
    const at = new Date(c.changed_at).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: TZ });
    const what = c.field ? ` (${FIELD_NAMES[c.field] ?? c.field}: ${c.old_value ?? "blank"} → ${c.new_value ?? "blank"})` : "";
    who = `${c.changed_by} changed it at ${at}${what}`;
  } else {
    who = "Someone else changed it";
  }
  throw Object.assign(
    new Error(`${who} while you had it open, so your change wasn't saved. The screen now shows the latest; check it and save again if still needed.`),
    { statusCode: 409 },
  );
}
