// The app's search rule, the same on every page: every word typed must appear somewhere in the row,
// in any order, upper or lower case. "echinacea 38 cbv" finds Echinacea in 38s for CBV.
export const searchWords = (q: string) => q.toLowerCase().split(/\s+/).filter(Boolean);

/** True when every word of q is somewhere in the given bits of text (blank q matches everything). */
export function matchesSearch(q: string, ...parts: (string | number | null | undefined)[]): boolean {
  const words = searchWords(q);
  if (!words.length) return true;
  const text = parts.filter((p) => p !== null && p !== undefined && p !== "").join(" ").toLowerCase();
  return words.every((w) => text.includes(w));
}
