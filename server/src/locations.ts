// Locations: the one list of places in the greenhouse (P1, R12, Peony Patch). Lots, the tray log,
// transplants, inventories and spray records all point at it, so renaming a place here renames it
// everywhere. Places are never deleted: switching one off takes it out of the pick lists and keeps
// it on old records.
import type { FastifyInstance, FastifyRequest } from "fastify";
import { query, type pool } from "./db.ts";
import { allows } from "./permissions.ts";
import { checkVersion } from "./versions.ts";
import { parseCodes, tidyCode } from "../../shared/locations.ts";

type Client = { query: typeof pool.query };
type Helpers = {
  who: (req: FastifyRequest) => string;
  logChange: (db: Client, by: string, entity: string, id: number, field: string | null, oldV: unknown, newV: unknown, reason?: string | null) => Promise<void>;
  inTransaction: <T>(fn: (db: Client) => Promise<T>) => Promise<T>;
};
const bad = (msg: string, statusCode = 400) => Object.assign(new Error(msg), { statusCode });

/** Walking order: families of codes in the order they were first added, then by number (R2 before R10). */
const LETTERS = "regexp_replace(code, '\\s*\\d+$', '')";
const NATURAL = `MIN(id) OVER (PARTITION BY ${LETTERS}), substring(code from '(\\d{1,9})$')::int NULLS FIRST, code`;
/** Every place, plug areas first. Switched-off ones are included (old records still show them); pick lists leave them out. */
export const LOCATION_LIST_SQL = `SELECT id, code, kind, holds_plugs, active FROM locations ORDER BY holds_plugs DESC, ${NATURAL}`;

// Lots that are physically somewhere.
const ON_FLOOR = "('growing', 'saleable', 'stock plants')";

type Body = { codes?: string; code?: string; kind?: string; holds_plugs?: boolean; notes?: string | null; active?: boolean; expected_version?: number };

const clean = (v: unknown) => String(v ?? "").trim().replace(/\s+/g, " ");

/** The area as typed, or the spelling already in use ("range aisle" -> "Range aisle"). */
async function areaName(db: Client, v: unknown) {
  const kind = clean(v);
  if (!kind) throw bad("Pick the area, or type a new one.");
  const [same] = (await db.query("SELECT kind FROM locations WHERE lower(kind) = lower($1) ORDER BY id LIMIT 1", [kind])).rows;
  return (same?.kind as string) ?? kind;
}

export function registerLocationRoutes(app: FastifyInstance, h: Helpers) {
  app.get("/api/locations", async (req) => {
    const rows = await query(
      `SELECT id, code, kind, holds_plugs, notes, active, row_version,
              (SELECT MAX(a.applied_on) FROM spray_locations sl JOIN spray_applications a ON a.id = sl.application_id
               WHERE sl.location_id = locations.id AND a.removed_at IS NULL) AS last_sprayed
       FROM locations ORDER BY MIN(id) OVER (PARTITION BY kind), ${NATURAL}`);
    if (!allows(req.perms.spray_tab, "view")) for (const r of rows) r.last_sprayed = null;
    return rows;
  });

  // Add one place, or several at once ("C16-C20").
  app.post<{ Body: Body }>("/api/locations", async (req) => {
    const by = h.who(req);
    const b = req.body ?? {};
    const parsed = parseCodes(String(b.codes ?? ""));
    if ("error" in parsed) throw bad(parsed.error);
    return h.inTransaction(async (db) => {
      await db.query("LOCK TABLE locations IN SHARE ROW EXCLUSIVE MODE"); // two people adding the same place at once
      const there = (await db.query("SELECT code, active FROM locations WHERE lower(code) = ANY($1) ORDER BY id", [parsed.codes.map((c) => c.toLowerCase())])).rows;
      if (there.length) {
        const off = there.filter((r) => !r.active);
        throw bad(`${there.map((r) => r.code).join(", ")} ${there.length > 1 ? "are" : "is"} already in the list${off.length ? ` (${off.length === there.length ? "" : `${off.map((r) => r.code).join(", ")} `}switched off: tick "Show switched-off places" to switch ${off.length > 1 ? "them" : "it"} back on)` : ""}. Nothing was added.`);
      }
      const kind = await areaName(db, b.kind);
      for (const code of parsed.codes) {
        const [row] = (await db.query("INSERT INTO locations (code, kind, holds_plugs, notes) VALUES ($1,$2,$3,$4) RETURNING id",
          [code, kind, !!b.holds_plugs, clean(b.notes) || null])).rows;
        await h.logChange(db, by, "location", row.id, null, null, null, `Location added: ${code} (${kind})`);
      }
      return { added: parsed.codes };
    });
  });

  app.patch<{ Params: { id: string }; Body: Body }>("/api/locations/:id", async (req) => {
    const by = h.who(req);
    const id = Number(req.params.id);
    const b = req.body ?? {};
    return h.inTransaction(async (db) => {
      const [cur] = (await db.query("SELECT * FROM locations WHERE id = $1 FOR UPDATE", [id])).rows;
      if (!cur) throw bad("That location isn't in the list any more.", 404);
      await checkVersion(db, "locations", "location", id, b.expected_version);
      const next = { ...cur };
      if (b.code !== undefined) {
        next.code = tidyCode(b.code);
        if (!next.code) throw bad("The location needs a name.");
        const [dupe] = (await db.query("SELECT code FROM locations WHERE lower(code) = lower($1) AND id <> $2", [next.code, id])).rows;
        if (dupe) throw bad(`${dupe.code} is already in the list.`);
      }
      if (b.kind !== undefined && clean(b.kind) !== cur.kind) next.kind = await areaName(db, b.kind);
      if (b.holds_plugs !== undefined) next.holds_plugs = !!b.holds_plugs;
      if (b.notes !== undefined) next.notes = clean(b.notes) || null;
      if (b.active !== undefined) next.active = !!b.active;
      if (cur.active && !next.active) {
        const [{ n }] = (await db.query(`SELECT COUNT(*)::int AS n FROM lots WHERE location_id = $1 AND status IN ${ON_FLOOR}`, [id])).rows;
        if (n) throw bad(`${n} ${n === 1 ? "lot is" : "lots are"} still in ${cur.code}. Move ${n === 1 ? "it" : "them"} first, then switch it off.`);
      }
      await db.query("UPDATE locations SET code = $2, kind = $3, holds_plugs = $4, notes = $5, active = $6 WHERE id = $1",
        [id, next.code, next.kind, next.holds_plugs, next.notes, next.active]);
      const yn = (v: boolean) => (v ? "yes" : "no");
      await h.logChange(db, by, "location", id, "name", cur.code, next.code);
      await h.logChange(db, by, "location", id, "area", cur.kind, next.kind);
      await h.logChange(db, by, "location", id, "holds plugs", yn(cur.holds_plugs), yn(next.holds_plugs));
      await h.logChange(db, by, "location", id, "notes", cur.notes, next.notes);
      await h.logChange(db, by, "location", id, "in use", yn(cur.active), yn(next.active));
      return { ok: true };
    });
  });
}
