// Lot records: transplant steps, the tray log, splitting part of a lot off,
// and the duplicate check used when entering new lots.
import type { FastifyInstance, FastifyRequest } from "fastify";
import { query, type pool } from "./db.ts";
import { checkVersion } from "./versions.ts";
import { nextLotCode } from "./plantCodes.ts";
import { LOSS_REASON_VALUES, lossReasonText } from "../../shared/lossReasons.ts";

type Client = { query: typeof pool.query };
type Helpers = {
  who: (req: FastifyRequest) => string;
  logChange: (db: Client, by: string, entity: string, id: number, field: string | null, oldV: unknown, newV: unknown, reason?: string | null) => Promise<void>;
  inTransaction: <T>(fn: (db: Client) => Promise<T>) => Promise<T>;
  lotsSql: string;
};

const bad = (msg: string) => Object.assign(new Error(msg), { statusCode: 400 });

/** Kinds of tray log line a person can add. "split off" is made by a partial transplant. */
export const EVENT_KINDS = ["shipped", "dumped", "potted up", "stock plants", "moved", "counted", "other"] as const;
/** These take trays off the lot. */
const OUT_KINDS = ["shipped", "dumped", "potted up", "stock plants"]; // trays leaving plug inventory

/**
 * Extra columns for LOTS_SQL, from the latest transplant step and the tray log.
 * Needs `LEFT JOIN LATERAL ... st` from LOT_JOINS.
 */
export const LOT_COLUMNS = `
  COALESCE(st.to_size, lot.upsize_size, lot.initial_size) AS current_size,
  COALESCE(st.trays, lot.flats, 0) + COALESCE((SELECT SUM(e.trays_change) FROM lot_events e WHERE e.lot_id = lot.id AND e.stage = COALESCE(st.step_no, 0)), 0) AS current_trays,
  COALESCE(st.per_cell, lot.per_cell) AS current_per_cell,
  (st.step_no IS NOT NULL OR lot.upsize_size IS NOT NULL) AS transplanted,
  COALESCE(st.step_no, 0) AS stage,
  lot.start_per_cell, lot.parent_lot_id, parent.lot_code AS parent_lot, lot.source_ref, lot.created_by,
  COALESCE((SELECT json_agg(json_build_object('id', s.id, 'step_no', s.step_no, 'done_on', s.done_on, 'from_size', s.from_size, 'to_size', s.to_size,
              'trays_used', s.trays_used, 'trays', s.trays, 'per_cell', s.per_cell, 'location', sl.code, 'notes', s.notes, 'by', s.created_by) ORDER BY s.step_no)
            FROM lot_steps s LEFT JOIN locations sl ON sl.id = s.location_id WHERE s.lot_id = lot.id), '[]') AS steps,
  COALESCE((SELECT json_agg(json_build_object('id', e.id, 'happened_on', e.happened_on, 'kind', e.kind, 'stage', e.stage, 'trays', e.trays,
              'trays_change', e.trays_change, 'location', el.code, 'related_lot', rl.lot_code, 'loss_reason', e.loss_reason, 'notes', e.notes, 'by', e.created_by,
              'for', COALESCE(ec.name || ' ' || to_char(es.target_date, 'Mon FMDD'), NULL)) ORDER BY e.happened_on, e.id)
            FROM lot_events e
            LEFT JOIN locations el ON el.id = e.location_id
            LEFT JOIN lots rl ON rl.id = e.related_lot_id
            LEFT JOIN order_lines eo ON eo.id = e.order_line_id
            LEFT JOIN shipments es ON es.id = eo.shipment_id
            LEFT JOIN customers ec ON ec.id = es.customer_id
            WHERE e.lot_id = lot.id), '[]') AS events`;

export const LOT_JOINS = `
  LEFT JOIN LATERAL (SELECT * FROM lot_steps s WHERE s.lot_id = lot.id ORDER BY s.step_no DESC LIMIT 1) st ON TRUE
  LEFT JOIN lots parent ON parent.id = lot.parent_lot_id`;

/**
 * Builds lot_steps / lot_events for lots that only have the older single-upsize
 * columns (e.g. right after the spreadsheet import). Safe to run again.
 */
export const LOT_BACKFILL_SQL = `
  UPDATE lots SET start_per_cell = per_cell WHERE start_per_cell IS NULL;
  INSERT INTO lot_steps (lot_id, step_no, done_on, from_size, to_size, trays, per_cell, created_by)
  SELECT id, 1, COALESCE(upsize_on, started_on, CURRENT_DATE), initial_size, upsize_size, COALESCE(upsize_flats, flats, 0), per_cell, 'import'
  FROM lots l WHERE upsize_size IS NOT NULL AND NOT EXISTS (SELECT 1 FROM lot_steps s WHERE s.lot_id = l.id);
  INSERT INTO lot_events (lot_id, happened_on, kind, stage, trays_change, notes, created_by)
  SELECT id, COALESCE(saleable_on, upsize_on, started_on, CURRENT_DATE), 'other', CASE WHEN upsize_size IS NOT NULL THEN 1 ELSE 0 END,
         trays_remaining - COALESCE(CASE WHEN upsize_size IS NOT NULL THEN upsize_flats END, flats),
         'Trays used up before the app (from Master Records)', 'import'
  FROM lots l
  WHERE trays_remaining > 0 AND trays_remaining < COALESCE(CASE WHEN upsize_size IS NOT NULL THEN upsize_flats END, flats)
    AND NOT EXISTS (SELECT 1 FROM lot_events e WHERE e.lot_id = l.id);`;

type LotNow = { stage: number; size: string; trays: number; per_cell: number | null; location_id: number | null };

async function lotNow(db: Client, lotId: number): Promise<LotNow & Record<string, any>> {
  const [r] = (await db.query(
    `SELECT lot.*, COALESCE(st.step_no, 0) AS stage, COALESCE(st.to_size, lot.upsize_size, lot.initial_size) AS size,
            COALESCE(st.per_cell, lot.per_cell) AS now_per_cell,
            COALESCE(st.trays, lot.flats, 0) + COALESCE((SELECT SUM(e.trays_change) FROM lot_events e WHERE e.lot_id = lot.id AND e.stage = COALESCE(st.step_no, 0)), 0) AS now_trays
     FROM lots lot LEFT JOIN LATERAL (SELECT * FROM lot_steps s WHERE s.lot_id = lot.id ORDER BY s.step_no DESC LIMIT 1) st ON TRUE
     WHERE lot.id = $1 FOR UPDATE OF lot`, [lotId])).rows;
  if (!r) throw Object.assign(new Error("Lot not found"), { statusCode: 404 });
  return { ...r, trays: Number(r.now_trays), per_cell: r.now_per_cell === null ? null : Number(r.now_per_cell) };
}

/** Keeps the older single-upsize columns in step with the steps and log, for screens that read them. */
async function syncLot(db: Client, lotId: number) {
  const now = await lotNow(db, lotId);
  const [st] = (await db.query("SELECT * FROM lot_steps WHERE lot_id = $1 ORDER BY step_no DESC LIMIT 1", [lotId])).rows;
  await db.query(
    `UPDATE lots SET upsize_on = $2, upsize_size = $3, upsize_flats = $4, trays_remaining = $5, per_cell = $6 WHERE id = $1`,
    [lotId, st?.done_on ?? null, st?.to_size ?? null, st?.trays ?? null, now.trays, now.per_cell],
  );
}

export type StepBody = {
  done_on: string; to_size: string; trays: number; trays_used?: number | null; per_cell?: number | null;
  location_id?: number | null; notes?: string | null; split?: boolean;
  /** Other lots of the same plant whose trays go into this same transplant job. */
  combine?: { lot_id: number; trays_used: number }[];
};

/**
 * Records a transplant. If only some of the lot's trays are used and `split` is set,
 * those trays become a new lot (with this step), and the rest stay as they are.
 * Returns the id of the lot that was transplanted.
 */
export async function addStep(db: Client, h: Pick<Helpers, "logChange">, by: string, lotId: number, b: StepBody, reason = "Transplanted"): Promise<number> {
  if (!b.done_on || !b.to_size || !(Number(b.trays) > 0)) throw bad("Date, new size and trays made are required.");
  const now = await lotNow(db, lotId);
  const used = b.trays_used === null || b.trays_used === undefined || (b.trays_used as unknown) === "" ? now.trays : Number(b.trays_used);
  if (used < 0) throw bad("Trays used can't be negative.");
  if (used > now.trays + 0.001) throw bad(`Only ${fmt(now.trays)} ${now.trays === 1 ? "tray" : "trays"} of ${now.size}s available in ${now.lot_code}.`);
  let target = lotId;
  let fromSize = now.size;
  if (b.split && used < now.trays - 0.001) {
    // Part of the lot: those trays become their own lot, started the same day as this one.
    await db.query("LOCK TABLE lots IN SHARE ROW EXCLUSIVE MODE");
    const [{ plant_id, started_on }] = (await db.query("SELECT plant_id, started_on FROM lots WHERE id = $1", [lotId])).rows;
    const code = await nextLotCode(db, plant_id, started_on);
    const [child] = (await db.query(
      `INSERT INTO lots (lot_code, plant_id, started_on, method, supplier_id, supplier_month, initial_size, flats, per_cell, start_per_cell,
                         trays_remaining, location_id, status, notes, created_by, parent_lot_id, intended_customer)
       SELECT $2, plant_id, started_on, method, supplier_id, supplier_month, $3, $4, $5, start_per_cell, $4, location_id, 'growing', NULL, $6, id, intended_customer
       FROM lots WHERE id = $1 RETURNING id`,
      [lotId, code, now.size, used, now.per_cell, by])).rows;
    await db.query(
      "INSERT INTO lot_events (lot_id, happened_on, kind, stage, trays, trays_change, related_lot_id, notes, created_by) VALUES ($1,$2,'split off',$3,$4,$5,$6,$7,$8)",
      [lotId, b.done_on, now.stage, used, -used, child.id, `${fmt(used)} ${used === 1 ? "tray" : "trays"} moved up to ${b.to_size}s as ${code}`, by]);
    await h.logChange(db, by, "lot", lotId, null, null, null, `${used} trays split off as ${code} (to ${b.to_size}s)`);
    await h.logChange(db, by, "lot", child.id, null, null, null, `Lot ${code} split off from ${now.lot_code}`);
    await syncLot(db, lotId);
    target = child.id;
  }
  // Seed trays from other lots of the same plant, combined into this job.
  const [{ lot_code: targetCode }] = (await db.query("SELECT lot_code FROM lots WHERE id = $1", [target])).rows;
  const combinedText: string[] = [];
  for (const c of b.combine ?? []) {
    const cUsed = Number(c.trays_used);
    if (!c.lot_id || !(cUsed > 0)) continue;
    if (c.lot_id === lotId || c.lot_id === target) throw bad("A lot can't be added to its own transplant.");
    const other = await lotNow(db, c.lot_id);
    if (other.plant_id !== now.plant_id) throw bad(`${other.lot_code} is a different variety. Only the same variety can be combined.`);
    if (cUsed > other.trays + 0.001) throw bad(`Only ${fmt(other.trays)} ${other.trays === 1 ? "tray" : "trays"} of ${other.size}s available in ${other.lot_code}.`);
    const text = `${fmt(cUsed)} trays of ${other.size}`;
    await db.query(
      "INSERT INTO lot_events (lot_id, happened_on, kind, stage, trays, trays_change, related_lot_id, notes, created_by) VALUES ($1,$2,'split off',$3,$4,$5,$6,$7,$8)",
      [other.id, b.done_on, other.stage, cUsed, -cUsed, target, `${text} combined into ${targetCode} (${b.to_size}s)`, by]);
    await h.logChange(db, by, "lot", other.id, null, null, null, `${text} combined into ${targetCode} (${b.to_size}s)`);
    if (other.trays - cUsed <= 0.001) {
      await db.query("UPDATE lots SET status = 'closed' WHERE id = $1", [other.id]);
      await h.logChange(db, by, "lot", other.id, "status", other.status, "closed", `All trays transplanted into ${targetCode}`);
    }
    await syncLot(db, other.id);
    combinedText.push(`${other.lot_code} (${text})`);
  }
  const stepNotes = [b.notes, combinedText.length ? `Combined with ${combinedText.join(", ")}` : null].filter(Boolean).join(" · ") || null;

  const [{ next }] = (await db.query("SELECT COALESCE(MAX(step_no), 0) + 1 AS next FROM lot_steps WHERE lot_id = $1", [target])).rows;
  await db.query(
    `INSERT INTO lot_steps (lot_id, step_no, done_on, from_size, to_size, trays_used, trays, per_cell, location_id, notes, created_by)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
    [target, next, b.done_on, fromSize, b.to_size, used, Number(b.trays), b.per_cell ?? null, b.location_id || null, stepNotes, by]);
  if (b.location_id) await db.query("UPDATE lots SET location_id = $2 WHERE id = $1", [target, b.location_id]);
  await h.logChange(db, by, "lot", target, null, null, null,
    `${reason}: ${fmt(used)} trays of ${fromSize}${combinedText.length ? ` + ${combinedText.join(" + ")}` : ""} → ${fmt(b.trays)} trays of ${b.to_size}${b.per_cell ? ` at ${fmt(b.per_cell)} per plug` : ""}`);
  await syncLot(db, target);
  return target;
}

const fmt = (n: unknown) => Number(n).toLocaleString("en-US", { maximumFractionDigits: 2 });

export type EventBody = {
  happened_on: string; kind: string; trays?: number | null; location_id?: number | null; order_line_id?: number | null; notes?: string | null;
  /** Why trays were dumped (required for "dumped"; optional for "other" when trays were lost). */
  loss_reason?: string | null;
};

/** Checks the loss reason: required when dumping, "other" needs a note. Returns what to store. */
export function checkLossReason(kind: string, trays: number | null, reason: string | null | undefined, notes: string | null | undefined) {
  const lost = kind === "dumped" || (kind === "other" && trays !== null && trays < 0);
  if (!lost) return null;
  if (!reason) {
    if (kind === "dumped") throw bad("Pick why the trays were dumped.");
    return null;
  }
  if (!LOSS_REASON_VALUES.includes(reason)) throw bad("Pick a reason from the list.");
  if (reason === "other" && !notes?.trim()) throw bad("Reason is Other: say why in the notes.");
  return reason;
}

/** Adds one tray log line (shipped, dumped, potted up, moved, counted, other). */
export async function addEvent(db: Client, h: Pick<Helpers, "logChange">, by: string, lotId: number, b: EventBody, lineShipmentId: number | null = null) {
  if (!b.happened_on) throw bad("Pick the date.");
  if (!(EVENT_KINDS as readonly string[]).includes(b.kind)) throw bad("Pick what happened.");
  const now = await lotNow(db, lotId);
  const trays = b.trays === null || b.trays === undefined || (b.trays as unknown) === "" ? null : Number(b.trays);
  let change = 0;
  if (OUT_KINDS.includes(b.kind)) {
    if (!(trays! > 0)) throw bad("How many trays?");
    change = -trays!;
  } else if (b.kind === "counted") {
    if (trays === null || trays < 0) throw bad("Enter the trays counted.");
    change = trays - now.trays;
  } else if (b.kind === "moved") {
    if (!b.location_id) throw bad("Pick where it moved to.");
  } else if (b.kind === "other" && trays !== null) {
    change = trays; // +2 found, -1 lost
  }
  const lossReason = checkLossReason(b.kind, trays, b.loss_reason, b.notes);
  await db.query(
    `INSERT INTO lot_events (lot_id, happened_on, kind, stage, trays, trays_change, location_id, order_line_id, notes, created_by, line_shipment_id, loss_reason)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
    [lotId, b.happened_on, b.kind, now.stage, trays, change, b.location_id || null, b.order_line_id || null, b.notes || null, by, lineShipmentId, lossReason]);
  if (b.location_id) {
    await h.logChange(db, by, "lot", lotId, "location_id", now.location_id, b.location_id, b.notes);
    await db.query("UPDATE lots SET location_id = $2 WHERE id = $1", [lotId, b.location_id]);
  }
  const left = now.trays + change;
  await h.logChange(db, by, "lot", lotId, null, null, null,
    `${b.kind[0].toUpperCase()}${b.kind.slice(1)}${trays !== null && b.kind !== "moved" ? ` ${fmt(trays)} trays` : ""}${lossReason ? `: ${lossReasonText(lossReason)}` : ""}${b.notes ? ` (${b.notes})` : ""}. Trays left: ${fmt(left)}`);
  // Nothing left after shipping / dumping / potting up: the lot leaves the floor.
  if (OUT_KINDS.includes(b.kind) && left <= 0.001) {
    await db.query("UPDATE lots SET status = $2 WHERE id = $1", [lotId, b.kind]);
    await h.logChange(db, by, "lot", lotId, "status", now.status, b.kind, "No trays left");
  }
  await syncLot(db, lotId);
}

export function registerLotRoutes(app: FastifyInstance, h: Helpers) {
  const one = (db: Client, id: number) => db.query(`${h.lotsSql} WHERE lot.id = $1`, [id]).then((r) => r.rows[0]);

  /** Locks the lot and stops the save if someone changed it since the screen loaded it. */
  async function lockAndCheck(db: Client, lotId: number, expected: unknown) {
    await db.query("SELECT id FROM lots WHERE id = $1 FOR UPDATE", [lotId]);
    await checkVersion(db, "lots", "lot", lotId, expected);
  }

  // Transplant / upsize (any number of times; part of a lot can be split off).
  app.post<{ Params: { id: string }; Body: StepBody & { expected_version?: number } }>("/api/lots/:id/steps", async (req) => {
    const by = h.who(req);
    return h.inTransaction(async (db) => {
      await lockAndCheck(db, Number(req.params.id), req.body.expected_version);
      const id = await addStep(db, h, by, Number(req.params.id), req.body);
      return { lot: await one(db, Number(req.params.id)), transplanted: await one(db, id) };
    });
  });

  // Undo the latest step (a typo, usually). Only if nothing was logged after it.
  app.delete<{ Params: { id: string }; Querystring: { v?: string } }>("/api/lots/:id/steps/last", async (req) => {
    const by = h.who(req);
    const lotId = Number(req.params.id);
    return h.inTransaction(async (db) => {
      await lockAndCheck(db, lotId, req.query.v);
      const [st] = (await db.query("SELECT * FROM lot_steps WHERE lot_id = $1 ORDER BY step_no DESC LIMIT 1 FOR UPDATE", [lotId])).rows;
      if (!st) throw bad("This lot has no transplant to undo.");
      const [{ n }] = (await db.query("SELECT COUNT(*)::int AS n FROM lot_events WHERE lot_id = $1 AND stage = $2", [lotId, st.step_no])).rows;
      if (n > 0) throw bad("Trays were logged after this transplant. Remove those log lines first.");
      await db.query("DELETE FROM lot_steps WHERE id = $1", [st.id]);
      await h.logChange(db, by, "lot", lotId, null, null, null, `Transplant to ${st.to_size}s on ${st.done_on} removed`);
      await syncLot(db, lotId);
      return one(db, lotId);
    });
  });

  // Several lots at once (marked on the Lots screen): dump or pot up every tray left, move to
  // one place, or set one status. One transaction: either every lot saves or none do.
  app.post<{ Body: { action: "dumped" | "potted up" | "moved" | "status"; lots: { id: number; expected_version?: number }[];
    happened_on: string; location_id?: number | null; status?: string; notes?: string | null; loss_reason?: string | null } }>("/api/lots/bulk", async (req) => {
    const by = h.who(req);
    const b = req.body;
    if (!b.lots?.length) throw bad("Mark at least one lot.");
    if (!["dumped", "potted up", "moved", "status"].includes(b.action)) throw bad("Pick what to do.");
    if (b.action === "moved" && !b.location_id) throw bad("Pick where they moved to.");
    if (b.action === "status" && !b.status) throw bad("Pick the new status.");
    if (b.action !== "status" && !b.happened_on) throw bad("Pick the date.");
    if (b.action === "dumped") checkLossReason("dumped", null, b.loss_reason, b.notes);
    return h.inTransaction(async (db) => {
      const out = [];
      for (const x of [...b.lots].sort((p, q) => p.id - q.id)) {
        await lockAndCheck(db, x.id, x.expected_version);
        if (b.action === "status") {
          const [old] = (await db.query("SELECT status, saleable_on, needs_check FROM lots WHERE id = $1", [x.id])).rows;
          const saleableOn = b.status === "saleable" && !old.saleable_on ? (b.happened_on || new Date().toISOString().slice(0, 10)) : old.saleable_on;
          if (old.status !== b.status) await h.logChange(db, by, "lot", x.id, "status", old.status, b.status, b.notes);
          if (old.needs_check) await h.logChange(db, by, "lot", x.id, "needs_check", true, false, b.notes);
          await db.query("UPDATE lots SET status = $2, saleable_on = $3, needs_check = false, check_reason = NULL WHERE id = $1", [x.id, b.status, saleableOn]);
        } else if (b.action === "moved") {
          const now = await lotNow(db, x.id);
          if (Number(now.location_id) !== Number(b.location_id))
            await addEvent(db, h, by, x.id, { happened_on: b.happened_on, kind: "moved", location_id: Number(b.location_id), notes: b.notes ?? null });
        } else {
          const now = await lotNow(db, x.id);
          if (now.trays > 0.001) await addEvent(db, h, by, x.id, { happened_on: b.happened_on, kind: b.action, trays: now.trays, notes: b.notes ?? null,
            loss_reason: b.action === "dumped" ? b.loss_reason : null });
        }
        out.push(await one(db, x.id));
      }
      return out;
    });
  });

  // Tray log: shipped, dumped, potted up, moved, counted, other.
  app.post<{ Params: { id: string }; Body: EventBody & { expected_version?: number } }>("/api/lots/:id/events", async (req) => {
    const by = h.who(req);
    return h.inTransaction(async (db) => {
      await lockAndCheck(db, Number(req.params.id), req.body.expected_version);
      await addEvent(db, h, by, Number(req.params.id), req.body);
      return one(db, Number(req.params.id));
    });
  });

  app.delete<{ Params: { id: string; eventId: string }; Querystring: { v?: string } }>("/api/lots/:id/events/:eventId", async (req) => {
    const by = h.who(req);
    const lotId = Number(req.params.id);
    return h.inTransaction(async (db) => {
      await lockAndCheck(db, lotId, req.query.v);
      const [e] = (await db.query("SELECT * FROM lot_events WHERE id = $1 AND lot_id = $2", [Number(req.params.eventId), lotId])).rows;
      if (!e) throw Object.assign(new Error("Log line not found"), { statusCode: 404 });
      if (e.kind === "split off") throw bad("This line made another lot. Change that lot instead.");
      await db.query("DELETE FROM lot_events WHERE id = $1", [e.id]);
      await h.logChange(db, by, "lot", lotId, null, null, null, `Log line removed: ${e.kind}${e.trays !== null ? ` ${fmt(e.trays)} trays` : ""} on ${e.happened_on}`);
      await syncLot(db, lotId);
      return one(db, lotId);
    });
  });

  // Lots that look like the one being entered (same plant and size, started within 3 days).
  app.get<{ Querystring: { plant_id: string; started_on: string; size?: string } }>("/api/lots/similar", async (req) => {
    const q = req.query;
    if (!q.plant_id || !q.started_on) return [];
    return query(
      `${h.lotsSql} WHERE lot.plant_id = $1 AND lot.started_on BETWEEN $2::date - 3 AND $2::date + 3
         AND ($3::text IS NULL OR lot.initial_size = $3) ORDER BY lot.started_on DESC LIMIT 5`,
      [Number(q.plant_id), q.started_on, q.size || null]);
  });
}
