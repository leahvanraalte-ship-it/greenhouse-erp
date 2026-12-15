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
    return plugs === null ? null : plugs * perPlug(line, lot.method);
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
