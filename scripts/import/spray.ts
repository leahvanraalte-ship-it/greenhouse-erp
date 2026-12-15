// Imports the old spray log, "CURRENT Spray Record Keeping.xlsx", into Spray records.
//
//   npm run import-spray -- "<path to CURRENT Spray Record Keeping.xlsx>"
//
// Safe to run again: each spreadsheet row is remembered, so only rows that aren't in
// the app yet are added. Nothing in the spreadsheet is changed.
//
// How the sheet is read:
//  - A row with a date starts a new application.
//  - A row without a date but with a product is another product in the same tank mix.
//  - A row with only a location adds that location to the application above.
//  - Dates, times, re-entry and water volume are read from text such as "Friday, dec,19,2025",
//    "4.00pm", "12hrs", "90ML/189L". The text as written is kept where it can't be read.

import readExcelFile from "read-excel-file/node";
import { existsSync } from "node:fs";
import { pool } from "../../server/src/db.ts";

const path = process.argv[2];
if (!path || !existsSync(path)) throw new Error("Give the path to CURRENT Spray Record Keeping.xlsx");

type Kind = "insects and mites" | "diseases" | "weeds" | "growth regulator" | "other";
type Known = { name: string; match: RegExp; kind: Kind; pcp?: string; group?: string };

// Product names as they were typed over the years, and the one name the app will use.
// PCP numbers and groups come from the sheet itself (most common value); `pcp`/`group`
// are only used when the sheet never gives one.
const KNOWN: Known[] = [
  { name: "Daconil 2787", match: /^daconil/, kind: "diseases" },
  { name: "Orthene 75SP", match: /^orthene/, kind: "insects and mites" },
  { name: "Glyphos", match: /^glyphos/, kind: "weeds" },
  { name: "Dimilin 25WP", match: /^dimilin/, kind: "insects and mites" },
  { name: "Shuttle 15SC", match: /^shuttle/, kind: "insects and mites" },
  { name: "Floramite", match: /^floramite/, kind: "insects and mites" },
  { name: "Pristine WG", match: /^pristine/, kind: "diseases" },
  { name: "Nova 40W", match: /^nova/, kind: "diseases" },
  { name: "Kopa", match: /^kopa/, kind: "insects and mites" },
  { name: "Avid 1.9EC", match: /^avid/, kind: "insects and mites" },
  { name: "Beleaf 50SG", match: /^beleaf/, kind: "insects and mites" },
  { name: "Rhapsody ASO", match: /^rhapsody/, kind: "diseases" },
  { name: "Milstop", match: /^mill?stop/, kind: "diseases" },
  { name: "Distance", match: /^dista/, kind: "insects and mites" },
  { name: "Subdue Maxx", match: /^subdue/, kind: "diseases" },
  { name: "Intercept 60 WP", match: /^intercept/, kind: "insects and mites" },
  { name: "Kontos", match: /^kontos/, kind: "insects and mites" },
  { name: "Tristar 70 WSP", match: /^tristar/, kind: "insects and mites" },
  { name: "Landscape Oil", match: /^landscape oil/, kind: "insects and mites" },
  { name: "Aqua Grow", match: /^aqua ?grow/, kind: "other" },
  { name: "Altus", match: /^altus/, kind: "insects and mites" },
  { name: "LALGuard M52", match: /^lal ?g[ua]+rd/, kind: "insects and mites" },
  { name: "B-Nine", match: /^b-?nine/, kind: "growth regulator" },
  { name: "Sevin XLR", match: /^sevin/, kind: "insects and mites" },
];
const known = (raw: string) => KNOWN.find((k) => k.match.test(raw.trim().toLowerCase()));

// ---------- reading the text ----------

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const pad = (n: number) => String(n).padStart(2, "0");

/** "Saturday, March 5, 2011", "march,21,2025", "Thursday,november5,2026", "Nov 30, 2024`" -> "2011-03-05" */
export function readDate(v: unknown): string | null {
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  if (typeof v !== "string") return null;
  const s = v.toLowerCase().replace(/[`'.]/g, " ");
  const m = s.match(/(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*[\s,]*(\d{1,2})[\s,]+(\d{4})/);
  if (!m) return null;
  return `${m[3]}-${pad(MONTHS.indexOf(m[1]) + 1)}-${pad(+m[2])}`;
}

/** "4.00pm", "10:30AM", "2PM", a time cell -> "16:00". Hours 1 to 5 with no am/pm are afternoon (nobody sprays at 4 am). */
export function readTime(v: unknown): string | null {
  let h: number, min: number, ampm = "";
  if (v instanceof Date) { h = v.getUTCHours(); min = v.getUTCMinutes(); }
  else if (typeof v === "string") {
    const m = v.toLowerCase().match(/(\d{1,2})(?:[:.](\d{2}))?\s*(am|pm)?/);
    if (!m) return null;
    h = +m[1]; min = m[2] ? +m[2] : 0; ampm = m[3] ?? "";
  } else return null;
  if (ampm === "pm" && h < 12) h += 12;
  if (ampm === "am" && h === 12) h = 0;
  if (!ampm && h >= 1 && h <= 5) h += 12;
  return h < 24 && min < 60 ? `${pad(h)}:${pad(min)}` : null;
}

/** "12hrs", "12-24hrs", "4 hr", 48, 0, "N/A", "not given" -> hours, or a note to keep. */
export function readReEntry(v: unknown): { hours: number | null; note: string | null } {
  if (v === null || v === undefined || v === "") return { hours: null, note: null };
  if (typeof v === "number") return { hours: v, note: null };
  const s = String(v).trim();
  const m = s.replace(/`/g, "").match(/^(\d+(?:\.\d+)?)(?:\s*-\s*(\d+))?\s*(h|hr|hrs|hour|hours)?$/i);
  if (m) return { hours: +(m[2] ?? m[1]), note: m[2] ? s : null };
  if (/^n\/?a$/i.test(s)) return { hours: 0, note: "N/A" };
  return { hours: null, note: s };
}

/** "90ML/189L", "2 packs tristar + 4 L landscape oil /400 L TANK MIX", "1 L avid/ 1000 L water" -> amount + water litres. */
export function readQuantity(v: unknown): { amount: string | null; water: number | null } {
  if (v === null || v === undefined || v === "") return { amount: null, water: null };
  const s = String(v).trim();
  const m = s.match(/^(.*?)\s*\/\s*([\d.,]+)\s*(?:l|lt|litre|litres|liter|liters)\b/i);
  if (m) {
    const water = Number(m[2].replace(/,/g, "").replace(/o/gi, "0"));
    return { amount: m[1].trim() || s, water: Number.isFinite(water) && water > 0 ? water : null };
  }
  return { amount: s, water: null };
}

/** "Group 1-B insecticide" -> "1B", "Group M- fungicide" -> "M", "m5" -> "M5", "unspecified" -> null. */
export function readGroup(v: unknown): string | null {
  if (v === null || v === undefined) return null;
  let s = String(v).trim();
  if (!s || /^(unspecified|n\/?c|none)$/i.test(s)) return null;
  s = s.replace(/^group\s*/i, "").replace(/\s*(insecticide|fungicide|miticide)\s*$/i, "").replace(/[-\s]+$/, "");
  s = s.replace(/^(\d+)-([a-z])$/i, "$1$2");
  return s.toUpperCase();
}

/** "14225 (3)" -> "14225". Only digits are a PCP number. */
export function readPcp(v: unknown): string | null {
  const m = String(v ?? "").match(/\d{4,6}/);
  return m ? m[0] : null;
}

/** "Hannah and Leah", "Hannah /James", "Leah, Hannah, Brian", "james done throgh the irrigation" */
export function readPeople(v: unknown): { names: string[]; extra: string | null } {
  const s = String(v ?? "").trim();
  if (!s) return { names: [], extra: null };
  const names: string[] = [];
  let extra: string | null = null;
  for (const part of s.split(/\s*(?:,|\/|&|\band\b)\s*/i)) {
    const words = part.trim().split(/\s+/);
    if (!words[0]) continue;
    names.push(words[0][0].toUpperCase() + words[0].slice(1).toLowerCase());
    if (words.length > 1) extra = words.slice(1).join(" ");
  }
  return { names: [...new Set(names)], extra };
}

const has = (v: unknown) => v !== null && v !== undefined && String(v).trim() !== "";
const text = (v: unknown) => (has(v) ? String(v).trim().replace(/\s+/g, " ") : null);

// ---------- read the sheet into applications ----------

type MixRow = { raw: string; pcp: string | null; group: string | null; rate: string | null; amount: string | null };
type App = {
  ref: string; date: string; time: string | null; target: string | null; where: string[]; reEntry: { hours: number | null; note: string | null };
  people: string[]; notes: string[]; water: number | null; mix: MixRow[]; checks: string[]; method: string;
};

const sheets = await readExcelFile(path);
const data = (sheets as { sheet: string; data: unknown[][] }[])[0].data;
// The header row has "Product/Trade Name"; the date is in the first column.
const head = data.findIndex((r) => r.some((c) => /product/i.test(String(c ?? ""))));
if (head < 0) throw new Error("Couldn't find the header row (with 'Product/Trade Name').");
const H = data[head].map((h) => String(h ?? "").toLowerCase());
const col = (re: RegExp) => { const i = H.findIndex((h) => re.test(h)); if (i < 0) throw new Error(`No column like ${re}`); return i; };
const C = {
  date: 0, product: col(/product/), pcp: col(/pcp/), rate: col(/rate/), qty: col(/quantity/), target: col(/target/), group: col(/group/),
  where: col(/location/), time: col(/start time/), reEntry: col(/re-?entry/), who: col(/applicator/), notes: col(/success/),
};

const apps: App[] = [];
let lastDate: string | null = null;
data.forEach((r, i) => {
  if (i <= head) return;
  const row = i + 1;
  const cell = (k: keyof typeof C) => r[C[k]];
  if (!r.some(has)) return;
  const product = text(cell("product"));
  const qty = readQuantity(cell("qty"));
  const mixRow = (): MixRow => ({ raw: product!, pcp: readPcp(cell("pcp")), group: readGroup(cell("group")), rate: text(cell("rate")), amount: qty.amount });

  if (has(cell("date"))) {
    const checks: string[] = [];
    let date = readDate(cell("date"));
    if (!date) {
      checks.push(`The date in the spreadsheet was “${text(cell("date"))}”; dated like the row above it. Please check.`);
      date = lastDate;
    }
    if (!date) return;
    if (lastDate && date < lastDate && lastDate.slice(0, 4) !== date.slice(0, 4) && Number(lastDate.slice(0, 4)) - Number(date.slice(0, 4)) === 1) {
      checks.push(`This row sits among ${lastDate.slice(0, 4)} rows in the spreadsheet but says ${date.slice(0, 4)}. Please check the year.`);
    }
    lastDate = date;
    const people = readPeople(cell("who"));
    const where = text(cell("where"));
    const allText = `${where ?? ""} ${String(cell("qty") ?? "")} ${people.extra ?? ""}`.toLowerCase();
    const method = /irrigat|irigat/.test(allText) ? "through irrigation" : /drench/.test(allText) ? "drench" : /spot spray/.test(allText) ? "spot spray" : "spray";
    apps.push({
      ref: `spray-log row ${row}`, date, time: readTime(cell("time")), target: text(cell("target")), where: where ? [where] : [],
      reEntry: readReEntry(cell("reEntry")), people: people.names, notes: [text(cell("notes")), people.extra].filter(Boolean) as string[],
      water: qty.water, mix: product ? [mixRow()] : [], checks, method,
    });
    return;
  }
  const app = apps.at(-1);
  if (!app) return;
  if (product) {
    app.mix.push(mixRow());
    if (!app.water && qty.water) app.water = qty.water;
    const t = text(cell("target"));
    if (t && !app.target?.toLowerCase().includes(t.toLowerCase())) app.target = app.target ? `${app.target}; ${t}` : t;
    const re = readReEntry(cell("reEntry"));
    if (re.hours !== null && (app.reEntry.hours === null || re.hours > app.reEntry.hours)) app.reEntry = re;
  }
  const where = text(cell("where"));
  if (where && !app.where.includes(where)) app.where.push(where);
  const n = text(cell("notes"));
  if (n) app.notes.push(n);
});

// ---------- products: one name each, the PCP number and group most often written ----------

const mostCommon = (xs: (string | null)[]) => {
  const n = new Map<string, number>();
  for (const x of xs) if (x) n.set(x, (n.get(x) ?? 0) + 1);
  return [...n.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
};
const productName = (raw: string) => known(raw)?.name ?? raw.trim().replace(/\s+/g, " ");
const byProduct = new Map<string, { kind: Kind; pcp: (string | null)[]; group: (string | null)[]; rate: (string | null)[]; re: (number | null)[] }>();
for (const a of apps) for (const m of a.mix) {
  const name = productName(m.raw);
  let p = byProduct.get(name);
  if (!p) byProduct.set(name, (p = { kind: known(m.raw)?.kind ?? "other", pcp: [], group: [], rate: [], re: [] }));
  p.pcp.push(m.pcp); p.group.push(m.group); p.rate.push(m.rate);
  if (a.mix.length === 1) p.re.push(a.reEntry.hours);
}

// The PCP number often had a typo (2862 for 28627): use the most common one for the product,
// but keep what was written on each record.
const client = await pool.connect();
let added = 0, skipped = 0;
try {
  await client.query("BEGIN");
  // Old spray records can fall in closed plug seasons (migration 017).
  await client.query("SET LOCAL app.season_lock = 'off'");
  const productId = new Map<string, number>();
  for (const [name, p] of byProduct) {
    const recentRates = p.rate.slice(-5);
    const res = await client.query(
      `INSERT INTO spray_products (name, pcp_number, group_code, kind, label_rate, re_entry_hours, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,'import')
       ON CONFLICT (name) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
      [name, mostCommon(p.pcp), mostCommon(p.group), p.kind, mostCommon(recentRates), mostCommon(p.re.map((x) => (x === null ? null : String(x))))],
    );
    productId.set(name, res.rows[0].id);
  }
  const locs = (await client.query("SELECT id, code FROM locations")).rows as { id: number; code: string }[];
  const locByCode = new Map(locs.map((l) => [l.code.toUpperCase(), l.id]));

  for (const a of apps) {
    const exists = await client.query("SELECT 1 FROM spray_applications WHERE source_ref = $1", [a.ref]);
    if (exists.rowCount) { skipped++; continue; }
    const where = a.where.join("; ");
    if (!a.mix.length) a.checks.push("No product was written on this row.");
    const ins = await client.query(
      `INSERT INTO spray_applications (applied_on, start_time, method, water_litres, target, location_note, re_entry_hours, re_entry_note,
         applicators, notes, source_ref, needs_check, check_reason, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,'import') RETURNING id`,
      [a.date, a.time, a.method, a.water, a.target, where || null, a.reEntry.hours, a.reEntry.note, a.people, a.notes.join(" ") || null,
        a.ref, a.checks.length > 0, a.checks.join(" ") || null],
    );
    const id = ins.rows[0].id;
    let pos = 1;
    for (const m of a.mix) {
      await client.query(
        "INSERT INTO spray_mix (application_id, position, product_id, pcp_number, group_code, rate, amount) VALUES ($1,$2,$3,$4,$5,$6,$7)",
        [id, pos++, productId.get(productName(m.raw)), m.pcp, m.group, m.rate, m.amount],
      );
    }
    // Link the location codes written in the text (R4, C12, P5) so searching by location finds old sprays too.
    for (const code of locationCodes(where)) {
      const lid = locByCode.get(code);
      if (lid) await client.query("INSERT INTO spray_locations VALUES ($1,$2) ON CONFLICT DO NOTHING", [id, lid]);
    }
    added++;
  }
  await client.query("COMMIT");
} catch (e) {
  await client.query("ROLLBACK");
  throw e;
} finally {
  client.release();
}

/** Codes like R4, C-10, P5 and "C-4 thru C-10" in free text. Bare house numbers aren't guessed. */
function locationCodes(s: string): string[] {
  const out = new Set<string>();
  const up = s.toUpperCase();
  for (const m of up.matchAll(/\b([RCPB])\s*-?\s*(\d{1,2})\s*(?:THRU|THROUGH|TO|-)\s*\1?\s*-?\s*(\d{1,2})\b/g)) {
    for (let n = +m[2]; n <= +m[3] && n - +m[2] < 40; n++) out.add(`${m[1]}${n}`);
  }
  for (const m of up.matchAll(/\b([RCPB])\s*-?\s*(\d{1,2})\b/g)) out.add(`${m[1]}${+m[2]}`);
  return [...out];
}

const checks = apps.filter((a) => a.checks.length).length;
console.log(`Spray records: ${added} applications added${skipped ? `, ${skipped} already in the app` : ""}; ${byProduct.size} products. ${checks} flagged to check.`);
await pool.end();
