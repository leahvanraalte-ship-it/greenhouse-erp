// Growing info per plant: pH and EC ranges, day and night temperatures, light, hardiness
// zones and growing notes. The start of the fuller plant database Leah wants to build up.
// Every field is optional. Each saved change is written to the change log.
import type { FastifyInstance, FastifyRequest } from "fastify";
import { query, type pool } from "./db.ts";

type Client = { query: typeof pool.query };
type Helpers = {
  who: (req: FastifyRequest) => string;
  logChange: (db: Client, by: string, entity: string, id: number, field: string | null, oldV: unknown, newV: unknown, reason?: string | null) => Promise<void>;
  inTransaction: <T>(fn: (db: Client) => Promise<T>) => Promise<T>;
};
const bad = (msg: string, statusCode = 400) => Object.assign(new Error(msg), { statusCode });

export const LIGHT = ["full sun", "part sun", "part shade", "shade"] as const;

/** Number fields: column, what people call it, and the sensible range it must fall in. */
const NUMBERS: { col: string; label: string; lo: number; hi: number }[] = [
  { col: "ph_min", label: "lowest pH", lo: 3, hi: 9 },
  { col: "ph_max", label: "highest pH", lo: 3, hi: 9 },
  { col: "ec_min", label: "lowest EC", lo: 0, hi: 10 },
  { col: "ec_max", label: "highest EC", lo: 0, hi: 10 },
  { col: "day_temp_min", label: "lowest day temperature", lo: -10, hi: 45 },
  { col: "day_temp_max", label: "highest day temperature", lo: -10, hi: 45 },
  { col: "night_temp_min", label: "lowest night temperature", lo: -10, hi: 45 },
  { col: "night_temp_max", label: "highest night temperature", lo: -10, hi: 45 },
];
const PAIRS: [string, string, string][] = [
  ["ph_min", "ph_max", "pH"], ["ec_min", "ec_max", "EC"],
  ["day_temp_min", "day_temp_max", "day temperature"], ["night_temp_min", "night_temp_max", "night temperature"],
];
const TEXTS: { col: string; label: string }[] = [
  { col: "zone_min", label: "coldest zone" }, { col: "zone_max", label: "warmest zone" },
  { col: "notes", label: "growing notes" }, { col: "source", label: "source" },
];
export const GROWING_COLS = [...NUMBERS.map((n) => n.col), "light", ...TEXTS.map((t) => t.col)];

export type GrowingInput = Partial<Record<string, string | number | string[] | null>>;

/** Checks and tidies what was typed. Returns only the fields that were sent. */
export function cleanGrowing(body: GrowingInput): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const n of NUMBERS) {
    if (!(n.col in body)) continue;
    const raw = body[n.col];
    if (raw === null || raw === undefined || String(raw).trim() === "") { out[n.col] = null; continue; }
    const v = Number(String(raw).trim().replace(",", "."));
    if (!Number.isFinite(v)) throw bad(`The ${n.label} has to be a number.`);
    if (v < n.lo || v > n.hi) throw bad(`The ${n.label} (${v}) looks wrong: it should be between ${n.lo} and ${n.hi}.`);
    out[n.col] = v;
  }
  if ("light" in body) {
    const list = Array.isArray(body.light) ? body.light : [];
    const bad1 = list.find((l) => !(LIGHT as readonly string[]).includes(l));
    if (bad1) throw bad(`Unknown light setting "${bad1}".`);
    out.light = LIGHT.filter((l) => list.includes(l)); // always in the same order
  }
  for (const t of TEXTS) {
    if (!(t.col in body)) continue;
    const s = String(body[t.col] ?? "").trim();
    out[t.col] = s === "" ? null : t.col.startsWith("zone") ? s.toLowerCase().replace(/^zone\s*/, "") : s;
    if (t.col.startsWith("zone") && out[t.col] && !/^\d{1,2}[ab]?$/.test(out[t.col] as string)) throw bad(`The ${t.label} should look like 4 or 4b.`);
  }
  return out;
}

/** Saves growing info for one plant: fills or changes only the fields given, logs each change. */
export async function saveGrowing(db: Client, logChange: Helpers["logChange"], plantId: number, fields: Record<string, unknown>, by: string,
  opts: { expectedVersion?: number | null; onlyBlanks?: boolean } = {}) {
  const [cur] = (await db.query("SELECT * FROM plant_growing_info WHERE plant_id = $1 FOR UPDATE", [plantId])).rows;
  if (cur && opts.expectedVersion != null && Number(cur.row_version) !== Number(opts.expectedVersion)) {
    const at = new Date(cur.updated_at).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: process.env.APP_TZ ?? "America/Toronto" });
    throw bad(`${cur.updated_by ?? "Someone else"} changed this plant's growing info at ${at} while you had it open, so your change wasn't saved. The screen now shows the latest; check it and save again if still needed.`, 409);
  }
  const before: Record<string, unknown> = cur ?? {};
  const next: Record<string, unknown> = { ...before };
  const changed: string[] = [];
  // Compare and log in plain words: 6.0 and 6 are the same, an empty light list is blank.
  const show = (v: unknown) => Array.isArray(v) ? (v.length ? v.join(", ") : null)
    : v === null || v === undefined ? null
    : /^-?\d+(\.\d+)?$/.test(String(v)) ? String(Number(v)) : String(v);
  for (const [col, v] of Object.entries(fields)) {
    if (!GROWING_COLS.includes(col)) continue;
    const old = before[col] ?? (col === "light" ? [] : null);
    if (opts.onlyBlanks && !(old === null || (Array.isArray(old) && old.length === 0))) continue;
    if (show(old) === show(v)) continue;
    next[col] = v;
    changed.push(col);
  }
  for (const [lo, hi, label] of PAIRS) {
    if (next[lo] != null && next[hi] != null && Number(next[lo]) > Number(next[hi])) throw bad(`The lowest ${label} is higher than the highest ${label}.`);
  }
  if (!changed.length) return { changed: 0, row_version: cur?.row_version ?? null };
  const vals = GROWING_COLS.map((c) => next[c] ?? (c === "light" ? [] : null));
  const [row] = (await db.query(
    `INSERT INTO plant_growing_info (plant_id, ${GROWING_COLS.join(", ")}, updated_by, updated_at, row_version)
     VALUES ($1, ${GROWING_COLS.map((_, i) => `$${i + 2}`).join(", ")}, $${GROWING_COLS.length + 2}, now(), 1)
     ON CONFLICT (plant_id) DO UPDATE SET ${GROWING_COLS.map((c) => `${c} = EXCLUDED.${c}`).join(", ")},
       updated_by = EXCLUDED.updated_by, updated_at = now(), row_version = plant_growing_info.row_version + 1
     RETURNING row_version`,
    [plantId, ...vals, by])).rows;
  for (const col of changed) await logChange(db, by, "plant", plantId, `growing: ${col.replace(/_/g, " ")}`, show(before[col]), show(next[col]));
  return { changed: changed.length, row_version: row.row_version };
}

const SELECT = `SELECT g.plant_id, ${GROWING_COLS.map((c) => `g.${c}`).join(", ")}, g.updated_by, g.updated_at, g.row_version FROM plant_growing_info g`;

export function registerGrowingInfoRoutes(app: FastifyInstance, h: Helpers) {
  /** Every plant that has growing info (for badges and lookups across screens). */
  app.get("/api/growing-info", async () => ({ rows: await query(`${SELECT} ORDER BY g.plant_id`) }));

  app.get<{ Params: { id: string } }>("/api/plants/:id/growing-info", async (req) => {
    const [row] = await query(`${SELECT} WHERE g.plant_id = $1`, [Number(req.params.id)]);
    const history = await query(
      `SELECT changed_by, changed_at, field, old_value, new_value FROM change_log
       WHERE entity = 'plant' AND entity_id = $1 AND field LIKE 'growing: %' ORDER BY id DESC LIMIT 50`, [Number(req.params.id)]);
    return { info: row ?? null, history };
  });

  app.put<{ Params: { id: string }; Body: GrowingInput & { expected_version?: number | null } }>("/api/plants/:id/growing-info", async (req) => {
    const by = h.who(req);
    const plantId = Number(req.params.id);
    const { expected_version, ...rest } = req.body ?? {};
    const fields = cleanGrowing(rest);
    return h.inTransaction(async (db) => {
      const [p] = (await db.query("SELECT id, active FROM plants WHERE id = $1", [plantId])).rows;
      if (!p || !p.active) throw bad("Plant not found.", 404);
      return saveGrowing(db, h.logChange, plantId, fields, by, { expectedVersion: expected_version ?? null });
    });
  });
}
