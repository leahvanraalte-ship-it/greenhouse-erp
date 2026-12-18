// Counting plants and plugs.
//   A lot holds plants:   trays x cells x seeds (or cuttings) per cell x expected take %.
//   An order needs plants: plugs x plants per plug (#/ in Plant List Reference, by size).
// So one lot can feed a 38s order at 2 per and a 72s order at 1 per, and it adds up.
import { num, type Lot, type OrderLine } from "./api.ts";
import { lotTrays } from "../../shared/plugProgram.ts";

export const cellsOf = (size: string | null | undefined) => (size && /^\d+$/.test(size) ? Number(size) : null);
export const r1 = (n: number) => Math.round(n * 10) / 10;

type LineInfo = Pick<OrderLine, "id" | "size" | "per_seed" | "per_cutting" | "qty_plugs">;

/** Plants per finished plug for an order line, for a lot grown from seed or from cuttings/splits. */
export function perPlug(line: Pick<OrderLine, "per_seed" | "per_cutting"> | undefined, method: string | null): number {
  if (!line) return 1;
  const seed = num(line.per_seed), cut = num(line.per_cutting);
  return (method === "seed" ? seed ?? cut : cut ?? seed) || 1;
}

/** Seeds or cuttings per cell of a lot, as it stands now. */
export const lotPerCell = (lot: Lot) => num(lot.current_per_cell ?? lot.per_cell) || 1;

/**
 * Plants one plug of an order uses from a lot. Normally the order's #/ per plug.
 * Millgrove 72s can go 2 or 3 plugs per gallon (per_unit): then each gallon takes per_unit plugs,
 * i.e. per_unit x the lot's per cell, or the #/ if that's more (the goal is always to reach the #/).
 */
export function plantsPerUnit(line: Pick<OrderLine, "per_seed" | "per_cutting"> | undefined, lot: Lot, perUnit = 1): number {
  const need = perPlug(line, lot.method);
  return perUnit > 1 ? Math.max(need, lotPerCell(lot) * perUnit) : need;
}

/** Plants a lot is expected to give (null when the tray size isn't a cell count). */
export function lotPlants(lot: Lot): number | null {
  // Current size, trays and plants per plug come from the lot's transplant steps and tray log.
  const cells = cellsOf(lot.current_size ?? lot.upsize_size ?? lot.initial_size);
  if (!cells) return null;
  return r1(lotTrays(lot) * cells * (num(lot.current_per_cell ?? lot.per_cell) || 1) * (Number(lot.take_pct ?? 100) / 100));
}

/** Plants used by one allocation (null = the whole lot, set aside with no count). */
export function allocPlants(lot: Lot, a: Lot["allocations"][number], lines: Map<number, LineInfo>): number | null {
  if (a.order_line_id) {
    const line = lines.get(a.order_line_id);
    const plugs = num(a.plugs) ?? (num(a.trays) !== null && cellsOf(line?.size) ? Number(a.trays) * cellsOf(line!.size)! : null);
    return plugs === null ? null : plugs * plantsPerUnit(line, lot, Number(a.per_unit) || 1);
  }
  return num(a.plants);
}

/** Plants of a lot not given to anything yet. null = whole lot set aside, or size unknown. */
export function sparePlants(lot: Lot, lines: Map<number, LineInfo>): number | null {
  const total = lotPlants(lot);
  if (total === null) return null;
  let used = 0;
  for (const a of lot.allocations) {
    const p = allocPlants(lot, a, lines);
    if (p === null) return null;
    used += p;
  }
  return r1(total - used);
}

/** Plugs of an order line that a lot's plants can make. */
export const plugsFromPlants = (plants: number, line: LineInfo, method: string | null) => Math.floor(plants / perPlug(line, method));

export const fmtInt = (n: number | null | undefined) => (n === null || n === undefined ? "" : Math.round(n).toLocaleString("en-US"));

// People think in trays and plugs, not plants, so screens turn plant counts back into
// trays of the lot's current size (allowing for expected germination or rooting).

/** Plants one tray of this lot is expected to give (null when the size isn't a cell count). */
export function plantsPerTray(lot: Lot): number | null {
  const cells = cellsOf(lot.current_size ?? lot.upsize_size ?? lot.initial_size);
  if (!cells) return null;
  return cells * (num(lot.current_per_cell ?? lot.per_cell) || 1) * (Number(lot.take_pct ?? 100) / 100);
}

/** Plants -> trays of this lot (rounded to a tenth). */
export function traysOf(lot: Lot, plants: number | null): number | null {
  const per = plantsPerTray(lot);
  return per && plants !== null ? r1(plants / per) : null;
}

/** Plugs an order line still needs from lots: ordered, minus shipped, minus already allotted. */
export function stillNeeds(l: Pick<OrderLine, "qty_plugs" | "shipped_plugs" | "plugs_covered">): number {
  return Math.max(0, l.qty_plugs - (Number(l.shipped_plugs) || 0) - (Number(l.plugs_covered) || 0));
}

/** Plugs not shipped yet. */
export function unshipped(l: Pick<OrderLine, "qty_plugs" | "shipped_plugs">): number {
  return Math.max(0, l.qty_plugs - (Number(l.shipped_plugs) || 0));
}
