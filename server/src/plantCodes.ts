// Plant codes and lot codes (Leah, Dec 17 2026).
//
// Every plant gets a short code built the way the SKUs are: 4 letters of the genus, then
// 2 letters of the first cultivar word (or the species, when there's no cultivar) and
// 1 letter of each word after it. ECHIMA = Echinacea purpurea- Magnus, ECHIMAS = Magnus
// Superior, ACHIMI = Achillea millefolium. When two plants would get the same code, the
// last word gets more letters until they differ: DIGIDAPE / DIGIDAPU (Dalmatian Peach /
// Purple). The size is NOT part of it, because a lot changes size when it's transplanted.
//
// A code never changes by itself once it's given out: adding Dalmatian Purple later gives
// Purple the longer code and Peach keeps its own. If someone edits a code by hand, the old
// one is kept as a former code, and no other plant can ever take it (lots already carry it).
//
// Lot codes are plant code + 2-digit year started + number for that plant and year:
// ECHIMA-26-007. Lots made before this keep their L-0001 codes.
import type pg from "pg";

type Client = { query: pg.Pool["query"] };

// Small words and tags that aren't part of the plant's own name.
const SKIP = /^(x|×|sp\.?|spp\.?|var\.?|subsp\.?|ssp\.?|of|the|and|&|in|a|an|on|pw|\(old\)|\d+g)$/i;

/** The words a code is built from: genus, then cultivar words (or species words). */
function parts(name: string): { genus: string; words: string[] } {
  const letters = (w: string) => w.normalize("NFD").replace(/[^A-Za-z0-9]/g, "").toUpperCase();
  const dash = name.indexOf("- ");
  const before = (dash >= 0 ? name.slice(0, dash) : name).trim().split(/\s+/);
  const genus = letters(before[0] ?? "");
  const tail = dash >= 0 ? name.slice(dash + 2).split(/[\s-]+/) : before.slice(1);
  return { genus, words: tail.filter((w) => !SKIP.test(w)).map(letters).filter(Boolean) };
}

/** The code for a plant, with `extra` more letters taken from word number `at` (default: the last word). */
export function codeFor(name: string, extra = 0, at?: number): string {
  const { genus, words } = parts(name);
  const pos = at ?? words.length - 1;
  return genus.slice(0, 4) + words.map((w, i) => w.slice(0, (i === 0 ? 2 : 1) + (i === pos ? extra : 0))).join("");
}

/** Codes no plant may be given: every plant's code and every former code. */
async function takenCodes(db: Client): Promise<Set<string>> {
  const { rows } = await db.query("SELECT code, name FROM plants WHERE code IS NOT NULL UNION ALL SELECT code, NULL FROM plant_former_codes");
  const taken = new Set(rows.map((r) => r.code as string));
  // A short code that other plants were lengthened away from stays free of new plants too:
  // with DIGIDAPE and DIGIDAPU in use, Dalmatian Pink becomes DIGIDAPI, not DIGIDAP.
  for (const r of rows) if (r.name && codeFor(r.name) !== r.code) taken.add(codeFor(r.name));
  return taken;
}

/**
 * Picks codes for plants that don't have one yet. Plants that would clash with each other
 * all get longer codes (DIGIDAPE / DIGIDAPU); a plant that clashes with a code already
 * given out gets the longer one itself. Returns how many plants got a code.
 */
export async function fillPlantCodes(db: Client, onlyPlantId?: number): Promise<number> {
  const { rows: need } = await db.query(
    `SELECT id, name FROM plants WHERE code IS NULL ${onlyPlantId ? "AND id = $1" : ""} ORDER BY id`, onlyPlantId ? [onlyPlantId] : []);
  if (!need.length) return 0;
  const taken = await takenCodes(db);
  // Group the new plants that start from the same code.
  const groups = new Map<string, { id: number; name: string }[]>();
  for (const p of need) {
    const base = codeFor(p.name);
    groups.set(base, [...(groups.get(base) ?? []), p]);
  }
  for (const group of groups.values()) {
    // Add letters to one word at a time, fewest letters first, last word first: DIGIDAP -> DIGIDAPE / DIGIDAPU.
    const most = Math.max(...group.map((p) => parts(p.name).words.length));
    let chosen: string[] | null = null;
    for (let extra = 0; extra <= 12 && !chosen; extra++) {
      for (let at = most - 1; at >= 0 && !chosen; at--) {
        if (extra === 0 && at !== most - 1) continue;
        const codes = group.map((p) => codeFor(p.name, extra, Math.min(at, parts(p.name).words.length - 1)));
        if (new Set(codes).size === codes.length && codes.every((c) => c && !taken.has(c))) chosen = codes;
      }
    }
    // The same words all the way (usually the same plant entered twice): number them instead.
    chosen ??= group.map((p) => {
      const base = codeFor(p.name) || "PLANT";
      let n = 2, c = base;
      while (taken.has(c)) c = `${base}${n++}`;
      taken.add(c);
      return c;
    });
    for (let i = 0; i < group.length; i++) {
      taken.add(chosen[i]);
      await db.query("UPDATE plants SET code = $2 WHERE id = $1", [group[i].id, chosen[i]]);
    }
  }
  return need.length;
}

/** Checks a hand-typed code. Returns it cleaned up, or throws with a plain message. */
export async function checkNewCode(db: Client, plantId: number, typed: string): Promise<string> {
  const code = typed.trim().toUpperCase();
  if (!/^[A-Z0-9]{2,12}$/.test(code)) throw Object.assign(new Error("A plant code is 2 to 12 letters or numbers, no spaces."), { statusCode: 400 });
  const [p] = (await db.query("SELECT name FROM plants WHERE code = $1 AND id <> $2", [code, plantId])).rows;
  if (p) throw Object.assign(new Error(`${code} is already the code for ${p.name}.`), { statusCode: 409 });
  const [f] = (await db.query("SELECT p.name FROM plant_former_codes f JOIN plants p ON p.id = f.plant_id WHERE f.code = $1 AND f.plant_id <> $2", [code, plantId])).rows;
  if (f) throw Object.assign(new Error(`${code} used to be the code for ${f.name}, and its lots still carry it. Pick a different code.`), { statusCode: 409 });
  return code;
}

/** Next lot code for a plant: ECHIMA-26-007. Call inside a transaction holding the lots lock. */
export async function nextLotCode(db: Client, plantId: number, startedOn: string | Date | null): Promise<string> {
  await fillPlantCodes(db, plantId);
  const [{ code }] = (await db.query("SELECT code FROM plants WHERE id = $1", [plantId])).rows;
  // A typed date "2026-12-17" is read as written; a date from the database is a local date.
  const year = typeof startedOn === "string" && /^\d{4}/.test(startedOn) ? Number(startedOn.slice(0, 4))
    : startedOn instanceof Date && !isNaN(startedOn.getTime()) ? startedOn.getFullYear() : new Date().getFullYear();
  const yy = String(year % 100).padStart(2, "0");
  const prefix = `${code}-${yy}-`;
  const [{ n }] = (await db.query(
    "SELECT COALESCE(MAX(substring(lot_code from length($1) + 1)::int), 0) + 1 AS n FROM lots WHERE starts_with(lot_code, $1) AND substring(lot_code from length($1) + 1) ~ '^[0-9]+$'",
    [prefix])).rows;
  return `${prefix}${String(n).padStart(3, "0")}`;
}
