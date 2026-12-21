// The Plant List (Plant List Reference in Liner Sales): each plant's preferred propagation and
// category, and the #/ (plants per plug) for each size, from seed and from cuttings or splits.
//   plants.prop: s seed, c cuttings, b both, sp split
//   plant_sizes.per_seed / per_cutting: the #/ (splits use per_cutting, like cuttings)
import type { FastifyInstance, FastifyRequest } from "fastify";
import type { pool } from "./db.ts";

type Client = { query: typeof pool.query };
type LogChange = (db: Client, by: string, entity: string, id: number, field: string | null, oldV: unknown, newV: unknown, reason?: string | null) => Promise<void>;
type Helpers = {
  who: (req: FastifyRequest) => string;
  logChange: LogChange;
  inTransaction: <T>(fn: (db: Client) => Promise<T>) => Promise<T>;
};
const bad = (msg: string, statusCode = 400) => Object.assign(new Error(msg), { statusCode });

export const PROPS = ["s", "c", "b", "sp"];
export const CATEGORIES = ["Perennial", "Grass", "Groundcover"];
const PROP_WORDS: Record<string, string> = { s: "seed", c: "cuttings", b: "both (seed or cuttings)", sp: "split" };
const perField = (size: string, col: "per_seed" | "per_cutting") => `#/ per plug, ${size} ${col === "per_seed" ? "from seed" : "from cuttings"}`;

export function registerPlantListRoutes(app: FastifyInstance, h: Helpers) {
  /** A plant's preferred propagation and its category. */
  app.put<{ Params: { id: string }; Body: { prop?: string | null; category?: string | null } }>("/api/plants/:id/plant-list", async (req) => {
    const by = h.who(req);
    const id = Number(req.params.id);
    const prop = req.body.prop === undefined ? undefined : req.body.prop || null;
    const category = req.body.category === undefined ? undefined : req.body.category || null;
    if (prop && !PROPS.includes(prop)) throw bad("Pick seed, cuttings, both or split.");
    if (category && !CATEGORIES.includes(category)) throw bad("Pick Perennial, Grass or Groundcover.");
    return h.inTransaction(async (db) => {
      const [old] = (await db.query("SELECT prop, category FROM plants WHERE id = $1 AND active FOR UPDATE", [id])).rows;
      if (!old) throw bad("Plant not found", 404);
      if (prop !== undefined && prop !== old.prop) {
        await db.query("UPDATE plants SET prop = $2 WHERE id = $1", [id, prop]);
        await h.logChange(db, by, "plant", id, "prop", PROP_WORDS[old.prop] ?? null, prop && PROP_WORDS[prop]);
      }
      if (category !== undefined && category !== old.category) {
        await db.query("UPDATE plants SET category = $2 WHERE id = $1", [id, category]);
        await h.logChange(db, by, "plant", id, "category", old.category, category);
      }
      return { ok: true };
    });
  });

  // The #/ for a plant and size, from seed or from cuttings (or splits). Typed on the Plant list, or
  // saved from the to-do window when the person picks "Remember for this plant and size". null clears it.
  app.put<{ Body: { plant_id: number; size: string; method: string; per: number | null } }>("/api/plant-sizes", async (req) => {
    const by = h.who(req);
    const b = req.body;
    const per = b.per === null ? null : Number(b.per);
    if (!b.plant_id || !b.size || (per !== null && !(per > 0 && per <= 20))) throw bad("Pick a plant and size, and type a number of plants per plug (like 1, 2 or 3).");
    const col = b.method === "seed" ? "per_seed" : "per_cutting";
    return h.inTransaction(async (db) => {
      const [old] = (await db.query(`SELECT ${col} AS v FROM plant_sizes WHERE plant_id = $1 AND size = $2`, [b.plant_id, b.size])).rows;
      if (per === null && !old) return { ok: true };
      await db.query(`INSERT INTO plant_sizes (plant_id, size, ${col}) VALUES ($1,$2,$3) ON CONFLICT (plant_id, size) DO UPDATE SET ${col} = EXCLUDED.${col}`, [b.plant_id, b.size, per]);
      await h.logChange(db, by, "plant", b.plant_id, perField(b.size, col), old?.v == null ? null : Number(old.v), per);
      return { ok: true };
    });
  });
}

// ---------- Bringing in the sheet ----------

export type PlantListReport = {
  rows: number; plants: number; newPlants: string[]; props: number; categories: number; numbers: number;
  changes: string[]; kept: string[]; look: string[];
};
export type SheetRow = { row: number; variety: string; category: string | null; size: string | null; prop: string | null; seed: number | null; cutting: number | null };

const keyOf = (s: string) => s.toLowerCase().replace(/[’']/g, "").replace(/\s*-\s*/g, "-").replace(/\s+/g, " ").trim();
const cellText = (v: unknown) => (v === null || v === undefined ? null : String(v).trim() || null);
const cellNum = (v: unknown) => { const t = cellText(v); const n = Number(t); return t !== null && Number.isFinite(n) && n > 0 && n <= 20 ? n : null; };

/** Reads the Plant List Reference sheet. Columns are found by their header, so moved columns still work. */
export function readPlantListSheet(data: unknown[][]): SheetRow[] {
  const head = (data[0] ?? []).map((h) => String(h ?? "").trim().toLowerCase());
  const at = (name: string) => {
    const i = head.indexOf(name);
    if (i < 0) throw new Error(`Plant List Reference: no "${name}" column on the first row.`);
    return i;
  };
  const c = { variety: at("variety"), category: at("category"), size: at("size"), prop: at("prop"), seed: at("#per (s)"), cutting: at("#per (c)") };
  return data.slice(1).flatMap((r, i) => {
    const variety = cellText(r[c.variety]);
    if (!variety) return [];
    const size = cellText(r[c.size]);
    return [{ row: i + 2, variety, category: cellText(r[c.category]), size: size?.toUpperCase() ?? null, prop: cellText(r[c.prop])?.toLowerCase() ?? null, seed: cellNum(r[c.seed]), cutting: cellNum(r[c.cutting]) }];
  });
}

/**
 * Puts the sheet's plants, prop types, categories and #/ into the app. The sheet wins over what an earlier
 * import left, but never over something a person changed in the app (those are listed as kept), and a blank
 * in the sheet never clears anything. Plants are matched by any of their names; a name the app doesn't
 * know is added as a new plant, marked to check. Run again safely: only differences are saved.
 */
export async function applyPlantList(db: Client, by: string, rows: SheetRow[], log: LogChange): Promise<PlantListReport> {
  const r: PlantListReport = { rows: rows.length, plants: 0, newPlants: [], props: 0, categories: 0, numbers: 0, changes: [], kept: [], look: [] };
  const plants = new Map<number, { id: number; name: string; prop: string | null; category: string | null }>();
  const ids = new Map<string, number>();
  for (const a of (await db.query("SELECT a.alias, a.plant_id FROM plant_aliases a JOIN plants p ON p.id = a.plant_id WHERE a.active AND p.active")).rows) ids.set(keyOf(a.alias), a.plant_id);
  for (const p of (await db.query("SELECT id, name, prop, category FROM plants WHERE active")).rows) { plants.set(p.id, p); ids.set(keyOf(p.name), p.id); }
  const sizes = new Map<string, { per_seed: number | null; per_cutting: number | null }>();
  for (const z of (await db.query("SELECT plant_id, size, per_seed, per_cutting FROM plant_sizes")).rows)
    sizes.set(`${z.plant_id}|${z.size}`, { per_seed: z.per_seed === null ? null : Number(z.per_seed), per_cutting: z.per_cutting === null ? null : Number(z.per_cutting) });
  // Fields a person last changed in the app (not an import).
  const byHand = new Set<string>();
  for (const h of (await db.query(
    `SELECT DISTINCT ON (entity_id, field) entity_id, field, changed_by FROM change_log
     WHERE entity = 'plant' AND (field IN ('prop', 'category') OR field LIKE '#/ per plug%') ORDER BY entity_id, field, changed_at DESC, id DESC`)).rows)
    if (h.changed_by !== by) byHand.add(`${h.entity_id}|${h.field}`);

  // Rows of one plant together (a plant can be in the sheet under two spellings).
  const perPlant = new Map<number, SheetRow[]>();
  for (const row of rows) {
    let id = ids.get(keyOf(row.variety));
    if (!id) {
      const name = row.variety.replace(/\s+/g, " ");
      const [p] = (await db.query("INSERT INTO plants (name, genus, needs_review, added_by) VALUES ($1,$2,true,$3) RETURNING id, name, prop, category", [name, name.split(/[\s-]/)[0], by])).rows;
      await log(db, by, "plant", p.id, null, null, null, "Added from the Plant List Reference sheet");
      plants.set(p.id, p); ids.set(keyOf(name), p.id); r.newPlants.push(name);
      id = p.id as number;
    }
    perPlant.set(id, [...(perPlant.get(id) ?? []), row]);
  }
  r.plants = perPlant.size;

  for (const [id, list] of perPlant) {
    const p = plants.get(id)!;
    // "2c" = cuttings at 2 per plug.
    for (const x of list) {
      const m = /^(\d+)\s*(s|c|sp)$/.exec(x.prop ?? "");
      if (m) { x.prop = m[2]; if (m[2] === "s") x.seed ??= Number(m[1]); else x.cutting ??= Number(m[1]); }
      else if (x.prop && !PROPS.includes(x.prop)) { r.look.push(`${p.name}: prop "${x.prop}" on row ${x.row} isn't s, c, b or sp, so it was skipped.`); x.prop = null; }
    }
    // Prop: the one on most of the plant's rows (tray sizes before FLEX on a tie).
    const count = new Map<string, number>();
    for (const x of list) if (x.prop) count.set(x.prop, (count.get(x.prop) ?? 0) + (x.size === "FLEX" ? 1 : 1.01));
    const prop = [...count].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
    if (count.size > 1) r.look.push(`${p.name}: the sheet says ${list.filter((x) => x.prop).map((x) => `${x.prop} for ${x.size ?? "no size"}`).join(", ")}. Used ${PROP_WORDS[prop!]}.`);
    const set = async (field: "prop" | "category", to: string | null) => {
      if (!to || p[field] === to) return;
      const words = (v: string | null) => (v && field === "prop" ? PROP_WORDS[v] : v) ?? "blank";
      if (byHand.has(`${id}|${field}`)) { r.kept.push(`${p.name}: ${field} stays ${words(p[field])} (the sheet says ${words(to)})`); return; }
      await db.query(`UPDATE plants SET ${field} = $2 WHERE id = $1`, [id, to]);
      await log(db, by, "plant", id, field, p[field] && words(p[field]), words(to), "Plant List Reference sheet");
      r.changes.push(`${p.name}: ${field} ${words(p[field])} → ${words(to)}`);
      if (field === "prop") r.props++; else r.categories++;
    };
    await set("prop", prop);
    await set("category", list.map((x) => x.category).find((c) => c && CATEGORIES.includes(c)) ?? null);
    const finalProp = prop ?? p.prop;

    // #/ per size. The first filled number for a size wins; a different second one is pointed out.
    const want = new Map<string, { per_seed: number | null; per_cutting: number | null }>();
    for (const x of list) {
      if (!x.size) continue;
      let { seed, cutting } = x;
      // Typed in the other column: a seed plant's number under cuttings, or a cuttings/split plant's under seed.
      if (finalProp === "s" && seed === null && cutting !== null) [seed, cutting] = [cutting, null];
      if ((finalProp === "c" || finalProp === "sp") && cutting === null && seed !== null) [seed, cutting] = [null, seed];
      const w = want.get(x.size) ?? { per_seed: null, per_cutting: null };
      for (const [col, v] of [["per_seed", seed], ["per_cutting", cutting]] as const) {
        if (v === null) continue;
        if (w[col] === null) w[col] = v;
        else if (w[col] !== v) r.look.push(`${p.name}: two different #/ for ${x.size} in the sheet (${w[col]} and ${v}, row ${x.row}). Used ${w[col]}.`);
      }
      want.set(x.size, w);
    }
    for (const [size, w] of want) {
      const have = sizes.get(`${id}|${size}`);
      if (!have) await db.query("INSERT INTO plant_sizes (plant_id, size) VALUES ($1,$2)", [id, size]);
      for (const col of ["per_seed", "per_cutting"] as const) {
        const now = have?.[col] ?? null;
        if (w[col] === null || w[col] === now) continue;
        const field = perField(size, col);
        const label = `${p.name}: ${size} from ${col === "per_seed" ? "seed" : finalProp === "sp" ? "splits" : "cuttings"}`;
        if (byHand.has(`${id}|${field}`)) { r.kept.push(`${label} stays ${now ?? "blank"} (the sheet says ${w[col]})`); continue; }
        await db.query(`UPDATE plant_sizes SET ${col} = $3 WHERE plant_id = $1 AND size = $2`, [id, size, w[col]]);
        await log(db, by, "plant", id, field, now, w[col], "Plant List Reference sheet");
        r.changes.push(`${label} ${now ?? "blank"} → ${w[col]}`);
        r.numbers++;
      }
    }
  }
  return r;
}
