// Reports: one place for the app's reports. Spray is the first section; more come later.
//   Pick a time range (this year, last 12 months, custom …); everything on the page follows it.
import { useEffect, useMemo, useState } from "react";
import { fmtDate, today, type Lists } from "./api.ts";
import { DateBox } from "./Combo.tsx";
import { sprayApi, type SprayApp, type SprayProduct } from "./sprayApi.ts";

// ---------- time ranges ----------

type RangeKey = "this-year" | "last-year" | "last-12" | "last-30" | "this-month" | "all" | "custom";
const RANGES: { key: RangeKey; label: string }[] = [
  { key: "this-year", label: "This year" },
  { key: "last-year", label: "Last year" },
  { key: "last-12", label: "Last 12 months" },
  { key: "last-30", label: "Last 30 days" },
  { key: "this-month", label: "This month" },
  { key: "all", label: "All time" },
  { key: "custom", label: "From … to …" },
];
const iso = (d: Date) => d.toLocaleDateString("en-CA");
const addDays = (s: string, n: number) => { const [y, m, d] = s.split("-").map(Number); return iso(new Date(y, m - 1, d + n)); };
function rangeOf(key: RangeKey, from: string, to: string, first: string): [string, string] {
  const t = today(), y = Number(t.slice(0, 4));
  switch (key) {
    case "this-year": return [`${y}-01-01`, t];
    case "last-year": return [`${y - 1}-01-01`, `${y - 1}-12-31`];
    case "last-12": return [addDays(t, -364), t];
    case "last-30": return [addDays(t, -29), t];
    case "this-month": return [`${t.slice(0, 7)}-01`, t];
    case "all": return [first, t];
    default: return [from || first, to || t];
  }
}

// ---------- reading amounts ----------

/**
 * "53 g", "1.2 kg", "315G", "90ML", "1.5L", "60ml/100 so 540ml" -> grams or mL.
 * When several amounts are written, the last one is the total; "+" separates products in one cell.
 */
export function readAmount(text: string | null): { value: number; unit: "g" | "mL" } | null {
  if (!text) return null;
  const first = text.split("+")[0];
  const all = [...first.toLowerCase().matchAll(/(\d+(?:[.,]\d+)?)\s*(kg|mg|g|grams?|ml|l|lt|litres?|liters?)\b/g)];
  const m = all.at(-1);
  if (!m) return null;
  const n = Number(m[1].replace(",", "."));
  if (!Number.isFinite(n)) return null;
  const u = m[2];
  if (u === "kg") return { value: n * 1000, unit: "g" };
  if (u === "mg") return { value: n / 1000, unit: "g" };
  if (u.startsWith("g")) return { value: n, unit: "g" };
  if (u === "ml") return { value: n, unit: "mL" };
  return { value: n * 1000, unit: "mL" };
}
export function fmtAmount(v: number, unit: "g" | "mL"): string {
  if (unit === "g") return v >= 1000 ? `${(v / 1000).toLocaleString("en-US", { maximumFractionDigits: 2 })} kg` : `${Math.round(v).toLocaleString()} g`;
  return v >= 1000 ? `${(v / 1000).toLocaleString("en-US", { maximumFractionDigits: 2 })} L` : `${Math.round(v).toLocaleString()} mL`;
}
const fmtInt = (n: number) => Math.round(n).toLocaleString();

// ---------- charts: one series, app green, hover for the numbers ----------

type Bar = { key: string; label: string; value: number; tip: string };

/** Vertical bars over time (weeks, months or years). */
function TimeBars({ bars, unit }: { bars: Bar[]; unit: string }) {
  const [hover, setHover] = useState<number | null>(null);
  const W = 1000, H = 220, padL = 34, padB = 24, padT = 10;
  const max = Math.max(1, ...bars.map((b) => b.value));
  const step = Math.max(1, Math.ceil(max / 4));
  const ticks = [0, step, step * 2, step * 3, step * 4].filter((t) => t <= max + step);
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
            <text x={padL - 6} y={y(t) + 4} textAnchor="end" className="axis-text">{t}</text>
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
function ListBars({ rows, empty = "Nothing in this time range." }: { rows: { key: string; label: string; sub?: string; value: number; text?: string }[]; empty?: string }) {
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

// ---------- the spray report ----------

const KIND_SHORT: Record<string, string> = { "insects and mites": "insects", diseases: "diseases", weeds: "weeds", "growth regulator": "PGR", other: "other" };
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const monday = (s: string) => { const [y, m, d] = s.split("-").map(Number); const dt = new Date(y, m - 1, d); return iso(new Date(y, m - 1, d - ((dt.getDay() + 6) % 7))); };

function SprayReport({ apps, products, from, to }: { apps: SprayApp[]; products: SprayProduct[]; from: string; to: string }) {
  const [person, setPerson] = useState("");
  const byId = useMemo(() => new Map(products.map((p) => [p.id, p])), [products]);
  const inRange = apps.filter((a) => a.applied_on >= from && a.applied_on <= to && (!person || a.applicators.includes(person) || a.licensed_by === person));
  const people = [...new Set(apps.flatMap((a) => a.applicators))].sort();

  // Totals
  const water = inRange.reduce((s, a) => s + (Number(a.water_litres) || 0), 0);
  const noWater = inRange.filter((a) => !a.water_litres).length;
  const days = new Set(inRange.map((a) => a.applied_on)).size;
  const productUses = inRange.reduce((s, a) => s + a.mix.length, 0);

  // Over time: weeks for up to ~18 months, months up to 6 years, then years.
  const spanDays = (Date.parse(to) - Date.parse(from)) / 86400000;
  const by: "week" | "month" | "year" = spanDays <= 550 ? "week" : spanDays <= 2200 ? "month" : "year";
  const bars: Bar[] = [];
  const keyOf = (d: string) => (by === "week" ? monday(d) : by === "month" ? d.slice(0, 7) : d.slice(0, 4));
  const counts = new Map<string, number>();
  for (const a of inRange) counts.set(keyOf(a.applied_on), (counts.get(keyOf(a.applied_on)) ?? 0) + 1);
  if (by === "week") {
    for (let w = monday(from); w <= to; w = addDays(w, 7)) {
      const [, m, d] = w.split("-").map(Number);
      const n = counts.get(w) ?? 0;
      bars.push({ key: w, label: `${MONTHS[m - 1]} ${d}`, value: n, tip: `Week of ${fmtDate(w)}: ${n} spray${n === 1 ? "" : "s"}` });
    }
  } else if (by === "month") {
    let [y, m] = from.split("-").map(Number);
    const [ty, tm] = to.split("-").map(Number);
    while (y < ty || (y === ty && m <= tm)) {
      const k = `${y}-${String(m).padStart(2, "0")}`;
      const n = counts.get(k) ?? 0;
      bars.push({ key: k, label: m === 1 || bars.length === 0 ? `${MONTHS[m - 1]} ${y}` : MONTHS[m - 1], value: n, tip: `${MONTHS[m - 1]} ${y}: ${n} spray${n === 1 ? "" : "s"}` });
      if (++m > 12) { m = 1; y++; }
    }
  } else {
    for (let y = Number(from.slice(0, 4)); y <= Number(to.slice(0, 4)); y++) {
      const n = counts.get(String(y)) ?? 0;
      bars.push({ key: String(y), label: String(y), value: n, tip: `${y}: ${n} spray${n === 1 ? "" : "s"}` });
    }
  }

  // Per person (a spray done by two people counts for each).
  const perPerson = new Map<string, number>();
  for (const a of inRange) for (const p of a.applicators) perPerson.set(p, (perPerson.get(p) ?? 0) + 1);

  // Per product: times used, total amount, water those sprays used.
  type P = { id: number; name: string; group: string | null; kind: string; times: number; g: number; mL: number; unread: number; water: number };
  const perProduct = new Map<number, P>();
  for (const a of inRange) for (const m of a.mix) {
    const p = byId.get(m.product_id);
    let r = perProduct.get(m.product_id);
    if (!r) perProduct.set(m.product_id, (r = { id: m.product_id, name: m.product, group: p?.group_code ?? m.group_code, kind: p?.kind ?? m.kind, times: 0, g: 0, mL: 0, unread: 0, water: 0 }));
    r.times++;
    r.water += Number(a.water_litres) || 0;
    const amt = readAmount(m.amount);
    if (amt?.unit === "g") r.g += amt.value; else if (amt?.unit === "mL") r.mL += amt.value; else r.unread++;
  }
  const productRows = [...perProduct.values()].sort((a, b) => b.times - a.times || a.name.localeCompare(b.name));

  // Per group, kept apart by what it's for (group 4 for insects isn't group 4 for diseases).
  const perGroup = new Map<string, { label: string; sub: string; n: number; names: Set<string> }>();
  for (const r of productRows) {
    const g = r.group || "no group";
    const k = `${r.kind}|${g}`;
    let x = perGroup.get(k);
    if (!x) perGroup.set(k, (x = { label: r.group ? `Group ${r.group}` : "No group", sub: KIND_SHORT[r.kind] ?? r.kind, n: 0, names: new Set() }));
    x.n += r.times; x.names.add(r.name);
  }

  // Per target (pest or disease) - the words as written, lightly tidied.
  const perTarget = new Map<string, number>();
  for (const a of inRange) for (const t of new Set((a.target ?? "").toLowerCase().replace(/[:;)(]+/g, ",").split(/\s*,\s*|\s+and\s+/).map((x) => x.trim()).filter((x) => x.length > 2))) {
    perTarget.set(t, (perTarget.get(t) ?? 0) + 1);
  }

  return (
    <>
      <div className="bar" style={{ marginBottom: 10 }}>
        <label>Person
          <select value={person} onChange={(e) => setPerson(e.target.value)}>
            <option value="">Everyone</option>
            {people.map((p) => <option key={p}>{p}</option>)}
          </select>
        </label>
      </div>
      <div className="tiles">
        <div className="tile"><div className="tile-num">{fmtInt(inRange.length)}</div><div className="tile-label">sprays</div><div className="muted">on {days} day{days === 1 ? "" : "s"}</div></div>
        <div className="tile"><div className="tile-num">{fmtInt(water)} L</div><div className="tile-label">water sprayed</div><div className="muted">{noWater ? `${noWater} spray${noWater === 1 ? "" : "s"} had no volume written` : "every spray has a volume"}</div></div>
        <div className="tile"><div className="tile-num">{fmtInt(productUses)}</div><div className="tile-label">products applied</div><div className="muted">{productRows.length} different product{productRows.length === 1 ? "" : "s"}</div></div>
        <div className="tile"><div className="tile-num">{inRange.length ? fmtInt(water / Math.max(1, inRange.length - noWater)) : 0} L</div><div className="tile-label">average tank</div><div className="muted">water per spray</div></div>
      </div>

      <section className="card report-card">
        <h3>Sprays per {by}</h3>
        {inRange.length ? <TimeBars bars={bars} unit="Sprays" /> : <p className="muted">No sprays in this time range.</p>}
      </section>

      <div className="report-grid">
        <section className="card report-card">
          <h3>Times each product was used</h3>
          <ListBars rows={productRows.map((r) => ({ key: String(r.id), label: r.name, sub: r.group ? `(${r.group})` : "", value: r.times }))} />
        </section>
        <section className="card report-card">
          <h3>Times each group was used</h3>
          <p className="muted" style={{ marginTop: 0 }}>Insect and disease groups are counted apart: group 4 for insects (Intercept) isn't group 4 for diseases (Subdue Maxx).</p>
          <ListBars rows={[...perGroup.entries()].sort((a, b) => b[1].n - a[1].n).map(([k, x]) => ({ key: k, label: x.label, sub: `· ${x.sub} · ${[...x.names].join(", ")}`, value: x.n }))} />
        </section>
        <section className="card report-card">
          <h3>Sprays per person</h3>
          <p className="muted" style={{ marginTop: 0 }}>A spray done by two people counts for each of them.</p>
          <ListBars rows={[...perPerson.entries()].sort((a, b) => b[1] - a[1]).map(([p, n]) => ({ key: p, label: p, value: n }))} />
        </section>
        <section className="card report-card">
          <h3>What it was for</h3>
          <ListBars rows={[...perTarget.entries()].sort((a, b) => b[1] - a[1]).slice(0, 12).map(([t, n]) => ({ key: t, label: t[0].toUpperCase() + t.slice(1), value: n }))} />
        </section>
      </div>

      <section className="card report-card">
        <h3>Product used</h3>
        <p className="muted" style={{ marginTop: 0 }}>Added up from the "Amount used" on each spray. Amounts that aren't written as grams or mL (e.g. "1 pack", "2 tablespoons") can't be added and are counted on the right.</p>
        <div className="scroll">
          <table className="t">
            <thead><tr><th>Product</th><th>Group</th><th>For</th><th className="num">Times used</th><th className="num">Amount used</th><th className="num">Water in those sprays</th><th className="num">Amounts not added</th></tr></thead>
            <tbody>
              {productRows.length === 0 && <tr><td colSpan={7} className="muted">Nothing in this time range.</td></tr>}
              {productRows.map((r) => (
                <tr key={r.id}>
                  <td><b>{r.name}</b></td>
                  <td>{r.group && <span className="chip none">{r.group}</span>}</td>
                  <td>{KIND_SHORT[r.kind] ?? r.kind}</td>
                  <td className="num">{r.times}</td>
                  <td className="num">{[r.g ? fmtAmount(r.g, "g") : "", r.mL ? fmtAmount(r.mL, "mL") : ""].filter(Boolean).join(" + ") || "—"}</td>
                  <td className="num">{r.water ? `${fmtInt(r.water)} L` : "—"}</td>
                  <td className="num">{r.unread ? <span className="chip warn">{r.unread}</span> : ""}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </>
  );
}

// ---------- the Reports screen ----------

const SECTIONS = [{ key: "spray", label: "Spray" }];

export function Reports({ lists }: { lists: Lists }) {
  void lists;
  const [section, setSection] = useState("spray");
  const [range, setRange] = useState<RangeKey>(() => (localStorage.getItem("reports:range") as RangeKey) || "this-year");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [data, setData] = useState<{ applications: SprayApp[]; products: SprayProduct[] } | null>(null);
  const [error, setError] = useState("");
  useEffect(() => { sprayApi.all().then(setData, (e) => setError(e.message)); }, []);
  useEffect(() => { localStorage.setItem("reports:range", range); }, [range]);
  const first = data?.applications.at(-1)?.applied_on ?? today();
  const [f, t] = rangeOf(range, from, to, first);

  return (
    <>
      <div className="bar">
        <div style={{ flex: "1 1 260px" }}>
          <h1>Reports</h1>
          <p className="sub" style={{ margin: "4px 0 0" }}>Pick a time range; everything below follows it.</p>
        </div>
        <button className="btn no-print" onClick={() => window.print()}>Print</button>
      </div>
      <div className="report-tabs no-print">
        {SECTIONS.map((s) => <button key={s.key} className={`btn small ${section === s.key ? "primary" : ""}`} onClick={() => setSection(s.key)}>{s.label}</button>)}
        <span className="muted">More reports (orders, lots, lead times) will be added here.</span>
      </div>
      <div className="bar range-bar">
        <div className="range-pills" role="radiogroup" aria-label="Time range">
          {RANGES.map((r) => (
            <button key={r.key} role="radio" aria-checked={range === r.key} className={`btn small ${range === r.key ? "primary" : ""}`}
              onClick={() => { setRange(r.key); if (r.key === "custom" && !from) { setFrom(f); setTo(t); } }}>{r.label}</button>
          ))}
        </div>
        {range === "custom" && (
          <>
            <label>From<DateBox value={from} onChange={setFrom} ariaLabel="From" width={140} /></label>
            <label>To<DateBox value={to} onChange={setTo} ariaLabel="To" width={140} /></label>
          </>
        )}
        <span className="muted" style={{ alignSelf: "center" }}>{fmtDate(f)} to {fmtDate(t)}</span>
      </div>
      {error && <div className="banner err">{error}</div>}
      {!data ? <p>Loading…</p> : section === "spray" && <SprayReport apps={data.applications.filter((a) => !a.removed_at)} products={data.products} from={f} to={t} />}
    </>
  );
}
