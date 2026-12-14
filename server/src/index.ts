// The app server: serves the screens and the data they need.
import Fastify from "fastify";
import { query } from "./db.ts";

const app = Fastify({ logger: true });

app.get("/api/health", async () => ({ ok: true }));

// Orders: one row per order line.
app.get("/api/order-lines", async () =>
  query(`
    SELECT l.id, c.name AS customer, c.kind AS customer_kind, s.target_date, s.date_kind,
           p.name AS plant, l.size, l.prop_method, l.qty_plugs, l.status, l.production_notes,
           sup.code AS supplier, l.supplier_month, l.cancelled
    FROM order_lines l
    JOIN shipments s ON s.id = l.shipment_id
    JOIN customers c ON c.id = s.customer_id
    LEFT JOIN plants p ON p.id = l.plant_id
    LEFT JOIN suppliers sup ON sup.id = l.supplier_id
    ORDER BY s.target_date, c.name, p.name`),
);

// Lots: one row per lot, with who it's grown for.
app.get("/api/lots", async () =>
  query(`
    SELECT lot.id, lot.lot_code, p.name AS plant, lot.started_on, lot.method, sup.code AS supplier, lot.supplier_month,
           lot.initial_size, lot.upsize_size, lot.flats, lot.trays_remaining, lot.saleable_on, loc.code AS location,
           lot.status, lot.needs_check,
           (SELECT string_agg(c.name, ', ') FROM allocations a JOIN customers c ON c.id = a.customer_id WHERE a.lot_id = lot.id) AS grown_for
    FROM lots lot
    LEFT JOIN plants p ON p.id = lot.plant_id
    LEFT JOIN suppliers sup ON sup.id = lot.supplier_id
    LEFT JOIN locations loc ON loc.id = lot.location_id
    ORDER BY lot.started_on DESC, lot.lot_code`),
);

const port = Number(process.env.PORT ?? 3000);
await app.listen({ port, host: "0.0.0.0" });
