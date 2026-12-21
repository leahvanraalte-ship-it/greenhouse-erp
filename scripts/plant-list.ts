// Copies the "Plant List Reference" sheet in Liner Sales into the app's Plant list: every plant, its
// category, its preferred propagation, and the #/ for each size from seed and from cuttings.
//
//   npm run plant-list                 shows what would change, saves nothing
//   npm run plant-list -- --save       saves it
//   npm run plant-list -- "/import/Liner Sales 2027.xlsm" --save
//
// With no file named, it uses the newest Liner Sales file in the import folder (/import in Docker,
// else ./import). Safe to run again: anything a person changed in the app is kept, and a blank in the
// sheet never clears a number. The rules are in server/src/plantList.ts.
import { existsSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import readExcelFile from "read-excel-file/node";
import { pool } from "../server/src/db.ts";
import { applyPlantList, readPlantListSheet } from "../server/src/plantList.ts";
import { fillPlantCodes } from "../server/src/plantCodes.ts";

const args = process.argv.slice(2);
const save = args.includes("--save");
const isLiner = (f: string) => /liner sales/i.test(f) && /\.xls[xm]$/i.test(f) && !f.startsWith("~$");
const newestIn = (dir: string) =>
  existsSync(dir) ? readdirSync(dir).filter(isLiner).map((f) => join(dir, f)).sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs)[0] : undefined;

let file = args.find((a) => !a.startsWith("--")) ?? newestIn("/import") ?? newestIn(join(process.cwd(), "import"));
if (file && existsSync(file) && statSync(file).isDirectory()) file = newestIn(file);
if (!file || !existsSync(file)) {
  console.error('Couldn\'t find the Liner Sales file. Put it in the import folder, or name it: npm run plant-list -- "/import/Liner Sales 2027.xlsm"');
  process.exit(1);
}
console.log(`Reading ${file} (saved ${statSync(file).mtime.toLocaleString("en-CA", { timeZone: "America/Toronto" })})…`);
const sheets = (await readExcelFile(file)) as { sheet: string; data: unknown[][] }[];
const ref = sheets.find((s) => s.sheet.trim().toLowerCase() === "plant list reference");
if (!ref) {
  console.error(`No "Plant List Reference" sheet in it. Sheets: ${sheets.map((s) => s.sheet).join(", ")}`);
  process.exit(1);
}
const rows = readPlantListSheet(ref.data);

const client = await pool.connect();
try {
  await client.query("BEGIN");
  const r = await applyPlantList(client, "Plant list import", rows, async (db, by, entity, id, field, oldV, newV, reason) => {
    await db.query("INSERT INTO change_log (changed_by, entity, entity_id, field, old_value, new_value, reason) VALUES ($1,$2,$3,$4,$5,$6,$7)",
      [by, entity, id, field, oldV == null ? null : String(oldV), newV == null ? null : String(newV), reason || null]);
  });
  if (r.newPlants.length) await fillPlantCodes(client);
  await client.query(save ? "COMMIT" : "ROLLBACK");

  const out = ["", `Plant List Reference: ${r.rows} rows, ${r.plants} plants.`,
    `  Plants new to the app: ${r.newPlants.length}`, `  Prop types filled or changed: ${r.props}`,
    `  Categories filled or changed: ${r.categories}`, `  #/ filled or changed: ${r.numbers}`];
  const part = (title: string, xs: string[], most = 60) => {
    if (!xs.length) return;
    out.push("", title, ...xs.slice(0, most).map((x) => "  " + x));
    if (xs.length > most) out.push(`  …and ${xs.length - most} more`);
  };
  part("New plants (marked \"new, to check\" on Plant names):", r.newPlants);
  part("Changes:", r.changes);
  part("Kept, because someone changed it in the app:", r.kept);
  part("Worth a look in the sheet:", r.look);
  out.push("", save ? "Saved. Open Plant names > Plant list to see it." : "Nothing saved yet. To save it, run: npm run plant-list -- --save", "");
  console.log(out.join("\n"));
} catch (e) {
  await client.query("ROLLBACK");
  throw e;
} finally {
  client.release();
  await pool.end();
}
