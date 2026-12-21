// Location names: how they're tidied, and typing several at once ("C16-C20, Wall 2").

/** "r 12" and "R-12" are R12; anything longer keeps the words as typed. */
export function tidyCode(s: unknown): string {
  const t = String(s ?? "").trim().replace(/\s+/g, " ");
  const m = t.match(/^([a-z]{1,2})[\s-]*0*(\d{1,3})$/i);
  return m ? m[1].toUpperCase() + m[2] : t;
}

const MOST = 60;

/** One name, several with commas, or a run: "C16-C20", "C16 to 20". */
export function parseCodes(text: string): { codes: string[] } | { error: string } {
  const out = new Map<string, string>();
  for (const part of text.split(/[,;\n]/).map((p) => p.trim()).filter(Boolean)) {
    const run = part.match(/^([a-z]{1,2})\s*(\d{1,3})\s*(?:-|–|to|thru|through)\s*([a-z]{0,2})\s*(\d{1,3})$/i);
    if (!run) { const c = tidyCode(part); out.set(c.toLowerCase(), c); continue; }
    const [, letters, from, letters2, to] = run;
    if (letters2 && letters2.toUpperCase() !== letters.toUpperCase()) return { error: `"${part}" starts with one letter and ends with another. Type them as two runs.` };
    if (+to < +from) return { error: `"${part}" runs backwards. Type the lowest number first.` };
    if (+to - +from >= MOST) return { error: `"${part}" is ${+to - +from + 1} places. Add at most ${MOST} at once.` };
    for (let n = +from; n <= +to; n++) { const c = `${letters.toUpperCase()}${n}`; out.set(c.toLowerCase(), c); }
  }
  const codes = [...out.values()];
  if (!codes.length) return { error: "Type the location's name, like C16." };
  if (codes.length > MOST) return { error: `That's ${codes.length} places. Add at most ${MOST} at once.` };
  const long = codes.find((c) => c.length > 40);
  if (long) return { error: `"${long}" is too long for a name. Put the details in Notes.` };
  return { codes };
}
