// Plug seasons (Dec 1 to Nov 30, same rule as web/src/season.ts and season_start_year()): the season list, loose ends, closing and reopening a season,
// and an Excel archive of one season. All seasons live in this one database (Leah, Dec 15 2026);
// closing locks a season's finished records (database triggers, migration 017).
import type { FastifyInstance, FastifyRequest } from "fastify";
import ExcelJS from "exceljs";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { pool, query } from "./db.ts";
import { addEvent } from "./lots.ts";

type Client = { query: typeof pool.query };
type Deps = {
  who: (req: FastifyRequest) => string;
  logChange: (db: Client, by: string, entity: string, id: number, field: string | null, oldV: unknown, newV: unknown, reason?: string | null) => Promise<void>;
  inTransaction: <T>(fn: (db: Client) => Promise<T>) => Promise<T>;
  lotsSql: string;
};

const bad = (msg: string, statusCode = 400) => Object.assign(new Error(msg), { statusCode });
export const seasonLabel = (y: number) => `${y}-${String((y + 1) % 100).padStart(2, "0")}`;
const torontoToday = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/Toronto" });
const seasonOf = (d: string) => (Number(d.slice(5, 7)) >= 12 ? Number(d.slice(0, 4)) : Number(d.slice(0, 4)) - 1);
const range = (y: number) => [`${y}-12-01`, `${y + 1}-11-30`];

function yearParam(raw: string): number {
  const y = Number(raw);
  if (!Number.isInteger(y) || y < 1990 || y > 2100) throw bad("Unknown season");
  return y;
}

/** Order lines with what has shipped, for one season or all. */
const LINES_SQL = `
  SELECT l.id, s.id AS shipment_id, c.name AS customer, c.kind AS customer_kind, s.target_date, s.date_kind,
         COALESCE(p.name, l.plant_name_raw) AS plant, p.genus, l.size, l.prop_method, l.qty_plugs, l.cancelled,
         line_shipped(l.id)::float AS shipped, l.production_notes, season_start_year(s.target_date) AS season
  FROM order_lines l JOIN shipments s ON s.id = l.shipment_id JOIN customers c ON c.id = s.customer_id
  LEFT JOIN plants p ON p.id = l.plant_id
  WHERE c.kind <> 'marker'`;

const FINISHED_LOT = ["shipped", "dumped", "potted up", "closed"];

export function registerSeasonRoutes(app: FastifyInstance, { who, logChange, inTransaction, lotsSql }: Deps) {
  async function looseEnds(y: number) {
    const [from, to] = range(y);
    const lines = (await query(`${LINES_SQL} AND s.target_date BETWEEN $1 AND $2 AND NOT l.cancelled
                                 AND line_shipped(l.id) < l.qty_plugs ORDER BY s.target_date, c.name, plant`, [from, to]));
    // Lots of this season still on the floor, plus any counted for this season's inventory (even if now at 0).
    const lots = (await query(`SELECT x.*, sc.trays_before, sc.trays_counted, sc.counted_by, sc.counted_on
                               FROM (${lotsSql}) x LEFT JOIN season_counts sc ON sc.lot_id = x.id AND sc.start_year = $1
                               WHERE x.id IN (SELECT id FROM lots WHERE season_start_year(lot_season_date(id)) = $1
                                                AND status NOT IN ('shipped', 'dumped', 'potted up', 'closed'))
                                  OR sc.id IS NOT NULL
                               ORDER BY x.plant, x.lot_code`, [y]))
      .map((l: any) => ({ id: l.id, lot_code: l.lot_code, plant: l.plant, status: l.status, size: l.current_size, trays: Number(l.current_trays ?? 0),
        location: l.location ?? null, started_on: l.started_on,
        count: l.trays_counted === null || l.trays_counted === undefined ? null
          : { before: Number(l.trays_before), counted: Number(l.trays_counted), by: l.counted_by, on: l.counted_on } }));
    const tasks = await query(`SELECT t.id, t.kind, t.planned_for, p.name AS plant, t.size, t.trays::float FROM tasks t JOIN plants p ON p.id = t.plant_id
                               WHERE t.status = 'planned' AND t.planned_for BETWEEN $1 AND $2 ORDER BY t.planned_for`, [from, to]);
    return { lines, lots, tasks };
  }

  // Every season that has records, newest first, with a few counts and whether it's closed.
  app.get("/api/seasons", async () => {
    const rows = await query(`
      WITH d AS (
        SELECT season_start_year(target_date) AS y FROM shipments
        UNION ALL SELECT season_start_year(lot_season_date(id)) FROM lots
        UNION ALL SELECT start_year FROM plug_seasons
        UNION ALL SELECT season_start_year(CURRENT_DATE))
      SELECT y AS start_year,
        (SELECT COUNT(*) FROM order_lines l JOIN shipments s ON s.id = l.shipment_id WHERE season_start_year(s.target_date) = y AND NOT l.cancelled)::int AS order_lines,
        (SELECT COALESCE(SUM(l.qty_plugs),0) FROM order_lines l JOIN shipments s ON s.id = l.shipment_id JOIN customers c ON c.id = s.customer_id
           WHERE season_start_year(s.target_date) = y AND NOT l.cancelled AND c.kind = 'customer')::float AS plugs_ordered,
        (SELECT COALESCE(SUM(x.plugs),0) FROM line_shipments x JOIN order_lines l ON l.id = x.order_line_id JOIN shipments s ON s.id = l.shipment_id
           JOIN customers c ON c.id = s.customer_id WHERE season_start_year(s.target_date) = y AND c.kind = 'customer')::float AS plugs_shipped,
        (SELECT COUNT(*) FROM order_lines l JOIN shipments s ON s.id = l.shipment_id
           WHERE season_start_year(s.target_date) = y AND NOT l.cancelled AND line_shipped(l.id) < l.qty_plugs)::int AS open_lines,
        (SELECT COUNT(*) FROM lots WHERE season_start_year(lot_season_date(id)) = y)::int AS lots,
        (SELECT COUNT(*) FROM lots WHERE season_start_year(lot_season_date(id)) = y AND status NOT IN ('shipped','dumped','potted up','closed'))::int AS open_lots,
        ps.closed_at, ps.closed_by, ps.notes
      FROM (SELECT DISTINCT y FROM d WHERE y IS NOT NULL) yy
      LEFT JOIN plug_seasons ps ON ps.start_year = yy.y
      ORDER BY y DESC`);
    const today = torontoToday();
    return rows.map((r: any) => ({
      ...r, label: seasonLabel(r.start_year), start: range(r.start_year)[0], end: range(r.start_year)[1],
      current: r.start_year === seasonOf(today), ended: range(r.start_year)[1] < today,
    }));
  });

  app.get<{ Params: { year: string } }>("/api/seasons/:year/loose-ends", async (req) => looseEnds(yearParam(req.params.year)));

  // The totals saved when a season was closed.
  app.get<{ Params: { year: string } }>("/api/seasons/:year/summary", async (req) => {
    const [r] = await query("SELECT summary FROM plug_seasons WHERE start_year = $1", [yearParam(req.params.year)]);
    return r?.summary ?? null;
  });

  // Inventory before closing: the growers count the trays left of each lot; the count goes in the lot's tray log.
  app.post<{ Params: { year: string }; Body: { lot_id: number; trays: number | string; counted_on?: string } }>("/api/seasons/:year/count", async (req) => {
    const y = yearParam(req.params.year);
    const by = who(req);
    const trays = Number(req.body?.trays);
    if (req.body?.trays === "" || req.body?.trays === null || !(trays >= 0)) throw bad("Enter the trays counted (0 if none are left).");
    const lotId = Number(req.body?.lot_id);
    const on = /^\d{4}-\d{2}-\d{2}$/.test(req.body?.counted_on ?? "") ? req.body.counted_on! : torontoToday();
    return inTransaction(async (db) => {
      const { rows: [closed] } = await db.query("SELECT 1 FROM plug_seasons WHERE start_year = $1 AND closed_at IS NOT NULL", [y]);
      if (closed) throw bad(`${seasonLabel(y)} is already closed.`, 409);
      await db.query("SELECT id FROM lots WHERE id = $1 FOR UPDATE", [lotId]);
      const { rows: [lot] } = await db.query(`SELECT x.current_trays::float AS trays, x.status, x.lot_code FROM (${lotsSql}) x WHERE x.id = $1`, [lotId]);
      if (!lot) throw bad("Lot not found", 404);
      const { rows: [prev] } = await db.query("SELECT trays_before FROM season_counts WHERE start_year = $1 AND lot_id = $2", [y, lotId]);
      const before = prev ? Number(prev.trays_before) : Number(lot.trays ?? 0);
      await addEvent(db, { logChange }, by, lotId, { kind: "counted", happened_on: on, trays, notes: `Inventory count to close ${seasonLabel(y)}` } as any);
      const { rows: [ev] } = await db.query("SELECT id FROM lot_events WHERE lot_id = $1 ORDER BY id DESC LIMIT 1", [lotId]);
      // Nothing left on the floor: the lot is finished.
      if (trays === 0 && !FINISHED_LOT.includes(lot.status)) {
        await db.query("UPDATE lots SET status = 'closed' WHERE id = $1", [lotId]);
        await logChange(db, by, "lot", lotId, "status", lot.status, "closed", `Counted 0 trays to close ${seasonLabel(y)}`);
      }
      await db.query(`INSERT INTO season_counts (start_year, lot_id, counted_on, trays_before, trays_counted, lot_event_id, counted_by)
                      VALUES ($1,$2,$3,$4,$5,$6,$7)
                      ON CONFLICT (start_year, lot_id) DO UPDATE SET counted_on = $3, trays_counted = $5, lot_event_id = $6, counted_by = $7, counted_at = now()`,
        [y, lotId, on, before, trays, ev?.id ?? null, by]);
      return { ok: true, lot_code: lot.lot_code, before, counted: trays };
    });
  });

  app.post<{ Params: { year: string }; Body: { notes?: string; without_full_count?: boolean } }>("/api/seasons/:year/close", async (req) => {
    const y = yearParam(req.params.year);
    const by = who(req);
    const [, end] = range(y);
    if (end >= torontoToday()) throw bad(`The ${seasonLabel(y)} season runs until ${end}. It can be closed once it's over.`);
    const pending = (await looseEnds(y)).lots.filter((l) => !l.count).length;
    if (pending && !req.body?.without_full_count)
      throw bad(`${pending} lot${pending === 1 ? " hasn't" : "s haven't"} been counted yet. Take the inventory first, or choose to close without a full count.`, 409);
    const out = await inTransaction(async (db) => {
      const { rows: [cur] } = await db.query("SELECT closed_at FROM plug_seasons WHERE start_year = $1 FOR UPDATE", [y]);
      if (cur?.closed_at) throw bad(`${seasonLabel(y)} is already closed.`, 409);
      const [from, to] = range(y);
      const { rows: lines } = await db.query(`${LINES_SQL} AND s.target_date BETWEEN $1 AND $2 AND NOT l.cancelled`, [from, to]);
      const add = (m: Map<string, { ordered: number; shipped: number }>, k: string, l: any) => {
        const v = m.get(k) ?? { ordered: 0, shipped: 0 };
        v.ordered += Number(l.qty_plugs); v.shipped += Number(l.shipped); m.set(k, v);
      };
      const byCustomer = new Map(), byPlant = new Map(), byGenus = new Map();
      for (const l of lines) {
        if (l.customer_kind !== "customer") continue;
        add(byCustomer, l.customer, l); add(byPlant, l.plant ?? "(not matched)", l); add(byGenus, l.genus ?? "(not matched)", l);
      }
      const list = (m: Map<string, { ordered: number; shipped: number }>) =>
        [...m.entries()].map(([name, v]) => ({ name, ...v })).sort((a, b) => b.shipped - a.shipped || b.ordered - a.ordered);
      const { rows: [lotTotals] } = await db.query(`
        SELECT COUNT(DISTINCT lots.id)::int AS lots,
               COALESCE(SUM(-e.trays_change) FILTER (WHERE e.kind = 'dumped'), 0)::float AS trays_dumped
        FROM lots LEFT JOIN lot_events e ON e.lot_id = lots.id
        WHERE season_start_year(lot_season_date(lots.id)) = $1`, [y]);
      const loose = await looseEnds(y);
      const summary = {
        season: seasonLabel(y), closed_on: torontoToday(), closed_by: by,
        plugs_ordered: lines.filter((l: any) => l.customer_kind === "customer").reduce((s: number, l: any) => s + Number(l.qty_plugs), 0),
        plugs_shipped: lines.filter((l: any) => l.customer_kind === "customer").reduce((s: number, l: any) => s + Number(l.shipped), 0),
        lots: lotTotals.lots, trays_dumped: lotTotals.trays_dumped,
        carried_forward: { order_lines: loose.lines.length, lots: loose.lots.filter((l) => !l.count || l.count.counted > 0).length, tasks: loose.tasks.length },
        inventory: {
          lots_counted: loose.lots.filter((l) => l.count).length,
          lots_not_counted: loose.lots.filter((l) => !l.count).length,
          trays_in_app: loose.lots.reduce((t, l) => t + (l.count ? l.count.before : 0), 0),
          trays_counted: loose.lots.reduce((t, l) => t + (l.count ? l.count.counted : 0), 0),
          differences: loose.lots.filter((l) => l.count && Math.abs(l.count.counted - l.count.before) > 0.001)
            .map((l) => ({ lot_code: l.lot_code, plant: l.plant, before: l.count!.before, counted: l.count!.counted })),
        },
        customers: list(byCustomer), varieties: list(byPlant), genera: list(byGenus),
      };
      await db.query(`INSERT INTO plug_seasons (start_year, closed_at, closed_by, summary, notes) VALUES ($1, now(), $2, $3, $4)
                      ON CONFLICT (start_year) DO UPDATE SET closed_at = now(), closed_by = $2, summary = $3, notes = COALESCE($4, plug_seasons.notes)`,
        [y, by, summary, req.body?.notes?.trim() || null]);
      await logChange(db, by, "season", y, "closed", "open", "closed", req.body?.notes?.trim() || null);
      return { ok: true, summary };
    });
    // A copy in the backups folder (docker-compose mounts BACKUP_DIR at /backups), so it lives outside the app too.
    let saved_to: string | null = null;
    const dir = process.env.SEASON_ARCHIVE_DIR;
    if (dir) {
      try {
        await mkdir(dir, { recursive: true });
        saved_to = join(dir, `Plug season ${seasonLabel(y)} (closed ${torontoToday()}).xlsx`);
        await writeFile(saved_to, await archive(y));
      } catch (e) { app.log.error(e); saved_to = null; }
    }
    return { ...out, saved_to };
  });

  app.post<{ Params: { year: string }; Body: { reason?: string } }>("/api/seasons/:year/reopen", async (req) => {
    const y = yearParam(req.params.year);
    const reason = req.body?.reason?.trim();
    if (!reason) throw bad("Say why the season is being reopened.");
    const by = who(req);
    return inTransaction(async (db) => {
      const { rowCount } = await db.query("UPDATE plug_seasons SET closed_at = NULL, closed_by = NULL WHERE start_year = $1 AND closed_at IS NOT NULL", [y]);
      if (!rowCount) throw bad(`${seasonLabel(y)} isn't closed.`, 409);
      await logChange(db, by, "season", y, "closed", "closed", "open", reason);
      return { ok: true };
    });
  });

  // One season as an Excel file: orders, lots, to-dos and the closing inventory count.
  // (Spray and test records are one ongoing log, not split by season.)
  async function archive(y: number): Promise<Buffer> {
    const [from, to] = range(y);
    const wb = new ExcelJS.Workbook();
    wb.created = new Date();
    const sheet = (name: string, cols: [string, string, number?][], rows: any[]) => {
      const ws = wb.addWorksheet(name, { views: [{ state: "frozen", ySplit: 1 }] });
      ws.columns = cols.map(([header, key, width]) => ({ header, key, width: width ?? 14 }));
      ws.getRow(1).font = { bold: true };
      for (const r of rows) ws.addRow(r);
      ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: cols.length } };
    };
    const day = (d: any) => (d ? new Date(`${String(d instanceof Date ? d.toISOString() : d).slice(0, 10)}T00:00:00Z`) : null);
    const lines = await query(`${LINES_SQL} AND s.target_date BETWEEN $1 AND $2 ORDER BY s.target_date, c.name, plant`, [from, to]);
    sheet("Orders", [["Ship date", "target_date", 12], ["Customer", "customer", 24], ["Plant", "plant", 34], ["Size", "size", 8], ["Prop", "prop_method", 6],
      ["Plugs ordered", "qty_plugs"], ["Plugs shipped", "shipped"], ["Cancelled", "cancelled", 10], ["Notes", "production_notes", 30]],
      lines.map((l: any) => ({ ...l, target_date: day(l.target_date), cancelled: l.cancelled ? "yes" : "" })));
    const lots = await query(`SELECT * FROM (${lotsSql}) x WHERE season_start_year(lot_season_date(x.id)) = $1 ORDER BY x.lot_code`, [y]);
    sheet("Lots", [["Lot", "lot_code", 9], ["Plant", "plant", 34], ["Started", "started_on", 12], ["Method", "method", 9], ["Started in", "initial_size", 9],
      ["Trays started", "flats"], ["Size now", "current_size", 9], ["Trays left", "current_trays"], ["Status", "status", 10], ["Saleable", "saleable_on", 12], ["Notes", "notes", 30]],
      lots.map((l: any) => ({ ...l, started_on: day(l.started_on), saleable_on: day(l.saleable_on), flats: l.flats === null ? null : Number(l.flats), current_trays: l.current_trays === null ? null : Number(l.current_trays) })));
    const tasks = await query(`SELECT t.kind, t.status, t.planned_for, p.name AS plant, t.size, t.trays::float, t.done_by, t.notes
                               FROM tasks t JOIN plants p ON p.id = t.plant_id WHERE t.planned_for BETWEEN $1 AND $2 ORDER BY t.planned_for`, [from, to]);
    sheet("To do", [["Planned for", "planned_for", 12], ["List", "kind", 12], ["Status", "status", 10], ["Plant", "plant", 34], ["Size", "size", 8], ["Trays", "trays"], ["Done by", "done_by"], ["Notes", "notes", 30]],
      tasks.map((t: any) => ({ ...t, planned_for: day(t.planned_for) })));
    const counts = await query(`SELECT sc.counted_on, l.lot_code, p.name AS plant, sc.trays_before::float, sc.trays_counted::float,
                                       (sc.trays_counted - sc.trays_before)::float AS difference, sc.counted_by
                                FROM season_counts sc JOIN lots l ON l.id = sc.lot_id LEFT JOIN plants p ON p.id = l.plant_id
                                WHERE sc.start_year = $1 ORDER BY p.name, l.lot_code`, [y]);
    sheet("Inventory count", [["Counted", "counted_on", 12], ["Lot", "lot_code", 9], ["Plant", "plant", 34], ["Trays in the app", "trays_before", 15],
      ["Trays counted", "trays_counted", 14], ["Difference", "difference", 11], ["Counted by", "counted_by", 14]],
      counts.map((c: any) => ({ ...c, counted_on: day(c.counted_on) })));
    return Buffer.from(await wb.xlsx.writeBuffer());
  }

  app.get<{ Params: { year: string } }>("/api/seasons/:year/archive.xlsx", async (req, reply) => {
    const y = yearParam(req.params.year);
    const buf = await archive(y);
    return reply
      .header("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")
      .header("Content-Disposition", `attachment; filename="Plug season ${seasonLabel(y)}.xlsx"`)
      .send(buf);
  });
}
