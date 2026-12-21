// Talks to the app server. The browser's sign-in cookie says who is making each change.
import { signedOut } from "./auth.ts";
export { currentUser } from "./auth.ts";

export type Lists = {
  users: { id: number; name: string; role: string; pesticide_licence: boolean }[];
  plants: { id: number; name: string; code: string | null; is_native: boolean; category: string | null; prop: string | null; take_seed_pct: string | null; take_cutting_pct: string | null; needs_review?: boolean }[];
  plantAliases: { alias: string; plant_id: number }[];
  plantSizes: { plant_id: number; size: string; per_seed: string | null; per_cutting: string | null }[];
  plantMethods: { id: number; plant_id: number; kind: string; tray_size: string; seeds_per_cell: string }[];
  settings: Record<string, string>;
  customers: { id: number; name: string; kind: "customer" | "internal" | "marker"; needs_review?: boolean }[];
  suppliers: { id: number; code: string; full_name: string }[];
  /** Includes switched-off places, so old records can still show them; pick lists use activeLocations(). */
  locations: { id: number; code: string; kind: string; holds_plugs: boolean; active: boolean }[];
};
export const activeLocations = (lists: Lists) => lists.locations.filter((l) => l.active);

/** One row of the Locations tab. */
export type LocationRow = {
  id: number; row_version: number; code: string; kind: string; holds_plugs: boolean; notes: string | null; active: boolean; last_sprayed: string | null;
};

/** The Millgrove page: one row per plant for the season, and Millgrove's order lines for its months. */
export type MillgrovePlant = {
  id: number; row_version: number; season: number; plant_id: number; product: string; per_plug: string | null; plant: string; genus: string; category: string | null;
  est_qty: number | null; est_word: string | null; planning_notes: string | null; production_notes: string | null; supplier_note: string | null;
  prop: string | null; per_seed: string | null; per_cutting: string | null;
};
export type MillgroveView = { season: number; months: string[]; plants: MillgrovePlant[]; lines: OrderLine[]; seasons: number[] };

export type OrderLine = {
  id: number; row_version: number; shipment_version: number; shipment_id: number; customer_id: number; customer: string; customer_kind: string;
  target_date: string; date_kind: string; date_note: string | null; shipment_status: string;
  plant_id: number | null; plant: string | null; size: string; prop_method: string | null; qty_plugs: number;
  status: string | null; production_notes: string | null; supplier: string | null; supplier_month: string | null;
  cancelled: boolean; auto_status: string | null; plant_prop?: string | null; shipped_plugs: string; last_shipped_on: string | null; trays_needed: string | null; trays_covered: string; plugs_covered: string; per_seed: string | null; per_cutting: string | null; changes: string;
  changed_from?: number | null; changed_at?: string | null; changed_by?: string | null; millgrove_row_id?: number | null; millgrove_product?: string | null;
};

/** Growing info for one plant (numbers come back from the database as text). */
export type GrowingInfo = {
  plant_id: number; ph_min: string | null; ph_max: string | null; ec_min: string | null; ec_max: string | null;
  day_temp_min: string | null; day_temp_max: string | null; night_temp_min: string | null; night_temp_max: string | null;
  light: string[]; zone_min: string | null; zone_max: string | null; notes: string | null; source: string | null;
  updated_by: string | null; updated_at: string; row_version: number;
};
export type GrowingChange = { changed_by: string; changed_at: string; field: string; old_value: string | null; new_value: string | null };
export type Allocation = { id: number; trays: string | null; plugs: string | null; plants: string | null; per_unit?: string | number | null; order_line_id: number | null; customer_id: number | null; label: string };

export type Lot = {
  id: number; row_version: number; lot_code: string; plant_id: number | null; plant: string | null; plant_code?: string | null; started_on: string | null; method: string | null;
  supplier: string | null; supplier_month: string | null; initial_size: string | null; upsize_size: string | null;
  flats: string | null; upsize_flats: string | null; per_cell: string | null; trays_remaining: string | null; saleable_on: string | null;
  location_id: number | null; location: string | null; status: string; needs_check: boolean; check_reason: string | null; intended_customer: string | null; take_pct: string; notes: string | null;
  allocations: Allocation[]; changes: string;
  // From the transplant steps and the tray log (server/src/lots.ts).
  current_size: string | null; current_trays: string; current_per_cell: string | null; transplanted: boolean; stage: number;
  start_per_cell: string | null; parent_lot_id: number | null; parent_lot: string | null; source_ref: string | null; created_by: string | null;
  steps: LotStep[]; events: LotEvent[];
};

export type LotStep = {
  id: number; step_no: number; done_on: string; from_size: string | null; to_size: string; trays_used: number | null; trays: number;
  per_cell: number | null; location: string | null; notes: string | null; by: string | null;
};
export type LotEvent = {
  id: number; happened_on: string; kind: string; stage: number; trays: number | null; trays_change: number; location: string | null;
  related_lot: string | null; loss_reason: string | null; notes: string | null; by: string | null; for: string | null;
};

export type TaskKind = "seeding" | "cuttings" | "splitting" | "transplanting";
export type Task = {
  id: number; row_version: number; kind: TaskKind; status: "planned" | "done" | "cancelled"; plant_id: number; plant: string; size: string | null;
  trays: string | null; per_cell: string | null; planned_for: string | null; supplier_id: number | null; supplier: string | null;
  supplier_month: string | null; order_line_id: number | null; customer_id: number | null; source_lot_id: number | null;
  source_lot: string | null; source_size: string | null; lot_id: number | null; lot_code: string | null; notes: string | null; covers: string | null; internal_plants: string | null;
  for_label: string | null; created_by: string | null; done_at: string | null; done_by: string | null;
};

export type HistoryRow = { changed_at: string; changed_by: string; field: string | null; old_value: string | null; new_value: string | null; reason: string | null };

// ---------- lead times ----------

export type PlantAlias = {
  id: number; alias: string; plant_id: number; kind: "former name" | "spelling" | "synonym"; source: string | null; approved_on: string | null; approved_by: string | null;
  notes: string | null; active: boolean; deactivated_on: string | null; deactivated_by: string | null; deactivated_reason: string | null;
};
export type PlantNames = { names: PlantAlias[]; counts: { plant_id: number; order_lines: string; lots: string; lead_records: string }[]; merged: { id: number; name: string; merged_into: number }[];
  formerCodes: { code: string; plant_id: number; retired_on: string; retired_by: string | null }[] };

export type TransplantLead = { bySize: Record<string, { days: number; n: number; fromHistory: boolean }>; defaultDays: number };

export type LineStartBy = { method: string; lastStart: string | null; working: number | null; grade: string; calc: string; month: number | null };
export type LeadRecordRow = {
  ref: string; source: "history" | "lot"; plant: string; plantId: number | null; lotCode?: string; genus: string; species: string; cultivar: string;
  method: string; size: string; initialSize: string | null; startedOn: string; saleableOn: string | null; leadDays: number; excluded: boolean; leaveOutReason: string | null;
};
export type LeadResultRow = {
  target: { genus: string; species: string; cultivar: string; method: string; size: string; month: number };
  exactCount: number; contributingCount: number; effectiveWeighted: number; statisticalN: number; average: number; calcSD: number;
  premium: number; finalSD: number; working: number; grade: string; method: string; status: string;
  contributors: { record: LeadRecordRow; weight: number; exact: boolean }[];
};
export type LeadPlan = { ok: boolean; lastStart: string | null; needBy: string; projected: string | null; working: number | null; average: number | null; allowance: number | null; grade: string; method: string; month: number | null; guidance: string };
export type LeadLookup = { parts: { genus: string; species: string; cultivar: string }; settings: Record<string, unknown>; focusMonth: number | null; plan: LeadPlan | null; monthly: LeadResultRow[]; detail: LeadResultRow | null };
export type LeadRecords = { total: number; history: number; lots: number; leftOut: number; records: LeadRecordRow[] };

/** The start-by to act on for a line: the earliest date among the methods its prop code allows. */
export function firstStartBy(list: LineStartBy[] | undefined): LineStartBy | null {
  const ok = (list ?? []).filter((x) => x.lastStart);
  ok.sort((a, b) => a.lastStart!.localeCompare(b.lastStart!));
  return ok[0] ?? null;
}

async function call<T>(method: string, url: string, body?: unknown): Promise<T> {
  const res = await fetch(url, {
    method,
    headers: body === undefined ? undefined : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  // Someone else changed it first: reload every screen so people see the latest.
  if (res.status === 409) window.dispatchEvent(new Event("app-refresh"));
  if (res.status === 401) signedOut();
  if (!res.ok) throw new Error(data.message ?? data.error ?? `Something went wrong (${res.status})`);
  return data as T;
}

/** One plug season (Sept 1 to Aug 31) as the Seasons tab shows it. */
export type SeasonRow = {
  start_year: number; label: string; start: string; end: string; current: boolean; ended: boolean;
  order_lines: number; plugs_ordered: number; plugs_shipped: number; open_lines: number; lots: number; open_lots: number;
  closed_at: string | null; closed_by: string | null; notes: string | null;
};
export type SeasonTotals = { name: string; ordered: number; shipped: number };
export type SeasonSummary = {
  season: string; closed_on: string; closed_by: string; plugs_ordered: number; plugs_shipped: number; lots: number; trays_dumped: number;
  carried_forward: { order_lines: number; lots: number; tasks: number };
  inventory?: { lots_counted: number; lots_not_counted: number; trays_in_app: number; trays_counted: number; differences: { lot_code: string; plant: string; before: number; counted: number }[] };
  customers: SeasonTotals[]; varieties: SeasonTotals[]; genera: SeasonTotals[];
};
export type LooseEnds = {
  lines: { id: number; customer: string; target_date: string; plant: string; size: string; qty_plugs: number; shipped: number }[];
  lots: { id: number; lot_code: string; plant: string; status: string; size: string; trays: number; location: string | null;
    count: { before: number; counted: number; by: string; on: string; inventory?: string } | null }[];
  tasks: { id: number; kind: string; planned_for: string; plant: string; size: string | null; trays: number | null }[];
};

export type Inventory = {
  id: number; kind: "end of season" | "winter" | "other"; start_year: number; season: string; name: string; started_on: string; started_by: string;
  finished_at: string | null; finished_by: string | null; notes: string | null;
  counted: number; not_counted: number; differences: number; difference_trays: number;
};
export type InventoryLot = {
  id: number; row_version: number; lot_code: string; plant: string; plant_id: number; status: string; size: string; trays: number;
  location: string | null; location_id: number | null; started_on: string | null; season: string;
  count: { before: number; counted: number; by: string; on: string } | null; allotted: string[];
};

// ---------- backups (server/src/backupCore.ts) ----------
export type BackupFile = { name: string; size: number; modified: string; kind: "nightly" | "manual" | "before-restore" };
export type BackupLog = { at: string; kind: "nightly" | "manual" | "before-restore" | "test" | "restore"; ok: boolean; file?: string; size?: number; by?: string; message?: string; counts?: Record<string, number> };
export type BackupProblem = { level: "bad" | "warn"; text: string; fix: string };
export type BackupHealth = { status: "ok" | "warn" | "bad"; problems: BackupProblem[]; newest: BackupFile | null; lastTest: BackupLog | null; freeBytes: number | null };
export type BackupsView = { folder: string; files: BackupFile[]; log: BackupLog[]; health: BackupHealth };

export const api = {
  backups: () => call<BackupsView>("GET", "/api/backups"),
  backupHealth: () => call<{ status: BackupHealth["status"]; problems: number }>("GET", "/api/backups/health"),
  backupNow: () => call<BackupLog>("POST", "/api/backups/run"),
  testBackup: (file: string) => call<BackupLog & { live?: Record<string, number> }>("POST", "/api/backups/test", { file }),
  restoreBackup: (file: string, confirm: string) => call<BackupLog & { safety?: string }>("POST", "/api/backups/restore", { file, confirm }),
  locations: () => call<LocationRow[]>("GET", "/api/locations"),
  addLocations: (body: { codes: string; kind: string; holds_plugs: boolean; notes: string }) => call<{ added: string[] }>("POST", "/api/locations", body),
  updateLocation: (id: number, body: object) => call<{ ok: boolean }>("PATCH", `/api/locations/${id}`, body),
  lists: () => call<Lists>("GET", "/api/lists"),
  seasons: () => call<SeasonRow[]>("GET", "/api/seasons"),
  looseEnds: (y: number) => call<LooseEnds>("GET", `/api/seasons/${y}/loose-ends`),
  seasonSummary: (y: number) => call<SeasonSummary | null>("GET", `/api/seasons/${y}/summary`),
  closeSeason: (y: number, notes: string, without_full_count: boolean) =>
    call<{ ok: boolean; summary: SeasonSummary; saved_to: string | null }>("POST", `/api/seasons/${y}/close`, { notes, without_full_count }),
  inventories: () => call<Inventory[]>("GET", "/api/inventories"),
  inventory: (id: number) => call<{ inventory: Inventory; lots: InventoryLot[] }>("GET", `/api/inventories/${id}`),
  newInventory: (kind: string, start_year: number) => call<Inventory>("POST", "/api/inventories", { kind, start_year }),
  countLot: (inventoryId: number, lot_id: number, trays: string) => call<{ before: number; counted: number }>("POST", `/api/inventories/${inventoryId}/count`, { lot_id, trays }),
  finishInventory: (id: number, finished: boolean) => call("POST", `/api/inventories/${id}/finish`, { finished }),
  reopenSeason: (y: number, reason: string) => call("POST", `/api/seasons/${y}/reopen`, { reason }),
  orderLines: () => call<OrderLine[]>("GET", "/api/order-lines"),
  updateOrderLine: (id: number, body: object) => call<OrderLine>("PATCH", `/api/order-lines/${id}`, body),
  updateShipment: (id: number, body: object) => call("PATCH", `/api/shipments/${id}`, body),
  lots: () => call<Lot[]>("GET", "/api/lots"),
  createLot: (body: object) => call<Lot>("POST", "/api/lots", body),
  updateLot: (id: number, body: object) => call<Lot>("PATCH", `/api/lots/${id}`, body),
  addStep: (id: number, body: object) => call<{ lot: Lot; transplanted: Lot }>("POST", `/api/lots/${id}/steps`, body),
  undoStep: (id: number, v?: number) => call<Lot>("DELETE", `/api/lots/${id}/steps/last${v ? `?v=${v}` : ""}`),
  shipOrder: (shipmentId: number, body: object) => call<{ status: string; report: { line: string; plugs: number; lots: string[]; notFromLots: number }[] }>("POST", `/api/shipments/${shipmentId}/ship`, body),
  addEvent: (id: number, body: object) => call<Lot>("POST", `/api/lots/${id}/events`, body),
  bulkLots: (body: object) => call<Lot[]>("POST", "/api/lots/bulk", body),
  removeEvent: (id: number, eventId: number, v?: number) => call<Lot>("DELETE", `/api/lots/${id}/events/${eventId}${v ? `?v=${v}` : ""}`),
  similarLots: (plantId: number, startedOn: string, size: string) =>
    call<Lot[]>("GET", `/api/lots/similar?plant_id=${plantId}&started_on=${startedOn}&size=${encodeURIComponent(size)}`),
  allocate: (body: object) => call("POST", "/api/allocations", body),
  saveSettings: (body: object) => call("PUT", "/api/settings", body),
  updatePlant: (id: number, body: object) => call("PATCH", `/api/plants/${id}`, body),
  saveMethod: (body: object) => call("POST", "/api/plant-methods", body),
  millgrove: (season?: number) => call<MillgroveView>("GET", `/api/millgrove${season ? `?season=${season}` : ""}`),
  saveMillgrovePlant: (body: { season: number; plant_id: number; row_id?: number; est?: string; planning_notes?: string; production_notes?: string; supplier_note?: string; expected_version?: number }) => call<{ id: number; row_version: number }>("PUT", "/api/millgrove/plant", body),
  saveMillgroveAmount: (body: { season: number; plant_id: number; row_id?: number; month: string; qty: string; expected_version?: number }) => call("PUT", "/api/millgrove/amount", body),
  millgroveDealt: (order_line_id: number) => call("POST", "/api/millgrove/dealt", { order_line_id }),
  savePerPlug: (body: { plant_id: number; size: string; method: string; per: number | null }) => call("PUT", "/api/plant-sizes", body),
  savePlantList: (id: number, body: { prop?: string; category?: string }) => call("PUT", `/api/plants/${id}/plant-list`, body),
  setAllocation: (body: object) => call<{ ok: boolean; row_version: number }>("PUT", "/api/allocations/set", body),
  tasks: () => call<Task[]>("GET", "/api/tasks"),
  createTask: (body: object) => call<Task>("POST", "/api/tasks", body),
  updateTask: (id: number, body: object) => call<Task>("PATCH", `/api/tasks/${id}`, body),
  taskDone: (id: number, body: object) => call<Lot>("POST", `/api/tasks/${id}/done`, body),
  startBy: () => call<Record<number, LineStartBy[]>>("GET", "/api/start-by"),
  plantNames: () => call<PlantNames>("GET", "/api/plant-names"),
  addPlantName: (body: { plant_id: number; alias: string; kind: string; notes?: string | null }) => call<{ ok: boolean }>("POST", "/api/plant-names", body),
  updatePlantName: (id: number, body: { kind?: string; notes?: string | null; active?: boolean; reason?: string | null }) => call<{ ok: boolean }>("PATCH", `/api/plant-names/${id}`, body),
  mergePlant: (id: number, body: { into: number; kind: string; reason?: string }) => call<{ ok: boolean; moved: string[] }>("POST", `/api/plants/${id}/merge`, body),
  fixPlant: (id: number, body: { name?: string; code?: string; needs_review?: boolean; is_native?: boolean }) => call<{ ok: boolean }>("PATCH", `/api/plants/${id}`, body),
    growingInfo: (plantId: number) => call<{ info: GrowingInfo | null; history: GrowingChange[] }>("GET", `/api/plants/${plantId}/growing-info`),
  allGrowingInfo: () => call<{ rows: GrowingInfo[] }>("GET", "/api/growing-info"),
  saveGrowingInfo: (plantId: number, body: object) => call<{ changed: number; row_version: number | null }>("PUT", `/api/plants/${plantId}/growing-info`, body),
  fixCustomer: (id: number, body: { name?: string; needs_review?: boolean }) => call<{ ok: boolean }>("PATCH", `/api/customers/${id}`, body),
  addPlant: (body: { name: string; is_native?: boolean }) => call<{ id: number; name: string }>("POST", "/api/plants", body),
  addCustomer: (body: { name: string }) => call<{ id: number; name: string }>("POST", "/api/customers", body),
  createOrder: (body: object) => call<{ shipment_id: number; new_shipment: boolean; line_ids: number[] }>("POST", "/api/orders", body),
  transplantLead: () => call<TransplantLead>("GET", "/api/transplant-lead"),
  leadLookup: (q: { plant: string; method: string; size: string; need_by?: string; month?: number }) =>
    call<LeadLookup>("GET", `/api/lead-times/lookup?${new URLSearchParams(Object.entries(q).filter(([, v]) => v !== undefined && v !== "").map(([k, v]) => [k, String(v)]))}`),
  leadRecords: (genus?: string) => call<LeadRecords>("GET", `/api/lead-times/records${genus ? `?genus=${encodeURIComponent(genus)}` : ""}`),
  leaveOut: (body: { ref: string; leave_out: boolean; reason?: string }) => call("PUT", "/api/lead-times/leave-out", body),
  history: (entity: string, id: number) => call<HistoryRow[]>("GET", `/api/history?entity=${entity}&id=${id}`),
};

// ---------- display helpers ----------

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "2027-03-08" -> "Mar 8, 2027" */
export function fmtDate(d: string | null | undefined): string {
  if (!d) return "";
  const [y, m, day] = d.slice(0, 10).split("-").map(Number);
  return `${MONTHS[m - 1]} ${day}, ${y}`;
}

/** Supplier always with its arrival month when there is one: "Darwin · Jan 2027". */
export function supplierLabel(code: string | null, month: string | null): string {
  if (!code) return "";
  if (!month) return code;
  const [y, m] = month.split("-").map(Number);
  return `${code} · ${MONTHS[m - 1]} ${y}`;
}

export const num = (v: string | number | null | undefined) => (v === null || v === undefined || v === "" ? null : Number(v));
export const fmtNum = (v: string | number | null | undefined) => {
  const n = num(v);
  return n === null ? "" : n.toLocaleString("en-US", { maximumFractionDigits: 2 });
};

export const today = () => new Date().toLocaleDateString("en-CA");
