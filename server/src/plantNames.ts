// Plant name catalogue: the accepted name of each plant plus every other name it has
// gone by (former accepted names, spellings found in records, synonyms). Renaming or
// merging plants never loses history: records stay linked by plant id, and the old
// names stay findable.
import type { FastifyInstance, FastifyRequest } from "fastify";
import { query, type pool } from "./db.ts";

type Client = { query: typeof pool.query };
type Helpers = {
  who: (req: FastifyRequest) => string;
  logChange: (db: Client, by: string, entity: string, id: number, field: string | null, oldV: unknown, newV: unknown, reason?: string | null) => Promise<void>;
  inTransaction: <T>(fn: (db: Client) => Promise<T>) => Promise<T>;
};
const bad = (msg: string, statusCode = 400) => Object.assign(new Error(msg), { statusCode });
const KINDS = ["former name", "spelling", "synonym"];
const clean = (s: string) => s.trim().replace(/\s+/g, " ");

/** Saves a name a plant used to go by (or reactivates it), unless it's the plant's own name. */
export async function keepOldName(db: Client, plantId: number, alias: string, kind: string, source: string, by: string, notes: string | null = null) {
  const [p] = (await db.query("SELECT name FROM plants WHERE id = $1", [plantId])).rows;
  if (!alias || p?.name.toLowerCase() === alias.toLowerCase()) return;
  await db.query(
    `INSERT INTO plant_aliases (alias, plant_id, kind, source, approved_on, approved_by, notes, active)
     VALUES ($1,$2,$3,$4, now(), $5, $6, true)
     ON CONFLICT (alias) DO UPDATE SET plant_id = $2, kind = $3, source = $4, approved_on = now(), approved_by = $5,
       notes = COALESCE($6, plant_aliases.notes), active = true, deactivated_on = NULL, deactivated_by = NULL, deactivated_reason = NULL`,
    [alias, plantId, kind, source, by, notes]);
}

export function registerPlantNameRoutes(app: FastifyInstance, h: Helpers) {
  /** Every plant with its other names, and how many records each plant has. */
  app.get("/api/plant-names", async () => ({
    names: await query(`SELECT a.id, a.alias, a.plant_id, a.kind, a.source, a.approved_on, a.approved_by, a.notes, a.active,
                               a.deactivated_on, a.deactivated_by, a.deactivated_reason
                        FROM plant_aliases a ORDER BY a.alias`),
    counts: await query(`SELECT p.id AS plant_id,
                               (SELECT COUNT(*) FROM order_lines l WHERE l.plant_id = p.id) AS order_lines,
                               (SELECT COUNT(*) FROM lots t WHERE t.plant_id = p.id) AS lots,
                               (SELECT COUNT(*) FROM lead_time_records r WHERE r.plant_id = p.id) AS lead_records
                        FROM plants p WHERE p.active`),
    merged: await query("SELECT p.id, p.name, p.merged_into FROM plants p WHERE p.merged_into IS NOT NULL"),
    formerCodes: await query("SELECT code, plant_id, retired_on, retired_by FROM plant_former_codes ORDER BY retired_on"),
  }));

  app.post<{ Body: { plant_id: number; alias: string; kind?: string; notes?: string | null } }>("/api/plant-names", async (req) => {
    const by = h.who(req);
    const alias = clean(req.body.alias ?? "");
    const kind = KINDS.includes(req.body.kind ?? "") ? req.body.kind! : "spelling";
    if (alias.length < 2) throw bad("Type the other name.");
    return h.inTransaction(async (db) => {
      const [plant] = (await db.query("SELECT id, name FROM plants WHERE lower(name) = lower($1) AND active", [alias])).rows;
      if (plant) throw bad(`"${plant.name}" is a plant's accepted name. To combine the two plants, use Merge.`, 409);
      const [other] = (await db.query("SELECT a.plant_id, p.name FROM plant_aliases a JOIN plants p ON p.id = a.plant_id WHERE lower(a.alias) = lower($1) AND a.active AND a.plant_id <> $2", [alias, req.body.plant_id])).rows;
      if (other) throw bad(`"${alias}" already points to ${other.name}. Turn it off there first.`, 409);
      await keepOldName(db, req.body.plant_id, alias, kind, "Added in the app", by, req.body.notes ?? null);
      await h.logChange(db, by, "plant", req.body.plant_id, null, null, null, `Other name added (${kind}): ${alias}`);
      return { ok: true };
    });
  });

  app.patch<{ Params: { id: string }; Body: { kind?: string; notes?: string | null; active?: boolean; reason?: string | null } }>("/api/plant-names/:id", async (req) => {
    const by = h.who(req);
    return h.inTransaction(async (db) => {
      const [a] = (await db.query("SELECT * FROM plant_aliases WHERE id = $1 FOR UPDATE", [Number(req.params.id)])).rows;
      if (!a) throw bad("Name not found", 404);
      if (req.body.kind !== undefined && KINDS.includes(req.body.kind)) await db.query("UPDATE plant_aliases SET kind = $2 WHERE id = $1", [a.id, req.body.kind]);
      if (req.body.notes !== undefined) await db.query("UPDATE plant_aliases SET notes = $2 WHERE id = $1", [a.id, req.body.notes || null]);
      if (req.body.active !== undefined && req.body.active !== a.active) {
        if (req.body.active) await db.query("UPDATE plant_aliases SET active = true, deactivated_on = NULL, deactivated_by = NULL, deactivated_reason = NULL WHERE id = $1", [a.id]);
        else await db.query("UPDATE plant_aliases SET active = false, deactivated_on = now(), deactivated_by = $2, deactivated_reason = $3 WHERE id = $1", [a.id, by, req.body.reason || null]);
      }
      await h.logChange(db, by, "plant", a.plant_id, null, null, null, `Other name "${a.alias}" ${req.body.active === false ? "turned off" : req.body.active ? "turned on" : "changed"}${req.body.reason ? `: ${req.body.reason}` : ""}`);
      return { ok: true };
    });
  });

  /** Two records are the same plant: everything moves to the one kept, and the other's name becomes an old name. */
  app.post<{ Params: { id: string }; Body: { into: number; kind?: string; reason?: string } }>("/api/plants/:id/merge", async (req) => {
    const by = h.who(req);
    const from = Number(req.params.id), into = Number(req.body.into);
    if (!into || into === from) throw bad("Pick the plant to merge into.");
    const kind = KINDS.includes(req.body.kind ?? "") ? req.body.kind! : "spelling";
    return h.inTransaction(async (db) => {
      const [a] = (await db.query("SELECT * FROM plants WHERE id = $1 FOR UPDATE", [from])).rows;
      const [b] = (await db.query("SELECT * FROM plants WHERE id = $1 FOR UPDATE", [into])).rows;
      if (!a || !b || !a.active || !b.active) throw bad("Both plants must be in the list.", 404);
      const moved: string[] = [];
      for (const t of ["order_lines", "lots", "tasks", "lead_time_records"]) {
        const n = (await db.query(`UPDATE ${t} SET plant_id = $2 WHERE plant_id = $1`, [from, into])).rowCount ?? 0;
        if (n) moved.push(`${n} ${t.replace(/_/g, " ")}`);
      }
      // Plant List sizes and saved ways to start: keep the kept plant's own, add the others.
      await db.query(`INSERT INTO plant_sizes (plant_id, size, per_seed, per_cutting)
                      SELECT $2, size, per_seed, per_cutting FROM plant_sizes WHERE plant_id = $1 ON CONFLICT (plant_id, size) DO NOTHING`, [from, into]);
      await db.query("DELETE FROM plant_sizes WHERE plant_id = $1", [from]);
      await db.query("UPDATE plants k SET prop = COALESCE(k.prop, m.prop), category = COALESCE(k.category, m.category) FROM plants m WHERE k.id = $2 AND m.id = $1", [from, into]);
      await db.query(`DELETE FROM plant_methods m WHERE m.plant_id = $1 AND EXISTS (SELECT 1 FROM plant_methods k WHERE k.plant_id = $2
                      AND k.kind = m.kind AND k.tray_size = m.tray_size AND k.seeds_per_cell = m.seeds_per_cell)`, [from, into]);
      await db.query("UPDATE plant_methods SET plant_id = $2 WHERE plant_id = $1", [from, into]);
      await db.query("UPDATE plant_aliases SET plant_id = $2 WHERE plant_id = $1", [from, into]);
      // Growing info: the kept plant's own values win; blanks are filled from the merged plant.
      const g = (c: string) => `${c} = COALESCE(k.${c}, m.${c})`;
      await db.query(`INSERT INTO plant_growing_info (plant_id) SELECT $2 WHERE EXISTS (SELECT 1 FROM plant_growing_info WHERE plant_id = $1) ON CONFLICT DO NOTHING`, [from, into]);
      await db.query(`UPDATE plant_growing_info k SET ${["ph_min", "ph_max", "ec_min", "ec_max", "day_temp_min", "day_temp_max", "night_temp_min", "night_temp_max", "zone_min", "zone_max", "source"].map(g).join(", ")},
                        light = CASE WHEN cardinality(k.light) > 0 THEN k.light ELSE m.light END,
                        notes = CASE WHEN k.notes IS NULL THEN m.notes WHEN m.notes IS NULL OR m.notes = k.notes THEN k.notes ELSE k.notes || E'\n' || m.notes END,
                        updated_by = $3, updated_at = now(), row_version = k.row_version + 1
                      FROM plant_growing_info m WHERE k.plant_id = $2 AND m.plant_id = $1`, [from, into, by]);
      await db.query("DELETE FROM plant_growing_info WHERE plant_id = $1", [from]);
      await db.query("UPDATE plants SET active = false, merged_into = $2 WHERE id = $1", [from, into]);
      await keepOldName(db, into, a.name, kind, "Merged in the app", by, req.body.reason || null);
      await h.logChange(db, by, "plant", into, null, null, null, `Merged in ${a.name}${moved.length ? ` (${moved.join(", ")})` : ""}`);
      await h.logChange(db, by, "plant", from, null, null, null, `Merged into ${b.name}`);
      return { ok: true, moved };
    });
  });
}
