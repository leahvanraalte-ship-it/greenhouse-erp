// Lead times: the same lookup and reverse planner as Leah's Lead Time Database workbook,
// working from the history kept in the app plus every finished lot.
import { HelpTip } from "./help/Help.tsx";
import { useEffect, useMemo, useState } from "react";
import { api, fmtDate, fmtNum, today, type LeadLookup, type LeadRecordRow, type LeadRecords, type Lists } from "./api.ts";
import { DEFAULT_LEAD_SETTINGS, monthDistance, normSize, SPECIES_UNSPECIFIED } from "../../shared/leadTime.ts";
import { usePref } from "./prefs.ts";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const SIZES = ["72", "50", "38", "32", "128", "288", "18", "24", "102", "FLEX"];
const pct = (x: number) => `${(x * 100).toFixed(1)}%`;

export type LeadQuery = { plant: string; method: string; size: string; need_by?: string };

export function LeadTimes({ lists, start }: { lists: Lists; start?: LeadQuery | null }) {
  const [plant, setPlant] = usePref("leadtimes", "plant", "");
  const [method, setMethod] = usePref("leadtimes", "method", "Seed");
  const [size, setSize] = usePref("leadtimes", "size", "38");
  const [needBy, setNeedBy] = useState("");
  const [month, setMonth] = useState<number | null>(null);
  const [data, setData] = useState<LeadLookup | null>(null);
  const [recs, setRecs] = useState<LeadRecords | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!start) return;
    setPlant(start.plant); setMethod(start.method); setSize(start.size); setNeedBy(start.need_by ?? ""); setMonth(null);
    run(start.plant, start.method, start.size, start.need_by ?? "", null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [start]);
  useEffect(() => { api.leadRecords().then(setRecs).catch(() => {}); }, []);

  async function run(p = plant, m = method, s = size, n = needBy, mo = month) {
    if (!p) return setError("Pick a plant.");
    setBusy(true); setError("");
    try {
      const d = await api.leadLookup({ plant: p, method: m, size: s, need_by: n || undefined, month: mo ?? undefined });
      setData(d);
      setMonth(d.focusMonth);
      api.leadRecords(d.parts.genus).then((r) => setRecs((old) => ({ ...r, total: old?.total ?? r.total }))).catch(() => {});
    } catch (e) { setError((e as Error).message); }
    setBusy(false);
  }

  async function leaveOut(r: LeadRecordRow, out: boolean) {
    let reason: string | undefined;
    if (out) {
      const answer = window.prompt(`Leave ${r.source === "lot" ? r.lotCode : r.ref} (${r.plant}, ${r.leadDays} days) out of all lead time calculations?\n\nReason (optional):`, "");
      if (answer === null) return;
      reason = answer;
    }
    try { await api.leaveOut({ ref: r.ref, leave_out: out, reason }); await run(); } catch (e) { setError((e as Error).message); }
  }

  const plan = data?.plan;
  const detail = data?.detail;
  const leftOut = useMemo(() => (recs?.records ?? []).filter((r) => r.excluded && data && r.genus.toLowerCase() === data.parts.genus.toLowerCase()), [recs, data]);

  return (
    <>
      <h1>Lead times<HelpTip id="leadtimesHow" /></h1>
      <p className="sub">
        Your Lead Time Database calculation, inside the app{recs ? `: ${recs.history} records from the workbook plus ${recs.lots} finished lots from the app` : ""}.
        Every lot that reaches its saleable date adds a record, so the numbers improve each season.
      </p>
      {error && <div className="banner err">{error}</div>}
      <div className="bar">
        <label>Plant
          <input list="lt-plants" value={plant} onChange={(e) => setPlant(e.target.value)} placeholder="Type to search" style={{ width: 300 }}
            onKeyDown={(e) => e.key === "Enter" && run()} />
          <datalist id="lt-plants">{lists.plants.map((p) => <option key={p.id} value={p.name} />)}</datalist>
        </label>
        <label>Propagation
          <select value={method} onChange={(e) => setMethod(e.target.value)}><option>Seed</option><option>Cuttings</option><option>Split</option></select>
        </label>
        <label>Final plug size
          <select value={size} onChange={(e) => setSize(e.target.value)}>{SIZES.map((s) => <option key={s}>{s}</option>)}</select>
        </label>
        <label>Needed saleable by (optional)
          <input type="date" value={needBy} min={today()} onChange={(e) => setNeedBy(e.target.value)} />
        </label>
        <button className="btn primary" disabled={busy} onClick={() => { setMonth(null); run(plant, method, size, needBy, null); }}>
          {needBy ? "Find last possible start date" : "Look up"}
        </button>
      </div>

      {data && plan && (
        <section className="card" style={{ marginBottom: 14 }}>
          <div style={{ display: "flex", gap: 28, flexWrap: "wrap", alignItems: "baseline" }}>
            <div>
              <div className="muted" style={{ fontSize: 12, fontWeight: 600 }}>LAST POSSIBLE START DATE</div>
              <div style={{ fontSize: 28, fontWeight: 700, color: plan.ok ? "var(--green)" : "#8a1f1f" }}>{plan.ok ? fmtDate(plan.lastStart) : "Not enough history"}</div>
            </div>
            {plan.ok && <>
              <Stat label="Needed saleable by" value={fmtDate(plan.needBy)} />
              <Stat label="Working lead time" value={`${plan.working} days`} />
              <Stat label="Projected saleable" value={fmtDate(plan.projected)} />
              <Stat label="Historical average" value={`${fmtNum(plan.average?.toFixed(1))} days`} />
              <Stat label="Built-in allowance" value={`${plan.allowance} days`} />
              <Stat label="Grade" value={plan.grade} />
              <Stat label="Method" value={plan.method} />
            </>}
          </div>
          <p style={{ marginBottom: 0 }}>{plan.guidance}{plan.ok && plan.month ? ` Uses the ${MONTHS[plan.month - 1]} start model.` : ""}</p>
        </section>
      )}

      {data && (
        <section className="card" style={{ marginBottom: 14 }}>
          <h2 style={{ margin: "0 0 4px", fontSize: 17 }}>By start month</h2>
          <p className="muted" style={{ marginTop: 0 }}>
            {data.parts.genus} {data.parts.species === SPECIES_UNSPECIFIED ? "(no species)" : data.parts.species}{data.parts.cultivar ? ` · ${data.parts.cultivar}` : ""} · {method} · {normSize(size)}s.
            Working lead time if started in each month. Click a month to see the records behind it.
          </p>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(12, minmax(62px, 1fr))", gap: 6, overflowX: "auto" }}>
            {data.monthly.map((m, i) => {
              const on = month === i + 1;
              const ok = m.grade !== "F";
              return (
                <button key={i} onClick={() => { setMonth(i + 1); run(plant, method, size, needBy, i + 1); }}
                  style={{ border: `2px solid ${on ? "var(--green)" : "#dde3de"}`, borderRadius: 8, background: ok ? "#fff" : "#f4f5f4", padding: "6px 4px", cursor: "pointer", textAlign: "center" }}
                  title={`${m.method}: ${m.exactCount} exact, ${m.contributingCount} contributing records`}>
                  <div style={{ fontSize: 12, fontWeight: 600 }}>{MONTHS[i]}</div>
                  <div style={{ fontSize: 17, fontWeight: 700 }}>{ok ? m.working : "–"}</div>
                  <div className={`chip ${ok ? (m.grade <= "C" ? "ok" : "warn") : "none"}`} style={{ fontSize: 11, padding: "0 6px" }}>{m.grade}</div>
                </button>
              );
            })}
          </div>
        </section>
      )}

      {detail && month && (
        <section className="card">
          <h2 style={{ margin: "0 0 8px", fontSize: 17 }}>Started in {MONTHS[month - 1]}: {detail.method}</h2>
          <div style={{ display: "flex", gap: 22, flexWrap: "wrap", marginBottom: 10 }}>
            <Stat label="Working lead time" value={detail.grade === "F" ? "–" : `${detail.working} days`} />
            <Stat label="Average" value={detail.grade === "F" ? "–" : `${detail.average.toFixed(1)} days`} />
            <Stat label="Calculated SD" value={pct(detail.calcSD)} />
            <Stat label="Reliability premium" value={pct(detail.premium)} />
            <Stat label="Final SD" value={pct(detail.finalSD)} />
            <Stat label="Exact records" value={String(detail.exactCount)} />
            <Stat label="Contributing records" value={String(detail.contributingCount)} />
            <Stat label="Effective weighted N" value={detail.effectiveWeighted.toFixed(2)} />
            <Stat label="Statistical effective N" value={detail.statisticalN.toFixed(2)} />
            <Stat label="Grade" value={detail.grade} />
          </div>
          <p className="muted" style={{ marginTop: 0 }}>{detail.status}</p>
          {detail.contributors.length > 0 && (
            <div className="scroll" style={{ maxHeight: 520, overflowY: "auto" }}>
              <table className="t">
                <thead><tr>
                  <th>Record</th><th>Plant</th><th className="num">Size</th><th>Started</th><th>Saleable</th><th className="num">Lead days</th>
                  <th className="num">Weight</th><th>Type</th><th>Why this weight</th><th></th>
                </tr></thead>
                <tbody>
                  {detail.contributors.map((c) => (
                    <tr key={c.record.ref}>
                      <td style={{ whiteSpace: "nowrap" }}>{c.record.source === "lot" ? <span className="chip grow">lot {c.record.lotCode}</span> : <span className="muted" title={c.record.ref}>workbook</span>}</td>
                      <td>{c.record.plant}</td>
                      <td className="num">{c.record.initialSize && normSize(c.record.initialSize) !== normSize(c.record.size) ? `${c.record.initialSize} → ` : ""}{c.record.size}</td>
                      <td style={{ whiteSpace: "nowrap" }}>{fmtDate(c.record.startedOn)}</td>
                      <td style={{ whiteSpace: "nowrap" }}>{fmtDate(c.record.saleableOn)}</td>
                      <td className="num">{fmtNum(c.record.leadDays)}</td>
                      <td className="num">{c.weight.toFixed(3)}</td>
                      <td>{c.exact ? <span className="chip ok">Exact</span> : "Related"}</td>
                      <td className="muted" style={{ fontSize: 12 }}>{explain(data!.parts, size, month, c.record)}</td>
                      <td><button className="btn small" onClick={() => leaveOut(c.record, true)} title="Leave this record out of every calculation (it can be put back)">Leave out</button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {leftOut.length > 0 && (
        <section className="card" style={{ marginTop: 14 }}>
          <h2 style={{ margin: "0 0 8px", fontSize: 17 }}>Left out for {data?.parts.genus}</h2>
          <table className="t">
            <thead><tr><th>Record</th><th>Plant</th><th>Method</th><th className="num">Size</th><th>Started</th><th className="num">Lead days</th><th>Reason</th><th></th></tr></thead>
            <tbody>
              {leftOut.map((r) => (
                <tr key={r.ref}>
                  <td>{r.source === "lot" ? `lot ${r.lotCode}` : "workbook"}</td><td>{r.plant}</td><td>{r.method}</td><td className="num">{r.size}</td>
                  <td>{fmtDate(r.startedOn)}</td><td className="num">{fmtNum(r.leadDays)}</td><td>{r.leaveOutReason}</td>
                  <td><button className="btn small" onClick={() => leaveOut(r, false)}>Use again</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      <details style={{ marginTop: 16 }}>
        <summary className="muted" style={{ cursor: "pointer" }}>How the calculation works (same rules as the Lead Time Database workbook)</summary>
        <ul className="muted" style={{ fontSize: 13, lineHeight: 1.6 }}>
          <li>Only records with the same genus and the same propagation method count. Seed, cuttings and splits never mix.</li>
          <li>With {DEFAULT_LEAD_SETTINGS.exactThreshold} or more exact records (same plant, method, final size and start month), only those are used.</li>
          <li>Otherwise related records are weighted: other species {DEFAULT_LEAD_SETTINGS.speciesDifferent}, other cultivar {DEFAULT_LEAD_SETTINGS.cultivarDifferent},
            one size step away 0.40 (72, 50, 38, 32), one month away 0.30, two 0.20, three 0.10. Weights multiply; under {DEFAULT_LEAD_SETTINGS.minWeight} is ignored.</li>
          <li>Working lead time = weighted average × (1 + final SD), rounded up. Final SD = spread of the records + a premium for small samples (10% at 2, down to 0 at 10+), never under 10%.</li>
          <li>Grades: A 20+ exact, B 10+, C 5+, D 2+, E 1 exact; without exact records the effective weighted N decides (never A).</li>
          <li>Last possible start date: each calendar month uses its own model, and the latest start that still finishes by the date wins. No extra buffer is added.</li>
        </ul>
      </details>
    </>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <div className="muted" style={{ fontSize: 11, fontWeight: 600, textTransform: "uppercase" }}>{label}</div>
      <div style={{ fontSize: 16, fontWeight: 600 }}>{value}</div>
    </div>
  );
}

const RANKS = DEFAULT_LEAD_SETTINGS.sizeRanks;

/** Plain words for why a record got its weight. */
function explain(t: { genus: string; species: string; cultivar: string }, size: string, month: number, r: LeadRecordRow): string {
  const s = DEFAULT_LEAD_SETTINGS;
  const out: string[] = [];
  out.push(t.species.toLowerCase() === r.species.toLowerCase() ? "same species" : `other species ×${s.speciesDifferent}`);
  out.push(t.cultivar.toLowerCase() === r.cultivar.toLowerCase() ? "same cultivar" : `other cultivar ×${s.cultivarDifferent}`);
  const a = normSize(size), b = normSize(r.size);
  if (a === b) out.push("same size");
  else { const d = Math.abs((RANKS[a] ?? 0) - (RANKS[b] ?? 0)); out.push(`${d} size step${d === 1 ? "" : "s"} ×${s.sizeWeights[d]}`); }
  const md = monthDistance(month, Number(r.startedOn.slice(5, 7)));
  out.push(md === 0 ? "same month" : `${md} month${md === 1 ? "" : "s"} away ×${s.monthWeights[md]}`);
  return out.join(", ");
}
