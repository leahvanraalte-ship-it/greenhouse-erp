// The plug season runs December 1 to November 30 of the following year (Leah, Dec 15 2026;
// first Sept 1 to Aug 31, moved to Dec 1 the same day so fall work stays with its season).
// "2026-27" = Dec 1, 2026 to Nov 30, 2027. Everything in the app that talks about a season uses this.
// The database has the same rule in season_start_year() (migration 019).
export const SEASON_RUNS = "December 1 to November 30";
import { today } from "./api.ts";

export type Season = { label: string; start: string; end: string; startYear: number };

export function seasonStarting(startYear: number): Season {
  return { label: `${startYear}-${String((startYear + 1) % 100).padStart(2, "0")}`, start: `${startYear}-12-01`, end: `${startYear + 1}-11-30`, startYear };
}
/** The season a date falls in: December belongs to the season starting that year. */
export function seasonOf(date: string): Season {
  const y = Number(date.slice(0, 4)), m = Number(date.slice(5, 7));
  return seasonStarting(m >= 12 ? y : y - 1);
}
export const currentSeason = () => seasonOf(today());
