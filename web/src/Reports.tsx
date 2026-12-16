// Reports: one place for the app's reports: Plug sales and Spray so far; more come later.
//   Pick a time range (this year, last 12 months, custom …); everything on the page follows it.
import { HelpTip, Term } from "./help/Help.tsx";
import { can } from "./auth.ts";
import { useEffect, useMemo, useState } from "react";
import { fmtDate, today, type Lists } from "./api.ts";
import { DateBox } from "./Combo.tsx";
import { sprayApi, type SprayApp, type SprayProduct } from "./sprayApi.ts";
import { ListBars, TimeBars, addDays, fmtInt, timeBuckets } from "./charts.tsx";
import { PlugSalesReport } from "./PlugSalesReport.tsx";
import { SEASON_RUNS, currentSeason, seasonOf, seasonStarting } from "./season.ts";

// ---------- time ranges ----------

type RangeKey = "this-season" | "last-season" | "next-season" | "season" | "this-year" | "last-year" | "next-year" | "last-12" | "next-12" | "last-30" | "this-month" | "all" | "custom";
const RANGES: { key: RangeKey; label: string }[] = [
  { key: "this-season", label: "This plug season" },
  { key: "last-season", label: "Last plug season" },
  { key: "this-year", label: "This year" },
  { key: "next-year", label: "Next year" },
  { key: "last-year", label: "Last year" },
  { key: "last-12", label: "Last 12 months" },
  { key: "next-12", label: "Next 12 months" },
  { key: "last-30", label: "Last 30 days" },
  { key: "this-month", label: "This month" },
  { key: "all", label: "All time" },
  { key: "custom", label: "From … to …" },
];
function rangeOf(key: RangeKey, from: string, to: string, first: string, last: string, pick: number): [string, string] {
  const t = today(), y = Number(t.slice(0, 4));
  const cur = currentSeason();
  switch (key) {
    case "this-season": return [cur.start, cur.end];
    case "last-season": { const s = seasonStarting(cur.startYear - 1); return [s.start, s.end]; }
    case "next-season": { const s = seasonStarting(cur.startYear + 1); return [s.start, s.end]; }
    case "season": { const s = seasonStarting(pick); return [s.start, s.end]; }
    case "this-year": return [`${y}-01-01`, t];
    case "last-year": return [`${y - 1}-01-01`, `${y - 1}-12-31`];
    case "next-year": return [`${y + 1}-01-01`, `${y + 1}-12-31`];
    case "last-12": return [addDays(t, -364), t];
    case "next-12": return [t, addDays(t, 364)];
    case "last-30": return [addDays(t, -29), t];
    case "this-month": return [`${t.slice(0, 7)}-01`, t];
    case "all": return [first, last > t ? last : t];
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

// ---------- the spray report ----------

const KIND_SHORT: Record<string, string> = { "insects and mites": "insects", diseases: "diseases", weeds: "weeds", "growth regulator": "PGR", other: "other" };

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
  const { by, bars } = timeBuckets(from, to, inRange.map((a) => ({ date: a.applied_on, value: 1 })), (n) => `${n} spray${n === 1 ? "" : "s"}`);

  // Per person (a spray done by two people counts for each).
  const perPerson = new Map<string, number>();
  for (const a of inRange) for (const p of a.applicators) perPerson.set(p, (perPerson.get(p) ?? 0) + 1);

  // Per product: times used, total amount, water those sprays used.
  type P = { id: number; name: string; group: string | null; kind: string; uses: string[]; times: number; g: number; mL: number; unread: number; water: number };
  const perProduct = new Map<number, P>();
  for (const a of inRange) for (const m of a.mix) {
    const p = byId.get(m.product_id);
    let r = perProduct.get(m.product_id);
    if (!r) perProduct.set(m.product_id, (r = { id: m.product_id, name: m.product, group: p?.group_code ?? m.group_code, kind: p?.kind ?? m.kind, uses: p?.uses ?? [], times: 0, g: 0, mL: 0, unread: 0, water: 0 }));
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
            <thead><tr><th>Product</th><th>Group</th><th>Used for</th><th className="num">Times used</th><th className="num">Amount used</th><th className="num">Water in those sprays</th><th className="num">Amounts not added</th></tr></thead>
            <tbody>
              {productRows.length === 0 && <tr><td colSpan={7} className="muted">Nothing in this time range.</td></tr>}
              {productRows.map((r) => (
                <tr key={r.id}>
                  <td><b>{r.name}</b></td>
                  <td>{r.group && <span className="chip none">{r.group}</span>}</td>
                  <td style={{ maxWidth: 260 }}>{r.uses.length ? r.uses.join(", ") : <span className="muted">{KIND_SHORT[r.kind] ?? r.kind}</span>}</td>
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

// Each section has its own permission (permissions list items 35 and 36).
const ALL_SECTIONS = [{ key: "plugs", label: "Plug sales", perm: "report_plug_sales" }, { key: "spray", label: "Spray", perm: "report_spray" }];

export function Reports({ lists }: { lists: Lists }) {
  void lists;
  const SECTIONS = ALL_SECTIONS.filter((x) => can(x.perm, "view"));
  const [section, setSection] = useState(() => {
    const saved = localStorage.getItem("reports:section");
    return SECTIONS.some((x) => x.key === saved) ? saved! : SECTIONS[0]?.key ?? "";
  });
  useEffect(() => { localStorage.setItem("reports:section", section); }, [section]);
  const [range, setRange] = useState<RangeKey>(() => (localStorage.getItem("reports:range") as RangeKey) || "this-season");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [data, setData] = useState<{ applications: SprayApp[]; products: SprayProduct[] } | null>(null);
  const [error, setError] = useState("");
  useEffect(() => { if (can("report_spray", "view")) sprayApi.all().then(setData, (e) => setError(e.message)); }, []);
  useEffect(() => { localStorage.setItem("reports:range", range); }, [range]);
  // "All time" runs from the section's first record to its last (orders can be in the future).
  const [plugBounds, setPlugBounds] = useState<[string, string] | null>(null);
  const [first, last] = section === "plugs" ? plugBounds ?? [today(), today()] : [data?.applications.at(-1)?.applied_on ?? today(), today()];
  // Closed seasons (locked, read-only) are marked in the season list.
  const [closed, setClosed] = useState<Set<number>>(new Set());
  useEffect(() => {
    fetch("/api/seasons").then((r) => (r.ok ? r.json() : [])).then((rows: { start_year: number; closed_at: string | null }[]) =>
      setClosed(new Set(rows.filter((r) => r.closed_at).map((r) => r.start_year)))).catch(() => {});
  }, []);
  const [pick, setPick] = useState(() => Number(localStorage.getItem("reports:season")) || currentSeason().startYear - 1);
  useEffect(() => { localStorage.setItem("reports:season", String(pick)); }, [pick]);
  const [f, t] = rangeOf(range, from, to, first, last, pick);
  // Every season from the first record to the current one, newest first.
  const seasons: number[] = [];
  for (let y = Math.max(currentSeason().startYear + 1, seasonOf(last).startYear); y >= seasonOf(first).startYear; y--) seasons.push(y);

  return (
    <>
      <div className="bar">
        <div style={{ flex: "1 1 260px" }}>
          <h1>Reports</h1>
          <p className="sub" style={{ margin: "4px 0 0" }}>Pick a time range; everything below follows it. A <Term id="plugSeason" /> runs {SEASON_RUNS}.<HelpTip id="reportsRange" /></p>
        </div>
        <button className="btn no-print" onClick={() => window.print()}>Print</button>
      </div>
      <div className="report-tabs no-print">
        {SECTIONS.map((s) => <button key={s.key} className={`btn small ${section === s.key ? "primary" : ""}`} onClick={() => setSection(s.key)}>{s.label}</button>)}
        <span className="muted">More reports (lots, lead times …) can be added here.</span>
      </div>
      <div className="bar range-bar">
        <div className="range-pills" role="radiogroup" aria-label="Time range">
          {RANGES.map((r) => (
            <button key={r.key} role="radio" aria-checked={range === r.key} className={`btn small ${range === r.key ? "primary" : ""}`}
              onClick={() => { setRange(r.key); if (r.key === "custom" && !from) { setFrom(f); setTo(t); } }}>{r.label}</button>
          ))}
        </div>
        <label>Plug season
          <select value={range === "season" ? pick : ""} onChange={(e) => { if (e.target.value) { setPick(Number(e.target.value)); setRange("season"); } }}>
            <option value="">Pick a season…</option>
            {seasons.map((y) => <option key={y} value={y}>{seasonStarting(y).label}{y === currentSeason().startYear ? " (this season)" : ""}{closed.has(y) ? " · closed" : ""}</option>)}
          </select>
        </label>
        {range === "custom" && (
          <>
            <label>From<DateBox value={from} onChange={setFrom} ariaLabel="From" width={140} /></label>
            <label>To<DateBox value={to} onChange={setTo} ariaLabel="To" width={140} /></label>
          </>
        )}
        <span className="muted" style={{ alignSelf: "center" }}>{fmtDate(f)} to {fmtDate(t)}{seasonOf(f).start === f && seasonOf(f).end === t ? ` · plug season ${seasonOf(f).label}${closed.has(seasonOf(f).startYear) ? " (closed, read-only)" : ""}` : ""}</span>
      </div>
      {error && <div className="banner err">{error}</div>}
      {!SECTIONS.length && <p className="muted">There are no reports you're allowed to see yet.</p>}
      {section === "plugs" && <PlugSalesReport from={f} to={t} onBounds={setPlugBounds} />}
      {section === "spray" && (!data ? <p>Loading…</p> : <SprayReport apps={data.applications.filter((a) => !a.removed_at)} products={data.products} from={f} to={t} />)}
    </>
  );
}
