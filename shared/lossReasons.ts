/**
 * Why trays were dumped or lost. Every "dumped" line in a lot's tray log carries one,
 * so we can later see what we lose most to (disease, pests, weather, no take ...).
 * The values are stored in lot_events.loss_reason (migration 021 checks them):
 * add a new reason here AND in a new migration.
 */
export const LOSS_REASONS = [
  { value: "disease", label: "Disease", keys: "d" },
  { value: "pests", label: "Pest damage", keys: "p" },
  { value: "heat or cold", label: "Heat or cold damage", keys: "h c w" },
  { value: "no take", label: "Didn't root or germinate", keys: "r g n" },
  { value: "cleanup", label: "Cleanup cull", keys: "c" },
  { value: "other", label: "Other (say why in the notes)", keys: "o" },
] as const;

export type LossReason = (typeof LOSS_REASONS)[number]["value"];

export const LOSS_REASON_VALUES: readonly string[] = LOSS_REASONS.map((r) => r.value);

/** Short text for the tray log, e.g. "Pest damage". */
export const lossReasonText = (v: string | null | undefined) =>
  v ? (LOSS_REASONS.find((r) => r.value === v)?.label.replace(/ \(say why in the notes\)$/, "") ?? v) : "";
