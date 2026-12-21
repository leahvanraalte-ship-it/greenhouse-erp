// The Plug Program grid: one row per plant and size, one column per shipment.
// Used by the screen and by the Excel export, so both always show the same numbers.
import { matchesSearch } from "./search.ts";
import { propMatches } from "./statuses.ts";

export type GridLine = {
  id: number; shipment_id: number; customer: string; customer_kind: string; target_date: string;
  plant: string | null; size: string; qty_plugs: number; status: string | null; production_notes: string | null;
  prop_method?: string | null; plant_prop?: string | null; auto_status?: string | null; row_version?: number;
  cancelled: boolean; trays_needed: string | null; trays_covered: string;
};

export type GridColumn = { shipment_id: number; customer: string; customer_kind: string; target_date: string; plugs: number; trays: number };

export type GridCell = { line: GridLine; need: number | null };

export type GridRow = {
  key: string; plant: string; genus: string; size: string; prop: string | null;
  cells: Map<number, GridCell[]>; // by shipment_id (a plant can appear twice on one shipment)
  plugs: number; traysNeeded: number | null; traysOnFloor: number; traysToStart: number | null;
};

/** A lot still on the floor (growing or saleable). forMillgrove = grown for Millgrove's own needs. */
export type FloorLot = { plant: string | null; size: string | null; trays: number; forMillgrove: boolean };

export type Grid = { columns: GridColumn[]; groups: { genus: string; rows: GridRow[] }[]; plugs: number; traysNeeded: number; traysOnFloor: number; traysToStart: number };

export type GridOptions = {
  millgrove: boolean; fromMonth?: string; toMonth?: string; search?: string; prop?: string;
  /** Exact ship-date range (YYYY-MM-DD, both ends included). */
  fromDate?: string; toDate?: string;
  /** Only these shipments ("Show selected orders"). */
  shipments?: Set<number> | null;
};

const n = (v: string | number | null | undefined) => (v === null || v === undefined || v === "" ? null : Number(v));

export function buildGrid(lines: GridLine[], floor: FloorLot[], opt: GridOptions): Grid {
  const q = opt.search ?? "";
  const kept = lines.filter((l) =>
    !l.cancelled &&
    (opt.millgrove || l.customer_kind !== "internal") &&
    (!opt.fromMonth || l.target_date.slice(0, 7) >= opt.fromMonth) &&
    (!opt.toMonth || l.target_date.slice(0, 7) <= opt.toMonth) &&
    (!opt.fromDate || l.target_date.slice(0, 10) >= opt.fromDate) &&
    (!opt.toDate || l.target_date.slice(0, 10) <= opt.toDate) &&
    (!opt.shipments || opt.shipments.has(l.shipment_id)) &&
    matchesSearch(q, l.plant, l.size, l.customer, l.production_notes, l.prop_method || l.plant_prop) &&
    propMatches(opt.prop ?? "", (l.prop_method ?? "").trim() || l.plant_prop));

  const cols = new Map<number, GridColumn>();
  const rows = new Map<string, GridRow>();
  for (const l of kept) {
    const need = n(l.trays_needed);
    let c = cols.get(l.shipment_id);
    if (!c) cols.set(l.shipment_id, (c = { shipment_id: l.shipment_id, customer: l.customer, customer_kind: l.customer_kind, target_date: l.target_date, plugs: 0, trays: 0 }));
    c.plugs += l.qty_plugs;
    c.trays += need ?? 0;

    const plant = l.plant ?? "(no plant)";
    const key = `${plant}|${l.size}`;
    let r = rows.get(key);
    if (!r) rows.set(key, (r = { key, plant, genus: plant.split(/[\s-]/)[0], size: l.size, prop: null, cells: new Map(), plugs: 0, traysNeeded: null, traysOnFloor: 0, traysToStart: null }));
    r.cells.set(l.shipment_id, [...(r.cells.get(l.shipment_id) ?? []), { line: l, need }]);
    r.plugs += l.qty_plugs;
    const pm = (l.prop_method ?? "").trim();
    if (pm && !(r.prop ?? "").split(", ").includes(pm)) r.prop = r.prop ? `${r.prop}, ${pm}` : pm;
    if (need !== null) r.traysNeeded = (r.traysNeeded ?? 0) + need;
    r.traysOnFloor += n(l.trays_covered) ?? 0;
  }

  // Trays on the floor: lots linked to the row's order lines (counted above), plus lots
  // of the same plant and tray size not linked to an order. Millgrove (FLEX) rows count
  // the lots grown for Millgrove instead, whatever their tray size.
  const floorBy = new Map<string, number>();
  for (const f of floor) {
    const key = `${f.plant ?? "(no plant)"}|${f.forMillgrove ? "FLEX" : f.size}`;
    floorBy.set(key, (floorBy.get(key) ?? 0) + f.trays);
  }
  for (const r of rows.values()) {
    r.traysOnFloor += floorBy.get(r.key) ?? 0;
    if (r.traysNeeded !== null) r.traysToStart = Math.max(0, r.traysNeeded - r.traysOnFloor);
  }

  const columns = [...cols.values()].sort((a, b) => a.target_date.localeCompare(b.target_date) || a.customer.localeCompare(b.customer));
  const byGenus = new Map<string, GridRow[]>();
  for (const r of [...rows.values()].sort((a, b) => a.plant.localeCompare(b.plant) || sizeOrder(a.size) - sizeOrder(b.size))) {
    byGenus.set(r.genus, [...(byGenus.get(r.genus) ?? []), r]);
  }
  const groups = [...byGenus.entries()].map(([genus, rs]) => ({ genus, rows: rs }));
  const all = [...rows.values()];
  return {
    columns, groups,
    plugs: all.reduce((s, r) => s + r.plugs, 0),
    traysNeeded: all.reduce((s, r) => s + (r.traysNeeded ?? 0), 0),
    traysOnFloor: all.reduce((s, r) => s + r.traysOnFloor, 0),
    traysToStart: all.reduce((s, r) => s + (r.traysToStart ?? 0), 0),
  };
}

const sizeOrder = (s: string) => (/^\d+$/.test(s) ? Number(s) : 9999);

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** "2027-03-08" -> "Mar 8" */
export const shortDate = (d: string) => `${MONTHS[Number(d.slice(5, 7)) - 1]} ${Number(d.slice(8, 10))}`;

const ACTIVE = ["growing", "saleable"];

type LotIn = {
  plant: string | null; initial_size: string | null; upsize_size: string | null; status: string;
  flats: string | number | null; upsize_flats: string | number | null; trays_remaining: string | number | null;
  // From the lot's transplant steps and tray log (when the lot came from LOTS_SQL).
  current_size?: string | null; current_trays?: string | number | null;
  allocations: { label: string; trays: string | number | null; order_line_id: number | null }[];
};

/** Trays a lot has now: the recorded count if there is one, else what was started (or upsized). */
export function lotTrays(t: LotIn): number {
  // Trays at the latest transplant step, less what the tray log says has gone since.
  if (t.current_trays !== undefined && t.current_trays !== null) return Math.max(0, n(t.current_trays) ?? 0);
  return n(t.trays_remaining) || (t.upsize_size ? n(t.upsize_flats) : null) || n(t.flats) || 0;
}

/**
 * Lots on the floor that are NOT linked to an order line (those are counted through
 * the line itself). internal = names of Millgrove-type customers.
 */
export function floorLots(lots: LotIn[], internal: Set<string>): FloorLot[] {
  const out: FloorLot[] = [];
  for (const t of lots) {
    if (!ACTIVE.includes(t.status)) continue;
    const size = t.current_size ?? t.upsize_size ?? t.initial_size;
    const linked = t.allocations.filter((a) => a.order_line_id);
    const loose = t.allocations.filter((a) => !a.order_line_id);
    if (!t.allocations.length) { out.push({ plant: t.plant, size, trays: lotTrays(t), forMillgrove: false }); continue; }
    for (const a of loose) {
      // A loose link with no tray count holds whatever the linked lines don't.
      const trays = n(a.trays) ?? (linked.length ? 0 : lotTrays(t) / loose.length);
      out.push({ plant: t.plant, size, trays, forMillgrove: internal.has(a.label) });
    }
  }
  return out;
}
