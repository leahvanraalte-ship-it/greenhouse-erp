// The Millgrove page (Leah, Dec 18 2026): our own retail side's plug needs, like the "Millgrove 2027"
// sheet in Liner Sales. Every plant is listed for the season (amounts often come later), with a rough
// number for the year, notes and supplier timing. The monthly amounts are Millgrove order lines
// (size FLEX, ready by the 1st: Feb to Jun, plus Additional = Jul 1), so Plug Program, To do and
// Allocate use them like any order. Changing an amount after it was first entered flags it until
// someone presses "Dealt with".
import type { FastifyInstance, FastifyRequest } from "fastify";
import type { pool } from "./db.ts";
import { checkVersion } from "./versions.ts";

type Client = { query: typeof pool.query };
type Helpers = {
  who: (req: FastifyRequest) => string;
  logChange: (db: Client, by: string, entity: string, id: number, field: string | null, oldV: unknown, newV: unknown, reason?: string | null) => Promise<void>;
  inTransaction: <T>(fn: (db: Client) => Promise<T>) => Promise<T>;
  linesSql: string; // ORDER_LINES_SQL
  query: (sql: string, params?: unknown[]) => Promise<Record<string, unknown>[]>;
};
const bad = (msg: string, statusCode = 400) => Object.assign(new Error(msg), { statusCode });
const torontoToday = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/Toronto" });
const seasonOf = (d: string) => (Number(d.slice(5, 7)) >= 12 ? Number(d.slice(0, 4)) : Number(d.slice(0, 4)) - 1);
/** The months on the page: Feb to Jun, plus "Additional" (Jul 1), of the year after the season starts. */
export const millgroveMonths = (season: number) => ["02", "03", "04", "05", "06", "07"].map((m) => `${season + 1}-${m}-01`);
const EST_WORDS = ["STOCK", "TBS", "??"];
const TEXT_FIELDS = ["planning_notes", "production_notes", "supplier_note"] as const;

function seasonParam(raw: unknown): number {
  if (raw === undefined || raw === null || raw === "") return seasonOf(torontoToday());
  const y = Number(raw);
  if (!Number.isInteger(y) || y < 1990 || y > 2100) throw bad("Unknown season");
  return y;
}

export function registerMillgroveRoutes(app: FastifyInstance, h: Helpers) {
  async function millgroveId(db: Client): Promise<number> {
    const [c] = (await db.query("SELECT id FROM customers WHERE kind = 'internal' ORDER BY (name = 'Millgrove') DESC, id LIMIT 1")).rows;
    if (!c) throw bad("There's no Millgrove customer (kind internal) yet.");
    return c.id;
  }

  app.get<{ Querystring: { season?: string } }>("/api/millgrove", async (req) => {
    const season = seasonParam(req.query.season);
    const months = millgroveMonths(season);
    const plants = await h.query(
      `SELECT m.id, m.row_version, m.season, m.plant_id, m.product, m.per_plug, p.name AS plant, p.genus, p.category,
              m.est_qty, m.est_word, m.planning_notes, m.production_notes, m.supplier_note,
              ps.prop, ps.per_seed, ps.per_cutting
         FROM millgrove_plants m JOIN plants p ON p.id = m.plant_id
         LEFT JOIN plant_sizes ps ON ps.plant_id = m.plant_id AND ps.size = 'FLEX'
        WHERE m.season = $1`, [season]);
    const lines = await h.query(
      `${h.linesSql} WHERE c.kind = 'internal' AND s.target_date = ANY($1::date[]) ORDER BY s.target_date`, [months]);
    const seasons = (await h.query("SELECT DISTINCT season FROM millgrove_plants ORDER BY season")).map((r) => Number(r.season));
    return { season, months, plants, lines, seasons };
  });

  /** A plant's row for the season: rough yearly number (or STOCK / TBS / ??), notes, supplier timing. Adds the plant if it isn't listed. */
  app.put<{ Body: { season: number; plant_id: number; row_id?: number; est?: string | number | null; planning_notes?: string | null; production_notes?: string | null; supplier_note?: string | null; expected_version?: number } }>(
    "/api/millgrove/plant",
    async (req) => {
      const by = h.who(req);
      const b = req.body;
      const season = seasonParam(b.season);
      if (!b.plant_id) throw bad("Pick the plant.");
      return h.inTransaction(async (db) => {
        let [row] = b.row_id
          ? (await db.query("SELECT * FROM millgrove_plants WHERE id = $1 FOR UPDATE", [b.row_id])).rows
          : (await db.query("SELECT * FROM millgrove_plants WHERE season = $1 AND plant_id = $2 AND product = '' FOR UPDATE", [season, b.plant_id])).rows;
        if (!row) {
          [row] = (await db.query("INSERT INTO millgrove_plants (season, plant_id) VALUES ($1,$2) RETURNING *", [season, b.plant_id])).rows;
          await h.logChange(db, by, "millgrove_plant", row.id, null, null, null, "Added to the Millgrove page");
        } else if (b.expected_version !== undefined) {
          await checkVersion(db, "millgrove_plants", "millgrove_plant", row.id, b.expected_version);
        }
        const next = { ...row };
        if ("est" in b) {
          const raw = String(b.est ?? "").replace(/,/g, "").trim();
          if (raw === "") { next.est_qty = null; next.est_word = null; }
          else if (/^\d+$/.test(raw)) { next.est_qty = Number(raw); next.est_word = null; }
          else if (EST_WORDS.includes(raw.toUpperCase())) { next.est_qty = null; next.est_word = raw.toUpperCase(); }
          else throw bad("Type a number of gallons for the year, or STOCK, TBS or ??.");
          await h.logChange(db, by, "millgrove_plant", row.id, "rough number for the year", row.est_qty ?? row.est_word, next.est_qty ?? next.est_word);
        }
        for (const f of TEXT_FIELDS) {
          if (!(f in b)) continue;
          next[f] = (b[f] ?? "").toString().trim() || null;
          await h.logChange(db, by, "millgrove_plant", row.id, f.replace("_", " "), row[f], next[f]);
        }
        const [saved] = (await db.query(
          `UPDATE millgrove_plants SET est_qty = $2, est_word = $3, planning_notes = $4, production_notes = $5, supplier_note = $6
            WHERE id = $1 RETURNING id, row_version`,
          [row.id, next.est_qty, next.est_word, next.planning_notes, next.production_notes, next.supplier_note])).rows;
        return saved;
      });
    },
  );

  /** One month's amount (gallons) for a plant. Blank or 0 takes the amount off. */
  app.put<{ Body: { season: number; plant_id: number; row_id?: number; month: string; qty: number | string | null; expected_version?: number } }>(
    "/api/millgrove/amount",
    async (req) => {
      const by = h.who(req);
      const b = req.body;
      const season = seasonParam(b.season);
      if (!millgroveMonths(season).includes(b.month)) throw bad("That isn't one of the Millgrove months.");
      if (!b.plant_id) throw bad("Pick the plant.");
      const raw = String(b.qty ?? "").replace(/,/g, "").trim();
      if (raw !== "" && !/^\d+$/.test(raw)) throw bad("Type a whole number of gallons, or leave it empty.");
      const qty = raw === "" ? 0 : Number(raw);
      return h.inTransaction(async (db) => {
        const cust = await millgroveId(db);
        // The row the amount belongs to (the plant is listed on the page from now on).
        let rowId = b.row_id ?? null;
        if (!rowId) {
          await db.query("INSERT INTO millgrove_plants (season, plant_id) VALUES ($1,$2) ON CONFLICT DO NOTHING", [season, b.plant_id]);
          rowId = (await db.query("SELECT id FROM millgrove_plants WHERE season = $1 AND plant_id = $2 AND product = ''", [season, b.plant_id])).rows[0].id;
        }
        const [{ rows: nRows }] = (await db.query("SELECT COUNT(*)::int AS rows FROM millgrove_plants WHERE season = $1 AND plant_id = $2", [season, b.plant_id])).rows;
        let [ship] = (await db.query(
          "SELECT id FROM shipments WHERE customer_id = $1 AND target_date = $2 AND status <> 'cancelled' ORDER BY id LIMIT 1 FOR UPDATE",
          [cust, b.month])).rows;
        // Its line: linked to this row, or (one row for the plant) a line of the plant not linked to any row yet.
        const [line] = ship
          ? (await db.query(
              `SELECT * FROM order_lines WHERE shipment_id = $1 AND plant_id = $2
                 AND (millgrove_row_id = $3 OR (millgrove_row_id IS NULL AND $4::int = 1))
               ORDER BY cancelled, (millgrove_row_id IS NULL), id LIMIT 1 FOR UPDATE`, [ship.id, b.plant_id, rowId, nRows])).rows
          : [];
        if (line && !line.millgrove_row_id) await db.query("UPDATE order_lines SET millgrove_row_id = $2 WHERE id = $1", [line.id, rowId]);
        if (line && b.expected_version !== undefined) await checkVersion(db, "order_lines", "order_line", line.id, b.expected_version);
        const before = line && !line.cancelled ? Number(line.qty_plugs) : 0;
        if (qty === before) return { ok: true };
        // A changed amount stays flagged, showing what it was first, until someone deals with it.
        const flagFrom = line?.changed_at ? line.changed_from : before;
        if (qty === 0) {
          if (!line) return { ok: true };
          const [{ n }] = (await db.query("SELECT COUNT(*)::int AS n FROM allocations WHERE order_line_id = $1", [line.id])).rows;
          if (n) throw bad("Trays are allotted to this amount. Take them off on Allocate first, or type the new amount instead of clearing it.");
          const [{ shipped }] = (await db.query("SELECT COALESCE(SUM(plugs), 0)::int AS shipped FROM line_shipments WHERE order_line_id = $1", [line.id])).rows;
          if (shipped) throw bad("Some of this amount has already gone out, so it can't be cleared.");
          await db.query("UPDATE order_lines SET cancelled = true, changed_from = $2, changed_at = now(), changed_by = $3 WHERE id = $1", [line.id, flagFrom, by]);
          await h.logChange(db, by, "order_line", line.id, "qty_plugs", before, 0, "Taken off on the Millgrove page");
          return { ok: true };
        }
        if (line) {
          const [{ shipped }] = (await db.query("SELECT COALESCE(SUM(plugs), 0)::int AS shipped FROM line_shipments WHERE order_line_id = $1", [line.id])).rows;
          if (qty < shipped) throw bad(`${shipped.toLocaleString("en-US")} have already gone out, so the amount can't go below that.`);
          await db.query("UPDATE order_lines SET qty_plugs = $2, cancelled = false, changed_from = $3, changed_at = now(), changed_by = $4 WHERE id = $1",
            [line.id, qty, flagFrom, by]);
          await h.logChange(db, by, "order_line", line.id, "qty_plugs", before, qty, "Millgrove page");
          return { ok: true };
        }
        if (!ship) {
          [ship] = (await db.query("INSERT INTO shipments (customer_id, target_date, date_kind) VALUES ($1,$2,'fixed') RETURNING id", [cust, b.month])).rows;
          await h.logChange(db, by, "shipment", ship.id, null, null, null, "Millgrove month started");
        }
        const [prop] = (await db.query("SELECT prop FROM plant_sizes WHERE plant_id = $1 AND prop IS NOT NULL ORDER BY (size = 'FLEX') DESC LIMIT 1", [b.plant_id])).rows;
        // A brand new amount is only flagged once the month already has other amounts (it was added later).
        const [{ others }] = (await db.query("SELECT COUNT(*)::int AS others FROM order_lines WHERE shipment_id = $1 AND NOT cancelled", [ship.id])).rows;
        const [row] = (await db.query(
          `INSERT INTO order_lines (shipment_id, plant_id, size, prop_method, qty_plugs, changed_from, changed_at, changed_by, millgrove_row_id)
           VALUES ($1,$2,'FLEX',$3,$4,$5,$6,$7,$8) RETURNING id`,
          [ship.id, b.plant_id, prop?.prop ?? null, qty, others ? 0 : null, others ? new Date() : null, others ? by : null, rowId])).rows;
        await h.logChange(db, by, "order_line", row.id, null, null, null, "Added on the Millgrove page");
        return { ok: true };
      });
    },
  );

  /** "Dealt with": clears the changed flag on a Millgrove amount. */
  app.post<{ Body: { order_line_id: number } }>("/api/millgrove/dealt", async (req) => {
    const by = h.who(req);
    const id = Number(req.body.order_line_id);
    return h.inTransaction(async (db) => {
      const [line] = (await db.query("SELECT changed_from, qty_plugs, cancelled FROM order_lines WHERE id = $1 FOR UPDATE", [id])).rows;
      if (!line) throw bad("Order line not found", 404);
      if (line.changed_from === null && !line.changed_at) return { ok: true };
      await db.query("UPDATE order_lines SET changed_from = NULL, changed_at = NULL, changed_by = NULL WHERE id = $1", [id]);
      await h.logChange(db, by, "order_line", id, null, null, null, `Change dealt with (was ${line.changed_from ?? 0}, now ${line.cancelled ? 0 : line.qty_plugs})`);
      return { ok: true };
    });
  });
}

// ---------- Bringing in the Millgrove sheet (Leah, Dec 21 2026) ----------
// A one-time command for the trial (Leah: "nobody can" do this in the app; Millgrove orders will be
// built in the app from now on). scripts/millgrove-sheet.ts reads the "Millgrove 2027" sheet from
// Liner Sales and passes its rows (from row 6) here.
// Columns: A plant, B rough number for the year (or STOCK / TBS / ??), D planning notes, E #per,
// month blocks of Quantity / Status: Feb F:G, Mar I:J, Apr L:M, May O:P, Jun R:S, Additional U:V
// (= Jul 1), X production notes, AD supplier timing. The sheet is taken as the truth for the Year
// and the amounts (and their status letters). Notes are only filled in on rows new to the app.
// A plant listed twice (e.g. Perovskia 1gal and 2gal) keeps a row per product.
type SheetReport = {
  season: number; rows: number; newRows: number; yearChanged: number; added: number; changed: number; removed: number;
  statuses: number; keptAllotted: string[]; unmatched: string[]; changes: string[];
};
const keyOf = (s: string) => s.toLowerCase().replace(/[’']/g, "").replace(/\s*-\s*/g, "-").replace(/\s+/g, " ").trim();
const cellText = (v: unknown) => (v === null || v === undefined ? null : String(v).trim() || null);
const cellNum = (v: unknown) => {
  const t = cellText(v);
  if (t === null) return null;
  const n = Number(t.replace(/,/g, ""));
  return Number.isFinite(n) ? n : null;
};
const MONTH_COLS = [5, 8, 11, 14, 17, 20];

export async function applyMillgroveSheet(db: Client, by: string, season: number, rows: unknown[][], log: Helpers["logChange"]): Promise<SheetReport> {
  const months = millgroveMonths(season);
  const r: SheetReport = { season, rows: 0, newRows: 0, yearChanged: 0, added: 0, changed: 0, removed: 0, statuses: 0, keptAllotted: [], unmatched: [], changes: [] };
  const plantIds = new Map<string, number>();
  for (const p of (await db.query("SELECT id, name AS n FROM plants UNION ALL SELECT plant_id, alias FROM plant_aliases WHERE active")).rows) plantIds.set(keyOf(p.n), p.id);
  const [cust] = (await db.query("SELECT id FROM customers WHERE kind = 'internal' ORDER BY (name = 'Millgrove') DESC, id LIMIT 1")).rows;
  if (!cust) throw bad("There's no Millgrove customer (kind internal) yet.");
  const flexPer = new Map<number, number>((await db.query("SELECT plant_id, COALESCE(per_cutting, per_seed) AS per FROM plant_sizes WHERE size = 'FLEX'")).rows.map((x) => [x.plant_id, Number(x.per)]));
  const sheetRows = rows.filter((c) => cellText(c?.[0]));
  const times = new Map<number, number>();
  for (const c of sheetRows) { const id = plantIds.get(keyOf(cellText(c[0])!)); if (id) times.set(id, (times.get(id) ?? 0) + 1); }
  // Each month's Millgrove shipment (made when missing).
  const ships = new Map<string, number>();
  for (const m of months) {
    let [s] = (await db.query("SELECT id FROM shipments WHERE customer_id = $1 AND target_date = $2 AND status <> 'cancelled' ORDER BY id LIMIT 1 FOR UPDATE", [cust.id, m])).rows;
    if (!s) [s] = (await db.query("INSERT INTO shipments (customer_id, target_date, date_kind) VALUES ($1,$2,'fixed') RETURNING id", [cust.id, m])).rows;
    ships.set(m, s.id);
  }
  const label = (name: string, product: string) => (product ? `${name} (${product})` : name);
  for (const c of sheetRows) {
    const name = cellText(c[0])!;
    const plantId = plantIds.get(keyOf(name));
    if (!plantId) { r.unmatched.push(name); continue; }
    r.rows++;
    const product = (times.get(plantId) ?? 0) > 1 ? (cellText(c[3]) ?? "").toLowerCase().replace(/\s+/g, "") : "";
    const est = cellNum(c[1]);
    const word = est === null ? (cellText(c[1])?.toUpperCase() ?? null) : null;
    const estQty = est === null ? null : Math.round(est);
    const estWord = word && EST_WORDS.includes(word) ? word : null;
    let [row] = (await db.query("SELECT * FROM millgrove_plants WHERE season = $1 AND plant_id = $2 AND product = $3 FOR UPDATE", [season, plantId, product])).rows;
    if (!row) {
      const per = cellNum(c[4]);
      [row] = (await db.query(
        `INSERT INTO millgrove_plants (season, plant_id, product, per_plug, est_qty, est_word, planning_notes, production_notes, supplier_note)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *`,
        [season, plantId, product, per && (product || per !== flexPer.get(plantId)) ? per : null, estQty, estWord, cellText(c[3]), cellText(c[23]), cellText(c[29])])).rows;
      await log(db, by, "millgrove_plant", row.id, null, null, null, "Added from the Millgrove sheet");
      r.newRows++;
    } else if (row.est_qty !== estQty || row.est_word !== estWord) {
      await db.query("UPDATE millgrove_plants SET est_qty = $2, est_word = $3 WHERE id = $1", [row.id, estQty, estWord]);
      await log(db, by, "millgrove_plant", row.id, "rough number for the year", row.est_qty ?? row.est_word, estQty ?? estWord, "Millgrove sheet");
      r.yearChanged++;
      r.changes.push(`${label(name, product)}: year ${row.est_qty ?? row.est_word ?? "blank"} → ${estQty ?? estWord ?? "blank"}`);
    }
    const [{ n: nRows }] = (await db.query("SELECT COUNT(*)::int AS n FROM millgrove_plants WHERE season = $1 AND plant_id = $2", [season, plantId])).rows;
    for (let i = 0; i < months.length; i++) {
      const m = months[i];
      const q = cellNum(c[MONTH_COLS[i]]);
      const qty = q && q > 0 ? Math.round(q) : 0;
      const status = cellText(c[MONTH_COLS[i] + 1]);
      const [line] = (await db.query(
        `SELECT * FROM order_lines WHERE shipment_id = $1 AND plant_id = $2 AND (millgrove_row_id = $3 OR (millgrove_row_id IS NULL AND $4::int = 1))
         ORDER BY cancelled, (millgrove_row_id IS NULL), id LIMIT 1 FOR UPDATE`, [ships.get(m), plantId, row.id, nRows])).rows;
      const before = line && !line.cancelled ? Number(line.qty_plugs) : 0;
      const where = `${label(name, product)} ${m.slice(5, 7) === "07" ? "Additional" : new Date(m + "T12:00").toLocaleString("en-US", { month: "short" })}`;
      if (!qty) {
        if (!before) continue;
        const [{ n }] = (await db.query("SELECT COUNT(*)::int AS n FROM allocations WHERE order_line_id = $1", [line.id])).rows;
        const [{ shipped }] = (await db.query("SELECT COALESCE(SUM(plugs), 0)::int AS shipped FROM line_shipments WHERE order_line_id = $1", [line.id])).rows;
        if (n || shipped) { r.keptAllotted.push(`${where}: ${before} (trays are allotted, so it was kept)`); continue; }
        await db.query("UPDATE order_lines SET cancelled = true, millgrove_row_id = $2 WHERE id = $1", [line.id, row.id]);
        await log(db, by, "order_line", line.id, "qty_plugs", before, 0, "Millgrove sheet");
        r.removed++; r.changes.push(`${where}: ${before} → taken off`);
        continue;
      }
      if (!line) {
        const [prop] = (await db.query("SELECT prop FROM plant_sizes WHERE plant_id = $1 AND prop IS NOT NULL ORDER BY (size = 'FLEX') DESC LIMIT 1", [plantId])).rows;
        const [nl] = (await db.query(
          `INSERT INTO order_lines (shipment_id, plant_id, size, prop_method, qty_plugs, status, millgrove_row_id)
           VALUES ($1,$2,'FLEX',$3,$4,$5,$6) RETURNING id`, [ships.get(m), plantId, cellText(c[2]) ?? prop?.prop ?? null, qty, status, row.id])).rows;
        await log(db, by, "order_line", nl.id, null, null, null, "Added from the Millgrove sheet");
        r.added++; r.changes.push(`${where}: new, ${qty}`);
        continue;
      }
      if (qty !== before || line.cancelled || !line.millgrove_row_id) {
        const [{ shipped }] = (await db.query("SELECT COALESCE(SUM(plugs), 0)::int AS shipped FROM line_shipments WHERE order_line_id = $1", [line.id])).rows;
        if (qty < shipped) { r.keptAllotted.push(`${where}: ${before} (${shipped} already went out, so it was kept)`); continue; }
        await db.query("UPDATE order_lines SET qty_plugs = $2, cancelled = false, millgrove_row_id = $3 WHERE id = $1", [line.id, qty, row.id]);
        if (qty !== before) {
          await log(db, by, "order_line", line.id, "qty_plugs", before, qty, "Millgrove sheet");
          if (before) { r.changed++; r.changes.push(`${where}: ${before} → ${qty}`); }
          else { r.added++; r.changes.push(`${where}: new, ${qty}`); }
        }
      }
      if ((line.status ?? null) !== status) {
        await db.query("UPDATE order_lines SET status = $2 WHERE id = $1", [line.id, status]);
        await log(db, by, "order_line", line.id, "status", line.status, status, "Millgrove sheet");
        r.statuses++;
      }
    }
  }
  return r;
}
