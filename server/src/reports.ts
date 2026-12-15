// Data for the Reports tab. The screens add things up themselves, so new charts
// don't need new server code; only the inventory-on-a-date sum is done here.
import type { FastifyInstance } from "fastify";
import { query } from "./db.ts";

export function registerReportRoutes(app: FastifyInstance) {
  // Every order line with its customer, ship target and what has shipped so far.
  app.get("/api/reports/plug-sales", async () => query(`
    SELECT l.id, c.name AS customer, c.kind AS customer_kind, s.target_date, s.id AS shipment_id,
           COALESCE(p.name, l.plant_name_raw) AS plant, p.genus, p.category, l.size, l.prop_method, l.qty_plugs, l.cancelled,
           COALESCE((SELECT json_agg(json_build_object('on', x.shipped_on, 'plugs', x.plugs) ORDER BY x.shipped_on)
                     FROM line_shipments x WHERE x.order_line_id = l.id), '[]') AS shipped
    FROM order_lines l
    JOIN shipments s ON s.id = l.shipment_id
    JOIN customers c ON c.id = s.customer_id
    LEFT JOIN plants p ON p.id = l.plant_id
    WHERE c.kind <> 'marker'`));

  // Trays and plugs on the floor at the end of a given day, by size.
  // A lot counts from its start date; its size is the one from its latest transplant on or before
  // that day, and trays are that step's trays plus the tray log (shipped, dumped, counted …) up to that day.
  app.get<{ Querystring: { date?: string } }>("/api/reports/inventory", async (req) => {
    const date = /^\d{4}-\d{2}-\d{2}$/.test(req.query.date ?? "") ? req.query.date! : new Date().toLocaleDateString("en-CA");
    const rows = await query(`
      WITH at AS (
        SELECT lot.id, lot.status, lot.location_id, p.genus,
               COALESCE(st.to_size, lot.initial_size) AS size,
               COALESCE(st.trays, lot.flats, 0)
                 + COALESCE((SELECT SUM(e.trays_change) FROM lot_events e
                             WHERE e.lot_id = lot.id AND e.stage = COALESCE(st.step_no, 0) AND e.happened_on <= $1), 0) AS trays,
               EXISTS (SELECT 1 FROM allocations a WHERE a.lot_id = lot.id) AS allotted
        FROM lots lot
        LEFT JOIN plants p ON p.id = lot.plant_id
        LEFT JOIN LATERAL (SELECT * FROM lot_steps s WHERE s.lot_id = lot.id AND s.done_on <= $1 ORDER BY s.step_no DESC LIMIT 1) st ON TRUE
        WHERE lot.started_on <= $1
      )
      SELECT size, COUNT(*)::int AS lots, SUM(trays)::float AS trays,
             CASE WHEN size ~ '^[0-9]+$' THEN SUM(trays * size::int)::float END AS plugs,
             COUNT(DISTINCT genus)::int AS genera
      FROM at WHERE trays > 0.001
      GROUP BY size
      ORDER BY CASE WHEN size ~ '^[0-9]+$' THEN size::int END NULLS LAST, size`, [date]);
    return { date, rows };
  });
}
