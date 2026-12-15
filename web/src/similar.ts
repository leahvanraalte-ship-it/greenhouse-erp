// Look-alike names: catches typos and spacing/format differences before a new plant
// or customer is added ("Rudbeckia fulgida Goldstrum" vs "Rudbeckia fulgida- Goldsturm").

const clean = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/['’"]/g, "").replace(/[^a-z0-9]+/g, " ").trim();

function lev(a: string, b: string): number {
  if (a === b) return 0;
  const row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let prev = row[0]; row[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const cur = row[j];
      row[j] = Math.min(row[j] + 1, row[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = cur;
    }
  }
  return row[b.length];
}

/** 0..1, 1 = same once case, spacing and punctuation are ignored. */
export function likeness(a: string, b: string): number {
  const x = clean(a), y = clean(b);
  if (!x || !y) return 0;
  if (x === y) return 1;
  const whole = 1 - lev(x, y) / Math.max(x.length, y.length);
  // Same words in another order, or one name inside the other ("Goldsturm" vs "Rudbeckia ... Goldsturm").
  const wx = x.split(" "), wy = y.split(" ");
  const shared = wx.filter((w) => w.length > 2 && wy.some((v) => v === w || (w.length > 4 && lev(v, w) <= 1))).length;
  const words = shared / Math.max(wx.length, wy.length);
  return Math.max(whole, words * 0.95);
}

export function lookAlikes<T>(name: string, items: T[], label: (t: T) => string[], min = 0.72, max = 6): { item: T; score: number; matched: string }[] {
  const out: { item: T; score: number; matched: string }[] = [];
  for (const it of items) {
    let best = 0, matched = "";
    for (const l of label(it)) { const s = likeness(name, l); if (s > best) { best = s; matched = l; } }
    if (best >= min) out.push({ item: it, score: best, matched });
  }
  return out.sort((a, b) => b.score - a.score).slice(0, max);
}

/** Plant names must follow "Genus species- Cultivar" (species and cultivar optional:
 *  "Genus species", "Genus- Cultivar"; hybrids "Genus x species"). */
const PLANT_NAME = /^[A-Z][a-z]+(?: (?:[a-z][a-z.\-]*|x|×))*(?:- [^\s-].*)?$/;

export function plantNameProblem(name: string): string | null {
  const n = name.trim();
  if (PLANT_NAME.test(n) && !/\s{2,}/.test(n)) return null;
  if (!/^[A-Z][a-z]+/.test(n)) return "Start with the genus, capitalized: Rudbeckia, not rudbeckia.";
  if (/\(|\)/.test(n)) return "No brackets: put other names or notes somewhere else.";
  if (/ - |-[A-Za-z'"]/.test(n.replace(/^[A-Za-z]+ [a-z]+-[a-z]+/, ""))) return 'The dash goes right after the species, then one space: "Genus species- Cultivar".';
  return 'Use "Genus species- Cultivar": genus capitalized, species lower case, then a dash and a space before the cultivar.';
}

/** Best guess at the same name in the right format, or null if it can't tell. */
export function suggestPlantName(name: string): string | null {
  let n = name.trim().replace(/\s+/g, " ").replace(/\s*-\s*(?=[A-Z'"0-9])/, "- ");
  const words = n.split(" ");
  if (!words[0]) return null;
  words[0] = words[0].charAt(0).toUpperCase() + words[0].slice(1).toLowerCase();
  n = words.join(" ");
  if (!n.includes("- ")) {
    // Genus, then lower-case species words, then the first capitalized word starts the cultivar.
    const w = n.split(" ");
    const at = w.findIndex((x, i) => i > 0 && /^[A-Z'"0-9]/.test(x) && x !== "x");
    // A capitalized second word in a long name may be a misspelled species: don't guess.
    if (at === 1 && w.length > 2 && /^[a-z]/.test(w[w.length - 1])) return null;
    if (at > 0) n = `${w.slice(0, at).join(" ")}- ${w.slice(at).join(" ")}`;
  }
  return plantNameProblem(n) ? null : n === name.trim() ? null : n;
}
