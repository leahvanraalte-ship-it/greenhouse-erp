// Order line status codes and colours, the same as Liner Sales (Plant List Reference,
// "Status formatting"; colours read from that workbook's formatting, Dec 16 2026).
// s, c, sp, tp, st and d come from the lots allotted to the line and its shipping (automatic);
// r (ready) once every allotted lot is saleable. f (crop failed) is set by hand and always wins. "-" = not started.

export type StatusCode = "s" | "tp" | "c" | "sp" | "d" | "f" | "-" | "st" | "r";

export const STATUSES: { code: StatusCode; label: string; bg: string; fg: string; auto: boolean }[] = [
  { code: "s", label: "Seeded", bg: "#D9E7FD", fg: "#1d2b1f", auto: true },
  { code: "c", label: "Cuttings stuck", bg: "#8EB6F8", fg: "#1d2b1f", auto: true },
  { code: "sp", label: "Split", bg: "#8EB6F8", fg: "#1d2b1f", auto: true },
  { code: "tp", label: "Transplanted", bg: "#8CB5F9", fg: "#1d2b1f", auto: true },
  { code: "d", label: "Done (shipped)", bg: "#34A853", fg: "#ffffff", auto: true },
  { code: "f", label: "Crop failed", bg: "#F28E86", fg: "#1d2b1f", auto: false },
  { code: "st", label: "Stock plants available", bg: "#B390F8", fg: "#1d2b1f", auto: true },
  { code: "r", label: "Ready (saleable)", bg: "#0070C0", fg: "#ffffff", auto: true },
  { code: "-", label: "Not started", bg: "transparent", fg: "#1d2b1f", auto: false },
];
export const STATUS = new Map(STATUSES.map((s) => [s.code as string, s]));

/**
 * The status to show: a hand-set f wins; otherwise the automatic
 * status from the allotted lots and shipments; otherwise whatever was typed (or imported).
 */
export function effectiveStatus(l: { status: string | null; auto_status?: string | null }): { code: string | null; auto: boolean } {
  const typed = (l.status ?? "").trim().toLowerCase() || null;
  if (typed && typed !== "-" && STATUS.has(typed) && !STATUS.get(typed)!.auto) return { code: typed, auto: false };
  if (l.auto_status) return { code: l.auto_status, auto: true };
  return { code: typed, auto: false };
}

/** Prop filter: seed includes "b" (both), cuttings includes "b". */
export function propMatches(filter: string, prop: string | null | undefined): boolean {
  if (!filter) return true;
  const p = (prop ?? "").trim().toLowerCase();
  if (filter === "s") return p === "s" || p === "b";
  if (filter === "c") return p === "c" || p === "b";
  return p === filter;
}
