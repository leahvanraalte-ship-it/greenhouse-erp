// Lead time engine: a line-by-line port of Leah's Lead Time Database.xlsm
// (modWeights, modStatistics, modCalculation, modPlantParsing, modReversePlanning).
// Used by the server for start-by dates and by the lookup screen, so every number
// matches what the workbook would show for the same records and settings.

export type LeadMethod = "Seed" | "Cuttings" | "Split";

/** One finished crop: started on a date, saleable on a later date. */
export type LeadRecord = {
  id: string;               // "LTD 20260827_133916_00004" or "lot 123"
  source: "history" | "lot";
  plant: string;            // name as shown
  genus: string; species: string; cultivar: string;
  method: string;           // Seed / Cuttings / Split
  size: string;             // effective size: final size if transplanted, else the starting size
  initialSize: string | null;
  startedOn: string;        // yyyy-mm-dd
  saleableOn: string | null;
  leadDays: number;
  excluded?: boolean;
};

export type LeadSettings = {
  exactThreshold: number;        // ExactObservationThreshold
  minWeight: number;             // MinimumInclusionWeight
  minSD: number;                 // MinimumSD
  sizeRanks: Record<string, number>;          // tblPlugSizeRanks
  sizeWeights: Record<number, number>;        // tblSizeWeights (rank difference -> weight)
  monthWeights: Record<number, number>;       // tblMonthWeights (month distance -> weight)
  speciesDifferent: number;      // tblFactorWeights Species DifferentWeight
  cultivarDifferent: number;     // tblFactorWeights Cultivar DifferentWeight
  premiums: Record<number, number>;           // tblReliabilityPremiums (sample size -> premium)
};

/** The values in the workbook's Settings sheet (Dec 2026). */
export const DEFAULT_LEAD_SETTINGS: LeadSettings = {
  exactThreshold: 10,
  minWeight: 0.02,
  minSD: 0.1,
  sizeRanks: { "72": 1, "50": 2, "38": 3, "32": 4 },
  sizeWeights: { 0: 1, 1: 0.4, 2: 0.3, 3: 0.25 },
  monthWeights: { 0: 1, 1: 0.3, 2: 0.2, 3: 0.1 },
  speciesDifferent: 0.15,
  cultivarDifferent: 0.35,
  premiums: { 2: 0.1, 3: 0.08, 4: 0.06, 5: 0.05, 6: 0.04, 7: 0.03, 8: 0.02, 9: 0.01, 10: 0 },
};

export const SPECIES_UNSPECIFIED = "UNSPECIFIED";

export type LeadTarget = { genus: string; species: string; cultivar: string; method: string; size: string; month: number };

export type Contributor = { record: LeadRecord; weight: number; exact: boolean };

export type LeadResult = {
  target: LeadTarget;
  exactCount: number;
  contributingCount: number;
  effectiveWeighted: number;     // EffectiveWeightedSampleSize = sum of weights
  statisticalN: number;          // Kish (sum w)^2 / sum w^2
  average: number;               // AverageLeadTime (days)
  calcSD: number;                // CalculatedSD (fraction of the average)
  premium: number;               // ReliabilityPremium
  finalSD: number;               // FinalSD
  working: number;               // WorkingLeadTime (whole days)
  grade: "A" | "B" | "C" | "D" | "E" | "F";
  method: "Exact" | "Exact Only - Limited Data" | "Exact + Weighted Enhancement" | "Weighted Estimate" | "Insufficient Data" | "No Data";
  status: string;
  contributors: Contributor[];
};

// ---------- text normalising (modUtilities) ----------

/** Excel's TRIM: no leading/trailing spaces, runs of spaces become one. Non-breaking spaces count. */
export function normText(v: unknown): string {
  if (v === null || v === undefined) return "";
  return String(v).replace(/ /g, " ").replace(/ +/g, " ").trim();
}

export function normMethod(v: unknown): string {
  const s = normText(v).toLowerCase();
  if (s === "seed" || s === "s") return "Seed";
  if (s === "cutting" || s === "cuttings" || s === "c") return "Cuttings";
  if (s === "split" || s === "division" || s === "divisions" || s === "sp") return "Split";
  return s.replace(/\b\w/g, (c) => c.toUpperCase());
}

export function normSize(v: unknown): string {
  if (v === null || v === undefined) return "";
  if (typeof v === "number") return String(Number(v.toFixed(8)));
  let s = normText(v).toLowerCase();
  if (!s) return "";
  if (/^-?\d+(\.\d+)?$/.test(s)) return String(Number(s));
  s = s.replace(/plugs/g, "").replace(/plug/g, "").replace(/cells/g, "").replace(/cell/g, "").trim();
  if (!s) return "";
  if (s.length > 1 && s.endsWith("s") && /^\d+(\.\d+)?$/.test(s.slice(0, -1))) s = s.slice(0, -1);
  return s.trim();
}

// ---------- plant names (modPlantParsing) ----------

function removeParenthetical(t: string): string {
  let depth = 0, out = "";
  for (const ch of t) {
    if (ch === "(") depth++;
    else if (ch === ")") { if (depth > 0) depth--; }
    else if (depth === 0) out += ch;
  }
  return normText(out);
}

/** "Genus species- Cultivar" -> parts. A name with no species gets UNSPECIFIED. */
export function parsePlantName(full: string): { genus: string; species: string; cultivar: string } | null {
  const s = normText(full);
  if (!s) return null;
  // The workbook splits at the first "-". The app splits at the first "- " when there is one,
  // so a hyphen inside a species (Aster novae-angliae- Purple Dome) stays in the species.
  const spaced = s.indexOf("- ");
  const dash = spaced >= 0 ? spaced : s.indexOf("-");
  let botanical = s, cultivar = "";
  if (dash >= 0) { botanical = s.slice(0, dash).trim(); cultivar = s.slice(dash + 1).trim(); }
  const words = removeParenthetical(botanical).split(" ").filter((w) => w !== "");
  const genus = (words[0] ?? "").trim();
  if (!genus) return null;
  const species = words.length <= 1 ? SPECIES_UNSPECIFIED : words.slice(1).join(" ");
  return { genus, species, cultivar };
}

// ---------- weights (modWeights) ----------

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

export function monthDistance(a: number, b: number): number {
  const d = Math.abs(a - b);
  return 12 - d < d ? 12 - d : d;
}

function sizeWeight(s: LeadSettings, t: string, c: string): number {
  if (same(t, c)) return 1;
  const tr = s.sizeRanks[normSize(t)], cr = s.sizeRanks[normSize(c)];
  if (tr === undefined || cr === undefined) return 0;
  return s.sizeWeights[Math.abs(tr - cr)] ?? 0;
}

function monthWeight(s: LeadSettings, t: number, c: number): number {
  if (t < 1 || t > 12 || c < 1 || c > 12) return 0;
  return s.monthWeights[monthDistance(t, c)] ?? 0;
}

export function similarityWeight(s: LeadSettings, t: LeadTarget, c: LeadTarget): number {
  if (!same(t.genus, c.genus)) return 0;
  if (!same(t.method, c.method)) return 0;
  let w = same(t.species, c.species) ? 1 : s.speciesDifferent;
  if (w === 0) return 0;
  w *= same(t.cultivar, c.cultivar) ? 1 : s.cultivarDifferent;
  if (w === 0) return 0;
  w *= sizeWeight(s, t.size, c.size);
  if (w === 0) return 0;
  w *= monthWeight(s, t.month, c.month);
  if (w === 0) return 0;
  if (w < s.minWeight) return 0;
  return w;
}

export function isExact(t: LeadTarget, c: LeadTarget): boolean {
  return same(t.genus, c.genus) && same(t.species, c.species) && same(t.cultivar, c.cultivar) &&
    same(t.method, c.method) && same(t.size, c.size) && t.month === c.month;
}

// ---------- statistics (modStatistics) ----------

function weightedMean(v: number[], w: number[]): number {
  let sv = 0, sw = 0;
  for (let i = 0; i < v.length; i++) { sv += v[i] * w[i]; sw += w[i]; }
  return sw > 0 ? sv / sw : 0;
}

function weightedSDPercent(v: number[], w: number[], mean: number): number {
  if (v.length < 2 || mean <= 0) return 0;
  let sw = 0, sw2 = 0, dev = 0;
  for (let i = 0; i < v.length; i++) { sw += w[i]; sw2 += w[i] ** 2; dev += w[i] * (v[i] - mean) ** 2; }
  if (sw <= 0) return 0;
  const denom = sw - sw2 / sw;
  if (denom <= 0) return 0;
  return Math.sqrt(dev / denom) / mean;
}

export function reliabilityPremium(s: LeadSettings, n: number): number {
  if (n < 2) return 0.1;
  const k = Math.floor(n);
  if (k >= 10) return 0;
  return s.premiums[k] ?? 0;
}

/** Excel ROUNDUP(x, 0) for positive numbers, guarding against floating point dust (e.g. 84.0000000001). */
function roundUp(x: number): number {
  return Math.ceil(Number(x.toFixed(9)));
}

export function grade(exact: number, eff: number, ok: boolean): LeadResult["grade"] {
  if (!ok) return "F";
  if (exact >= 20) return "A";
  if (exact >= 10) return "B";
  if (exact >= 5) return "C";
  if (exact >= 2) return "D";
  if (exact === 1) return "E";
  if (eff >= 10) return "B";
  if (eff >= 5) return "C";
  if (eff >= 2) return "D";
  if (eff >= 1) return "E";
  return "F";
}

// ---------- the calculation (modCalculation) ----------

export function recordTarget(r: LeadRecord): LeadTarget {
  return {
    genus: normText(r.genus), species: normText(r.species) || SPECIES_UNSPECIFIED, cultivar: normText(r.cultivar),
    method: normMethod(r.method), size: normSize(r.size), month: Number(r.startedOn.slice(5, 7)),
  };
}

function eligible(r: LeadRecord): boolean {
  if (r.excluded) return false;
  if (!(r.leadDays > 0)) return false;
  const m = Number(r.startedOn?.slice(5, 7));
  if (!(m >= 1 && m <= 12)) return false;
  if (!normText(r.genus) || !normText(r.method) || !normSize(r.size)) return false;
  return true;
}

export function calculateLeadTime(records: LeadRecord[], target: LeadTarget, s: LeadSettings = DEFAULT_LEAD_SETTINGS): LeadResult {
  const t: LeadTarget = { ...target, method: normMethod(target.method), size: normSize(target.size), species: target.species || SPECIES_UNSPECIFIED };
  const res: LeadResult = {
    target: t, exactCount: 0, contributingCount: 0, effectiveWeighted: 0, statisticalN: 0, average: 0, calcSD: 0,
    premium: 0, finalSD: 0, working: 0, grade: "F", method: "No Data", status: "", contributors: [],
  };
  const pool = records.filter(eligible).map((r) => ({ r, c: recordTarget(r) }));
  if (pool.length === 0) { res.status = "There are no lead time records yet."; return res; }

  const exact = pool.filter((p) => isExact(t, p.c));
  res.exactCount = exact.length;
  const exactOnly = exact.length >= s.exactThreshold;
  let related = false;
  if (exactOnly) {
    res.contributors = exact.map((p) => ({ record: p.r, weight: 1, exact: true }));
  } else {
    for (const p of pool) {
      const w = similarityWeight(s, t, p.c);
      if (w > 0) {
        res.contributors.push({ record: p.r, weight: w, exact: isExact(t, p.c) });
        if (w < 0.999999) related = true;
      }
    }
  }
  const v = res.contributors.map((c) => c.record.leadDays), w = res.contributors.map((c) => c.weight);
  res.contributingCount = v.length;
  res.effectiveWeighted = w.reduce((a, b) => a + b, 0);
  const sw2 = w.reduce((a, b) => a + b * b, 0);
  res.statisticalN = sw2 > 0 ? res.effectiveWeighted ** 2 / sw2 : 0;

  const ok = v.length >= 2 && (res.exactCount >= 2 || res.effectiveWeighted >= 1);
  if (!ok) {
    if (res.exactCount === 0 && v.length === 0) { res.method = "No Data"; res.status = "No qualifying exact or related records were found."; }
    else { res.method = "Insufficient Data"; res.status = "Not enough relevant observations are available for a recommendation."; }
    res.grade = "F";
    return res;
  }

  res.average = weightedMean(v, w);
  res.calcSD = weightedSDPercent(v, w, res.average);
  const relN = exactOnly ? res.exactCount : res.effectiveWeighted;
  res.premium = reliabilityPremium(s, relN);
  res.finalSD = Math.max(s.minSD, res.calcSD + res.premium);
  res.working = res.average > 0 ? roundUp(res.average * (1 + res.finalSD)) : 0;
  res.method = res.exactCount >= s.exactThreshold ? "Exact"
    : res.exactCount === 0 ? "Weighted Estimate"
    : related ? "Exact + Weighted Enhancement" : "Exact Only - Limited Data";
  res.grade = grade(res.exactCount, res.effectiveWeighted, true);
  res.status = "Recommendation available.";
  res.contributors.sort((a, b) => b.weight - a.weight || a.record.startedOn.localeCompare(b.record.startedOn));
  return res;
}

// ---------- reverse planner (modReversePlanning) ----------

const DAY = 86400000;
const toDate = (iso: string) => new Date(iso.slice(0, 10) + "T00:00:00Z");
const iso = (d: Date) => d.toISOString().slice(0, 10);
const addDays = (d: Date, n: number) => new Date(d.getTime() + n * DAY);

export type StartBy = {
  ok: boolean;
  lastStart: string | null;       // Last Possible Start Date
  needBy: string;                 // Required Saleable Date
  projected: string | null;       // Projected Saleable Date
  working: number | null;         // Working Lead Time used (days)
  average: number | null;
  allowance: number | null;       // Built-In Allowance = working - ROUND(average)
  grade: LeadResult["grade"];
  method: LeadResult["method"];
  month: number | null;           // the start month whose model was used
  guidance: string;
  monthly: LeadResult[];          // all 12 monthly models (index 0 = January)
};

export function gradeGuidance(g: string): string {
  switch (g.toUpperCase()) {
    case "A": return "Strong recommendation based on extensive exact historical evidence.";
    case "B": return "Good recommendation supported by substantial historical evidence.";
    case "C": return "Moderate recommendation. Some production variation should still be expected.";
    case "D": return "Use with caution. This date is based on limited supporting evidence.";
    case "E": return "Preliminary estimate. Historical evidence is limited, so the crop should be monitored closely.";
    default: return "A reliable Last Possible Start Date could not be calculated because the available historical evidence is insufficient.";
  }
}

/** Excel ROUND(x, 0): halves round away from zero. */
const excelRound = (x: number) => Math.sign(x) * Math.round(Math.abs(x));

/** The 12 monthly models for a plant, method and size (index 0 = January). */
export function monthlyModels(records: LeadRecord[], plant: { genus: string; species: string; cultivar: string },
  method: string, size: string, s: LeadSettings = DEFAULT_LEAD_SETTINGS): LeadResult[] {
  // Only the same genus and method can ever contribute, so narrow the records once.
  const g = normText(plant.genus).toLowerCase(), meth = normMethod(method).toLowerCase();
  const pool = records.filter((r) => normText(r.genus).toLowerCase() === g && normMethod(r.method).toLowerCase() === meth);
  const out: LeadResult[] = [];
  for (let m = 1; m <= 12; m++) out.push(calculateLeadTime(pool, { ...plant, method, size, month: m }, s));
  return out;
}

export function lastPossibleStart(records: LeadRecord[], plant: { genus: string; species: string; cultivar: string },
  method: string, size: string, needBy: string, s: LeadSettings = DEFAULT_LEAD_SETTINGS): StartBy {
  return reversePlan(monthlyModels(records, plant, method, size, s), needBy);
}

/**
 * The latest start date that still finishes by needBy. Each calendar month uses its own
 * monthly model, and a month's model can only give a start date inside that month.
 */
export function reversePlan(monthly: LeadResult[], needBy: string): StartBy {
  let maxWorking = 0;
  for (const r of monthly) if (r.grade !== "F" && r.working > 0) maxWorking = Math.max(maxWorking, r.working);
  const out: StartBy = { ok: false, lastStart: null, needBy, projected: null, working: null, average: null, allowance: null, grade: "F", method: "Insufficient Data", month: null, guidance: "", monthly };
  if (maxWorking <= 0) {
    out.guidance = "A reliable Last Possible Start Date could not be calculated because every monthly model has insufficient data.";
    return out;
  }
  const req = toDate(needBy);
  const horizon = addDays(req, -(maxWorking + 31));
  let cursor = new Date(Date.UTC(horizon.getUTCFullYear(), horizon.getUTCMonth(), 1));
  const finalMonth = new Date(Date.UTC(req.getUTCFullYear(), req.getUTCMonth(), 1));
  let best: { date: Date; projected: Date; r: LeadResult; m: number } | null = null;
  while (cursor <= finalMonth) {
    const monthEnd = new Date(Date.UTC(cursor.getUTCFullYear(), cursor.getUTCMonth() + 1, 0));
    const m = cursor.getUTCMonth() + 1;
    const r = monthly[m - 1];
    if (r.grade !== "F" && r.working > 0) {
      const unrestricted = addDays(req, -r.working);
      const cand = unrestricted < monthEnd ? unrestricted : monthEnd;
      if (cand >= cursor) {
        const projected = addDays(cand, r.working);
        if (projected <= req && (!best || cand > best.date)) best = { date: cand, projected, r, m };
      }
    }
    cursor = new Date(Date.UTC(cursor.getUTCFullYear(), cursor.getUTCMonth() + 1, 1));
  }
  if (!best) {
    out.guidance = "No supported monthly model produced a start date that would finish by the required saleable date.";
    return out;
  }
  out.ok = true;
  out.lastStart = iso(best.date);
  out.projected = iso(best.projected);
  out.working = best.r.working;
  out.average = best.r.average;
  out.allowance = Math.max(0, best.r.working - excelRound(best.r.average));
  out.grade = best.r.grade;
  out.method = best.r.method;
  out.month = best.m;
  out.guidance = gradeGuidance(best.r.grade);
  return out;
}

/** Same rule as the workbook's RecordHash, used to skip a lot already in the history. */
export function recordHash(plant: string, method: string, size: string, startedOn: string, saleableOn: string, leadDays: number): string {
  const num = (x: string) => (/^\d+(\.\d+)?$/.test(x) ? x + "." : x);
  return [normText(plant).toLowerCase(), normMethod(method).toLowerCase(), num(normSize(size)), startedOn.replace(/-/g, ""), saleableOn.replace(/-/g, ""), num(String(leadDays))].join("|");
}
