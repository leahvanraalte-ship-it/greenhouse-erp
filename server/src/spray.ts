// Spray records: the pesticide application log and the list of products used.
// Every new or changed record is kept in the change log (who, when, what).
import type { FastifyInstance, FastifyRequest } from "fastify";
import { query as poolQuery, type pool } from "./db.ts";

type Client = { query: typeof pool.query };
type Helpers = {
  who: (req: FastifyRequest) => string;
  logChange: (db: Client, by: string, entity: string, id: number, field: string | null, oldV: unknown, newV: unknown, reason?: string | null) => Promise<void>;
  inTransaction: <T>(fn: (db: Client) => Promise<T>) => Promise<T>;
};
const bad = (msg: string, statusCode = 400) => Object.assign(new Error(msg), { statusCode });

const KINDS = ["insects and mites", "diseases", "weeds", "growth regulator", "other"];
const METHODS = ["spray", "spot spray", "drench", "through irrigation", "other"];

const APPS_SQL = `
  SELECT a.id, a.row_version, a.applied_on, to_char(a.start_time, 'HH24:MI') AS start_time, a.method, a.water_litres, a.target,
         a.location_note, a.re_entry_hours, a.re_entry_note, a.applicators, a.licensed_by, a.notes, a.source_ref,
         a.needs_check, a.check_reason, a.created_by, a.created_at, a.removed_at, a.removed_by, a.removed_reason,
         COALESCE((SELECT json_agg(json_build_object('product_id', m.product_id, 'product', p.name, 'kind', p.kind,
                    'pcp_number', m.pcp_number, 'group_code', m.group_code, 'rate', m.rate, 'amount', m.amount) ORDER BY m.position)
                   FROM spray_mix m JOIN spray_products p ON p.id = m.product_id WHERE m.application_id = a.id), '[]') AS mix,
         COALESCE((SELECT array_agg(l.id ORDER BY l.id) FROM spray_locations sl JOIN locations l ON l.id = sl.location_id
                   WHERE sl.application_id = a.id), '{}') AS location_ids
  FROM spray_applications a`;

type MixIn = { product_id: number; pcp_number?: string | null; group_code?: string | null; rate?: string | null; amount?: string | null };
type AppIn = {
  applied_on: string; start_time?: string | null; method?: string; water_litres?: number | string | null; target?: string | null;
  location_ids?: number[]; location_note?: string | null; re_entry_hours?: number | string | null; applicators?: string[];
  licensed_by?: string | null; notes?: string | null; mix: MixIn[]; expected_version?: number;
};
type ProductIn = { uses?: string[]; name?: string; pcp_number?: string | null; group_code?: string | null; kind?: string; label_rate?: string | null; re_entry_hours?: number | string | null; notes?: string | null; active?: boolean };

const blank = (v: unknown) => v === undefined || v === null || String(v).trim() === "";
const numOrNull = (v: unknown) => (blank(v) ? null : Number(v));

/** A short one-line description of a record for the change log. */
function summary(a: { applied_on: string; mix: { product?: string }[] }) {
  return `${a.applied_on}: ${a.mix.map((m) => m.product).join(" + ")}`;
}

export function registerSprayRoutes(app: FastifyInstance, h: Helpers) {
  app.get("/api/spray", async () => {
    return {
      applications: (await poolQuery(`${APPS_SQL} ORDER BY a.applied_on DESC, a.start_time DESC NULLS LAST, a.id DESC`)),
      products: await poolQuery(`SELECT p.*, (SELECT MAX(a.applied_on) FROM spray_mix m JOIN spray_applications a ON a.id = m.application_id WHERE m.product_id = p.id) AS last_used,
                                        (SELECT COUNT(*) FROM spray_mix m WHERE m.product_id = p.id)::int AS times_used,
                                        COALESCE((SELECT array_agg(u.name ORDER BY pu.position, u.name) FROM spray_product_uses pu JOIN spray_uses u ON u.id = pu.use_id WHERE pu.product_id = p.id), '{}') AS uses
                                 FROM spray_products p ORDER BY p.name`),
      // The growers' own list of what products are used for ("mildew", "aphids" ...).
      uses: await poolQuery(`SELECT u.id, u.name, u.active, (SELECT COUNT(*) FROM spray_product_uses pu WHERE pu.use_id = u.id)::int AS products
                             FROM spray_uses u ORDER BY lower(u.name)`),
    };
  });

  /** Checks a record before saving, so the log is complete enough for an inspector. */
  async function validate(db: Client, b: AppIn) {
    if (!b.applied_on) throw bad("Enter the date sprayed.");
    const mix = (b.mix ?? []).filter((m) => m.product_id);
    if (!mix.length) throw bad("Pick at least one product.");
    if (b.method && !METHODS.includes(b.method)) throw bad("Pick how it was applied.");
    const people = (b.applicators ?? []).map((x) => x.trim()).filter(Boolean);
    if (!people.length) throw bad("Pick who sprayed.");
    if (blank(b.target)) throw bad("Enter what it was for (the pest or disease).");
    if (!(b.location_ids ?? []).length && blank(b.location_note)) throw bad("Enter where it was sprayed.");
    // Unlicensed people may spray only with a licensed person.
    const licensed = new Set((await db.query("SELECT name FROM app_users WHERE pesticide_licence")).rows.map((r) => r.name as string));
    const anyLicensed = people.some((p) => licensed.has(p));
    let licensedBy = blank(b.licensed_by) ? null : String(b.licensed_by).trim();
    if (anyLicensed) licensedBy = null;
    else if (!licensedBy) throw bad(`${people.join(" and ")} ${people.length > 1 ? "aren't" : "isn't"} licensed. Pick the licensed person who was with them.`);
    else if (!licensed.has(licensedBy)) throw bad(`${licensedBy} isn't marked as licensed in the app.`);
    return { mix, people, licensedBy };
  }

  async function writeChildren(db: Client, id: number, b: AppIn, mix: MixIn[]) {
    await db.query("DELETE FROM spray_mix WHERE application_id = $1", [id]);
    await db.query("DELETE FROM spray_locations WHERE application_id = $1", [id]);
    let pos = 1;
    for (const m of mix) {
      const [p] = (await db.query("SELECT pcp_number, group_code FROM spray_products WHERE id = $1", [m.product_id])).rows;
      if (!p) throw bad("A product isn't in the product list.");
      await db.query(
        "INSERT INTO spray_mix (application_id, position, product_id, pcp_number, group_code, rate, amount) VALUES ($1,$2,$3,$4,$5,$6,$7)",
        [id, pos++, m.product_id, blank(m.pcp_number) ? p.pcp_number : m.pcp_number, blank(m.group_code) ? p.group_code : m.group_code,
          blank(m.rate) ? null : String(m.rate).trim(), blank(m.amount) ? null : String(m.amount).trim()],
      );
    }
    for (const lid of new Set(b.location_ids ?? [])) await db.query("INSERT INTO spray_locations VALUES ($1,$2)", [id, lid]);
  }

  const oneApp = async (db: Client, id: number) => (await db.query(`${APPS_SQL} WHERE a.id = $1`, [id])).rows[0];

  app.post<{ Body: AppIn }>("/api/spray", async (req) => {
    const by = h.who(req);
    const b = req.body;
    return h.inTransaction(async (db) => {
      const { mix, people, licensedBy } = await validate(db, b);
      const [row] = (await db.query(
        `INSERT INTO spray_applications (applied_on, start_time, method, water_litres, target, location_note, re_entry_hours,
           applicators, licensed_by, notes, created_by)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING id`,
        [b.applied_on, blank(b.start_time) ? null : b.start_time, b.method ?? "spray", numOrNull(b.water_litres), String(b.target).trim(),
          blank(b.location_note) ? null : String(b.location_note).trim(), numOrNull(b.re_entry_hours), people, licensedBy,
          blank(b.notes) ? null : String(b.notes).trim(), by],
      )).rows;
      await writeChildren(db, row.id, b, mix);
      const saved = await oneApp(db, row.id);
      await h.logChange(db, by, "spray", row.id, null, null, null, `Spray recorded: ${summary(saved)}`);
      return saved;
    });
  });

  app.put<{ Params: { id: string }; Body: AppIn }>("/api/spray/:id", async (req) => {
    const by = h.who(req);
    const id = Number(req.params.id);
    const b = req.body;
    return h.inTransaction(async (db) => {
      const [cur] = (await db.query("SELECT row_version, removed_at FROM spray_applications WHERE id = $1 FOR UPDATE", [id])).rows;
      if (!cur) throw bad("That spray record is gone.", 404);
      if (cur.removed_at) throw bad("That spray record was removed, so it can't be changed.");
      if (b.expected_version !== undefined && Number(cur.row_version) !== Number(b.expected_version)) {
        throw bad("Someone else changed this spray record while you had it open, so your change wasn't saved. The list now shows the latest.", 409);
      }
      const before = await oneApp(db, id);
      const { mix, people, licensedBy } = await validate(db, b);
      await db.query(
        `UPDATE spray_applications SET applied_on=$2, start_time=$3, method=$4, water_litres=$5, target=$6, location_note=$7, re_entry_hours=$8,
           re_entry_note = CASE WHEN $8::numeric IS NULL THEN re_entry_note ELSE NULL END,
           applicators=$9, licensed_by=$10, notes=$11, needs_check=false, check_reason=NULL, row_version = row_version + 1 WHERE id=$1`,
        [id, b.applied_on, blank(b.start_time) ? null : b.start_time, b.method ?? "spray", numOrNull(b.water_litres), String(b.target).trim(),
          blank(b.location_note) ? null : String(b.location_note).trim(), numOrNull(b.re_entry_hours), people, licensedBy,
          blank(b.notes) ? null : String(b.notes).trim()],
      );
      await writeChildren(db, id, b, mix);
      const after = await oneApp(db, id);
      // Field by field, so the history shows exactly what was corrected.
      const show = (a: typeof after) => ({
        applied_on: a.applied_on, start_time: a.start_time, method: a.method, water_litres: a.water_litres, target: a.target,
        location_note: a.location_note, re_entry_hours: a.re_entry_hours, applicators: a.applicators.join(", "), licensed_by: a.licensed_by, notes: a.notes,
        products: a.mix.map((m: { product: string; rate: string | null; amount: string | null }) => `${m.product} ${m.rate ?? ""} ${m.amount ?? ""}`.trim()).join(" + "),
        locations: (a.location_ids as number[]).join(","),
      });
      const o = show(before), n = show(after);
      for (const k of Object.keys(n) as (keyof typeof n)[]) await h.logChange(db, by, "spray", id, k, o[k], n[k]);
      return after;
    });
  });

  // "Delete" never removes a spray record: it stays in the log, shaded red, with the reason (Leah, Dec 15).
  app.post<{ Params: { id: string }; Body: { reason: string } }>("/api/spray/:id/remove", async (req) => {
    const by = h.who(req);
    const id = Number(req.params.id);
    const reason = String(req.body?.reason ?? "").trim();
    if (!reason) throw bad("Say why it's being removed (for example: entered twice by mistake).");
    return h.inTransaction(async (db) => {
      const before = await oneApp(db, id);
      if (!before) throw bad("That spray record isn't in the app.", 404);
      if (before.removed_at) throw bad("That spray record was already removed.");
      await db.query("UPDATE spray_applications SET removed_at = now(), removed_by = $1, removed_reason = $2, row_version = row_version + 1 WHERE id = $3", [by, reason, id]);
      await h.logChange(db, by, "spray", id, null, null, null, `Spray record removed (kept, shaded red): ${summary(before)} by ${before.applicators.join(", ")}. Reason: ${reason}`);
      return oneApp(db, id);
    });
  });

  // ---------- products ----------

  async function saveProduct(db: Client, by: string, id: number | null, b: ProductIn) {
    if (b.kind !== undefined && !KINDS.includes(b.kind)) throw bad("Pick the product type.");
    if (id === null) {
      if (blank(b.name)) throw bad("Enter the product name.");
      const name = String(b.name).trim().replace(/\s+/g, " ");
      const dupe = (await db.query("SELECT name FROM spray_products WHERE lower(name) = lower($1)", [name])).rows[0];
      if (dupe) throw bad(`${dupe.name} is already in the product list.`);
      const [row] = (await db.query(
        `INSERT INTO spray_products (name, pcp_number, group_code, kind, label_rate, re_entry_hours, notes, created_by)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`,
        [name, blank(b.pcp_number) ? null : String(b.pcp_number).trim(), blank(b.group_code) ? null : String(b.group_code).trim().toUpperCase(),
          b.kind ?? "other", blank(b.label_rate) ? null : String(b.label_rate).trim(), numOrNull(b.re_entry_hours), blank(b.notes) ? null : b.notes, by],
      )).rows;
      await h.logChange(db, by, "spray_product", row.id, null, null, null, `Product added: ${name}`);
      if (b.uses) await saveUses(db, by, row.id, b.uses);
      return row.id as number;
    }
    const [cur] = (await db.query("SELECT * FROM spray_products WHERE id = $1 FOR UPDATE", [id])).rows;
    if (!cur) throw bad("That product is gone.", 404);
    const fields: (keyof ProductIn)[] = ["name", "pcp_number", "group_code", "kind", "label_rate", "re_entry_hours", "notes", "active"];
    for (const f of fields) {
      if (b[f] === undefined) continue;
      let v: unknown = b[f];
      if (f === "re_entry_hours") v = numOrNull(v);
      else if (f === "group_code") v = blank(v) ? null : String(v).trim().toUpperCase();
      else if (f !== "active") v = blank(v) ? null : String(v).trim();
      if (f === "name" && !v) throw bad("The product needs a name.");
      await db.query(`UPDATE spray_products SET ${f} = $2 WHERE id = $1`, [id, v]);
      await h.logChange(db, by, "spray_product", id, f, cur[f], v);
    }
    if (b.uses) await saveUses(db, by, id, b.uses);
    return id;
  }

  /** What a product is used for, in the growers' words. A new word joins the list. */
  async function saveUses(db: Client, by: string, productId: number, names: string[]) {
    const clean = [...new Map(names.map((n) => String(n).trim().replace(/\s+/g, " ")).filter(Boolean).map((n) => [n.toLowerCase(), n])).values()];
    const before = (await db.query(`SELECT string_agg(u.name, ', ' ORDER BY pu.position) AS v FROM spray_product_uses pu JOIN spray_uses u ON u.id = pu.use_id WHERE pu.product_id = $1`, [productId])).rows[0]?.v ?? null;
    await db.query("DELETE FROM spray_product_uses WHERE product_id = $1", [productId]);
    let pos = 1;
    for (const n of clean) {
      let [u] = (await db.query("SELECT id FROM spray_uses WHERE lower(name) = lower($1)", [n])).rows;
      if (!u) [u] = (await db.query("INSERT INTO spray_uses (name, created_by) VALUES ($1, $2) RETURNING id", [n, by])).rows;
      else await db.query("UPDATE spray_uses SET active = TRUE WHERE id = $1", [u.id]);
      await db.query("INSERT INTO spray_product_uses (product_id, use_id, position) VALUES ($1, $2, $3)", [productId, u.id, pos++]);
    }
    await h.logChange(db, by, "spray_product", productId, "used for", before, clean.join(", ") || null);
  }

  const oneProduct = async (db: Client, id: number) => (await db.query(`SELECT p.*, COALESCE((SELECT array_agg(u.name ORDER BY pu.position, u.name) FROM spray_product_uses pu JOIN spray_uses u ON u.id = pu.use_id WHERE pu.product_id = p.id), '{}') AS uses FROM spray_products p WHERE p.id = $1`, [id])).rows[0];

  // Rename a use (every product with it follows) or take it off the list.
  app.patch<{ Params: { id: string }; Body: { name?: string; active?: boolean } }>("/api/spray/uses/:id", async (req) => {
    const by = h.who(req);
    const id = Number(req.params.id);
    return h.inTransaction(async (db) => {
      const [cur] = (await db.query("SELECT * FROM spray_uses WHERE id = $1 FOR UPDATE", [id])).rows;
      if (!cur) throw bad("That use is gone.", 404);
      if (req.body.name !== undefined) {
        const name = String(req.body.name).trim().replace(/\s+/g, " ");
        if (!name) throw bad("Give it a name.");
        const [dupe] = (await db.query("SELECT id, name FROM spray_uses WHERE lower(name) = lower($1) AND id <> $2", [name, id])).rows;
        if (dupe) {
          // Same word already there: merge this one into it.
          await db.query(`INSERT INTO spray_product_uses (product_id, use_id, position)
                          SELECT product_id, $1, position FROM spray_product_uses WHERE use_id = $2 ON CONFLICT DO NOTHING`, [dupe.id, id]);
          await db.query("DELETE FROM spray_product_uses WHERE use_id = $1", [id]);
          await db.query("DELETE FROM spray_uses WHERE id = $1", [id]);
          await h.logChange(db, by, "spray_use", dupe.id, null, null, null, `“${cur.name}” merged into “${dupe.name}”`);
          return { ok: true, merged_into: dupe.id };
        }
        await db.query("UPDATE spray_uses SET name = $2 WHERE id = $1", [id, name]);
        await h.logChange(db, by, "spray_use", id, "name", cur.name, name);
      }
      if (req.body.active !== undefined) {
        await db.query("UPDATE spray_uses SET active = $2 WHERE id = $1", [id, !!req.body.active]);
        if (!req.body.active) await db.query("DELETE FROM spray_product_uses WHERE use_id = $1", [id]);
        await h.logChange(db, by, "spray_use", id, "active", cur.active, !!req.body.active);
      }
      return { ok: true };
    });
  });
  app.post<{ Body: ProductIn }>("/api/spray/products", async (req) => {
    const by = h.who(req);
    return h.inTransaction(async (db) => oneProduct(db, await saveProduct(db, by, null, req.body)));
  });
  app.patch<{ Params: { id: string }; Body: ProductIn }>("/api/spray/products/:id", async (req) => {
    const by = h.who(req);
    return h.inTransaction(async (db) => oneProduct(db, await saveProduct(db, by, Number(req.params.id), req.body)));
  });
}

