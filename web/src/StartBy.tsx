// Start-by dates from the lead time engine, shown the same way on every screen.
import { fmtDate, today, type LineStartBy } from "./api.ts";

const addDays = (d: string, n: number) => { const x = new Date(`${d}T12:00:00`); x.setDate(x.getDate() + n); return x.toLocaleDateString("en-CA"); };

/** "late" = start-by already passed, "soon" = within 2 weeks, "later", or "none" (not enough history). */
export function startByState(date: string | null | undefined): "late" | "soon" | "later" | "none" {
  if (!date) return "none";
  const t = today();
  if (date < t) return "late";
  if (date <= addDays(t, 14)) return "soon";
  return "later";
}

export const START_BY_FILTERS: Record<string, string> = { late: "Start-by passed", soon: "Start within 2 weeks", "4w": "Start within 4 weeks", none: "No start-by (not enough history)" };

export function matchesStartByFilter(f: string, date: string | null | undefined): boolean {
  if (!f) return true;
  const st = startByState(date);
  if (f === "4w") return !!date && date <= addDays(today(), 28);
  return f === st;
}

const METHOD_WORD: Record<string, string> = { Seed: "seed", Cuttings: "cuttings", Split: "split" };

/** One chip per method (b lines show seed and cuttings). quiet = line already covered, so no colour. */
/** Opens the Lead times screen for this plant, method, size and date. */
export function openLeadTime(q: { plant: string | null; method: string; size: string; need_by: string }) {
  if (q.plant) window.dispatchEvent(new CustomEvent("open-lead-time", { detail: q }));
}

export function StartByChips({ list, quiet, line }: { list: LineStartBy[] | undefined; quiet?: boolean; line?: { plant: string | null; size: string; target_date: string } }) {
  if (!list) return <span className="muted">…</span>;
  const many = list.length > 1;
  const ok = list.filter((x) => x.lastStart);
  if (ok.length === 0) {
    return <span className="muted" title="Not enough lead time history for this plant, method and size close to that start month.">no data</span>;
  }
  return (
    <span style={{ display: "inline-flex", gap: 4, flexWrap: "wrap" }}>
      {ok.map((x) => {
        const st = startByState(x.lastStart);
        const cls = quiet ? "none" : st === "late" ? "bad" : st === "soon" ? "warn" : "none";
        return (
          <span key={x.method} className={`chip ${cls}`} style={{ whiteSpace: "nowrap", cursor: line ? "pointer" : undefined }}
            onClick={line ? (e) => { e.stopPropagation(); openLeadTime({ plant: line.plant, method: x.method, size: line.size.toUpperCase() === "FLEX" ? "38" : line.size, need_by: line.target_date }); } : undefined}
            title={`${x.method}: start by ${fmtDate(x.lastStart)}. Working lead time ${x.working} days, grade ${x.grade} (${x.calc}).${line ? " Click to see how." : ""}`}>
            {many ? `${METHOD_WORD[x.method] ?? x.method} ` : ""}{fmtDate(x.lastStart).replace(/, \d{4}$/, "")} <small>{x.grade}</small>
          </span>
        );
      })}
    </span>
  );
}
