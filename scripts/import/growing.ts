// Fills plant growing info (ideal pH and EC ranges) from "pH and EC testing records.xlsx".
//
//   npm run import-growing -- "<path to pH and EC testing records.xlsx>"
//
// Every sheet with "Variety", "Ideal pH" and "Ideal EC" columns is read (Range, Prop, Outside,
// General Records). The tested values themselves are not imported, only the ideal ranges.
// Safe to run again: it only fills blanks, so anything already typed in the app is never
// overwritten. Names are matched through the plant name catalogue (old spellings too).
// Names it can't match are listed at the end so they can be added as other names.

import readExcelFile from "read-excel-file/node";
import { existsSync } from "node:fs";
import { pool } from "../../server/src/db.ts";
import { saveGrowing } from "../../server/src/growingInfo.ts";

const path = process.argv[2];
if (!path || !existsSync(path)) throw new Error('Give the path to "pH and EC testing records.xlsx"');
const SOURCE = "pH and EC testing records";

const norm = (s: string) => s.toLowerCase().replace(/[’'"]/g, "").replace(/[^a-z0-9]+/g, " ").trim();

/** "6.0-7.0" -> [6, 7]; "6.5" or 6.5 -> [6.5, 6.5]; anything else -> null. */
export function parseRange(v: unknown): [number, number] | null {
  if (v === null || v === undefined) return null;
  const nums = String(v).replace(/,/g, ".").match(/\d+(\.\d+)?/g)?.map(Number) ?? [];
  if (nums.length === 1) return [nums[0], nums[0]];
  if (nums.length === 2) return nums[0] <= nums[1] ? [nums[0], nums[1]] : [nums[1], nums[0]];
  return null;
}

type Cell = string | number | boolean | Date | null;
const sheets = (await readExcelFile(path)) as { sheet: string; data: Cell[][] }[];

// Variety as written -> every ideal range found for it.
const found = new Map<string, { ph: string[]; ec: string[]; sheets: Set<string> }>();
for (const s of sheets) {
  const head = s.data.findIndex((r) => r.some((c) => /^variety$/i.test(String(c ?? "").trim())));
  if (head < 0) continue;
  const H = s.data[head].map((h) => String(h ?? "").trim().toLowerCase());
  const v = H.indexOf("variety"), ph = H.indexOf("ideal ph"), ec = H.indexOf("ideal ec");
  if (ph < 0 && ec < 0) continue;
  for (const r of s.data.slice(head + 1)) {
    const name = String(r[v] ?? "").trim();
    if (!name) continue;
    const f = found.get(name) ?? { ph: [], ec: [], sheets: new Set<string>() };
    const p = ph >= 0 ? parseRange(r[ph]) : null, e = ec >= 0 ? parseRange(r[ec]) : null;
    if (p) f.ph.push(p.join("-"));
    if (e) f.ec.push(e.join("-"));
    f.sheets.add(s.sheet);
    found.set(name, f);
  }
}

// Every accepted and other name -> plant.
const plants = (await pool.query("SELECT id, name FROM plants WHERE active")).rows as { id: number; name: string }[];
const byKey = new Map<string, number>();
for (const p of plants) byKey.set(norm(p.name), p.id);
for (const a of (await pool.query("SELECT a.alias, a.plant_id FROM plant_aliases a JOIN plants p ON p.id = a.plant_id WHERE a.active AND p.active")).rows) {
  if (!byKey.has(norm(a.alias))) byKey.set(norm(a.alias), a.plant_id);
}
const nameOf = new Map(plants.map((p) => [p.id, p.name]));

/** Exact match on any name; otherwise one plant of the same genus whose name holds every word typed. */
function match(raw: string): { id: number; loose: boolean } | null {
  const k = norm(raw);
  const exact = byKey.get(k);
  if (exact) return { id: exact, loose: false };
  const [genus, ...rest] = k.split(" ");
  if (!rest.length) return null;
  const hits = new Set<number>();
  for (const [name, id] of byKey) {
    const words = name.split(" ");
    if (words[0] === genus && rest.every((w) => words.includes(w))) hits.add(id);
  }
  return hits.size === 1 ? { id: [...hits][0], loose: true } : null;
}

/** The value written most often (ties: the first written). */
const most = (xs: string[]) => {
  const n = new Map<string, number>();
  for (const x of xs) n.set(x, (n.get(x) ?? 0) + 1);
  return [...n.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
};

// Several spellings can mean the same plant: gather per plant first.
const perPlant = new Map<number, { ph: string[]; ec: string[]; names: string[] }>();
const unmatched: string[] = [], loose: string[] = [];
for (const [name, f] of found) {
  const m = match(name);
  if (!m) { unmatched.push(name); continue; }
  if (m.loose) loose.push(`${name} -> ${nameOf.get(m.id)}`);
  const p = perPlant.get(m.id) ?? { ph: [], ec: [], names: [] };
  p.ph.push(...f.ph); p.ec.push(...f.ec); p.names.push(name);
  perPlant.set(m.id, p);
}

let filled = 0, fields = 0, mixed = 0;
const client = await pool.connect();
const logChange = async (db: { query: typeof pool.query }, by: string, entity: string, id: number, field: string | null, oldV: unknown, newV: unknown) => {
  await db.query("INSERT INTO change_log (changed_by, entity, entity_id, field, old_value, new_value, reason) VALUES ($1,$2,$3,$4,$5,$6,$7)",
    [by, entity, id, field, oldV == null ? null : String(oldV), newV == null ? null : String(newV), `Imported from ${SOURCE}`]);
};
try {
  await client.query("BEGIN");
  for (const [plantId, p] of perPlant) {
    const ph = most(p.ph)?.split("-").map(Number), ec = most(p.ec)?.split("-").map(Number);
    if (new Set(p.ph).size > 1 || new Set(p.ec).size > 1) mixed++;
    const set: Record<string, unknown> = {};
    if (ph) { set.ph_min = ph[0]; set.ph_max = ph[1]; }
    if (ec) { set.ec_min = ec[0]; set.ec_max = ec[1]; }
    if (!Object.keys(set).length) continue;
    const r = await saveGrowing(client, logChange, plantId, set, "import", { onlyBlanks: true });
    if (r.changed) {
      filled++; fields += r.changed;
      await saveGrowing(client, logChange, plantId, { source: SOURCE }, "import", { onlyBlanks: true });
    }
  }
  await client.query("COMMIT");
} catch (e) {
  await client.query("ROLLBACK");
  throw e;
} finally {
  client.release();
}

console.log(`Read ${found.size} variety names from ${sheets.length} sheets; matched ${perPlant.size} plants.`);
console.log(`Filled growing info for ${filled} plants (${fields} fields). Values already in the app were left alone.`);
if (mixed) console.log(`${mixed} plants had different ideal ranges on different rows; the one written most often was used.`);
if (loose.length) console.log(`\nMatched by genus and words (check these):\n  ${loose.join("\n  ")}`);
if (unmatched.length) console.log(`\nNot matched to a plant (add the name under Other names, then run this again):\n  ${unmatched.sort().join("\n  ")}`);
await pool.end();
