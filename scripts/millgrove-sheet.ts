// One-time, for the trial (Leah, Dec 21 2026): copies the Millgrove order from the "Millgrove 2027"
// sheet in Liner Sales onto the app's Millgrove page. Nobody can do this in the app; from now on the
// Millgrove order is built in the app.
//
//   npm run millgrove-sheet                 shows what would change, saves nothing
//   npm run millgrove-sheet -- --save       saves it
//   npm run millgrove-sheet -- "/import/Liner Sales 2027.xlsm" --save
//
// With no file named, it uses the Liner Sales file in the import folder (/import in Docker, else ./import).
// It takes column B (rough number for the year) and the monthly amounts F, I, L, O, R, U with the status
// letter beside each. Amounts with trays already allotted or plugs shipped are never taken off.
import { existsSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import readExcelFile from "read-excel-file/node";
import { pool } from "../server/src/db.ts";
import { applyMillgroveSheet } from "../server/src/millgrove.ts";

const args = process.argv.slice(2);
const save = args.includes("--save");
let file = args.find((a) => !a.startsWith("--"));

function findLinerSales(): string | undefined {
  for (const dir of ["/import", join(process.cwd(), "import")]) {
    if (!existsSync(dir)) continue;
    const hits = readdirSync(dir)
      .filter((f) => /liner sales/i.test(f) && /\.xls[xm]$/i.test(f) && !f.startsWith("~$"))
      .map((f) => join(dir, f))
      .sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs);
    if (hits.length) return hits[0];
  }
}

async function main() {
  if (file && existsSync(file) && statSync(file).isDirectory()) {
    const inDir = readdirSync(file).filter((f) => /liner sales/i.test(f) && /\.xls[xm]$/i.test(f) && !f.startsWith("~$"));
    file = inDir.length ? join(file, inDir[0]) : undefined;
  } else if (!file) file = findLinerSales();
  if (!file || !existsSync(file)) {
    console.error("Couldn't find the Liner Sales file. Put it in the import folder, or name it: npm run millgrove-sheet -- \"/import/Liner Sales 2027.xlsm\"");
    process.exitCode = 1;
    return;
  }
  console.log(`Reading ${file} (saved ${statSync(file).mtime.toLocaleString("en-CA", { timeZone: "America/Toronto" })})…`);
  const sheets: { sheet: string; data: unknown[][] }[] = await readExcelFile(file);
  const mg = sheets.find((s) => /^millgrove\s+20\d\d$/i.test(s.sheet.trim()));
  if (!mg) {
    console.error(`No sheet named like "Millgrove 2027". Sheets: ${sheets.map((s) => s.sheet).join(", ")}`);
    process.exitCode = 1;
    return;
  }
  if (String(mg.data[4]?.[0] ?? "").trim().toLowerCase() !== "variety") {
    console.error(`"${mg.sheet}" doesn't look right: row 5 column A should say "Variety".`);
    process.exitCode = 1;
    return;
  }
  const season = Number(/20\d\d/.exec(mg.sheet)![0]) - 1; // Millgrove 2027 = the Dec 2026 to Nov 2027 season
  const rows = mg.data.slice(5).map((r) => r.slice(0, 30));

  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const log = async (db: { query: typeof pool.query }, by: string, entity: string, id: number, field: string | null, oldV: unknown, newV: unknown, reason?: string | null) => {
      if (field && String(oldV ?? "") === String(newV ?? "")) return;
      await db.query(
        "INSERT INTO change_log (changed_by, entity, entity_id, field, old_value, new_value, reason) VALUES ($1,$2,$3,$4,$5,$6,$7)",
        [by, entity, id, field, oldV == null ? null : String(oldV), newV == null ? null : String(newV), reason || null],
      );
    };
    const [{ plants, customers }] = (await client.query("SELECT (SELECT COUNT(*)::int FROM plants) AS plants, (SELECT COUNT(*)::int FROM customers) AS customers")).rows;
    if (!plants || !customers) {
      await client.query("ROLLBACK");
      console.error(`\nThe app's database is empty (${plants} plants, ${customers} customers), so nothing was brought in.\nRun the first import before this: npm run import -- /import\n`);
      process.exitCode = 1;
      return;
    }
    const by = "Millgrove sheet (one-time copy)";
    // The Millgrove page works with the customer marked as our own (kind "internal"). An app imported
    // from a Master lists file without that mark has none yet: mark the "Millgrove" customer, or add it.
    const notes: string[] = [];
    const [internal] = (await client.query("SELECT id FROM customers WHERE kind = 'internal' LIMIT 1")).rows;
    if (!internal) {
      const [named] = (await client.query("SELECT id, name, kind FROM customers WHERE lower(name) LIKE 'millgrove%' ORDER BY (lower(name) = 'millgrove') DESC, id LIMIT 1")).rows;
      if (named) {
        await client.query("UPDATE customers SET kind = 'internal' WHERE id = $1", [named.id]);
        await log(client, by, "customer", named.id, "kind", named.kind, "internal", "Millgrove is our own plugs");
        notes.push(`The customer "${named.name}" is now marked as our own (Millgrove), so its orders show on the Millgrove page.`);
      } else {
        const [made] = (await client.query("INSERT INTO customers (name, kind) VALUES ('Millgrove', 'internal') RETURNING id")).rows;
        await log(client, by, "customer", made.id, null, null, null, "Added for the Millgrove page");
        notes.push(`Added the customer "Millgrove" (our own plugs).`);
      }
    }
    const r = await applyMillgroveSheet(client, by, season, rows, log);
    await client.query(save ? "COMMIT" : "ROLLBACK");

    const out: string[] = [];
    out.push("", ...notes, `${mg.sheet}: ${r.rows} plants read.`);
    out.push(`  Plants new to the Millgrove page: ${r.newRows}`);
    out.push(`  Year (column B) changed: ${r.yearChanged}`);
    out.push(`  Monthly amounts added: ${r.added}, changed: ${r.changed}, taken off: ${r.removed}`);
    out.push(`  Status letters changed: ${r.statuses}`);
    if (r.keptAllotted.length) out.push("", "Kept, because trays are allotted or plugs went out:", ...r.keptAllotted.map((x) => "  " + x));
    if (r.unmatched.length) out.push("", "Not brought in (plant name not found in the app):", ...r.unmatched.map((x) => "  " + x));
    if (r.changes.length) {
      out.push("", "Changes:");
      const shown = r.changes.slice(0, 60);
      out.push(...shown.map((x) => "  " + x));
      if (r.changes.length > shown.length) out.push(`  …and ${r.changes.length - shown.length} more`);
    }
    out.push("", save ? "Saved. Open the Millgrove page to see it." : "Nothing saved yet. To save it, run the same command with --save at the end (after --).", "");
    console.log(out.join("\n"));
  } catch (e) {
    await client.query("ROLLBACK");
    throw e;
  } finally {
    client.release();
  }
}

await main();
await pool.end();
