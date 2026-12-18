// One-time import of the current spreadsheets into the database.
//
//   npm run import -- <folder holding the spreadsheets>
//
// Reads: "Master lists v2.xlsx", "Liner Sales 2027.xlsm",
//        "2026-27 Plug Program Master Records .xlsm",
//        and "Lead Time Database.xlsm" if it is in the folder.
// Columns are found by their header text, not their position, so moved
// columns still import. Nothing in the spreadsheets is changed.
// First import: fills an empty app. After that, use
//   npm run import -- <folder> --new-lots   to add new Master Records rows only
//   npm run import -- <folder> --replace    to wipe everything and start again

import readExcelFile from "read-excel-file/node";
import { join } from "node:path";
import { existsSync } from "node:fs";
import { pool } from "../../server/src/db.ts";
import { LOT_BACKFILL_SQL } from "../../server/src/lots.ts";
import { fillPlantCodes, nextLotCode } from "../../server/src/plantCodes.ts";

const dir = process.argv[2];
if (!dir || dir.startsWith("--")) throw new Error("Give the folder that holds the spreadsheets.");
// --new-lots: only add Master Records rows that aren't in the app yet; nothing else changes.
// --replace:  wipe everything and import again (needed once the app has data).
const NEW_LOTS = process.argv.includes("--new-lots");
const REPLACE = process.argv.includes("--replace");
const file = (name: string) => {
  const p = join(dir, name);
  if (!existsSync(p)) throw new Error(`Missing file: ${p}`);
  return p;
};

// ---------- helpers ----------

type Row = Record<string, unknown>;
type Cell = unknown;
type Sheets = Map<string, Cell[][]>;

async function openBook(path: string): Promise<Sheets> {
  const sheets = await readExcelFile(path);
  return new Map(sheets.map((s: { sheet: string; data: Cell[][] }) => [s.sheet, s.data]));
}
function sheet(book: Sheets, name: string): Cell[][] {
  const data = book.get(name);
  if (!data) throw new Error(`Sheet "${name}" not found`);
  return data;
}

/** Rows of a sheet as objects keyed by trimmed header text (header on the first row). */
function rowsOf(data: Cell[][], headerIndex = 0): Row[] {
  const headers = (data[headerIndex] ?? []).map((h) => String(h ?? "").trim());
  const out: Row[] = [];
  data.slice(headerIndex + 1).forEach((cells, i) => {
    if (!cells.some((v) => v !== null && v !== "")) return;
    const r: Row = { _row: headerIndex + i + 2 };
    headers.forEach((h, c) => { if (h && !(h in r)) r[h] = cells[c] ?? null; });
    out.push(r);
  });
  return out;
}

const text = (v: unknown) => (v === null || v === undefined ? null : String(v).trim() || null);
const num = (v: unknown) => {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(String(v).trim());
  return Number.isFinite(n) ? n : null;
};
const date = (v: unknown) => {
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  const s = text(v);
  if (!s) return null;
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? null : d.toISOString().slice(0, 10);
};
const key = (s: string) => s.toLowerCase().replace(/[’']/g, "").replace(/\s*-\s*/g, "-").replace(/\s+/g, " ").trim();

const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
const MONTH_RE = /\s+(jan(uary)?|feb(ruary)?|mar(ch)?|apr(il)?|may|june?|july?|aug(ust)?|sep(tember)?|oct(ober)?|nov(ember)?|dec(ember)?)$/i;
/** Season 2026-27: Jul-Dec belong to 2026, Jan-Jun to 2027. */
function seasonMonth(word: string): string {
  const m = MONTHS.findIndex((x) => x.startsWith(word.toLowerCase().slice(0, 3))) + 1;
  const year = m >= 7 ? 2026 : 2027;
  return `${year}-${String(m).padStart(2, "0")}-01`;
}

const report: string[] = [];
const unmatched = new Map<string, number>();

// ---------- run ----------

const client = await pool.connect();
try {
  await client.query("BEGIN");
  // Importing old files writes records into past plug seasons, closed or not (migration 017).
  await client.query("SET LOCAL app.season_lock = 'off'");
  let plantId = new Map<string, number>(); // key(alias or name) -> id
  let findPlant: (raw: string | null) => number | null;
  let findSupplier: (raw: string | null) => { id: number | null; month: string | null };

  // Other names a plant has gone by: kept with the plant so its history isn't lost.
  const plantName = new Map<number, string>();
  const addAlias = async (alias: string | null, id: number | null | undefined, kind: string, source: string, extra: { on?: unknown; by?: string | null; notes?: string | null; active?: boolean; offOn?: unknown; offBy?: string | null; offWhy?: string | null } = {}) => {
    if (!alias || !id || key(alias) === key(plantName.get(id) ?? "")) return false;
    plantId.set(key(alias), id);
    const r = await client.query(
      `INSERT INTO plant_aliases (alias, plant_id, kind, source, approved_on, approved_by, notes, active, deactivated_on, deactivated_by, deactivated_reason)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
       ON CONFLICT (alias) DO UPDATE SET
         -- Found in more than one place: keep both sources and any approval details.
         source = CASE WHEN plant_aliases.source LIKE '%' || EXCLUDED.source || '%' THEN plant_aliases.source ELSE plant_aliases.source || '; ' || EXCLUDED.source END,
         kind = CASE WHEN EXCLUDED.kind = 'former name' THEN 'former name' ELSE plant_aliases.kind END,
         approved_on = COALESCE(plant_aliases.approved_on, EXCLUDED.approved_on), approved_by = COALESCE(plant_aliases.approved_by, EXCLUDED.approved_by),
         notes = COALESCE(plant_aliases.notes, EXCLUDED.notes)
       WHERE plant_aliases.plant_id = EXCLUDED.plant_id`,
      [alias, id, kind, source, extra.on ?? null, extra.by ?? null, extra.notes ?? null, extra.active ?? true, extra.offOn ?? null, extra.offBy ?? null, extra.offWhy ?? null]);
    return (r.rowCount ?? 0) > 0;
  };
  if (NEW_LOTS) {
    // Names and suppliers come from the app, so nothing already entered is touched.
    for (const r of (await client.query("SELECT id, name AS n FROM plants UNION ALL SELECT plant_id, alias FROM plant_aliases WHERE active")).rows) plantId.set(key(r.n), r.id);
    findPlant = (raw) => {
      if (!raw) return null;
      const id = plantId.get(key(raw)) ?? null;
      if (!id) unmatched.set(raw.trim(), (unmatched.get(raw.trim()) ?? 0) + 1);
      return id;
    };
    const supplierId = new Map<string, number>();
    for (const r of (await client.query("SELECT id, code FROM suppliers")).rows) supplierId.set(key(r.code), r.id);
    if (existsSync(join(dir, "Master lists v2.xlsx"))) {
      const ml = await openBook(join(dir, "Master lists v2.xlsx"));
      for (const r of rowsOf(sheet(ml, "Suppliers"))) {
        const id = supplierId.get(key(text(r["Code"]) ?? ""));
        if (id) for (const old of (text(r["Names found in old files"]) ?? "").split(";")) if (old.trim()) supplierId.set(key(old.replace(MONTH_RE, "")), id);
      }
    }
    findSupplier = (raw) => {
      if (!raw) return { id: null, month: null };
      const m = raw.trim().match(MONTH_RE);
      return { id: supplierId.get(key(raw.replace(MONTH_RE, ""))) ?? null, month: m ? seasonMonth(m[1]) : null };
    };
  } else {
  const { rows: [had] } = await client.query("SELECT (SELECT COUNT(*) FROM lots) + (SELECT COUNT(*) FROM order_lines) AS n");
  if (Number(had.n) > 0 && !REPLACE) {
    throw new Error("The app already has orders and lots. To add only new Master Records rows, run the import again with --new-lots. " +
      "To wipe everything (including work done in the app) and import from scratch, add --replace.");
  }
  await client.query(
    "TRUNCATE change_log, tasks, allocations, lot_events, lot_steps, lots, order_lines, shipments, plant_methods, plant_sizes, plant_aliases, plants, customers, suppliers, locations RESTART IDENTITY CASCADE",
  );

  // ----- master lists -----
  const ml = await openBook(file("Master lists v2.xlsx"));

  const formerNames: [string, number][] = [];
  for (const r of rowsOf(sheet(ml, "Plants"))) {
    const name = text(r["Plant name"])!;
    const { rows } = await client.query(
      "INSERT INTO plants (name, genus, is_native, notes) VALUES ($1,$2,$3,$4) RETURNING id",
      [name, text(r["Genus"]) ?? name.split(/[ -]/)[0], text(r["Native"]) === "Yes", text(r["Note"])],
    );
    plantId.set(key(name), rows[0].id);
    plantName.set(rows[0].id, name);
    for (const f of (text(r["Former names"]) ?? "").split(";").map((x) => x.trim()).filter(Boolean)) formerNames.push([f, rows[0].id]);
  }
  // "Former names" on the Plants sheet were accepted names before the clean-up.
  for (const [f, id] of formerNames) await addAlias(f, id, "former name", "Master lists (former names)");
  for (const r of rowsOf(sheet(ml, "Name map"))) {
    await addAlias(text(r["Old spelling"]), plantId.get(key(text(r["Plant name"]) ?? "")), "spelling", "Master lists Name map");
  }
  findPlant = (raw: string | null) => {
    if (!raw) return null;
    const id = plantId.get(key(raw)) ?? null;
    if (!id) unmatched.set(raw.trim(), (unmatched.get(raw.trim()) ?? 0) + 1);
    return id;
  };

  const customerId = new Map<string, number>();
  for (const r of rowsOf(sheet(ml, "Customers"))) {
    const name = text(r["Customer"])!;
    const type = (text(r["Type"]) ?? "Customer").toLowerCase();
    const kind = type === "internal" ? "internal" : type === "marker" ? "marker" : "customer";
    const { rows } = await client.query("INSERT INTO customers (name, kind, notes) VALUES ($1,$2,$3) RETURNING id", [name, kind, text(r["Note"])]);
    customerId.set(key(name), rows[0].id);
    for (const old of (text(r["Names found in old files"]) ?? "").split(";")) if (old.trim()) customerId.set(key(old), rows[0].id);
  }
  const findCustomer = (raw: string) => customerId.get(key(raw)) ?? customerId.get(key(raw.replace(MONTH_RE, "")));

  const supplierId = new Map<string, number>();
  for (const r of rowsOf(sheet(ml, "Suppliers"))) {
    const code = text(r["Code"])!;
    const { rows } = await client.query("INSERT INTO suppliers (code, full_name, notes) VALUES ($1,$2,$3) RETURNING id", [code, text(r["Full name"]) ?? code, text(r["Note"])]);
    supplierId.set(key(code), rows[0].id);
    for (const old of (text(r["Names found in old files"]) ?? "").split(";")) if (old.trim()) supplierId.set(key(old.replace(MONTH_RE, "")), rows[0].id);
  }
  /** "Darwin January" -> supplier Darwin + arrival month. */
  findSupplier = (raw: string | null) => {
    if (!raw) return { id: null, month: null };
    const m = raw.trim().match(MONTH_RE);
    return { id: supplierId.get(key(raw.replace(MONTH_RE, ""))) ?? null, month: m ? seasonMonth(m[1]) : null };
  };

  for (const r of rowsOf(sheet(ml, "Locations"))) {
    await client.query("INSERT INTO locations (code, kind, holds_plugs, notes) VALUES ($1,$2,$3,$4)", [
      text(r["Location"]), text(r["Kind"]) ?? "", text(r["Holds plugs? (Yes/No)"]) === "Yes", text(r["Note"]),
    ]);
  }
  report.push(`Master lists: ${plantId.size} plant names and spellings, ${customerId.size} customer names, ${supplierId.size} supplier names.`);

  // ----- orders (Liner Sales 2027) -----
  const ls = await openBook(file("Liner Sales 2027.xlsm"));

  // ----- plants per plug by size (Plant List Reference) -----
  let sizeRows = 0;
  const refMissing = new Set<string>();
  for (const r of rowsOf(sheet(ls, "Plant List Reference"))) {
    const variety = text(r["Variety"]);
    const size = text(r["Size"]);
    if (!variety || !size) continue;
    const id = plantId.get(key(variety));
    if (!id) { refMissing.add(variety); continue; }
    await client.query(
      `INSERT INTO plant_sizes (plant_id, size, prop, per_seed, per_cutting) VALUES ($1,$2,$3,$4,$5)
       ON CONFLICT (plant_id, size) DO UPDATE SET prop = COALESCE(plant_sizes.prop, EXCLUDED.prop),
         per_seed = COALESCE(plant_sizes.per_seed, EXCLUDED.per_seed), per_cutting = COALESCE(plant_sizes.per_cutting, EXCLUDED.per_cutting)`,
      [id, size.toUpperCase() === "FLEX" ? "FLEX" : size, text(r["Prop"]), num(r["#per (s)"]), num(r["#per (c)"])],
    );
    const cat = text(r["Category"]);
    if (cat) await client.query("UPDATE plants SET category = COALESCE(category, $2) WHERE id = $1", [id, cat]);
    sizeRows++;
  }
  report.push(`Plants per plug: ${sizeRows} plant and size rows from Plant List Reference.` +
    (refMissing.size ? ` ${refMissing.size} names there aren't in the master list (skipped): ${[...refMissing].slice(0, 15).join("; ")}${refMissing.size > 15 ? " ..." : ""}` : ""));

  const shipmentId = new Map<string, number>();
  async function shipment(custId: number, target: string) {
    const k = `${custId}|${target}`;
    if (!shipmentId.has(k)) {
      const { rows } = await client.query("INSERT INTO shipments (customer_id, target_date) VALUES ($1,$2) RETURNING id", [custId, target]);
      shipmentId.set(k, rows[0].id);
    }
    return shipmentId.get(k)!;
  }

  let lines = 0;
  const skipped: string[] = [];
  for (const r of rowsOf(sheet(ls, "Plug Orders List"))) {
    const cust = text(r["Customer"]);
    if (!cust || cust.toLowerCase() === "test") continue;
    const custId = findCustomer(cust);
    const ship = date(r["Ship Date"]);
    const qty = num(r["Quantity"]);
    if (!custId || !ship || qty === null) {
      skipped.push(`row ${r._row}: ${cust} ${ship ?? "no ship date"} ${qty ?? "no qty"}`);
      continue;
    }
    const variety = text(r["Variety"]);
    const sup = findSupplier(text(r["Supplier"]));
    await client.query(
      `INSERT INTO order_lines (shipment_id, plant_id, plant_name_raw, size, prop_method, qty_plugs, status, production_notes, supplier_id, supplier_month, cancelled)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
      [await shipment(custId, ship), findPlant(variety), variety, text(r["Size"]) ?? "", text(r["Seed or Cuttings"]), Math.round(qty),
        text(r["Status"]), text(r["Notes"]), sup.id, sup.month, !!text(r["Cancellation Type"])],
    );
    lines++;
  }
  report.push(`Orders: ${lines} order lines in ${shipmentId.size} shipments.`);
  if (skipped.length) report.push(`Orders skipped (missing customer, ship date or quantity): ${skipped.length}\n  ` + skipped.join("\n  "));

  // ----- Millgrove's own plug needs (Millgrove 2027 sheet) -----
  // Data starts on row 6. Month blocks of Qty / Status / #allocated: Feb F:H ... Additional U:W (= Jul 1).
  const mg = sheet(ls, "Millgrove 2027");
  const millgrove = findCustomer("Millgrove")!;
  const blocks: [string, number][] = [["2027-02-01", 5], ["2027-03-01", 8], ["2027-04-01", 11], ["2027-05-01", 14], ["2027-06-01", 17], ["2027-07-01", 20]];
  let mgLines = 0, mgPlants = 0;
  const mgUnmatched: string[] = [];
  const mgRows = mg.slice(5).filter((cells) => text(cells[0]));
  // A plant listed twice (e.g. Perovskia for 1gal and for 2gal) keeps both rows apart by product.
  const timesListed = new Map<number, number>();
  for (const cells of mgRows) { const id = findPlant(text(cells[0])!); if (id) timesListed.set(id, (timesListed.get(id) ?? 0) + 1); }
  const flexPer = new Map<number, number>((await client.query("SELECT plant_id, COALESCE(per_cutting, per_seed) AS per FROM plant_sizes WHERE size = 'FLEX'")).rows.map((r) => [r.plant_id, Number(r.per)]));
  for (const cells of mgRows) {
    const variety = text(cells[0])!;
    // The Millgrove page lists every plant on the sheet, amounts or not: B rough number for the
    // year (or STOCK / TBS / ??), D planning notes, E #per, X production notes, AD supplier timing.
    const plantId = findPlant(variety);
    let rowId: number | null = null;
    if (plantId) {
      const est = cells[1];
      const estQty = typeof est === "number" ? Math.round(est) : num(est);
      const estWord = estQty === null ? (text(est)?.toUpperCase().trim() ?? null) : null;
      const product = (timesListed.get(plantId) ?? 0) > 1 ? (text(cells[3]) ?? "").toLowerCase().replace(/\s+/g, "") : "";
      const per = num(cells[4]);
      const [row] = (await client.query(
        `INSERT INTO millgrove_plants (season, plant_id, product, per_plug, est_qty, est_word, planning_notes, production_notes, supplier_note)
         VALUES (2026,$1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT (season, plant_id, product) DO UPDATE SET season = EXCLUDED.season RETURNING id`,
        [plantId, product, per && (product || per !== flexPer.get(plantId)) ? per : null, estQty,
         estWord && ["STOCK", "TBS", "??"].includes(estWord) ? estWord : null, text(cells[3]), text(cells[23]), text(cells[29])],
      )).rows;
      rowId = row.id;
      mgPlants++;
    } else mgUnmatched.push(variety);
    for (const [month, col] of blocks) {
      const qty = num(cells[col]);
      if (!qty) continue;
      await client.query(
        `INSERT INTO order_lines (shipment_id, plant_id, plant_name_raw, size, prop_method, qty_plugs, status, production_notes, millgrove_row_id)
         VALUES ($1,$2,$3,'FLEX',$4,$5,$6,$7,$8)`,
        [await shipment(millgrove, month), plantId, variety, text(cells[2]), Math.round(qty), text(cells[col + 1]), text(cells[23]), rowId],
      );
      mgLines++;
    }
  }
  report.push(`Millgrove: ${mgLines} internal order lines, ${mgPlants} rows on the Millgrove page.`);
  if (mgUnmatched.length) report.push(`Millgrove plants not found in the plant list (left off the Millgrove page): ${mgUnmatched.join(", ")}`);

  } // end of the full import (master lists and orders)

  // ----- lots (Master Records, Prop Data) -----
  // Each row is tagged with where it came from (lots.source_ref), so a row is only ever
  // added once. A row that moved (rows inserted or sorted in Master Records) is also
  // recognised by plant, start date, size and trays, so it isn't added twice either.
  const mr = await openBook(file("2026-27 Plug Program Master Records .xlsm"));
  // Every plant gets its plant code first; lot codes start with it (ECHIMA-26-007).
  await fillPlantCodes(client);
  let added = 0, skipped = 0, toCheck = 0;
  // A row whose plant isn't in the list yet gets a plain L-number instead.
  const importLotCode = async (plant: number | null, started: string | null) => {
    if (plant) return nextLotCode(client, plant, started);
    const { rows: [l] } = await client.query("SELECT COALESCE(MAX(substring(lot_code from 3)::int), 0) + 1 AS n FROM lots WHERE lot_code ~ '^L-[0-9]+$'");
    return `L-${String(l.n).padStart(4, "0")}`;
  };
  const seen = new Set((await client.query(
    "SELECT lower(plant_name_raw) || '|' || started_on || '|' || COALESCE(initial_size, '') || '|' || COALESCE(flats::text, '') AS k FROM lots",
  )).rows.map((r) => r.k as string));
  for (const r of rowsOf(sheet(mr, "Prop Data"))) {
    const variety = text(r["Plant Name"]);
    if (!variety || !date(r["Date Started"])) continue;
    const sourceRef = `Master Records 2026-27 / Prop Data row ${r._row}`;
    const flatsN = num(r["# of Flats"]);
    const sameKey = `${variety.toLowerCase()}|${date(r["Date Started"])}|${text(r["Initial Plug Size"]) ?? ""}|${flatsN === null ? "" : Number(flatsN).toFixed(2)}`;
    if (NEW_LOTS && seen.has(sameKey)) { skipped++; continue; }
    seen.add(sameKey);
    const method = (text(r["Propagation Method"]) ?? "").toLowerCase();
    const plant = findPlant(variety);
    const sup = findSupplier(text(r["Source"]));
    const saleable = date(r["Saleable Date"]);
    const remaining = num(r["# Trays Remaining"]);
    const needsCheck = !!saleable && (remaining === null || remaining === 0);
    const ins = await client.query(
      `INSERT INTO lots (lot_code, plant_id, plant_name_raw, started_on, method, supplier_id, supplier_month, seed_received, initial_size, flats, per_cell,
                         upsize_on, upsize_size, upsize_flats, saleable_on, trays_remaining, status, needs_check, notes, check_reason, intended_customer,
                         source_ref, start_per_cell, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$11,'import')
       ON CONFLICT (source_ref) DO NOTHING RETURNING id`,
      [await importLotCode(plant, date(r["Date Started"])), plant, variety, date(r["Date Started"]),
        ["seed", "cuttings", "split"].includes(method) ? method : null, sup.id, sup.month, text(r["Seed Received (mmm-yyyy)"]),
        text(r["Initial Plug Size"]), num(r["# of Flats"]), num(r["#/Cell"]), date(r["Upsize date (yyyy-mm-dd)"]),
        text(r["Upsize Plug Size"]), num(r["#Flats Upsized"]), saleable, remaining, saleable ? "saleable" : "growing", needsCheck, text(r["Notes"]),
        needsCheck ? "Ready to sell in Master Records, but trays left is 0 there: still on the floor, or all gone?" : null,
        text(r["Intended customer(s)"]), sourceRef],
    );
    if (ins.rowCount === 0) { skipped++; continue; }
    added++;
    if (needsCheck) toCheck++;
    // "Intended customer(s)" is kept as a note only: allocations are decided by people
    // in the app (Allocate screen), earliest orders first.
  }
  // Transplants and trays used up become steps and tray-log lines, like lots entered in the app.
  await client.query(LOT_BACKFILL_SQL);
  report.push(NEW_LOTS
    ? `Lots: ${added} new lots added from Master Records; ${skipped} rows were already in the app and were left alone.${toCheck ? ` ${toCheck} of the new lots are ready to sell but show 0 trays left (flagged to check).` : ""}`
    : `Lots: ${added} lots, none allotted yet (Master Records' intended customer is kept as a note). ${toCheck} lots are ready to sell but show 0 trays left, so they're flagged to confirm whether they're gone.`);

  // ----- lead time history (optional file) -----
  // Leah's Lead Time Database.xlsm: HistoricalData rows become lead_time_records.
  // Re-running updates the same records (by RecordID) and never removes any, so
  // records left out on the Lead times screen stay left out.
  const plantFor = (name: string) => {
    const tries = [name, name.replace(/\([^)]*\)/g, " "), name.replace(/^Digitalis grandiflora- Dalmatian/i, "Digitalis purpurea- Dalmatian")];
    for (const t of tries) { const id = plantId.get(key(t)) ?? plantId.get(key(t).replace(/\s+/g, "")); if (id) return id; }
    for (const [k, id] of plantId) if (k.replace(/\s*\([^)]*\)/g, "").replace(/\s+/g, "") === key(name).replace(/\s+/g, "")) return id;
    return null;
  };
  const ltPath = join(dir, "Lead Time Database.xlsm");
  if (NEW_LOTS) {
    // Plants weren't changed, so the lead time history stays as it is.
  } else if (existsSync(ltPath)) {
    const lt = await openBook(ltPath);
    let added = 0, noPlant = 0;
    for (const r of rowsOf(sheet(lt, "HistoricalData"))) {
      const id = text(r["RecordID"]);
      const started = date(r["StartDate"]);
      const lead = num(r["LeadTimeDays"]);
      const method = text(r["PropagationMethod"]);
      if (!id || !started || !lead || lead <= 0 || !method) continue;
      const name = text(r["CanonicalPlantName"]) ?? text(r["PlantName"])!;
      const pid = plantFor(name);
      if (!pid) noPlant++;
      await client.query(
        `INSERT INTO lead_time_records (source_ref, record_hash, source_file, source_row, plant_id, plant_name_raw, genus, species, cultivar, method,
                                        initial_size, final_size, effective_size, started_on, saleable_on, lead_days, supplier)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17)
         ON CONFLICT (source_ref) DO UPDATE SET record_hash = EXCLUDED.record_hash, plant_id = EXCLUDED.plant_id, plant_name_raw = EXCLUDED.plant_name_raw,
           genus = EXCLUDED.genus, species = EXCLUDED.species, cultivar = EXCLUDED.cultivar, method = EXCLUDED.method, initial_size = EXCLUDED.initial_size,
           final_size = EXCLUDED.final_size, effective_size = EXCLUDED.effective_size, started_on = EXCLUDED.started_on, saleable_on = EXCLUDED.saleable_on,
           lead_days = EXCLUDED.lead_days, supplier = EXCLUDED.supplier`,
        [`LTD ${id}`, text(r["RecordHash"]), text(r["SourceWorkbook"]), num(r["SourceRow"]), pid, name,
          text(r["CanonicalGenus"]) ?? text(r["Genus"]), text(r["CanonicalSpecies"]) ?? text(r["Species"]) ?? "UNSPECIFIED",
          text(r["CanonicalCultivar"]) ?? text(r["Cultivar"]) ?? "", method, text(r["InitialPlugSize"]), text(r["FinalPlugSize"]),
          text(r["EffectivePlugSize"]), started, date(r["SaleableDate"]), lead, text(r["Supplier"])],
      );
      added++;
    }
    // Its PlantAliases sheet: approved spellings (left table) and accepted-name changes (right table).
    const al = sheet(lt, "PlantAliases");
    let aliases = 0, changes = 0;
    // Name changes first, so a name that was once accepted is kept as a former name.
    for (const row of al.slice(1)) {
      const c = (i: number) => (row[i] === undefined ? null : row[i]);
      const prev = text(c(12)), next = text(c(13));
      if (prev && next && await addAlias(prev, plantFor(next), "former name", "Lead Time Database name changes", {
        on: c(14), by: text(c(15)), notes: text(c(18)), active: c(19) !== false, offOn: c(20), offBy: text(c(21)), offWhy: text(c(22)),
      })) changes++;
    }
    for (const row of al.slice(1)) {
      const c = (i: number) => (row[i] === undefined ? null : row[i]);
      const a = text(c(0)), canon = text(c(1));
      if (a && canon && await addAlias(a, plantFor(canon), "spelling", "Lead Time Database aliases", {
        on: c(2), by: text(c(3)), notes: text(c(5)), active: c(6) !== false, offOn: c(7), offBy: text(c(8)), offWhy: text(c(9)),
      })) aliases++;
    }
    report.push(`Plant names: ${aliases} spellings and ${changes} name changes from Lead Time Database.xlsm (new or matched to names already known).`);
    report.push(`Lead times: ${added} history records from Lead Time Database.xlsm${noPlant ? `, ${noPlant} with a plant name not in the master list (still used, under their own name)` : ""}.`);
  } else {
    // Plant ids start again on every import, so point the stored history at the new ones.
    const { rows } = await client.query("SELECT id, plant_name_raw FROM lead_time_records");
    for (const r of rows) await client.query("UPDATE lead_time_records SET plant_id = $1 WHERE id = $2", [plantFor(r.plant_name_raw), r.id]);
    report.push(`Lead times: Lead Time Database.xlsm not in the folder; kept the ${rows.length} history records already in the app.`);
  }

  await client.query("COMMIT");
} catch (e) {
  await client.query("ROLLBACK");
  throw e;
} finally {
  client.release();
  await pool.end();
}

if (unmatched.size) {
  report.push(`Plant names not in the master list (${unmatched.size}):\n  ` +
    [...unmatched].sort((a, b) => b[1] - a[1]).map(([n, c]) => `${n} (${c})`).join("\n  "));
}
console.log(report.join("\n"));
