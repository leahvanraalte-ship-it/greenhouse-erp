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

/** Plant names follow "Genus species- Cultivar" (cultivar optional). */
export function plantNameProblem(name: string): string | null {
  const n = name.trim();
  if (/^[A-Z][a-z]+- \S/.test(n)) return null; // "Genus- Cultivar" (no species) is fine
  if (!/^[A-Z][a-z]+(\s|$)/.test(n)) return "Start with the genus, capitalized (e.g. Rudbeckia).";
  if (/\s-\s/.test(n) || /[a-z]-[A-Z]/.test(n)) return 'Put the dash right after the species, then a space: "Genus species- Cultivar".';
  const [genus, rest] = [n.split(" ")[0], n.slice(n.indexOf(" ") + 1)];
  if (n.includes(" ") && /^[A-Z]/.test(rest) && !rest.startsWith("x ") && genus) return 'The species is lower case: "Genus species- Cultivar".';
  return null;
}
