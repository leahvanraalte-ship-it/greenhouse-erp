// Inventories (Leah, Dec 15 2026): counts of the plugs on the floor, taken whenever needed.
// Usually twice a year: mid-September "end of season" (fewest plugs and orders; then each leftover
// gets a home) and November/December "winter" (older plugs move outside, become stock plants or are
// dumped; the season is closed after it). Each count is a "counted" line in the lot's tray log.
import type { FastifyInstance, FastifyRequest } from "fastify";
import { pool, query } from "./db.ts";
import { addEvent } from "./lots.ts";
import { FINISHED_LOT, seasonLabel } from "./seasons.ts";

type Client = { query: typeof pool.query };
type Deps = {
  who: (req: FastifyRequest) => string;
  logChange: (db: Client, by: string, entity: string, id: number, field: string | null, oldV: unknown, newV: unknown, reason?: string | null) => Promise<void>;
  inTransaction: <T>(fn: (db: Client) => Promise<T>) => Promise<T>;
  lotsSql: string;
};
const bad = (msg: string, statusCode = 400) => Object.assign(new Error(msg), { statusCode });
const torontoToday = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/Toronto" });
const KINDS = ["end of season", "winter", "other"];

export function registerInventoryRoutes(app: FastifyInstance, { who, logChange, inTransaction, lotsSql }: Deps) {
  async function inventory(id: number) {
    const [inv] = await query("SELECT * FROM inventories WHERE id = $1", [id]);
    if (!inv) throw bad("Inventory not found", 404);
    return inv;
  }

  // Each inventory with how far along the count is.
  app.get("/api/inventories", async () => query(`
    SELECT i.*, season_label(i.start_year) AS season,
      (SELECT COUNT(*) FROM inventory_counts c WHERE c.inventory_id = i.id)::int AS counted,
      (SELECT COUNT(*) FROM inventory_counts c WHERE c.inventory_id = i.id AND c.trays_counted <> c.trays_before)::int AS differences,
      (SELECT COALESCE(SUM(c.trays_counted - c.trays_before), 0) FROM inventory_counts c WHERE c.inventory_id = i.id)::float AS difference_trays,
      (SELECT COUNT(*) FROM lots l WHERE l.status IN ('growing', 'saleable') AND season_start_year(lot_season_date(l.id)) <= i.start_year
          AND NOT EXISTS (SELECT 1 FROM inventory_counts c WHERE c.inventory_id = i.id AND c.lot_id = l.id))::int AS not_counted
    FROM inventories i ORDER BY i.started_on DESC, i.id DESC`));

  app.post<{ Body: { kind: string; start_year: number; notes?: string } }>("/api/inventories", async (req) => {
    const by = who(req);
    const kind = req.body?.kind;
    const y = Number(req.body?.start_year);
    if (!KINDS.includes(kind)) throw bad("Pick which inventory this is.");
    if (!Number.isInteger(y)) throw bad("Pick the season.");
    const [closed] = await query("SELECT 1 FROM plug_seasons WHERE start_year = $1 AND closed_at IS NOT NULL", [y]);
    if (closed) throw bad(`${seasonLabel(y)} is closed.`, 409);
    const name = `${seasonLabel(y)} ${kind === "other" ? "count" : kind}`;
    return inTransaction(async (db) => {
      const { rows: [inv] } = await db.query(
        "INSERT INTO inventories (kind, start_year, name, started_on, started_by, notes) VALUES ($1,$2,$3,$4,$5,$6) RETURNING *",
        [kind, y, name, torontoToday(), by, req.body?.notes?.trim() || null]);
      await logChange(db, by, "inventory", inv.id, null, null, null, `Started ${name}`);
      return inv;
    });
  });

  // The count list: every lot on the floor from this season or older, plus lots already counted in it.
  // "allotted" = trays promised to an order line not yet fully shipped, or set aside for a customer.
  app.get<{ Params: { id: string } }>("/api/inventories/:id", async (req) => {
    const inv = await inventory(Number(req.params.id));
    const lots = await query(`
      SELECT x.id, x.row_version, x.lot_code, x.plant, x.plant_id, x.status, x.current_size AS size, x.current_trays::float AS trays,
             x.location, x.location_id, x.started_on, season_label(season_start_year(lot_season_date(x.id))) AS season,
             c.trays_before::float, c.trays_counted::float, c.counted_by, c.counted_on,
             COALESCE((SELECT json_agg(json_build_object('label', COALESCE(cu2.name || ' ' || to_char(s2.target_date, 'Mon FMDD, YYYY'), cu.name), 'open',
                         a.order_line_id IS NULL OR (NOT l2.cancelled AND line_shipped(l2.id) < l2.qty_plugs)) ORDER BY s2.target_date)
                       FROM allocations a
                       LEFT JOIN customers cu ON cu.id = a.customer_id
                       LEFT JOIN order_lines l2 ON l2.id = a.order_line_id
                       LEFT JOIN shipments s2 ON s2.id = l2.shipment_id
                       LEFT JOIN customers cu2 ON cu2.id = s2.customer_id
                       WHERE a.lot_id = x.id), '[]') AS allotted
      FROM (${lotsSql}) x
      LEFT JOIN inventory_counts c ON c.lot_id = x.id AND c.inventory_id = $1
      WHERE (x.status IN ('growing', 'saleable') AND season_start_year(lot_season_date(x.id)) <= $2) OR c.id IS NOT NULL
      ORDER BY x.location NULLS LAST, x.plant, x.lot_code`, [inv.id, inv.start_year]);
    return {
      inventory: { ...inv, season: seasonLabel(inv.start_year) },
      lots: lots.map((l: any) => ({
        ...l,
        count: l.trays_counted === null ? null : { before: l.trays_before, counted: l.trays_counted, by: l.counted_by, on: l.counted_on },
        allotted: (l.allotted as { label: string; open: boolean }[]).filter((a) => a.open).map((a) => a.label),
      })),
    };
  });

  app.post<{ Params: { id: string }; Body: { lot_id: number; trays: number | string; counted_on?: string } }>("/api/inventories/:id/count", async (req) => {
    const by = who(req);
    const inv = await inventory(Number(req.params.id));
    if (inv.finished_at) throw bad(`${inv.name} is marked finished. Reopen it to change counts.`, 409);
    const trays = Number(req.body?.trays);
    if (req.body?.trays === "" || req.body?.trays === null || !(trays >= 0)) throw bad("Enter the trays counted (0 if none are left).");
    const lotId = Number(req.body?.lot_id);
    const on = /^\d{4}-\d{2}-\d{2}$/.test(req.body?.counted_on ?? "") ? req.body.counted_on! : torontoToday();
    return inTransaction(async (db) => {
      await db.query("SELECT id FROM lots WHERE id = $1 FOR UPDATE", [lotId]);
      const { rows: [lot] } = await db.query(`SELECT x.current_trays::float AS trays, x.status, x.lot_code FROM (${lotsSql}) x WHERE x.id = $1`, [lotId]);
      if (!lot) throw bad("Lot not found", 404);
      const { rows: [prev] } = await db.query("SELECT trays_before, trays_counted FROM inventory_counts WHERE inventory_id = $1 AND lot_id = $2", [inv.id, lotId]);
      if (prev && Number(prev.trays_counted) === trays) return { ok: true, unchanged: true };
      const before = prev ? Number(prev.trays_before) : Number(lot.trays ?? 0);
      await addEvent(db, { logChange }, by, lotId, { kind: "counted", happened_on: on, trays, notes: inv.name } as any);
      const { rows: [ev] } = await db.query("SELECT id FROM lot_events WHERE lot_id = $1 ORDER BY id DESC LIMIT 1", [lotId]);
      // Nothing left on the floor: the lot is finished.
      if (trays === 0 && !FINISHED_LOT.includes(lot.status)) {
        await db.query("UPDATE lots SET status = 'closed' WHERE id = $1", [lotId]);
        await logChange(db, by, "lot", lotId, "status", lot.status, "closed", `Counted 0 trays (${inv.name})`);
      }
      await db.query(`INSERT INTO inventory_counts (inventory_id, lot_id, counted_on, trays_before, trays_counted, lot_event_id, counted_by)
                      VALUES ($1,$2,$3,$4,$5,$6,$7)
                      ON CONFLICT (inventory_id, lot_id) DO UPDATE SET counted_on = $3, trays_counted = $5, lot_event_id = $6, counted_by = $7, counted_at = now()`,
        [inv.id, lotId, on, before, trays, ev?.id ?? null, by]);
      return { ok: true, before, counted: trays };
    });
  });

  app.post<{ Params: { id: string }; Body: { finished: boolean } }>("/api/inventories/:id/finish", async (req) => {
    const by = who(req);
    const inv = await inventory(Number(req.params.id));
    const done = req.body?.finished !== false;
    await inTransaction(async (db) => {
      await db.query("UPDATE inventories SET finished_at = $2, finished_by = $3 WHERE id = $1", [inv.id, done ? new Date() : null, done ? by : null]);
      await logChange(db, by, "inventory", inv.id, "finished", inv.finished_at ? "yes" : "no", done ? "yes" : "no", null);
    });
    return { ok: true };
  });
}
