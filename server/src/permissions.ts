// The permissions list: every screen, action and piece of data someone may or may not be
// allowed to use. Matches Leah's "Greenhouse app: roles, accounts and permissions" doc.
//
// STANDING RULE: when new work adds a screen, action or piece of data, add an item here
// (and to the doc) and ask Leah for its setting per role before it ships. Any change
// (POST/PUT/PATCH/DELETE) route that isn't in ROUTE_RULES below is refused, so a new
// route can't slip through without a decision.

export type Role = "administrator" | "owner" | "grower" | "sales" | "staff";
export type Level = "edit" | "view" | "none" | "yes" | "no";

export const ROLES: Role[] = ["administrator", "owner", "grower", "sales", "staff"];
export const ROLE_NAMES: Record<Role, string> = {
  administrator: "Administrator", owner: "Owner", grower: "Grower", sales: "Sales", staff: "Staff",
};

export type Item = {
  key: string; n: number; area: string; label: string; covers: string;
  options: Level[];
  start: { grower: Level; sales: Level; staff: Level };
  later?: boolean;      // on the list but not built yet
  adminKeeps?: boolean; // the Administrator always keeps this, so the app can't be locked
};

const EVN: Level[] = ["edit", "view", "none"];
const EN: Level[] = ["edit", "none"];
const VN: Level[] = ["view", "none"];
const YN: Level[] = ["yes", "no"];
const s = (grower: Level, sales: Level, staff: Level) => ({ grower, sales, staff });

export const ITEMS: Item[] = [
  // Orders
  { key: "orders_tab", n: 1, area: "Orders", label: "Orders tab", covers: "See order lines, ship dates, status, start-by dates", options: VN, start: s("view", "view", "view") },
  { key: "order_new", n: 2, area: "Orders", label: "Enter new orders", covers: "New order form, add lines to an order", options: EN, start: s("edit", "edit", "none") },
  { key: "order_change", n: 3, area: "Orders", label: "Change order lines", covers: "Quantity, status, production notes", options: EN, start: s("edit", "edit", "none") },
  { key: "ship_dates", n: 4, area: "Orders", label: "Change ship dates", covers: "Target date, date type, date note", options: EN, start: s("edit", "edit", "none") },
  { key: "order_cancel", n: 5, area: "Orders", label: "Cancel order lines", covers: "Cancel a line, with a reason", options: EN, start: s("edit", "edit", "none") },
  { key: "add_on_the_spot", n: 6, area: "Orders", label: "Add a plant or customer while entering an order", covers: "The on-the-spot add with the look-alike check", options: YN, start: s("yes", "yes", "no") },
  { key: "prices", n: 7, area: "Orders", label: "Prices and discounts", covers: "Prices per plug, customer discounts", options: EVN, start: s("none", "edit", "none"), later: true },
  { key: "ship", n: 8, area: "Orders", label: "Ship an order", covers: "Ship screen: trays shipped, partial shipments", options: EN, start: s("edit", "edit", "none") },
  // Production
  { key: "plug_program", n: 9, area: "Production", label: "Plug Program tab", covers: "The grid of plants by size and week", options: VN, start: s("view", "view", "view") },
  { key: "todo", n: 10, area: "Production", label: "To do lists", covers: "Seeding, cuttings, splitting, transplanting lists: add and plan items", options: EVN, start: s("edit", "view", "edit") },
  { key: "work_done", n: 11, area: "Production", label: "Record work done", covers: "Work bar jobs: mark seeded, cuttings stuck, transplanted", options: YN, start: s("yes", "no", "yes") },
  { key: "allocate", n: 12, area: "Production", label: "Allocate tab", covers: "Assign trays from lots to order lines, move allocations", options: EVN, start: s("edit", "view", "none") },
  { key: "lots_tab", n: 13, area: "Production", label: "Lots tab", covers: "See lots, the lot panel, its history", options: VN, start: s("view", "view", "view") },
  { key: "lot_create", n: 14, area: "Production", label: "Create lots", covers: "New lot row (seeding, cuttings, splits)", options: EN, start: s("edit", "edit", "edit") },
  { key: "lot_change", n: 15, area: "Production", label: "Change lot details", covers: "Status, location, trays left, saleable date, notes, needs check", options: EN, start: s("edit", "edit", "edit") },
  { key: "lot_steps", n: 16, area: "Production", label: "Transplant, split, combine", covers: "Lot steps, including part of a lot", options: EN, start: s("edit", "none", "edit") },
  { key: "tray_log", n: 17, area: "Production", label: "Tray log", covers: "Trays used up or dumped, with a reason", options: EN, start: s("edit", "none", "edit") },
  { key: "lot_bulk", n: 18, area: "Production", label: "Bulk actions on lots", covers: "Move, dump or pot up many lots at once", options: YN, start: s("yes", "yes", "no") },
  { key: "dump_trays", n: 51, area: "Production", label: "Dump trays, with the reason", covers: "Dump trays from a lot (one lot, marked lots, or an inventory leftover) and say why: disease, pests, heat or cold, didn't take, cleanup, other", options: YN, start: s("yes", "yes", "yes") },
  { key: "lot_undo", n: 19, area: "Production", label: "Undo a lot step or event", covers: "Remove the last step or a logged event", options: YN, start: s("yes", "yes", "no") },
  // Planning
  { key: "lead_times", n: 20, area: "Planning", label: "Lead times tab", covers: "Lead time lookup, start-by dates, what needs starting", options: VN, start: s("view", "view", "none") },
  { key: "lead_leave_out", n: 21, area: "Planning", label: "Leave lead time records out", covers: "Exclude an odd record from the average", options: YN, start: s("yes", "yes", "no") },
  { key: "take_pct", n: 22, area: "Planning", label: "Take percentages", covers: "Germination and cutting take %, per plant and app default", options: EN, start: s("edit", "edit", "none") },
  // Leah, Dec 21 2026: Staff can look at the Plant list, not change it.
  { key: "per_plug", n: 56, area: "Planning", label: "Plant list: prop type and #/", covers: "Each plant's preferred propagation, category and #/ per plug by size: see them on Plant names (view); change them there or from the to-do window (edit)", options: EVN, start: s("edit", "edit", "view") },
  { key: "millgrove", n: 57, area: "Orders", label: "Millgrove page", covers: "Millgrove's plug needs: monthly amounts, rough number for the year, notes, supplier timing, \"Dealt with\" on changed amounts", options: EVN, start: s("edit", "edit", "view") },
  { key: "seed_methods", n: 23, area: "Planning", label: "Seeding methods", covers: "Save a seeding method for a plant (e.g. 1x288 1per)", options: EN, start: s("edit", "none", "none") },
  // Plant names and lists
  { key: "names_tab", n: 24, area: "Plant names and lists", label: "Plant names tab", covers: "Name catalogue, former names, Names to fix", options: VN, start: s("view", "view", "view") },
  { key: "name_aliases", n: 25, area: "Plant names and lists", label: "Add former names and spellings", covers: "Add or switch off old names, synonyms", options: EN, start: s("edit", "edit", "none") },
  { key: "plant_rename", n: 26, area: "Plant names and lists", label: "Rename or merge plants", covers: "Change a plant's name, merge two plants, mark reviewed", options: EN, start: s("edit", "edit", "none") },
  { key: "plant_code", n: 55, area: "Plant names and lists", label: "Change plant codes", covers: "Change a plant's code (the start of its lot codes, e.g. ECHIMA). Old codes are kept", options: EN, start: s("none", "edit", "none") },
  { key: "growing_info", n: 52, area: "Plant names and lists", label: "Growing info", covers: "Per plant: pH and EC ranges, day and night temperatures, light, hardiness zones, growing notes, and their change history", options: EVN, start: s("edit", "edit", "view") },
  { key: "customers", n: 27, area: "Plant names and lists", label: "Customers list", covers: "Rename customers, mark reviewed", options: EN, start: s("edit", "edit", "none") },
  // Leah, Dec 15 2026: Grower and Sales edit the lists like locations; Staff look.
  { key: "locations", n: 58, area: "Plant names and lists", label: "Locations tab", covers: "The list of places: see it and what's there now (view); add, rename, change or switch off places (edit)", options: EVN, start: s("edit", "edit", "view") },
  { key: "other_lists", n: 28, area: "Plant names and lists", label: "Other lists", covers: "Suppliers, tray sizes (no screen yet; Grower and Sales will edit later)", options: EVN, start: s("view", "view", "view"), later: true },
  // Spray records
  { key: "spray_tab", n: 29, area: "Spray records", label: "Spray records tab", covers: "See the spray log and re-entry times", options: VN, start: s("view", "view", "view") },
  { key: "spray_record", n: 30, area: "Spray records", label: "Record a spray", covers: "Add a spray, including tank mixes", options: YN, start: s("yes", "no", "no") },
  { key: "spray_correct", n: 31, area: "Spray records", label: "Correct a spray", covers: "Change a saved spray", options: YN, start: s("yes", "no", "no") },
  { key: "spray_remove", n: 32, area: "Spray records", label: "Remove a spray", covers: "Never really deleted: stays in the log shaded red, with the reason", options: YN, start: s("no", "no", "no") },
  { key: "spray_products", n: 33, area: "Spray records", label: "Spray products", covers: "Product list: PCP#, group, label rate, re-entry, what each is used for (and that list of uses)", options: EN, start: s("edit", "none", "none") },
  // Reports
  { key: "reports_tab", n: 34, area: "Reports", label: "Reports tab", covers: "The tab itself (each section is set on its own)", options: VN, start: s("view", "view", "none") },
  { key: "report_spray", n: 35, area: "Reports", label: "Spray report", covers: "Totals, charts, amounts by product, group, person", options: VN, start: s("view", "view", "none") },
  { key: "report_plug_sales", n: 36, area: "Reports", label: "Plug sales report", covers: "Customer order volumes and shares, inventory", options: VN, start: s("view", "view", "none") },
  // History, exports and imports
  { key: "history", n: 37, area: "History, exports and imports", label: "Change history", covers: "\"Who changed what\" on orders, lots, plants", options: VN, start: s("view", "view", "view") },
  { key: "export", n: 38, area: "History, exports and imports", label: "Excel export", covers: "Download the Excel export, including the Millgrove export", options: YN, start: s("yes", "yes", "no") },
  { key: "imports", n: 39, area: "History, exports and imports", label: "Spreadsheet imports", covers: "Liner Sales, Master Records, spray log (run on the server today)", options: YN, start: s("no", "no", "no"), later: true },
  // App settings
  { key: "presence", n: 40, area: "App settings", label: "See who else is in the app", covers: "The \"also here\" names at the top", options: YN, start: s("yes", "yes", "yes") },
  { key: "own_prefs", n: 41, area: "App settings", label: "Own saved filters", covers: "Each person's filters and column choices", options: YN, start: s("yes", "yes", "yes") },
  // Users and permissions
  { key: "users", n: 42, area: "Users and permissions", label: "Users", covers: "Add people, set roles, reset passwords, switch people off", options: EN, start: s("none", "none", "none"), adminKeeps: true },
  { key: "licence", n: 43, area: "Users and permissions", label: "Pesticide licence on a profile", covers: "Mark who is licensed", options: YN, start: s("yes", "yes", "no") },
  { key: "permissions", n: 44, area: "Users and permissions", label: "Permissions screen", covers: "Switch items on and off for each role", options: EN, start: s("none", "none", "none"), adminKeeps: true },
  // Change log and undo
  { key: "change_log", n: 45, area: "Change log and undo", label: "Change log screen", covers: "Every change in the app, by person, date and record", options: VN, start: s("view", "view", "none"), later: true },
  { key: "undo_own", n: 46, area: "Change log and undo", label: "Undo or redo own changes", covers: "Undo and Redo buttons for your own changes", options: YN, start: s("yes", "yes", "yes"), later: true },
  { key: "undo_others", n: 47, area: "Change log and undo", label: "Undo other people's changes", covers: "Undo something someone else changed", options: YN, start: s("yes", "no", "no"), later: true },
  // Plug season (Dec 1 to Nov 30): closing a season, and who can look at past ones.
  { key: "new_season", n: 49, area: "Plug season", label: "Close a plug season", covers: "Seasons tab: the guided close of an ended season (inventory count, loose ends, close; finished records become read-only), reopen one", options: YN, start: s("yes", "no", "no") },
  { key: "past_seasons", n: 50, area: "Plug season", label: "View past seasons", covers: "Seasons tab, earlier seasons on Orders, a season's Excel copy; taking an inventory needs Tray log", options: VN, start: s("view", "view", "none") },
  // Backups (Leah, Dec 16 2026: Administrator, Owner and Sales can see status, test and restore).
  { key: "backups", n: 53, area: "Backups", label: "Backups tab", covers: "Backup health check and the list of copies (view); Back up now and Test a copy (edit)", options: EVN, start: s("none", "edit", "none") },
  { key: "backup_restore", n: 54, area: "Backups", label: "Restore a backup", covers: "Replace all the app's data with an earlier copy (a safety copy is made first)", options: YN, start: s("no", "yes", "no"), adminKeeps: true },
  { key: "sign_in_history", n: 48, area: "Change log and undo", label: "Sign-in history", covers: "Who signed in and when, failed sign-ins", options: VN, start: s("none", "none", "none") },
];

export const ITEM = new Map(ITEMS.map((i) => [i.key, i]));

const full = (i: Item): Level => (i.options.includes("edit") ? "edit" : i.options.includes("yes") ? "yes" : "view");

/** Every item's setting for a role. Owner: everything, always. Others: starting values plus saved changes. */
export function levelsFor(role: Role, saved: { role: string; item: string; level: string }[]): Record<string, Level> {
  const out: Record<string, Level> = {};
  for (const i of ITEMS) {
    if (role === "owner") { out[i.key] = full(i); continue; }
    const row = saved.find((r) => r.role === role && r.item === i.key);
    let lvl: Level = row && i.options.includes(row.level as Level) ? (row.level as Level) : role === "administrator" ? full(i) : i.start[role];
    if (role === "administrator" && i.adminKeeps) lvl = full(i);
    out[i.key] = lvl;
  }
  return out;
}

/** Does this level allow seeing (view) or changing (edit)? Yes counts as both. */
export function allows(level: Level | undefined, need: "view" | "edit"): boolean {
  if (level === "edit" || level === "yes") return true;
  return need === "view" && level === "view";
}

// ---------- which route needs which item ----------
// `key` may depend on the request body (e.g. an order line patch that cancels it).
type Rule = { key: string | ((body: any) => string); need: "view" | "edit" };
export const ROUTE_RULES: Record<string, Rule | null> = {
  // null = any signed-in person
  "PUT /api/presence": null,
  "PUT /api/prefs/:screen": { key: "own_prefs", need: "edit" },
  "GET /api/export.xlsx": { key: "export", need: "edit" },
  "GET /api/spray": { key: "spray_tab", need: "view" },
  "GET /api/reports/plug-sales": { key: "report_plug_sales", need: "view" },
  "GET /api/reports/inventory": { key: "report_plug_sales", need: "view" },
  "GET /api/lead-times/lookup": { key: "lead_times", need: "view" },
  "GET /api/lead-times/records": { key: "lead_times", need: "view" },
  "GET /api/history": { key: "history", need: "view" },

  "PATCH /api/order-lines/:id": { key: (b) => (b && b.cancelled !== undefined ? "order_cancel" : "order_change"), need: "edit" },
  "PATCH /api/shipments/:id": { key: "ship_dates", need: "edit" },
  "POST /api/orders": { key: "order_new", need: "edit" },
  "POST /api/plants": { key: "add_on_the_spot", need: "edit" },
  "POST /api/customers": { key: "add_on_the_spot", need: "edit" },
  "POST /api/shipments/:id/ship": { key: "ship", need: "edit" },

  "POST /api/tasks": { key: "todo", need: "edit" },
  "PATCH /api/tasks/:id": { key: "todo", need: "edit" },
  "POST /api/tasks/:id/done": { key: "work_done", need: "edit" },
  "POST /api/allocations": { key: "allocate", need: "edit" },
  "PUT /api/allocations/set": { key: "allocate", need: "edit" },
  "POST /api/lots": { key: "lot_create", need: "edit" },
  "PATCH /api/lots/:id": { key: "lot_change", need: "edit" },
  "POST /api/lots/:id/steps": { key: "lot_steps", need: "edit" },
  "DELETE /api/lots/:id/steps/last": { key: "lot_undo", need: "edit" },
  // Dumping has its own item (everyone may dump, Leah Dec 16); other tray log lines need Tray log.
  "POST /api/lots/:id/events": { key: (b) => (b?.kind === "dumped" ? "dump_trays" : "tray_log"), need: "edit" },
  "DELETE /api/lots/:id/events/:eventId": { key: "lot_undo", need: "edit" },
  "POST /api/lots/bulk": { key: (b) => (b?.action === "dumped" ? "dump_trays" : "lot_bulk"), need: "edit" },

  "PUT /api/lead-times/leave-out": { key: "lead_leave_out", need: "edit" },
  "PUT /api/settings": { key: "take_pct", need: "edit" },
  "PATCH /api/plants/:id": { key: (b) => (b?.code !== undefined ? "plant_code" : b && (b.name !== undefined || b.needs_review !== undefined || b.is_native !== undefined) ? "plant_rename" : "take_pct"), need: "edit" },
  "POST /api/plant-methods": { key: "seed_methods", need: "edit" },
  "PUT /api/plant-sizes": { key: "per_plug", need: "edit" },
  "PUT /api/plants/:id/plant-list": { key: "per_plug", need: "edit" },
  "GET /api/millgrove": { key: "millgrove", need: "view" },
  "PUT /api/millgrove/plant": { key: "millgrove", need: "edit" },
  "PUT /api/millgrove/amount": { key: "millgrove", need: "edit" },
  "POST /api/millgrove/dealt": { key: "millgrove", need: "edit" },

  "POST /api/plant-names": { key: "name_aliases", need: "edit" },
  "PATCH /api/plant-names/:id": { key: "name_aliases", need: "edit" },
  "POST /api/plants/:id/merge": { key: "plant_rename", need: "edit" },
  "PATCH /api/customers/:id": { key: "customers", need: "edit" },
  "GET /api/growing-info": { key: "growing_info", need: "view" },
  "GET /api/plants/:id/growing-info": { key: "growing_info", need: "view" },
  "PUT /api/plants/:id/growing-info": { key: "growing_info", need: "edit" },

  "GET /api/locations": { key: "locations", need: "view" },
  "POST /api/locations": { key: "locations", need: "edit" },
  "PATCH /api/locations/:id": { key: "locations", need: "edit" },

  "GET /api/seasons": { key: "past_seasons", need: "view" },
  "GET /api/seasons/:year/loose-ends": { key: "past_seasons", need: "view" },
  "GET /api/seasons/:year/summary": { key: "past_seasons", need: "view" },
  "GET /api/seasons/:year/archive.xlsx": { key: "past_seasons", need: "view" },
  // Inventories (counting the plugs on the floor) are tray log work.
  "POST /api/inventories": { key: "tray_log", need: "edit" },
  "POST /api/inventories/:id/count": { key: "tray_log", need: "edit" },
  "POST /api/inventories/:id/finish": { key: "tray_log", need: "edit" },
  "POST /api/seasons/:year/close": { key: "new_season", need: "edit" },
  "POST /api/seasons/:year/reopen": { key: "new_season", need: "edit" },

  "GET /api/backups": { key: "backups", need: "view" },
  "GET /api/backups/health": { key: "backups", need: "view" },
  "POST /api/backups/run": { key: "backups", need: "edit" },
  "POST /api/backups/test": { key: "backups", need: "edit" },
  "POST /api/backups/restore": { key: "backup_restore", need: "edit" },

  "POST /api/spray": { key: "spray_record", need: "edit" },
  "PUT /api/spray/:id": { key: "spray_correct", need: "edit" },
  "POST /api/spray/:id/remove": { key: "spray_remove", need: "edit" },
  "POST /api/spray/products": { key: "spray_products", need: "edit" },
  "PATCH /api/spray/products/:id": { key: "spray_products", need: "edit" },
  "PATCH /api/spray/uses/:id": { key: "spray_products", need: "edit" },
};
