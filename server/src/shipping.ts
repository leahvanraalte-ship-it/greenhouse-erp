// Ship an order: say how many plugs of each line went out today (all, some or none).
// The plugs come off the lots allotted to each line, oldest lot first, as "shipped"
// tray log lines, and the allotments shrink by the same amount, so nobody has to
// find the lots and mark them one by one.
import type { FastifyInstance, FastifyRequest } from "fastify";
import type { pool } from "./db.ts";
import { addEvent } from "./lots.ts";
import { checkVersion } from "./versions.ts";

type Client = { query: typeof pool.query };
type Helpers = {
  who: (req: FastifyRequest) => string;
  logChange: (db: Client, by: string, entity: string, id: number, field: string | null, oldV: unknown, newV: unknown, reason?: string | null) => Promise<void>;
  inTransaction: <T>(fn: (db: Client) => Promise<T>) => Promise<T>;
};
const bad = (msg: string) => Object.assign(new Error(msg), { statusCode: 400 });
const cells = (size: string | null) => (size && /^\d+$/.test(size) ? Number(size) : null);
const fmt = (n: unknown) => Number(n).toLocaleString("en-US", { maximumFractionDigits: 2 });

type ShipBody = {
  shipped_on: string;
  notes?: string | null;
  lines: { order_line_id: number; plugs: number; expected_version?: number }[];
};

export function registerShippingRoutes(app: FastifyInstance, h: Helpers) {
  app.post<{ Params: { id: string }; Body: ShipBody }>("/api/shipments/:id/ship", async (req) => {
    const by = h.who(req);
    const shipmentId = Number(req.params.id);
    const b = req.body;
    if (!b.shipped_on) throw bad("Pick the ship date.");
    const todo = (b.lines ?? []).filter((x) => Number(x.plugs) > 0);
    if (!todo.length) throw bad("Nothing to ship: enter the plugs going out, or tick the lines.");
    return h.inTransaction(async (db) => {
      const report: { line: string; plugs: number; lots: string[]; notFromLots: number }[] = [];
      for (const x of todo) {
        const [line] = (await db.query(
          `SELECT l.*, p.name AS plant, COALESCE((SELECT SUM(plugs) FROM line_shipments WHERE order_line_id = l.id), 0) AS shipped
           FROM order_lines l LEFT JOIN plants p ON p.id = l.plant_id WHERE l.id = $1 AND l.shipment_id = $2 FOR UPDATE OF l`,
          [x.order_line_id, shipmentId])).rows;
        if (!line) throw bad("A line isn't part of this shipment.");
        if (line.cancelled) throw bad(`${line.plant} is cancelled.`);
        await checkVersion(db, "order_lines", "order_line", line.id, x.expected_version);
        let plugs = Number(x.plugs);
        const [ship] = (await db.query(
          "INSERT INTO line_shipments (order_line_id, shipped_on, plugs, notes, created_by) VALUES ($1,$2,$3,$4,$5) RETURNING id",
          [line.id, b.shipped_on, plugs, b.notes || null, by])).rows;
        await h.logChange(db, by, "order_line", line.id, "shipped", fmt(line.shipped), fmt(Number(line.shipped) + plugs), `Shipped ${fmt(plugs)} plugs on ${b.shipped_on}`);

        // Take the plugs off the lots allotted to this line, oldest lot first.
        const allocs = (await db.query(
          `SELECT a.id, a.lot_id, a.plugs, a.trays, lot.lot_code, lot.started_on
           FROM allocations a JOIN lots lot ON lot.id = a.lot_id
           WHERE a.order_line_id = $1 AND COALESCE(a.plugs, 0) > 0
           ORDER BY lot.started_on NULLS LAST, lot.id`, [line.id])).rows;
        const lotsUsed: string[] = [];
        for (const a of allocs) {
          if (plugs <= 0.001) break;
          const [now] = (await db.query(`SELECT COALESCE(st.to_size, lot.upsize_size, lot.initial_size) AS size FROM lots lot
             LEFT JOIN LATERAL (SELECT to_size FROM lot_steps s WHERE s.lot_id = lot.id ORDER BY step_no DESC LIMIT 1) st ON TRUE WHERE lot.id = $1`, [a.lot_id])).rows;
          const lotCells = cells(now.size) ?? cells(line.size);
          if (!lotCells) continue;
          const take = Math.min(plugs, Number(a.plugs));
          const trays = Math.round((take / lotCells) * 100) / 100;
          await addEvent(db, h, by, a.lot_id, {
            happened_on: b.shipped_on, kind: "shipped", trays, order_line_id: line.id, notes: `${fmt(take)} plugs`,
          }, ship.id);
          const left = Number(a.plugs) - take;
          await db.query("UPDATE allocations SET plugs = $2, trays = $3 WHERE id = $1",
            [a.id, left, cells(line.size) ? Math.round((left / cells(line.size)!) * 100) / 100 : a.trays]);
          plugs -= take;
          lotsUsed.push(`${a.lot_code} (${fmt(trays)} ${trays === 1 ? "tray" : "trays"})`);
        }
        // Plugs not allotted to a lot come off this variety's lots on the floor: their spare
        // plugs (not allotted to other orders), same size first, oldest first.
        if (plugs > 0.001) {
          const spareLots = (await db.query(
            `SELECT * FROM (
               SELECT lot.id, lot.lot_code, lot.started_on, COALESCE(st.to_size, lot.upsize_size, lot.initial_size) AS size,
                      COALESCE(st.trays, lot.flats, 0) + COALESCE((SELECT SUM(e.trays_change) FROM lot_events e WHERE e.lot_id = lot.id AND e.stage = COALESCE(st.step_no, 0)), 0) AS trays,
                      COALESCE((SELECT SUM(a.plugs) FROM allocations a WHERE a.lot_id = lot.id AND a.order_line_id IS NOT NULL), 0) AS allotted
               FROM lots lot LEFT JOIN LATERAL (SELECT * FROM lot_steps s WHERE s.lot_id = lot.id ORDER BY step_no DESC LIMIT 1) st ON TRUE
               WHERE lot.plant_id = $1 AND lot.status IN ('growing', 'saleable')) lot
             WHERE lot.trays > 0
             ORDER BY (lot.size = $2) DESC, lot.started_on NULLS LAST, lot.id`,
            [line.plant_id, line.size])).rows;
          for (const l of spareLots) {
            if (plugs <= 0.001) break;
            const c = cells(l.size);
            // A plug can fill an order of its own size or a smaller one (a 38 can go out as a 72),
            // never a bigger one (a 128 seed tray is not a 72).
            if (!c || (cells(line.size) && c > cells(line.size)!)) continue;
            // Whole plugs: trays are kept to 2 decimals, so 1.94 × 72 is really 140, not 139.68.
            const spare = Math.round(Number(l.trays) * c - Number(l.allotted));
            if (spare <= 0.001) continue;
            const take = Math.min(plugs, spare);
            const trays = Math.round((take / c) * 100) / 100;
            await addEvent(db, h, by, l.id, {
              happened_on: b.shipped_on, kind: "shipped", trays, order_line_id: line.id, notes: `${fmt(take)} plugs (not allotted beforehand)`,
            }, ship.id);
            plugs -= take;
            lotsUsed.push(`${l.lot_code} (${fmt(trays)} ${trays === 1 ? "tray" : "trays"}, spare)`);
          }
        }
        if (plugs > 0.001)
          throw bad(`Not enough ${line.plant} on the floor: ${fmt(Math.ceil(plugs))} plugs can't be found in any lot. Check the lots for it on the Lots screen first.`);
        report.push({ line: `${line.plant} ${line.size}`, plugs: Number(x.plugs), lots: lotsUsed, notFromLots: 0 });
      }

      // The shipment is shipped once every line is; partly shipped = in progress.
      const [st] = (await db.query(
        `SELECT COUNT(*) FILTER (WHERE NOT l.cancelled) AS lines,
                COUNT(*) FILTER (WHERE NOT l.cancelled AND COALESCE((SELECT SUM(plugs) FROM line_shipments x WHERE x.order_line_id = l.id), 0) >= l.qty_plugs) AS done,
                COUNT(*) FILTER (WHERE EXISTS (SELECT 1 FROM line_shipments x WHERE x.order_line_id = l.id)) AS started
         FROM order_lines l WHERE l.shipment_id = $1`, [shipmentId])).rows;
      const status = Number(st.done) >= Number(st.lines) ? "shipped" : Number(st.started) > 0 ? "in progress" : "open";
      const [old] = (await db.query("SELECT status FROM shipments WHERE id = $1", [shipmentId])).rows;
      if (old.status !== status && old.status !== "cancelled") {
        await db.query("UPDATE shipments SET status = $2 WHERE id = $1", [shipmentId, status]);
        await h.logChange(db, by, "shipment", shipmentId, "status", old.status, status, null);
      }
      return { status, report };
    });
  });
}
