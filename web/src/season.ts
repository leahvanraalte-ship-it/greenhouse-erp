// The plug season runs September 1 to August 31 of the following year (Leah, Dec 15 2026).
// "2026-27" = Sep 1, 2026 to Aug 31, 2027. Everything in the app that talks about a season uses this.
import { today } from "./api.ts";

export type Season = { label: string; start: string; end: string; startYear: number };

export function seasonStarting(startYear: number): Season {
  return { label: `${startYear}-${String((startYear + 1) % 100).padStart(2, "0")}`, start: `${startYear}-09-01`, end: `${startYear + 1}-08-31`, startYear };
}
/** The season a date falls in: September onwards belongs to the season starting that year. */
export function seasonOf(date: string): Season {
  const y = Number(date.slice(0, 4)), m = Number(date.slice(5, 7));
  return seasonStarting(m >= 9 ? y : y - 1);
}
export const currentSeason = () => seasonOf(today());
