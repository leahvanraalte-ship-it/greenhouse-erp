// The app server: serves the screens and the data they need.
import Fastify, { type FastifyRequest } from "fastify";
import fastifyStatic from "@fastify/static";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { pool, query } from "./db.ts";
import { buildWorkbook } from "./export.ts";
import { LOT_COLUMNS, LOT_JOINS, addEvent, addStep, registerLotRoutes } from "./lots.ts";
import { registerLeadTimeRoutes } from "./leadTimes.ts";
import { registerShippingRoutes } from "./shipping.ts";
import { registerOrderEntryRoutes } from "./orderEntry.ts";
import { keepOldName, registerPlantNameRoutes } from "./plantNames.ts";
import { checkNewCode, fillPlantCodes, nextLotCode } from "./plantCodes.ts";
import { registerGrowingInfoRoutes } from "./growingInfo.ts";
import { checkVersion } from "./versions.ts";
import { registerPresenceRoutes } from "./presence.ts";
import { registerSprayRoutes } from "./spray.ts";
import { registerAuth } from "./auth.ts";
import { allows } from "./permissions.ts";
import { registerReportRoutes } from "./reports.ts";
import { registerSeasonRoutes } from "./seasons.ts";
import { registerInventoryRoutes } from "./inventories.ts";
import { registerMillgroveRoutes } from "./millgrove.ts";
import { LOCATION_LIST_SQL, registerLocationRoutes } from "./locations.ts";
import { registerBackupRoutes } from "./backups.ts";

const app = Fastify({ logger: true });

registerAuth(app);

// Basic browser safety settings on every reply: the app can't be shown inside another website's frame
// (stops "clickjacking"), browsers don't guess file types, and full addresses aren't passed to other sites.
app.addHook("onSend", async (_req, reply) => {
  reply.header("X-Frame-Options", "DENY");
  reply.header("Content-Security-Policy", "frame-ancestors 'none'");
  reply.header("X-Content-Type-Options", "nosniff");
  reply.header("Referrer-Policy", "same-origin");
});

// A change to a record in a closed plug season is stopped by the database (migration 017).
// Show its plain message instead of a server error.
app.setErrorHandler((err: any, _req, reply) => {
  if (err?.code === "SL001") return reply.status(423).send({ statusCode: 423, error: "Season closed", message: err.message });
  throw err; // everything else: Fastify's usual error reply
});

/** Who is making the change: the person signed in on this browser. */
function who(req: FastifyRequest): string {
  if (!req.user) throw Object.assign(new Error("Please sign in."), { statusCode: 401 });
  return req.user.name;
}

type Client = { query: typeof pool.query };
async function logChange(db: Client, by: string, entity: string, id: number, field: string | null, oldV: unknown, newV: unknown, reason?: string | null) {
  if (field && String(oldV ?? "") === String(newV ?? "")) return;
  await db.query(
    "INSERT INTO change_log (changed_by, entity, entity_id, field, old_value, new_value, reason) VALUES ($1,$2,$3,$4,$5,$6,$7)",
    [by, entity, id, field, oldV === null || oldV === undefined ? null : String(oldV), newV === null || newV === undefined ? null : String(newV), reason || null],
  );
}

async function inTransaction<T>(fn: (db: Client) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const out = await fn(client);
    await client.query("COMMIT");
    return out;
  } catch (e) {
    await client.query("ROLLBACK");
    throw e;
  } finally {
    client.release();
  }
}

app.get("/api/health", async () => ({ ok: true }));
registerLeadTimeRoutes(app, who);
registerPresenceRoutes(app, who);

// ---------- lists for dropdowns ----------

app.get("/api/lists", async () => ({
  users: await query("SELECT id, name, role, pesticide_licence FROM app_users WHERE active ORDER BY name"),
  plants: await query("SELECT id, name, code, is_native, category, take_seed_pct, take_cutting_pct, needs_review FROM plants WHERE active ORDER BY name"),
  plantAliases: await query("SELECT alias, plant_id, kind FROM plant_aliases WHERE active"),
  plantSizes: await query("SELECT plant_id, size, prop, per_seed, per_cutting FROM plant_sizes"),
  plantMethods: await query("SELECT id, plant_id, kind, tray_size, seeds_per_cell FROM plant_methods ORDER BY tray_size, seeds_per_cell"),
  settings: Object.fromEntries((await query("SELECT key, value FROM app_settings")).map((r) => [r.key, r.value])),
  customers: await query("SELECT id, name, kind, needs_review FROM customers WHERE active ORDER BY kind <> 'customer', name"),
  suppliers: await query("SELECT id, code, full_name FROM suppliers WHERE active ORDER BY code"),
  locations: await query(LOCATION_LIST_SQL),
}));

// ---------- orders ----------

// One row per order line, with trays needed and trays covered by lots.
const ORDER_LINES_SQL = `
  SELECT l.id, l.row_version, s.row_version AS shipment_version, s.id AS shipment_id, c.id AS customer_id, c.name AS customer, c.kind AS customer_kind,
         s.target_date, s.date_kind, s.date_note, s.status AS shipment_status,
         l.plant_id, p.name AS plant, l.size, l.prop_method, ps.prop AS plant_prop, l.qty_plugs, l.status, l.production_notes,
         sup.code AS supplier, l.supplier_month, l.cancelled,
         -- Trays still needed: plugs not yet shipped, in trays of this size.
         CASE WHEN l.size ~ '^[0-9]+$' THEN ROUND(GREATEST(l.qty_plugs - COALESCE((SELECT SUM(x.plugs) FROM line_shipments x WHERE x.order_line_id = l.id), 0), 0)::numeric / l.size::int, 2) END AS trays_needed,
         COALESCE((SELECT SUM(a.trays) FROM allocations a WHERE a.order_line_id = l.id), 0) AS trays_covered,
         COALESCE((SELECT SUM(a.plugs) FROM allocations a WHERE a.order_line_id = l.id), 0) AS plugs_covered,
         -- Plugs already shipped (line_shipments); allotments shrink as plugs ship.
         COALESCE((SELECT SUM(x.plugs) FROM line_shipments x WHERE x.order_line_id = l.id), 0) AS shipped_plugs,
         (SELECT MAX(x.shipped_on) FROM line_shipments x WHERE x.order_line_id = l.id) AS last_shipped_on,
         -- A Millgrove row can have its own plants per gallon (e.g. Perovskia 2gal at 4 per).
         COALESCE(mp.per_plug, ps.per_seed) AS per_seed, COALESCE(mp.per_plug, ps.per_cutting) AS per_cutting,
         -- Automatic status (Liner Sales codes): d once every plug has shipped, else from the lots
         -- allotted to the line, the least advanced one: s seeded, c cuttings stuck, sp split,
         -- tp transplanted, st stock plants, r ready (every lot saleable) (shared/statuses.ts decides what's shown).
         CASE WHEN l.qty_plugs > 0 AND COALESCE((SELECT SUM(x.plugs) FROM line_shipments x WHERE x.order_line_id = l.id), 0) >= l.qty_plugs THEN 'd'
              ELSE (SELECT CASE MIN(CASE WHEN lot.status = 'stock plants' THEN 5
                                         WHEN lot.status = 'saleable' THEN 6
                                         WHEN EXISTS (SELECT 1 FROM lot_steps st WHERE st.lot_id = lot.id) OR lot.upsize_size IS NOT NULL THEN 4
                                         WHEN lot.method = 'cuttings' THEN 2 WHEN lot.method = 'split' THEN 3 WHEN lot.method = 'seed' THEN 1 END)
                           WHEN 1 THEN 's' WHEN 2 THEN 'c' WHEN 3 THEN 'sp' WHEN 4 THEN 'tp' WHEN 5 THEN 'st' WHEN 6 THEN 'r' END
                    FROM allocations a JOIN lots lot ON lot.id = a.lot_id
                    WHERE a.order_line_id = l.id AND lot.status IN ('growing', 'saleable', 'shipped', 'stock plants')) END AS auto_status,
         (SELECT COUNT(*) FROM change_log h WHERE h.entity = 'order_line' AND h.entity_id = l.id) AS changes,
         -- Millgrove amounts changed after they were first entered (flag stays until "Dealt with").
         l.changed_from, l.changed_at, l.changed_by, l.millgrove_row_id, mp.product AS millgrove_product
  FROM order_lines l
  JOIN shipments s ON s.id = l.shipment_id
  JOIN customers c ON c.id = s.customer_id
  LEFT JOIN plants p ON p.id = l.plant_id
  LEFT JOIN suppliers sup ON sup.id = l.supplier_id
  LEFT JOIN plant_sizes ps ON ps.plant_id = l.plant_id AND ps.size = l.size
  LEFT JOIN millgrove_plants mp ON mp.id = l.millgrove_row_id`;

// People who can't view past seasons (Staff, Leah Dec 15) only get this season's lines plus unfinished
// lines carried over from earlier seasons. Decided here on the server, not just hidden on the screen.
const CURRENT_SEASON_ONLY = `
  WHERE s.target_date IS NULL
     OR season_start_year(s.target_date) >= season_start_year((now() AT TIME ZONE 'America/Toronto')::date)
     OR (NOT l.cancelled AND COALESCE((SELECT SUM(x.plugs) FROM line_shipments x WHERE x.order_line_id = l.id), 0) < l.qty_plugs)`;
const linesFor = (req: FastifyRequest) => (allows(req.perms?.past_seasons, "view") ? "" : CURRENT_SEASON_ONLY);

app.get("/api/order-lines", async (req) => query(`${ORDER_LINES_SQL} ${linesFor(req)} ORDER BY s.target_date, c.name, p.name`));

app.patch<{ Params: { id: string }; Body: { qty_plugs?: number; status?: string | null; production_notes?: string | null; cancelled?: boolean; reason?: string } }>(
  "/api/order-lines/:id",
  async (req) => {
    const by = who(req);
    const id = Number(req.params.id);
    return inTransaction(async (db) => {
      const [old] = (await db.query("SELECT * FROM order_lines WHERE id = $1 FOR UPDATE", [id])).rows;
      if (!old) throw Object.assign(new Error("Order line not found"), { statusCode: 404 });
      await checkVersion(db, "order_lines", "order_line", id, (req.body as { expected_version?: number }).expected_version);
      const next = { ...old, ...req.body };
      // Shipped plugs are locked: the quantity can't go below what already went out.
      const [{ shipped }] = (await db.query("SELECT COALESCE(SUM(plugs), 0) AS shipped FROM line_shipments WHERE order_line_id = $1", [id])).rows;
      if ("qty_plugs" in req.body && Number(next.qty_plugs) < Number(shipped))
        throw Object.assign(new Error(`${Number(shipped).toLocaleString("en-US")} plugs of this line already shipped, so the quantity can't go below that.`), { statusCode: 400 });
      if ("cancelled" in req.body && req.body.cancelled && !old.cancelled && Number(shipped) > 0)
        throw Object.assign(new Error("Part of this line already shipped. Lower its plugs to what shipped instead of cancelling it."), { statusCode: 400 });
      for (const f of ["qty_plugs", "status", "production_notes", "cancelled"] as const) {
        if (f in req.body) await logChange(db, by, "order_line", id, f, old[f], next[f], req.body.reason);
      }
      await db.query("UPDATE order_lines SET qty_plugs = $2, status = $3, production_notes = $4, cancelled = $5 WHERE id = $1", [
        id, next.qty_plugs, next.status || null, next.production_notes || null, !!next.cancelled,
      ]);
      // A Millgrove amount changed here is flagged on the Millgrove page too, until someone deals with it.
      const qtyChanged = ("qty_plugs" in req.body && Number(next.qty_plugs) !== Number(old.qty_plugs)) || (!!next.cancelled !== !!old.cancelled);
      if (qtyChanged) {
        const [{ internal }] = (await db.query("SELECT c.kind = 'internal' AS internal FROM shipments s JOIN customers c ON c.id = s.customer_id WHERE s.id = $1", [old.shipment_id])).rows;
        if (internal) await db.query("UPDATE order_lines SET changed_from = $2, changed_at = now(), changed_by = $3 WHERE id = $1",
          [id, old.changed_at ? old.changed_from : old.cancelled ? 0 : old.qty_plugs, by]);
      }
      // A cancelled line gives its lots back.
      if (req.body.cancelled && !old.cancelled) {
        const freed = (await db.query("DELETE FROM allocations WHERE order_line_id = $1 RETURNING lot_id", [id])).rows;
        if (freed.length) await logChange(db, by, "order_line", id, null, null, null, `Cancelled: ${freed.length} lot allotment${freed.length === 1 ? "" : "s"} freed`);
      }
      return (await db.query(`${ORDER_LINES_SQL} WHERE l.id = $1`, [id])).rows[0];
    });
  },
);

app.patch<{ Params: { id: string }; Body: { target_date?: string; date_kind?: string; date_note?: string | null; reason?: string } }>(
  "/api/shipments/:id",
  async (req) => {
    const by = who(req);
    const id = Number(req.params.id);
    return inTransaction(async (db) => {
      const [old] = (await db.query("SELECT * FROM shipments WHERE id = $1 FOR UPDATE", [id])).rows;
      if (!old) throw Object.assign(new Error("Shipment not found"), { statusCode: 404 });
      await checkVersion(db, "shipments", "shipment", id, (req.body as { expected_version?: number }).expected_version);
      const next = { ...old, ...req.body };
      for (const f of ["target_date", "date_kind", "date_note"] as const) {
        if (f in req.body) await logChange(db, by, "shipment", id, f, old[f], next[f], req.body.reason);
      }
      await db.query("UPDATE shipments SET target_date = $2, date_kind = $3, date_note = $4 WHERE id = $1", [
        id, next.target_date, next.date_kind, next.date_note || null,
      ]);
      return { ok: true };
    });
  },
);

// ---------- lots ----------

const LOTS_SQL = `
  SELECT lot.id, lot.row_version, lot.lot_code, lot.plant_id, p.name AS plant, p.code AS plant_code, lot.started_on, lot.method, sup.code AS supplier, lot.supplier_month,
         lot.initial_size, lot.upsize_size, lot.upsize_flats, lot.flats, lot.per_cell, lot.trays_remaining, lot.saleable_on,
         lot.location_id, loc.code AS location, lot.status, lot.needs_check, lot.check_reason, lot.intended_customer, lot.notes,
         -- Expected take: once transplanted the plants are counted, so 100%.
         CASE WHEN st.step_no IS NOT NULL OR lot.upsize_size IS NOT NULL THEN 100
              WHEN lot.method = 'seed' THEN COALESCE(p.take_seed_pct, (SELECT value::numeric FROM app_settings WHERE key = 'take_seed_pct'), 100)
              ELSE COALESCE(p.take_cutting_pct, (SELECT value::numeric FROM app_settings WHERE key = 'take_cutting_pct'), 100) END AS take_pct,
         COALESCE((SELECT json_agg(json_build_object(
                    'id', a.id, 'trays', a.trays, 'plugs', a.plugs, 'plants', a.plants, 'per_unit', a.per_unit, 'order_line_id', a.order_line_id, 'customer_id', a.customer_id,
                    'label', COALESCE(c2.name || ' ' || to_char(s2.target_date, 'Mon FMDD'), c.name)) ORDER BY a.id)
                   FROM allocations a
                   LEFT JOIN customers c ON c.id = a.customer_id
                   LEFT JOIN order_lines l2 ON l2.id = a.order_line_id
                   LEFT JOIN shipments s2 ON s2.id = l2.shipment_id
                   LEFT JOIN customers c2 ON c2.id = s2.customer_id
                   WHERE a.lot_id = lot.id), '[]') AS allocations,
         ${LOT_COLUMNS},
         (SELECT COUNT(*) FROM change_log h WHERE h.entity = 'lot' AND h.entity_id = lot.id) AS changes
  FROM lots lot
  LEFT JOIN plants p ON p.id = lot.plant_id
  LEFT JOIN suppliers sup ON sup.id = lot.supplier_id
  LEFT JOIN locations loc ON loc.id = lot.location_id
  ${LOT_JOINS}`;

registerLotRoutes(app, { who, logChange, inTransaction, lotsSql: LOTS_SQL });
registerShippingRoutes(app, { who, logChange, inTransaction });
registerOrderEntryRoutes(app, { who, logChange, inTransaction });
registerMillgroveRoutes(app, { who, logChange, inTransaction, linesSql: ORDER_LINES_SQL, query });
registerSprayRoutes(app, { who, logChange, inTransaction });
registerReportRoutes(app);
registerSeasonRoutes(app, { who, logChange, inTransaction, lotsSql: LOTS_SQL });
registerInventoryRoutes(app, { who, logChange, inTransaction, lotsSql: LOTS_SQL });
registerPlantNameRoutes(app, { who, logChange, inTransaction });
registerBackupRoutes(app, who);
registerLocationRoutes(app, { who, logChange, inTransaction });
registerGrowingInfoRoutes(app, { who, logChange, inTransaction });

app.get("/api/lots", async () => query(`${LOTS_SQL} ORDER BY lot.started_on DESC NULLS LAST, lot.id DESC`));

type NewLot = {
  plant_id: number; started_on: string; method: string; supplier_id: number | null; supplier_month: string | null;
  initial_size: string; flats: number; per_cell: number | null; location_id: number | null; notes: string | null;
  order_line_id: number | null; customer_id: number | null;
};

/** Creates a lot with the next lot code (ECHIMA-26-007), linked to an order line or customer if given. Returns its id. */
async function createLot(db: Client, by: string, b: NewLot): Promise<number> {
  // Next lot code for this plant and year: ECHIMA-26-007 (lock the table briefly so two people can't get the same code).
  await db.query("LOCK TABLE lots IN SHARE ROW EXCLUSIVE MODE");
  const code = await nextLotCode(db, b.plant_id, b.started_on);
  const [lot] = (await db.query(
    `INSERT INTO lots (lot_code, plant_id, started_on, method, supplier_id, supplier_month, initial_size, flats, per_cell,
                       trays_remaining, location_id, status, notes, created_by, start_per_cell)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$8,$10,'growing',$11,$12,$9) RETURNING id`,
    [code, b.plant_id, b.started_on, b.method, b.supplier_id, b.supplier_month, b.initial_size, b.flats, b.per_cell, b.location_id, b.notes, by],
  )).rows;
  await logChange(db, by, "lot", lot.id, null, null, null, `Lot ${code} started`);
  if (b.order_line_id || b.customer_id) {
    if (b.order_line_id) {
      // The order's remaining plugs; adjust on the Allocate screen if the lot covers less.
      const [l] = (await db.query(
        "SELECT l.qty_plugs - COALESCE((SELECT SUM(plugs) FROM allocations WHERE order_line_id = l.id), 0) AS open FROM order_lines l WHERE l.id = $1",
        [b.order_line_id])).rows;
      await setAllocation(db, by, lot.id, b.order_line_id, null, Math.max(0, Number(l?.open ?? 0)), "New lot");
    } else {
      await setAllocation(db, by, lot.id, null, b.customer_id, 0, null);
      await db.query("INSERT INTO allocations (lot_id, customer_id, created_by, notes) VALUES ($1,$2,$3,'Whole lot')", [lot.id, b.customer_id, by]);
    }
  }
  return lot.id;
}

app.post<{ Body: NewLot }>("/api/lots", async (req) => {
  const by = who(req);
  const b = req.body;
  if (!b.plant_id || !b.started_on || !b.flats) throw Object.assign(new Error("Plant, start date and trays are required."), { statusCode: 400 });
  return inTransaction(async (db) => {
    const id = await createLot(db, by, b);
    return (await db.query(`${LOTS_SQL} WHERE lot.id = $1`, [id])).rows[0];
  });
});

// ---------- to-do lists (seeding, cuttings, splitting, transplanting) ----------

const TASKS_SQL = `
  SELECT t.id, t.row_version, t.kind, t.status, t.plant_id, p.name AS plant, t.size, t.trays, t.per_cell, t.planned_for,
         t.supplier_id, sup.code AS supplier, t.supplier_month, t.order_line_id, t.customer_id, t.source_lot_id,
         src.lot_code AS source_lot, COALESCE(src.upsize_size, src.initial_size) AS source_size, t.lot_id, made.lot_code AS lot_code, t.notes, t.internal_plants,
         COALESCE(c2.name || ' ' || to_char(s2.target_date, 'Mon FMDD'), c.name) AS for_label, t.covers,
         t.created_by, t.done_at, t.done_by
  FROM tasks t
  JOIN plants p ON p.id = t.plant_id
  LEFT JOIN suppliers sup ON sup.id = t.supplier_id
  LEFT JOIN customers c ON c.id = t.customer_id
  LEFT JOIN order_lines l2 ON l2.id = t.order_line_id
  LEFT JOIN shipments s2 ON s2.id = l2.shipment_id
  LEFT JOIN customers c2 ON c2.id = s2.customer_id
  LEFT JOIN lots src ON src.id = t.source_lot_id
  LEFT JOIN lots made ON made.id = t.lot_id`;

app.get("/api/tasks", async () => query(`${TASKS_SQL} ORDER BY t.planned_for NULLS LAST, p.name, t.id`));

const TASK_FIELDS = ["kind", "plant_id", "size", "trays", "per_cell", "planned_for", "supplier_id", "supplier_month", "order_line_id", "customer_id", "source_lot_id", "notes", "covers", "internal_plants"] as const;
type TaskBody = Partial<Record<(typeof TASK_FIELDS)[number], any>> & { status?: string; reason?: string };
const blank = (v: unknown) => (v === "" || v === undefined ? null : v);

app.post<{ Body: TaskBody }>("/api/tasks", async (req) => {
  const by = who(req);
  const b = req.body;
  if (!b.kind || !b.plant_id) throw Object.assign(new Error("Pick a list and a plant."), { statusCode: 400 });
  if (b.kind === "transplanting" && !b.source_lot_id) throw Object.assign(new Error("Pick the lot to transplant."), { statusCode: 400 });
  return inTransaction(async (db) => {
    // Transplanting always follows the plant of the lot being moved up.
    if (b.kind === "transplanting") b.plant_id = (await db.query("SELECT plant_id FROM lots WHERE id = $1", [b.source_lot_id])).rows[0]?.plant_id ?? b.plant_id;
    const [t] = (await db.query(
      `INSERT INTO tasks (${TASK_FIELDS.join(", ")}, created_by) VALUES (${TASK_FIELDS.map((_, i) => `$${i + 1}`).join(",")}, $${TASK_FIELDS.length + 1}) RETURNING id`,
      [...TASK_FIELDS.map((f) => blank(b[f])), by],
    )).rows;
    await logChange(db, by, "task", t.id, null, null, null, `Added to the ${b.kind} list`);
    return (await db.query(`${TASKS_SQL} WHERE t.id = $1`, [t.id])).rows[0];
  });
});

app.patch<{ Params: { id: string }; Body: TaskBody }>("/api/tasks/:id", async (req) => {
  const by = who(req);
  const id = Number(req.params.id);
  return inTransaction(async (db) => {
    const [old] = (await db.query("SELECT * FROM tasks WHERE id = $1 FOR UPDATE", [id])).rows;
    if (!old) throw Object.assign(new Error("Job not found"), { statusCode: 404 });
    await checkVersion(db, "tasks", "task", id, (req.body as { expected_version?: number }).expected_version);
    if (old.status === "done") throw Object.assign(new Error("This job is done already. Change the lot instead."), { statusCode: 400 });
    const next = { ...old };
    for (const f of [...TASK_FIELDS, "status"] as const) {
      if (!(f in req.body)) continue;
      const v = blank((req.body as Record<string, unknown>)[f]);
      if (f === "status" && !["planned", "cancelled"].includes(String(v))) continue;
      await logChange(db, by, "task", id, f, old[f], v, req.body.reason);
      next[f] = v;
    }
    await db.query(
      `UPDATE tasks SET ${TASK_FIELDS.map((f, i) => `${f} = $${i + 2}`).join(", ")}, status = $${TASK_FIELDS.length + 2} WHERE id = $1`,
      [id, ...TASK_FIELDS.map((f) => next[f]), next.status],
    );
    return (await db.query(`${TASKS_SQL} WHERE t.id = $1`, [id])).rows[0];
  });
});

// Mark a job done: seeding / cuttings / splitting create the lot (linked to the
// job's order); transplanting records the upsize on the existing lot.
app.post<{ Params: { id: string }; Body: { done_on: string; trays: number; trays_used?: number | null; size?: string; per_cell?: number | null; location_id?: number | null; notes?: string | null; fills?: { order_line_id: number; plugs: number }[] } }>(
  "/api/tasks/:id/done",
  async (req) => {
    const by = who(req);
    const id = Number(req.params.id);
    const b = req.body;
    if (!b.done_on || !(Number(b.trays) > 0)) throw Object.assign(new Error("Date and trays are required."), { statusCode: 400 });
    return inTransaction(async (db) => {
      const [t] = (await db.query("SELECT * FROM tasks WHERE id = $1 FOR UPDATE", [id])).rows;
      if (!t) throw Object.assign(new Error("Job not found"), { statusCode: 404 });
      await checkVersion(db, "tasks", "task", id, (b as { expected_version?: number }).expected_version);
      if (t.status !== "planned") throw Object.assign(new Error(`This job is ${t.status} already.`), { statusCode: 400 });
      const size = b.size || t.size;
      let lotId: number;
      if (t.kind === "transplanting") {
        // Recorded as a transplant step on the lot (a lot can be transplanted more than once).
        const [src] = (await db.query("SELECT COALESCE(upsize_size, initial_size) AS size FROM lots WHERE id = $1", [t.source_lot_id])).rows;
        const used = b.trays_used === null || b.trays_used === undefined ? null : Number(b.trays_used);
        lotId = await addStep(db, { logChange }, by, t.source_lot_id, {
          done_on: b.done_on, to_size: size, trays: Number(b.trays), trays_used: used, split: used !== null,
          per_cell: b.per_cell || null, location_id: b.location_id || null, notes: b.notes || null,
        }, "Transplanting job done");
        // Part of the lot went up as its own lot: the orders that needed the bigger plug
        // follow those trays; orders of the old size stay with what's left.
        if (lotId !== t.source_lot_id && /^[0-9]+$/.test(src?.size ?? "")) {
          const moved = (await db.query(
            `UPDATE allocations a SET lot_id = $2 FROM order_lines l
             WHERE a.lot_id = $1 AND a.order_line_id = l.id AND l.size ~ '^[0-9]+$' AND l.size::int < $3 RETURNING a.order_line_id`,
            [t.source_lot_id, lotId, Number(src.size)])).rows;
          if (moved.length) await logChange(db, by, "lot", lotId, null, null, null, `Took over ${moved.length} order allotment${moved.length === 1 ? "" : "s"} for bigger plugs from the parent lot`);
        }
      } else {
        const method = t.kind === "seeding" ? "seed" : t.kind === "cuttings" ? "cuttings" : "split";
        lotId = await createLot(db, by, {
          plant_id: t.plant_id, started_on: b.done_on, method, supplier_id: t.supplier_id, supplier_month: t.supplier_month,
          initial_size: size, flats: Number(b.trays), per_cell: b.per_cell ?? t.per_cell, location_id: b.location_id || null,
          notes: [t.notes, b.notes].filter(Boolean).join(" · ") || null,
          order_line_id: b.fills ? null : t.order_line_id, customer_id: b.fills ? null : t.customer_id,
        });
        // The orders this lot fills, as typed by the person (blank by default; allotting is usually done later on Allocate).
        for (const f of b.fills ?? []) if (Number(f.plugs) > 0) await setAllocation(db, by, lotId, f.order_line_id, null, Number(f.plugs), "Seeded from the to-do list");
      }
      await db.query("UPDATE tasks SET status = 'done', lot_id = $2, done_at = now(), done_by = $3, trays = $4, size = $5 WHERE id = $1", [id, lotId, by, b.trays, size]);
      await logChange(db, by, "task", id, "status", "planned", "done", null);
      return (await db.query(`${LOTS_SQL} WHERE lot.id = $1`, [lotId])).rows[0];
    });
  },
);

app.patch<{ Params: { id: string }; Body: { status?: string; location_id?: number | null; trays_remaining?: number | null; saleable_on?: string | null; notes?: string | null; needs_check?: boolean; reason?: string; expected_version?: number } }>(
  "/api/lots/:id",
  async (req) => {
    const by = who(req);
    const id = Number(req.params.id);
    return inTransaction(async (db) => {
      const [old0] = (await db.query("SELECT * FROM lots WHERE id = $1 FOR UPDATE", [id])).rows;
      if (!old0) throw Object.assign(new Error("Lot not found"), { statusCode: 404 });
      await checkVersion(db, "lots", "lot", id, req.body.expected_version);
      delete req.body.expected_version;
      // Location and trays left go through the tray log, so they keep a dated history.
      const day = new Date().toLocaleDateString("en-CA", { timeZone: "America/Toronto" });
      const [nowRow] = (await db.query(`${LOTS_SQL} WHERE lot.id = $1`, [id])).rows;
      if ("location_id" in req.body && req.body.location_id && Number(req.body.location_id) !== Number(old0.location_id))
        await addEvent(db, { logChange }, by, id, { happened_on: day, kind: "moved", location_id: Number(req.body.location_id), notes: req.body.reason || null });
      if ("trays_remaining" in req.body && req.body.trays_remaining !== null && Math.abs(Number(req.body.trays_remaining) - Number(nowRow.current_trays)) > 0.001)
        await addEvent(db, { logChange }, by, id, { happened_on: day, kind: "counted", trays: Number(req.body.trays_remaining), notes: req.body.reason || null });
      const [old] = (await db.query("SELECT * FROM lots WHERE id = $1", [id])).rows;
      delete req.body.trays_remaining;
      if (req.body.location_id === Number(old.location_id)) delete req.body.location_id;
      const next = { ...old, ...req.body };
      if (req.body.status === "saleable" && !next.saleable_on) next.saleable_on = new Date().toISOString().slice(0, 10);
      // Any update by a person counts as checking the lot.
      if (!("needs_check" in req.body)) next.needs_check = false;
      for (const f of ["status", "location_id", "trays_remaining", "saleable_on", "notes", "needs_check"] as const) {
        if (f in req.body || f === "saleable_on" || f === "needs_check") await logChange(db, by, "lot", id, f, old[f], next[f], req.body.reason);
      }
      await db.query(
        "UPDATE lots SET status = $2, location_id = $3, trays_remaining = $4, saleable_on = $5, notes = $6, needs_check = $7, check_reason = CASE WHEN $7 THEN check_reason END WHERE id = $1",
        [id, next.status, next.location_id, next.trays_remaining, next.saleable_on, next.notes, next.needs_check],
      );
      return (await db.query(`${LOTS_SQL} WHERE lot.id = $1`, [id])).rows[0];
    });
  },
);

// Move or add trays of a lot to an order line (or a customer / marker).
app.post<{ Body: { lot_id: number; order_line_id: number | null; customer_id: number | null; trays: number; from_allocation_id?: number | null; reason?: string } }>(
  "/api/allocations",
  async (req) => {
    const by = who(req);
    const b = req.body;
    if (!b.lot_id || !(b.order_line_id || b.customer_id) || !b.trays) throw Object.assign(new Error("Lot, destination and trays are required."), { statusCode: 400 });
    return inTransaction(async (db) => {
      const [lot] = (await db.query("SELECT lot_code FROM lots WHERE id = $1 FOR UPDATE", [b.lot_id])).rows;
      await checkVersion(db, "lots", "lot", b.lot_id, (b as { expected_version?: number }).expected_version);
      if (b.from_allocation_id) {
        const [from] = (await db.query("SELECT * FROM allocations WHERE id = $1 AND lot_id = $2 FOR UPDATE", [b.from_allocation_id, b.lot_id])).rows;
        if (!from) throw Object.assign(new Error("Original allocation not found"), { statusCode: 404 });
        const left = from.trays === null ? null : Number(from.trays) - b.trays;
        // No tray count on the original link means the whole lot moves.
        if (left === null || left <= 0) await db.query("DELETE FROM allocations WHERE id = $1", [from.id]);
        else await db.query("UPDATE allocations SET trays = $2 WHERE id = $1", [from.id, left]);
        if (from.order_line_id) await logChange(db, by, "order_line", from.order_line_id, "lot removed", `${lot.lot_code} (${b.trays} trays)`, null, b.reason);
      }
      await db.query("INSERT INTO allocations (lot_id, order_line_id, customer_id, trays, created_by, notes) VALUES ($1,$2,$3,$4,$5,$6)", [
        b.lot_id, b.order_line_id, b.order_line_id ? null : b.customer_id, b.trays, by, b.reason || null,
      ]);
      if (b.order_line_id) await logChange(db, by, "order_line", b.order_line_id, "lot added", null, `${lot.lot_code} (${b.trays} trays)`, b.reason);
      await logChange(db, by, "lot", b.lot_id, "allocation", null, `${b.trays} trays moved`, b.reason);
      await syncPlugs(db, b.lot_id);
      // Choosing where the lot goes settles any order-matching question on it;
      // only the "no trays left" check (if any) stays.
      await db.query(
        `UPDATE lots SET check_reason = CASE WHEN check_reason LIKE 'Ready to sell%' THEN check_reason END,
                         needs_check = (check_reason LIKE 'Ready to sell%') IS TRUE
          WHERE id = $1`, [b.lot_id]);
      return { ok: true };
    });
  },
);

/** Tray-based links to an order line also carry the plug count (trays x tray size). */
async function syncPlugs(db: Client, lotId: number) {
  await db.query(
    `UPDATE allocations a SET plugs = a.trays * l.size::int FROM order_lines l
      WHERE a.lot_id = $1 AND l.id = a.order_line_id AND l.size ~ '^[0-9]+$' AND a.trays IS NOT NULL`, [lotId]);
}

// Set exactly how much of a lot goes to one order line (in that order's plugs) or is
// set aside for a customer / Stock / Orders (in plants). 0 removes the link.
// Used by the Allocate screen and the "seeded" step of the to-do lists.
async function setAllocation(db: Client, by: string, lotId: number, lineId: number | null, custId: number | null, amount: number, reason?: string | null, perUnit = 1) {
  const [lot] = (await db.query("SELECT lot_code FROM lots WHERE id = $1 FOR UPDATE", [lotId])).rows;
  if (!lot) throw Object.assign(new Error("Lot not found"), { statusCode: 404 });
  const [line] = lineId ? (await db.query("SELECT size FROM order_lines WHERE id = $1", [lineId])).rows : [null];
  const existing = (await db.query(
    lineId ? "SELECT * FROM allocations WHERE lot_id = $1 AND order_line_id = $2" : "SELECT * FROM allocations WHERE lot_id = $1 AND customer_id = $2 AND order_line_id IS NULL",
    [lotId, lineId ?? custId],
  )).rows;
  const unit = lineId ? "plugs" : "plants";
  const before = existing.some((x) => x[unit] === null) ? "all" : existing.reduce((sum, x) => sum + Number(x[unit]), 0);
  if (existing.length) await db.query("DELETE FROM allocations WHERE id = ANY($1)", [existing.map((x) => x.id)]);
  if (amount > 0) {
    const trays = line && /^\d+$/.test(line.size) ? Math.round((amount / Number(line.size)) * 100) / 100 : null;
    await db.query("INSERT INTO allocations (lot_id, order_line_id, customer_id, plugs, plants, trays, created_by, notes, per_unit) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)",
      [lotId, lineId, custId, lineId ? amount : null, lineId ? null : amount, trays, by, reason || null, lineId && perUnit > 0 ? perUnit : 1]);
  }
  const beforePer = existing.length ? Number(existing[0].per_unit) || 1 : 1;
  if (lineId && amount > 0 && beforePer !== perUnit)
    await logChange(db, by, "lot", lotId, "plugs per gallon", beforePer, perUnit, reason);
  if (String(before) === String(amount)) return;
  if (lineId) await logChange(db, by, "order_line", lineId, "plugs from " + lot.lot_code, before, amount, reason);
  const target = lineId
    ? (await db.query("SELECT c.name || ' ' || to_char(s.target_date, 'Mon FMDD') AS label FROM order_lines l JOIN shipments s ON s.id = l.shipment_id JOIN customers c ON c.id = s.customer_id WHERE l.id = $1", [lineId])).rows[0]?.label
    : (await db.query("SELECT name AS label FROM customers WHERE id = $1", [custId])).rows[0]?.label;
  await logChange(db, by, "lot", lotId, `${unit} for ${target}`, before, amount, reason);
  // Deciding where the lot goes settles any order-matching question on it.
  await db.query(
    `UPDATE lots SET check_reason = CASE WHEN check_reason LIKE 'Ready to sell%' THEN check_reason END,
                     needs_check = (check_reason LIKE 'Ready to sell%') IS TRUE
      WHERE id = $1`, [lotId]);
}

app.put<{ Body: { lot_id: number; order_line_id?: number | null; customer_id?: number | null; amount: number; per_unit?: number; reason?: string } }>(
  "/api/allocations/set",
  async (req) => {
    const by = who(req);
    const b = req.body;
    const lineId = b.order_line_id || null;
    const custId = lineId ? null : b.customer_id || null;
    if (!b.lot_id || !(lineId || custId)) throw Object.assign(new Error("Lot and order (or customer) are required."), { statusCode: 400 });
    const amount = Number(b.amount);
    if (!(amount >= 0)) throw Object.assign(new Error("Type 0 or more."), { statusCode: 400 });
    // Locks the lot, checks nobody changed it since the screen loaded it, then saves.
    return inTransaction(async (db) => {
      await db.query("SELECT id FROM lots WHERE id = $1 FOR UPDATE", [b.lot_id]);
      await checkVersion(db, "lots", "lot", b.lot_id, (b as { expected_version?: number }).expected_version);
      const perUnit = Number(b.per_unit) || 1;
      if (!(perUnit >= 1 && perUnit <= 4)) throw Object.assign(new Error("Plugs per gallon must be 1 to 4."), { statusCode: 400 });
      await setAllocation(db, by, b.lot_id, lineId, custId, amount, b.reason, perUnit);
      const [v] = (await db.query("SELECT row_version FROM lots WHERE id = $1", [b.lot_id])).rows;
      return { ok: true, row_version: v.row_version };
    });
  },
);

// ---------- germination / rooting and saved methods ----------

app.put<{ Body: Record<string, string> }>("/api/settings", async (req) => {
  const by = who(req);
  await inTransaction(async (db) => {
    for (const [k, v] of Object.entries(req.body)) {
      if (!["take_seed_pct", "take_cutting_pct"].includes(k)) continue;
      const [old] = (await db.query("SELECT value FROM app_settings WHERE key = $1", [k])).rows;
      await db.query("INSERT INTO app_settings (key, value) VALUES ($1,$2) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value", [k, String(v)]);
      await logChange(db, by, "setting", 0, k, old?.value, v, null);
    }
  });
  return { ok: true };
});

app.patch<{ Params: { id: string }; Body: { take_seed_pct?: number | null; take_cutting_pct?: number | null; name?: string; code?: string; needs_review?: boolean; is_native?: boolean } }>("/api/plants/:id", async (req) => {
  const by = who(req);
  const id = Number(req.params.id);
  await inTransaction(async (db) => {
    const [old] = (await db.query("SELECT * FROM plants WHERE id = $1 FOR UPDATE", [id])).rows;
    if (!old) throw Object.assign(new Error("Plant not found"), { statusCode: 404 });
    if (req.body.name !== undefined) {
      // Renamed: the old name is kept as an alias so imports and searches still find it.
      const name = String(req.body.name).trim().replace(/\s+/g, " ");
      if (name.length < 3) throw Object.assign(new Error("Type the new name."), { statusCode: 400 });
      if (name !== old.name) {
        const [dup] = (await db.query("SELECT name FROM plants WHERE lower(name) = lower($1) AND id <> $2", [name, id])).rows;
        if (dup) throw Object.assign(new Error(`${dup.name} is already a separate plant. Pick a different name, or ask Claude to merge the two.`), { statusCode: 409 });
        await db.query("UPDATE plants SET name = $2, genus = $3 WHERE id = $1", [id, name, name.split(/[\s-]/)[0]]);
        // The new name stops being an "other name"; the old one becomes a former name.
        await db.query("DELETE FROM plant_aliases WHERE lower(alias) = lower($1) AND plant_id = $2", [name, id]);
        const [taken] = (await db.query("SELECT p.name FROM plant_aliases a JOIN plants p ON p.id = a.plant_id WHERE lower(a.alias) = lower($1) AND a.active", [name])).rows;
        if (taken) throw Object.assign(new Error(`"${name}" is an old name of ${taken.name}. If they're the same plant, merge them instead.`), { statusCode: 409 });
        await keepOldName(db, id, old.name, "former name", "Renamed in the app", by);
        await logChange(db, by, "plant", id, "name", old.name, name, "Name fixed");
        // A code no lot carries yet follows the new name (e.g. a misspelt plant added on the spot).
        if (old.code && !(await db.query("SELECT 1 FROM lots WHERE starts_with(lot_code, $1) LIMIT 1", [`${old.code}-`])).rowCount) {
          await db.query("UPDATE plants SET code = NULL WHERE id = $1", [id]);
          await fillPlantCodes(db, id);
          const [{ code }] = (await db.query("SELECT code FROM plants WHERE id = $1", [id])).rows;
          if (code !== old.code) await logChange(db, by, "plant", id, "code", old.code, code, "Follows the new name (no lots had the old code yet)");
        }
      }
    }
    if (req.body.code !== undefined) {
      // Plant code (used in new lot codes). The old code is kept, so no other plant can take it.
      const code = await checkNewCode(db, id, String(req.body.code));
      if (code !== old.code) {
        await db.query("DELETE FROM plant_former_codes WHERE code = $1 AND plant_id = $2", [code, id]);
        if (old.code) await db.query("INSERT INTO plant_former_codes (code, plant_id, retired_by) VALUES ($1, $2, $3) ON CONFLICT (code) DO NOTHING", [old.code, id, by]);
        await db.query("UPDATE plants SET code = $2 WHERE id = $1", [id, code]);
        await logChange(db, by, "plant", id, "code", old.code, code, "Plant code changed; lots already made keep their codes");
      }
    }
    // Native is shown as information next to the name, never part of it (Leah: fix it when reviewing names).
    if (req.body.is_native !== undefined && !!req.body.is_native !== old.is_native) {
      await db.query("UPDATE plants SET is_native = $2 WHERE id = $1", [id, !!req.body.is_native]);
      await logChange(db, by, "plant", id, "is_native", old.is_native ? "native" : "not native", req.body.is_native ? "native" : "not native", null);
    }
    if (req.body.needs_review !== undefined && !!req.body.needs_review !== old.needs_review) {
      await db.query("UPDATE plants SET needs_review = $2 WHERE id = $1", [id, !!req.body.needs_review]);
      await logChange(db, by, "plant", id, "needs_review", old.needs_review, !!req.body.needs_review, null);
    }
    for (const f of ["take_seed_pct", "take_cutting_pct"] as const) {
      if (!(f in req.body)) continue;
      const v = req.body[f] === null || (req.body[f] as unknown) === "" ? null : Number(req.body[f]);
      await logChange(db, by, "plant", id, f, old[f], v, null);
      await db.query(`UPDATE plants SET ${f} = $2 WHERE id = $1`, [id, v]);
    }
  });
  return { ok: true };
});

app.patch<{ Params: { id: string }; Body: { name?: string; needs_review?: boolean } }>("/api/customers/:id", async (req) => {
  const by = who(req);
  const id = Number(req.params.id);
  await inTransaction(async (db) => {
    const [old] = (await db.query("SELECT * FROM customers WHERE id = $1 FOR UPDATE", [id])).rows;
    if (!old) throw Object.assign(new Error("Customer not found"), { statusCode: 404 });
    if (req.body.name !== undefined) {
      const name = String(req.body.name).trim().replace(/\s+/g, " ");
      if (name.length < 2) throw Object.assign(new Error("Type the new name."), { statusCode: 400 });
      const [dup] = (await db.query("SELECT name FROM customers WHERE lower(name) = lower($1) AND id <> $2", [name, id])).rows;
      if (dup) throw Object.assign(new Error(`${dup.name} is already a separate customer.`), { statusCode: 409 });
      if (name !== old.name) { await db.query("UPDATE customers SET name = $2 WHERE id = $1", [id, name]); await logChange(db, by, "customer", id, "name", old.name, name, "Name fixed"); }
    }
    if (req.body.needs_review !== undefined && !!req.body.needs_review !== old.needs_review) {
      await db.query("UPDATE customers SET needs_review = $2 WHERE id = $1", [id, !!req.body.needs_review]);
      await logChange(db, by, "customer", id, "needs_review", old.needs_review, !!req.body.needs_review, null);
    }
  });
  return { ok: true };
});

app.post<{ Body: { plant_id: number; kind?: string; tray_size: string; seeds_per_cell: number } }>("/api/plant-methods", async (req) => {
  const by = who(req);
  const b = req.body;
  await query(
    `INSERT INTO plant_methods (plant_id, kind, tray_size, seeds_per_cell, created_by) VALUES ($1,$2,$3,$4,$5)
     ON CONFLICT (plant_id, kind, tray_size, seeds_per_cell) DO NOTHING`,
    [b.plant_id, b.kind ?? "seeding", b.tray_size, b.seeds_per_cell, by],
  );
  return { ok: true };
});

// Final plants per plug (#/) for a plant and size, from seed or from cuttings (Plant List Reference).
// Saved from the to-do window when the person ticks "Remember for this plant and size".
app.put<{ Body: { plant_id: number; size: string; method: string; per: number } }>("/api/plant-sizes", async (req) => {
  const by = who(req);
  const b = req.body;
  const per = Number(b.per);
  if (!b.plant_id || !b.size || !(per > 0 && per <= 20)) throw Object.assign(new Error("Pick a plant and size, and type a number of plants per plug (like 1, 2 or 3)."), { statusCode: 400 });
  const col = b.method === "seed" ? "per_seed" : "per_cutting";
  return inTransaction(async (db) => {
    const [old] = (await db.query(`SELECT ${col} AS v FROM plant_sizes WHERE plant_id = $1 AND size = $2`, [b.plant_id, b.size])).rows;
    await db.query(`INSERT INTO plant_sizes (plant_id, size, ${col}) VALUES ($1,$2,$3) ON CONFLICT (plant_id, size) DO UPDATE SET ${col} = EXCLUDED.${col}`, [b.plant_id, b.size, per]);
    await logChange(db, by, "plant", b.plant_id, `#/ per plug, ${b.size} ${b.method === "seed" ? "from seed" : "from cuttings"}`, old?.v ?? null, per, null);
    return { ok: true };
  });
});

// ---------- each person's saved settings ----------

app.get("/api/prefs", async (req) => {
  const rows = await query("SELECT screen, prefs FROM user_prefs WHERE user_name = $1", [who(req)]);
  return Object.fromEntries(rows.map((r) => [r.screen, r.prefs]));
});

app.put<{ Params: { screen: string }; Body: Record<string, unknown> }>("/api/prefs/:screen", async (req) => {
  await query(
    `INSERT INTO user_prefs (user_name, screen, prefs) VALUES ($1, $2, $3)
     ON CONFLICT (user_name, screen) DO UPDATE SET prefs = EXCLUDED.prefs, updated_at = now()`,
    [who(req), req.params.screen, JSON.stringify(req.body ?? {})],
  );
  return { ok: true };
});

// ---------- history ----------

app.get<{ Querystring: { entity: string; id: string } }>("/api/history", async (req) =>
  query(
    `SELECT h.changed_at, h.changed_by, h.field, h.old_value, h.new_value, h.reason
     FROM change_log h WHERE h.entity = $1 AND h.entity_id = $2 ORDER BY h.changed_at DESC, h.id DESC`,
    [req.query.entity, Number(req.query.id)],
  ),
);

// ---------- screens ----------

// ---------- Excel export ----------

app.get<{ Querystring: { millgrove?: string } }>("/api/export.xlsx", async (req, reply) => {
  const lines = await query(`${ORDER_LINES_SQL} ${linesFor(req)} ORDER BY s.target_date, c.name, p.name`);
  const lots = await query(`${LOTS_SQL} ORDER BY lot.lot_code`);
  const internal = new Set((await query("SELECT name FROM customers WHERE kind = 'internal'")).map((c) => c.name as string));
  const file = await buildWorkbook(lines, lots, internal, req.query.millgrove !== "0");
  const stamp = new Date().toLocaleDateString("en-CA", { timeZone: "America/Toronto" });
  return reply
    .header("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")
    .header("Content-Disposition", `attachment; filename="Plugs ${stamp}.xlsx"`)
    .send(file);
});

const dist = join(import.meta.dirname, "..", "..", "dist");
if (existsSync(dist)) {
  await app.register(fastifyStatic, { root: dist });
  app.setNotFoundHandler((req, reply) =>
    req.url.startsWith("/api/") ? reply.code(404).send({ error: "Not found" }) : reply.sendFile("index.html"),
  );
}

const port = Number(process.env.PORT ?? 3000);
await app.listen({ port, host: "0.0.0.0" });
