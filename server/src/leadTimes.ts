// Lead times on the server: loads the records (Lead Time Database history + finished lots),
// works out start-by dates for order lines, and lets people leave a record out.
import type { FastifyInstance, FastifyRequest } from "fastify";
import { query } from "./db.ts";
import {
  DEFAULT_LEAD_SETTINGS, calculateLeadTime, monthlyModels, normMethod, normSize, parsePlantName, recordHash, reversePlan,
  type LeadRecord, type LeadResult, type LeadSettings, type StartBy,
} from "../../shared/leadTime.ts";

export type LoadedRecord = LeadRecord & { ref: string; plantId: number | null; leaveOutReason: string | null; lotCode?: string };

const SPECIES_FALLBACK = "UNSPECIFIED";
export const FLEX_PLANNED_AS = "38";

/** Every record, with excluded ones marked. A lot already in the history (same RecordHash) is skipped. */
export async function loadLeadRecords(): Promise<LoadedRecord[]> {
  const [hist, lots, excl] = await Promise.all([
    query(`SELECT r.*, p.name AS plant_name FROM lead_time_records r LEFT JOIN plants p ON p.id = r.plant_id`),
    query(`SELECT lot.id, lot.lot_code, lot.plant_id, lot.plant_name_raw, p.name AS plant_name, lot.method, lot.initial_size, lot.upsize_size,
                  to_char(lot.started_on, 'YYYY-MM-DD') AS started_on, to_char(lot.saleable_on, 'YYYY-MM-DD') AS saleable_on,
                  (lot.saleable_on - lot.started_on) AS lead_days
           FROM lots lot LEFT JOIN plants p ON p.id = lot.plant_id
           WHERE lot.started_on IS NOT NULL AND lot.saleable_on IS NOT NULL AND lot.saleable_on <= CURRENT_DATE
             AND lot.saleable_on > lot.started_on AND lot.method IS NOT NULL
             AND COALESCE(NULLIF(lot.upsize_size, ''), NULLIF(lot.initial_size, '')) IS NOT NULL`),
    query(`SELECT ref, reason FROM lead_time_exclusions`),
  ]);
  const out = new Map(excl.map((e) => [e.ref as string, (e.reason as string | null) ?? ""]));
  const recs: LoadedRecord[] = [];
  const hashes = new Set<string>();
  for (const r of hist) {
    const ref = r.source_ref as string;
    const parts = r.plant_name ? parsePlantName(r.plant_name) : null;
    if (r.record_hash) hashes.add(String(r.record_hash).toLowerCase());
    recs.push({
      ref, id: ref, source: "history", plantId: r.plant_id, plant: r.plant_name ?? r.plant_name_raw,
      genus: parts?.genus ?? r.genus, species: parts?.species ?? (r.species || SPECIES_FALLBACK), cultivar: parts ? parts.cultivar : r.cultivar ?? "",
      method: r.method, size: r.effective_size, initialSize: r.initial_size,
      startedOn: iso(r.started_on), saleableOn: r.saleable_on ? iso(r.saleable_on) : null, leadDays: Number(r.lead_days),
      excluded: out.has(ref), leaveOutReason: out.get(ref) ?? null,
    });
  }
  for (const l of lots) {
    const size = normSize(l.upsize_size || l.initial_size);
    const lead = Number(l.lead_days);
    if (hashes.has(recordHash(l.plant_name_raw ?? l.plant_name ?? "", l.method, size, l.started_on, l.saleable_on, lead))) continue;
    const name = l.plant_name ?? l.plant_name_raw;
    const parts = name ? parsePlantName(name) : null;
    if (!parts) continue;
    const ref = `lot ${l.id}`;
    recs.push({
      ref, id: ref, source: "lot", plantId: l.plant_id, plant: name, lotCode: l.lot_code, ...parts,
      method: normMethod(l.method), size, initialSize: l.initial_size, startedOn: l.started_on, saleableOn: l.saleable_on, leadDays: lead,
      excluded: out.has(ref), leaveOutReason: out.get(ref) ?? null,
    });
  }
  return recs;
}

function iso(d: unknown): string {
  if (d instanceof Date) return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  return String(d).slice(0, 10);
}

/** Settings: the workbook's values, unless changed in app_settings.lead_time_settings (JSON). */
export async function leadSettings(): Promise<LeadSettings> {
  const [row] = await query("SELECT value FROM app_settings WHERE key = 'lead_time_settings'");
  if (!row) return DEFAULT_LEAD_SETTINGS;
  try { return { ...DEFAULT_LEAD_SETTINGS, ...JSON.parse(row.value) }; } catch { return DEFAULT_LEAD_SETTINGS; }
}

/** Order line prop code -> the propagation methods it could use. b = both (seed or cuttings). */
export function methodsForProp(p: string | null): string[] {
  if (p === "s") return ["Seed"];
  if (p === "c") return ["Cuttings"];
  if (p === "sp") return ["Split"];
  if (p === "b") return ["Seed", "Cuttings"];
  return ["Seed", "Cuttings", "Split"];
}

export type LineStartBy = { method: string; lastStart: string | null; working: number | null; grade: string; calc: string; month: number | null };

const slim = (r: LeadResult) => ({ ...r, contributors: [] });

/** Days before shipping to transplant into each size: median of past lots (transplant date to
 *  saleable date), once at least 5 lots of that size have both dates; otherwise 6 weeks. */
export const TRANSPLANT_DEFAULT_DAYS = 42;

export function registerLeadTimeRoutes(app: FastifyInstance, who: (req: FastifyRequest) => string) {
  app.get("/api/transplant-lead", async () => {
    const rows = await query<{ size: string; n: string; days: string }>(
      `SELECT upsize_size AS size, COUNT(*) AS n, percentile_cont(0.5) WITHIN GROUP (ORDER BY saleable_on - upsize_on) AS days
       FROM lots WHERE upsize_on IS NOT NULL AND saleable_on > upsize_on AND upsize_size IS NOT NULL GROUP BY upsize_size`);
    const out: Record<string, { days: number; n: number; fromHistory: boolean }> = {};
    for (const r of rows) if (Number(r.n) >= 5) out[r.size] = { days: Math.round(Number(r.days)), n: Number(r.n), fromHistory: true };
    return { bySize: out, defaultDays: TRANSPLANT_DEFAULT_DAYS };
  });

  /** Start-by date for every open order line, per method its prop code allows. */
  app.get("/api/start-by", async () => {
    const [recs, s, lines] = await Promise.all([
      loadLeadRecords(), leadSettings(),
      query(`SELECT l.id, l.prop_method, l.size, p.name AS plant, to_char(sh.target_date, 'YYYY-MM-DD') AS target_date
             FROM order_lines l JOIN shipments sh ON sh.id = l.shipment_id LEFT JOIN plants p ON p.id = l.plant_id
             WHERE NOT l.cancelled AND sh.status IS DISTINCT FROM 'shipped' AND l.plant_id IS NOT NULL`),
    ]);
    const models = new Map<string, LeadResult[]>();
    const out: Record<number, LineStartBy[]> = {};
    for (const l of lines) {
      const parts = parsePlantName(l.plant);
      if (!parts || !l.target_date) continue;
      // Millgrove FLEX has no size rank, so it is planned as 38s, the slowest size (Leah, Dec 15).
      const size = String(l.size).toUpperCase() === "FLEX" ? FLEX_PLANNED_AS : l.size;
      out[l.id] = methodsForProp(l.prop_method).map((method) => {
        const k = `${l.plant}|${method}|${size}`;
        let m = models.get(k);
        if (!m) models.set(k, (m = monthlyModels(recs, parts, method, size, s)));
        const r = reversePlan(m, l.target_date);
        return { method, lastStart: r.lastStart, working: r.working, grade: r.grade, calc: r.method, month: r.month };
      });
    }
    return out;
  });

  /** One plant, method and size: the reverse planner (with a need-by date) and the 12 monthly models. */
  app.get<{ Querystring: { plant: string; method: string; size: string; need_by?: string; month?: string } }>("/api/lead-times/lookup", async (req) => {
    const { plant, method, size, need_by, month } = req.query;
    const parts = parsePlantName(plant ?? "");
    if (!parts) throw Object.assign(new Error("Pick a plant."), { statusCode: 400 });
    const [recs, s] = await Promise.all([loadLeadRecords(), leadSettings()]);
    const monthly = monthlyModels(recs, parts, method, size, s);
    const plan: StartBy | null = need_by ? reversePlan(monthly, need_by) : null;
    const focus = Number(month) || plan?.month || null;
    const detail = focus ? calculateLeadTime(recs, { ...parts, method, size, month: focus }, s) : null;
    return {
      parts, settings: s, focusMonth: focus, plan: plan ? { ...plan, monthly: [] } : null,
      monthly: monthly.map(slim),
      detail: detail && { ...detail, contributors: detail.contributors.map((c) => ({ ...c, record: c.record as LoadedRecord })) },
    };
  });

  /** All records for one plant's genus (what could ever contribute), including left-out ones. */
  app.get<{ Querystring: { genus?: string } }>("/api/lead-times/records", async (req) => {
    const g = (req.query.genus ?? "").toLowerCase();
    const recs = await loadLeadRecords();
    const list = g ? recs.filter((r) => r.genus.toLowerCase() === g) : recs;
    return {
      total: recs.length, history: recs.filter((r) => r.source === "history").length, lots: recs.filter((r) => r.source === "lot").length,
      leftOut: recs.filter((r) => r.excluded).length,
      records: list.sort((a, b) => a.plant.localeCompare(b.plant) || a.startedOn.localeCompare(b.startedOn)),
    };
  });

  /** Leave a record out of the calculations, or put it back. */
  app.put<{ Body: { ref: string; leave_out: boolean; reason?: string } }>("/api/lead-times/leave-out", async (req) => {
    const by = who(req);
    const { ref, leave_out, reason } = req.body;
    if (!/^(LTD|lot) /.test(ref ?? "")) throw Object.assign(new Error("Unknown record"), { statusCode: 400 });
    if (leave_out) {
      await query(`INSERT INTO lead_time_exclusions (ref, reason, created_by) VALUES ($1,$2,$3)
                   ON CONFLICT (ref) DO UPDATE SET reason = EXCLUDED.reason, created_by = EXCLUDED.created_by, created_at = now()`, [ref, reason || null, by]);
    } else {
      await query("DELETE FROM lead_time_exclusions WHERE ref = $1", [ref]);
    }
    await query(`INSERT INTO change_log (changed_by, entity, entity_id, field, old_value, new_value, reason)
                 VALUES ($1, 'lead_time_record', 0, $2, $3, $4, $5)`, [by, ref, leave_out ? "used" : "left out", leave_out ? "left out" : "used", reason || null]);
    return { ok: true };
  });
}
