// Small charts shared by the reports: one series in the app's green, numbers on hover.
import { useState } from "react";
import { fmtDate } from "./api.ts";

export const fmtInt = (n: number) => Math.round(n).toLocaleString();
const iso = (d: Date) => d.toLocaleDateString("en-CA");
export const addDays = (s: string, n: number) => { const [y, m, d] = s.split("-").map(Number); return iso(new Date(y, m - 1, d + n)); };
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const monday = (s: string) => { const [y, m, d] = s.split("-").map(Number); const dt = new Date(y, m - 1, d); return iso(new Date(y, m - 1, d - ((dt.getDay() + 6) % 7))); };

/** Adds values up by week (ranges up to ~18 months), month (up to 6 years) or year, with empty periods kept. */
export function timeBuckets(from: string, to: string, items: { date: string; value: number }[], tip: (n: number) => string): { by: "week" | "month" | "year"; bars: Bar[] } {
  const spanDays = (Date.parse(to) - Date.parse(from)) / 86400000;
  const by: "week" | "month" | "year" = spanDays <= 550 ? "week" : spanDays <= 2200 ? "month" : "year";
  const keyOf = (d: string) => (by === "week" ? monday(d) : by === "month" ? d.slice(0, 7) : d.slice(0, 4));
  const sums = new Map<string, number>();
  for (const x of items) if (x.date >= from && x.date <= to) sums.set(keyOf(x.date), (sums.get(keyOf(x.date)) ?? 0) + x.value);
  const bars: Bar[] = [];
  if (by === "week") {
    for (let w = monday(from); w <= to; w = addDays(w, 7)) {
      const [, m, d] = w.split("-").map(Number);
      const n = sums.get(w) ?? 0;
      bars.push({ key: w, label: `${MONTHS[m - 1]} ${d}`, value: n, tip: `Week of ${fmtDate(w)}: ${tip(n)}` });
    }
  } else if (by === "month") {
    let [y, m] = from.split("-").map(Number);
    const [ty, tm] = to.split("-").map(Number);
    while (y < ty || (y === ty && m <= tm)) {
      const k = `${y}-${String(m).padStart(2, "0")}`;
      const n = sums.get(k) ?? 0;
      bars.push({ key: k, label: m === 1 || bars.length === 0 ? `${MONTHS[m - 1]} ${y}` : MONTHS[m - 1], value: n, tip: `${MONTHS[m - 1]} ${y}: ${tip(n)}` });
      if (++m > 12) { m = 1; y++; }
    }
  } else {
    for (let y = Number(from.slice(0, 4)); y <= Number(to.slice(0, 4)); y++) {
      const n = sums.get(String(y)) ?? 0;
      bars.push({ key: String(y), label: String(y), value: n, tip: `${y}: ${tip(n)}` });
    }
  }
  return { by, bars };
}

/** Round numbers for the axis: 1, 2, 5, 10, 20, 50 … */
function niceStep(max: number) {
  const raw = max / 4;
  const p = 10 ** Math.floor(Math.log10(Math.max(raw, 1)));
  return [1, 2, 5, 10].map((k) => k * p).find((s) => s >= raw) ?? 10 * p;
}
const short = (n: number) => (n >= 1_000_000 ? `${n / 1_000_000}M` : n >= 1000 ? `${n / 1000}k` : String(n));

// ---------- charts: one series, app green, hover for the numbers ----------

export type Bar = { key: string; label: string; value: number; tip: string };

/** Vertical bars over time (weeks, months or years). */
export function TimeBars({ bars, unit, max: fixedMax }: { bars: Bar[]; unit: string; max?: number }) {
  const [hover, setHover] = useState<number | null>(null);
  const W = 1000, H = 220, padL = 34, padB = 24, padT = 10;
  const max = fixedMax ?? Math.max(1, ...bars.map((b) => b.value));
  const step = niceStep(max);
  const ticks = [0, 1, 2, 3, 4, 5].map((k) => k * step).filter((t, i, a) => i === 0 || a[i - 1] < max);
  const top = ticks.at(-1)!;
  const slot = (W - padL) / Math.max(1, bars.length);
  const bw = Math.max(2, slot - 2);
  const y = (v: number) => padT + (H - padT - padB) * (1 - v / top);
  // Label about 8 points along the bottom.
  const every = Math.max(1, Math.ceil(bars.length / 8));
  return (
    <div className="chart" onMouseLeave={() => setHover(null)}>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${unit} over time`}>
        {ticks.map((t) => (
          <g key={t}>
            <line x1={padL} x2={W} y1={y(t)} y2={y(t)} className="grid-line" />
            <text x={padL - 6} y={y(t) + 4} textAnchor="end" className="axis-text">{short(t)}</text>
          </g>
        ))}
        {bars.map((b, i) => {
          const x = padL + i * slot + 1;
          const h = y(0) - y(b.value);
          return (
            <g key={b.key} onMouseEnter={() => setHover(i)}>
              <rect x={padL + i * slot} y={padT} width={slot} height={H - padT - padB} fill="transparent" />
              {b.value > 0 && <path className={`bar ${hover === i ? "on" : ""}`} d={roundTop(x, y(b.value), bw, h)} />}
              {i % every === 0 && <text x={x + bw / 2} y={H - 6} textAnchor="middle" className="axis-text">{b.label}</text>}
            </g>
          );
        })}
      </svg>
      {hover !== null && bars[hover] && (
        <div className="chart-tip" style={{ left: `${((padL + hover * slot + slot / 2) / W) * 100}%` }}>{bars[hover].tip}</div>
      )}
    </div>
  );
}
/** A bar with its top corners rounded (4px), sitting on the baseline. */
function roundTop(x: number, yTop: number, w: number, h: number) {
  const r = Math.min(4, w / 2, h);
  return `M${x},${yTop + h} V${yTop + r} Q${x},${yTop} ${x + r},${yTop} H${x + w - r} Q${x + w},${yTop} ${x + w},${yTop + r} V${yTop + h} Z`;
}

/** Horizontal bars with the name and number written beside each one. */
export function ListBars({ rows, empty = "Nothing in this time range." }: { rows: { key: string; label: string; sub?: string; value: number; text?: string }[]; empty?: string }) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  if (!rows.length) return <p className="muted">{empty}</p>;
  return (
    <div className="hbars">
      {rows.map((r) => (
        <div className="hbar" key={r.key} title={`${r.label}: ${r.text ?? r.value}`}>
          <span className="hbar-label">{r.label}{r.sub && <span className="muted"> {r.sub}</span>}</span>
          <span className="hbar-track"><span className="hbar-fill" style={{ width: `${(r.value / max) * 100}%` }} /></span>
          <span className="hbar-num">{r.text ?? fmtInt(r.value)}</span>
        </div>
      ))}
    </div>
  );
}

