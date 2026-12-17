// Order entry: a customer's order (one ship date) with any number of lines.
// Lines go onto the customer's existing shipment for that date when there is one,
// so an order typed in two sittings stays one order.
import type { FastifyInstance, FastifyRequest } from "fastify";
import { query, type pool } from "./db.ts";
import { fillPlantCodes } from "./plantCodes.ts";

type Client = { query: typeof pool.query };
type Helpers = {
  who: (req: FastifyRequest) => string;
  logChange: (db: Client, by: string, entity: string, id: number, field: string | null, oldV: unknown, newV: unknown, reason?: string | null) => Promise<void>;
  inTransaction: <T>(fn: (db: Client) => Promise<T>) => Promise<T>;
};
const bad = (msg: string) => Object.assign(new Error(msg), { statusCode: 400 });
const PROPS = ["s", "c", "b", "sp"];
const DATE_KINDS = ["fixed", "window", "after frost", "not set"];

export type OrderBody = {
  customer_id: number; target_date: string; date_kind?: string; date_note?: string | null; notes?: string | null;
  lines: { plant_id: number; size: string; qty_plugs: number; prop_method?: string | null; supplier_id?: number | null; supplier_month?: string | null; production_notes?: string | null }[];
};

export function registerOrderEntryRoutes(app: FastifyInstance, h: Helpers) {
  /** A plant added while entering an order; flagged so the spelling gets checked later. */
  app.post<{ Body: { name: string; is_native?: boolean } }>("/api/plants", async (req) => {
    const by = h.who(req);
    const name = (req.body.name ?? "").trim().replace(/\s+/g, " ").replace(/\s*-\s+/, "- ");
    if (name.length < 3) throw bad("Type the plant's name.");
    return h.inTransaction(async (db) => {
      const [dup] = (await db.query(
        "SELECT p.id, p.name FROM plants p WHERE lower(p.name) = lower($1) UNION SELECT a.plant_id, p.name FROM plant_aliases a JOIN plants p ON p.id = a.plant_id WHERE lower(a.alias) = lower($1) AND a.active", [name])).rows;
      if (dup) throw Object.assign(new Error(`${dup.name} is already in the plant list.`), { statusCode: 409, plant_id: dup.id });
      const [row] = (await db.query(
        "INSERT INTO plants (name, genus, is_native, needs_review, added_by) VALUES ($1, $2, $3, true, $4) RETURNING id, name",
        [name, name.split(/[\s-]/)[0], !!req.body.is_native, by])).rows;
      await fillPlantCodes(db, row.id);
      await h.logChange(db, by, "plant", row.id, null, null, null, "Added while entering an order");
      return row;
    });
  });

  /** A customer added while entering an order; flagged for a check like plants. */
  app.post<{ Body: { name: string } }>("/api/customers", async (req) => {
    const by = h.who(req);
    const name = (req.body.name ?? "").trim().replace(/\s+/g, " ");
    if (name.length < 2) throw bad("Type the customer's name.");
    return h.inTransaction(async (db) => {
      const [dup] = (await db.query("SELECT id, name FROM customers WHERE lower(name) = lower($1)", [name])).rows;
      if (dup) throw Object.assign(new Error(`${dup.name} is already a customer.`), { statusCode: 409 });
      const [row] = (await db.query("INSERT INTO customers (name, needs_review, added_by) VALUES ($1, true, $2) RETURNING id, name", [name, by])).rows;
      await h.logChange(db, by, "customer", row.id, null, null, null, "Added while entering an order");
      return row;
    });
  });

  /** Lines already on this customer's orders for these plants, to warn about duplicates. */
  app.get<{ Querystring: { customer_id: string } }>("/api/orders/existing", async (req) => {
    return query(
      `SELECT s.id AS shipment_id, to_char(s.target_date, 'YYYY-MM-DD') AS target_date, s.status, l.id, l.plant_id, l.size, l.qty_plugs, l.cancelled
       FROM shipments s JOIN order_lines l ON l.shipment_id = s.id
       WHERE s.customer_id = $1 AND s.status <> 'cancelled' ORDER BY s.target_date`, [Number(req.query.customer_id)]);
  });

  app.post<{ Body: OrderBody }>("/api/orders", async (req) => {
    const by = h.who(req);
    const b = req.body;
    if (!b.customer_id) throw bad("Pick the customer.");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(b.target_date ?? "")) throw bad("Type the ship date.");
    const kind = b.date_kind && DATE_KINDS.includes(b.date_kind) ? b.date_kind : "not set";
    const lines = (b.lines ?? []).filter((l) => l.plant_id || l.qty_plugs);
    if (!lines.length) throw bad("Add at least one line.");
    lines.forEach((l, i) => {
      const n = `Line ${i + 1}`;
      if (!l.plant_id) throw bad(`${n}: pick the plant.`);
      if (!l.size) throw bad(`${n}: pick the size.`);
      if (!(Number.isInteger(Number(l.qty_plugs)) && Number(l.qty_plugs) > 0)) throw bad(`${n}: type the plugs (a whole number).`);
      if (l.prop_method && !PROPS.includes(l.prop_method)) throw bad(`${n}: prop must be s, c, b or sp.`);
    });
    return h.inTransaction(async (db) => {
      let [ship] = (await db.query(
        "SELECT id FROM shipments WHERE customer_id = $1 AND target_date = $2 AND status <> 'cancelled' ORDER BY id LIMIT 1 FOR UPDATE",
        [b.customer_id, b.target_date])).rows;
      const added = !ship;
      if (!ship) {
        [ship] = (await db.query(
          "INSERT INTO shipments (customer_id, target_date, date_kind, date_note, notes) VALUES ($1,$2,$3,$4,$5) RETURNING id",
          [b.customer_id, b.target_date, kind, b.date_note || null, b.notes || null])).rows;
        await h.logChange(db, by, "shipment", ship.id, null, null, null, "Order entered");
      } else if (b.date_kind && kind !== "not set") {
        await db.query("UPDATE shipments SET date_kind = $2, date_note = COALESCE($3, date_note) WHERE id = $1", [ship.id, kind, b.date_note || null]);
      }
      // A shipment that was already shipped gets more to ship.
      await db.query("UPDATE shipments SET status = 'in progress' WHERE id = $1 AND status = 'shipped'", [ship.id]);
      const ids: number[] = [];
      for (const l of lines) {
        const [row] = (await db.query(
          `INSERT INTO order_lines (shipment_id, plant_id, size, prop_method, qty_plugs, production_notes, supplier_id, supplier_month)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`,
          [ship.id, l.plant_id, l.size, l.prop_method || null, Number(l.qty_plugs), l.production_notes || null, l.supplier_id || null, l.supplier_month || null])).rows;
        await h.logChange(db, by, "order_line", row.id, null, null, null, added ? "Order entered" : "Line added to the order");
        ids.push(row.id);
      }
      return { shipment_id: ship.id, new_shipment: added, line_ids: ids };
    });
  });
}
