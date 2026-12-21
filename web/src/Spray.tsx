// Spray records: the pesticide application log, newest first, kept as a list like the old sheet.
//   N            new spray (dated from the work bar)
//   Ctrl+F or /  search: product, PCP#, group, pest, place, person, notes
//   ↑ ↓          move · Enter: open the record to correct it
//   P            products (PCP#, group, label rate, re-entry)
// In the form: Enter moves to the next box, Ctrl+Enter saves, Esc closes.
// Picking a product fills its PCP#, group, rate and re-entry time. The last line of the
// tank mix is always empty: pick a product there to add another; Enter on it moves on.
import { HelpTip, Term } from "./help/Help.tsx";
import { forwardRef, useEffect, useImperativeHandle, useMemo, useRef, useState } from "react";
import { usePaneActive } from "./tabs.tsx";
import { activeLocations, currentUser, fmtDate, today, type Lists } from "./api.ts";
import { can } from "./auth.ts";
import { Combo, DateBox, type ComboHandle, type Option } from "./Combo.tsx";
import { History, Modal } from "./parts.tsx";
import { workDate } from "./work.ts";
import { sprayApi, type SprayApp, type SprayProduct, type SprayUse } from "./sprayApi.ts";

// The broad type, used to keep insecticide and fungicide groups apart in the rotation warning.
// What a product is for in everyday words ("mildew") is its "Used for" list instead.
export const KINDS: Option[] = [
  { value: "insects and mites", label: "Insecticide / miticide", keys: "i m insects mites" },
  { value: "diseases", label: "Fungicide / disease", keys: "f d diseases" },
  { value: "weeds", label: "Herbicide (weeds)", keys: "h w weeds" },
  { value: "growth regulator", label: "Growth regulator (PGR)", keys: "g pgr" },
  { value: "other", label: "Other (wetting agent, oil, fertilizer…)", keys: "o" },
];
const METHODS: Option[] = [
  { value: "spray", label: "Spray", keys: "s" },
  { value: "spot spray", label: "Spot spray", keys: "spot" },
  { value: "drench", label: "Drench", keys: "d" },
  { value: "through irrigation", label: "Through the irrigation", keys: "i" },
  { value: "other", label: "Other", keys: "o" },
];

// ---------- small helpers ----------

/** "4pm", "4:30", "1630", "430p", "9" -> "16:00" etc. Hours 1 to 5 with no am/pm mean afternoon. */
export function parseTime(s: string): string | null {
  const m = s.trim().toLowerCase().match(/^(\d{1,2})(?:[:.]?(\d{2}))?\s*(a|am|p|pm)?$/);
  if (!m) return null;
  let h = +m[1];
  const min = m[2] ? +m[2] : 0;
  const ap = m[3]?.[0];
  if (ap === "p" && h < 12) h += 12;
  if (ap === "a" && h === 12) h = 0;
  if (!ap && h >= 1 && h <= 5) h += 12;
  if (h > 23 || min > 59) return null;
  return `${String(h).padStart(2, "0")}:${String(min).padStart(2, "0")}`;
}
export function fmtTime(t: string | null): string {
  if (!t) return "";
  const [h, m] = t.split(":").map(Number);
  return `${h % 12 || 12}:${String(m).padStart(2, "0")} ${h < 12 ? "am" : "pm"}`;
}
const addDaysIso = (iso: string, n: number) => { const [y, m, d] = iso.split("-").map(Number); return new Date(y, m - 1, d + n).toLocaleDateString("en-CA"); };
const nowTime = () => { const d = new Date(); return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`; };

/** "No re-entry until 7:00 pm" (with the day when it isn't the same day). */
export function reEntryUntil(date: string, time: string | null, hours: number | null): string | null {
  if (!time || hours === null || !Number.isFinite(hours)) return null;
  if (hours === 0) return "No re-entry wait";
  const [y, mo, d] = date.split("-").map(Number);
  const [h, mi] = time.split(":").map(Number);
  const end = new Date(y, mo - 1, d, h, mi + Math.round(hours * 60));
  const t = end.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" }).toLowerCase();
  const sameDay = end.getDate() === d && end.getMonth() === mo - 1;
  return `No re-entry until ${t}${sameDay ? "" : ` ${end.toLocaleDateString("en-CA", { weekday: "short", month: "short", day: "numeric" })}`}`;
}

/** Location codes in list order, with runs shortened: "P1–P5, R1–R11, C4". */
export function locationText(ids: number[], lists: Lists): string {
  const order = lists.locations;
  const set = new Set(ids);
  const out: string[] = [];
  let run: typeof order = [];
  const flush = () => {
    if (!run.length) return;
    out.push(run.length > 2 ? `${run[0].code}–${run.at(-1)!.code}` : run.map((r) => r.code).join(", "));
    run = [];
  };
  const parts = (c: string) => c.match(/^([A-Z]+)(\d+)$/);
  for (const l of order) {
    if (!set.has(l.id)) { flush(); continue; }
    const prev = run.at(-1);
    const a = prev && parts(prev.code), b = parts(l.code);
    if (prev && !(a && b && a[1] === b[1] && +b[2] === +a[2] + 1)) flush();
    run.push(l);
  }
  flush();
  return out.join(", ");
}

const groupsOf = (g: string | null | undefined) => (g ?? "").toUpperCase().split(/[,\s]+/).filter(Boolean);
const KIND_WORD: Record<string, string> = { "insects and mites": "insect and mite", diseases: "disease", weeds: "weed", "growth regulator": "growth regulator" };

/**
 * Group rotation: for each product in the tank, look at the last two earlier sprays aimed at the
 * same kind of problem. Using the same group again is flagged, so resistance doesn't build up.
 */
export function rotationWarnings(mix: { product_id: number }[], date: string, apps: SprayApp[], products: SprayProduct[], skipId?: number): string[] {
  const byId = new Map(products.map((p) => [p.id, p]));
  const out: string[] = [];
  const seen = new Set<string>();
  for (const m of mix) {
    const p = byId.get(m.product_id);
    if (!p || !KIND_WORD[p.kind] || !p.group_code || p.kind === "growth regulator") continue;
    const mine = groupsOf(p.group_code);
    const earlier = apps
      .filter((a) => a.id !== skipId && a.applied_on <= date && a.mix.some((x) => byId.get(x.product_id)?.kind === p.kind))
      .slice(0, 2); // the list is newest first
    const hits = earlier.map((a) => a.mix.find((x) => {
      const q = byId.get(x.product_id);
      return q?.kind === p.kind && groupsOf(q.group_code).some((g) => mine.includes(g));
    }));
    if (!hits[0]) continue;
    const key = `${p.kind}:${mine.join(",")}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const last = `${hits[0].product}, ${fmtDate(earlier[0].applied_on)}`;
    if (hits[1]) {
      out.push(`Group ${p.group_code} three ${KIND_WORD[p.kind]} sprays in a row (${last}; ${hits[1].product}, ${fmtDate(earlier[1].applied_on)}). Switch groups to stop resistance building up.`);
    } else {
      out.push(`The last ${KIND_WORD[p.kind]} spray was also group ${p.group_code} (${last}). Rotating groups helps stop resistance.`);
    }
  }
  return out;
}

/** Focus the next box in the form (Enter moves on). */
function focusNext(from: Element | null) {
  const form = from?.closest(".spray-form, .modal");
  if (!form) return;
  const items = [...form.querySelectorAll<HTMLElement>("input:not([disabled]), textarea, button.primary")];
  const i = items.findIndex((x) => x === from || x.contains(from) || from!.contains(x));
  items[i + 1]?.focus();
}
const enterNext = (e: React.KeyboardEvent<HTMLElement>) => {
  if (e.key === "Enter" && !e.ctrlKey && !e.metaKey && !e.defaultPrevented) { e.preventDefault(); focusNext(e.currentTarget); }
};

// ---------- multi-pick (people, locations) ----------

type MultiProps = { values: string[]; options: Option[]; onChange: (v: string[]) => void; placeholder?: string; label: (v: string) => string; expand?: (v: string) => string[]; ariaLabel: string; width?: number | string; onCreate?: (text: string) => void; createLabel?: string };
/** Type to pick, Enter adds it and stays for the next one; Enter on an empty box moves on; Backspace removes the last. */
const MultiPick = forwardRef<ComboHandle, MultiProps>(function MultiPick({ values, options, onChange, placeholder, label, expand, ariaLabel, width, onCreate, createLabel }, ref) {
  const combo = useRef<ComboHandle>(null);
  const wrap = useRef<HTMLDivElement>(null);
  const picked = useRef(false);
  const [n, setN] = useState(0);
  useImperativeHandle(ref, () => ({ focus: () => combo.current?.focus() }), []);
  useEffect(() => { if (n) combo.current?.focus(); }, [n]);
  const left = options.filter((o) => !values.includes(o.value));
  return (
    <div ref={wrap} className="multi" style={{ width }}
      onKeyDown={(e) => {
        const input = e.target as HTMLInputElement;
        if (e.key === "Backspace" && input.tagName === "INPUT" && input.value === "" && values.length) { e.preventDefault(); onChange(values.slice(0, -1)); }
      }}>
      {values.map((v) => (
        <span key={v} className="chip none multi-chip">{label(v)}<button type="button" tabIndex={-1} aria-label={`Remove ${label(v)}`} onClick={() => onChange(values.filter((x) => x !== v))}>×</button></span>
      ))}
      <Combo key={n} ref={combo} value="" options={left} placeholder={values.length ? "add more, or Enter" : placeholder} ariaLabel={ariaLabel}
        onCreate={onCreate && ((t) => { picked.current = true; onCreate(t); setN((k) => k + 1); })} createLabel={createLabel}
        onChange={(v) => {
          if (!v) return;
          picked.current = true;
          const add = expand ? expand(v) : [v];
          onChange([...values, ...add.filter((x) => !values.includes(x))]);
          setN((k) => k + 1);
        }}
        onEnter={() => { if (picked.current) { picked.current = false; return; } focusNext(wrap.current?.querySelector("input") ?? null); }} />
    </div>
  );
});

// ---------- the form ----------

type MixLine = { product_id: string; rate: string; amount: string };
const emptyLine = (): MixLine => ({ product_id: "", rate: "", amount: "" });

function SprayForm({ lists, products, apps, editing, onClose, onSaved, onProductsChanged }: {
  lists: Lists; products: SprayProduct[]; apps: SprayApp[]; editing: SprayApp | null;
  onClose: () => void; onSaved: (a: SprayApp) => void; onProductsChanged: () => Promise<SprayProduct[]>;
}) {
  const me = currentUser();
  const [date, setDate] = useState(editing?.applied_on ?? workDate());
  const [timeText, setTimeText] = useState(editing ? fmtTime(editing.start_time) : workDate() === today() ? fmtTime(nowTime()) : "");
  const time = parseTime(timeText);
  const [method, setMethod] = useState(editing?.method ?? "spray");
  const [people, setPeople] = useState<string[]>(editing?.applicators ?? (me && lists.users.some((u) => u.name === me) ? [me] : []));
  const [licensedBy, setLicensedBy] = useState(editing?.licensed_by ?? "");
  const [mix, setMix] = useState<MixLine[]>(editing ? [...editing.mix.map((m) => ({ product_id: String(m.product_id), rate: m.rate ?? "", amount: m.amount ?? "" })), emptyLine()] : [emptyLine()]);
  const [water, setWater] = useState(editing?.water_litres ? String(Number(editing.water_litres)) : "");
  const [target, setTarget] = useState(editing?.target ?? "");
  const [locs, setLocs] = useState<string[]>((editing?.location_ids ?? []).map(String));
  const [where, setWhere] = useState(editing?.location_note ?? "");
  const [reEntry, setReEntry] = useState(editing?.re_entry_hours !== null && editing?.re_entry_hours !== undefined ? String(Number(editing.re_entry_hours)) : "");
  const [reEntryTouched, setReEntryTouched] = useState(!!editing);
  const [notes, setNotes] = useState(editing?.notes ?? "");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [adding, setAdding] = useState<{ name: string; line: number } | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const first = useRef<HTMLDivElement>(null);
  const pickedLine = useRef<number | null>(null);
  const byId = useMemo(() => new Map(products.map((p) => [p.id, p])), [products]);
  useEffect(() => { first.current?.querySelector("input")?.focus(); }, []);

  const productOptions: Option[] = products.filter((p) => p.active).map((p) => ({
    value: String(p.id), label: p.name, keys: `${p.pcp_number ?? ""} ${p.group_code ?? ""}`,
    hint: [p.pcp_number && `PCP ${p.pcp_number}`, p.group_code && `group ${p.group_code}`].filter(Boolean).join(" · "),
  }));
  const userOptions: Option[] = lists.users.filter((u) => u.role !== "sales").map((u) => ({ value: u.name, label: u.name, hint: u.pesticide_licence ? "licensed" : "" }));
  const licensed = new Set(lists.users.filter((u) => u.pesticide_licence).map((u) => u.name));
  const needsLicensed = people.length > 0 && !people.some((p) => licensed.has(p));
  const licensedOptions = userOptions.filter((o) => licensed.has(o.value));

  // Location picks: single places plus whole areas that add every place in them.
  const areaOf = (pred: (l: Lists["locations"][number]) => boolean) => activeLocations(lists).filter(pred).map((l) => String(l.id));
  const AREAS: Record<string, { label: string; ids: string[]; keys: string }> = {
    "area:prop": { label: "All of prop", ids: areaOf((l) => /^P\d+$/.test(l.code)), keys: "prop propagation" },
    "area:plugs": { label: "All plug aisles in the range", ids: areaOf((l) => /^R\d+$/.test(l.code) && l.holds_plugs), keys: "plugs" },
    "area:range": { label: "All of the range", ids: areaOf((l) => /^R\d+$/.test(l.code)), keys: "range" },
    "area:c": { label: "All C houses", ids: areaOf((l) => /^C\d+$/.test(l.code)), keys: "c houses outside" },
    "area:b": { label: "All B houses", ids: areaOf((l) => /^B\d+$/.test(l.code)), keys: "b houses" },
  };
  const locOptions: Option[] = [
    ...Object.entries(AREAS).filter(([, a]) => a.ids.length).map(([value, a]) => ({ value, label: a.label, keys: a.keys, hint: locationText(a.ids.map(Number), lists), group: "Whole areas" })),
    ...activeLocations(lists).map((l) => ({ value: String(l.id), label: l.code, hint: l.kind, group: "Places" })),
  ];
  // Past targets, so "spider mite" is typed the same way each time.
  const targetOptions: Option[] = useMemo(() => {
    const n = new Map<string, string>();
    for (const a of apps) for (const t of (a.target ?? "").split(/\s*[,;]\s*/)) { const k = t.trim().toLowerCase(); if (k && !n.has(k)) n.set(k, t.trim()); }
    if (target && !n.has(target.toLowerCase())) n.set(target.toLowerCase(), target);
    // What the products in the tank are used for comes first.
    const fromProducts = [...new Set(mix.flatMap((m) => byId.get(Number(m.product_id))?.uses ?? []))];
    const top = new Set(fromProducts.map((u) => u.toLowerCase()));
    return [
      ...fromProducts.map((u) => ({ value: n.get(u.toLowerCase()) ?? u, label: n.get(u.toLowerCase()) ?? u, group: "What these products are used for" })),
      ...[...n.values()].filter((t) => !top.has(t.toLowerCase())).map((t) => ({ value: t, label: t, group: fromProducts.length ? "Written before" : undefined })),
    ];
  }, [apps, target, mix, byId]);

  const used = mix.filter((m) => m.product_id);
  // Re-entry follows the longest of the products in the tank until someone types their own.
  useEffect(() => {
    if (reEntryTouched) return;
    const hrs = used.map((m) => byId.get(Number(m.product_id))?.re_entry_hours).filter((h) => h !== null && h !== undefined).map(Number);
    setReEntry(hrs.length ? String(Math.max(...hrs)) : "");
  }, [mix.map((m) => m.product_id).join(","), reEntryTouched]);

  const until = reEntryUntil(date, time, reEntry === "" ? null : Number(reEntry));
  const warnings = rotationWarnings(used.map((m) => ({ product_id: Number(m.product_id) })), date, apps, products, editing?.id);

  function setLine(i: number, patch: Partial<MixLine>) {
    setMix((cur) => {
      const next = cur.map((m, j) => (j === i ? { ...m, ...patch } : m));
      if (patch.product_id !== undefined) {
        const p = byId.get(Number(patch.product_id));
        if (p && !cur[i].rate) next[i].rate = p.label_rate ?? "";
        if (!patch.product_id && i < next.length - 1) next.splice(i, 1);
      }
      if (next.at(-1)!.product_id) next.push(emptyLine());
      return next;
    });
  }

  async function save() {
    if (saving) return;
    setError("");
    if (timeText && !time) { setError("The start time isn't clear: type it like 4pm or 16:30."); return; }
    setSaving(true);
    try {
      const body = {
        applied_on: date, start_time: time, method, water_litres: water === "" ? null : Number(water), target,
        location_ids: locs.map(Number), location_note: where, re_entry_hours: reEntry === "" ? null : Number(reEntry),
        applicators: people, licensed_by: needsLicensed ? licensedBy : null, notes,
        mix: used.map((m) => ({ product_id: Number(m.product_id), rate: m.rate, amount: m.amount })),
        expected_version: editing?.row_version,
      };
      const saved = editing ? await sprayApi.update(editing.id, body) : await sprayApi.create(body);
      onSaved(saved);
    } catch (e) { setError((e as Error).message); setSaving(false); }
  }
  const [removeReason, setRemoveReason] = useState("");
  async function remove() {
    if (!editing) return;
    try { await sprayApi.remove(editing.id, removeReason); onSaved({ ...editing, id: -editing.id }); } catch (e) { setError((e as Error).message); setConfirmDelete(false); }
  }

  const keys = (e: React.KeyboardEvent) => {
    if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); save(); }
    if (e.key === "Escape" && !e.defaultPrevented && !adding) { e.preventDefault(); onClose(); }
  };

  return (
    <section className="nl spray-form" onKeyDown={keys}>
      <div className="nl-head">
        <b>{editing ? `Correct the spray of ${fmtDate(editing.applied_on)}` : "New spray"}</b>
        {editing?.check_reason && <span className="chip warn" title={editing.check_reason}>From the old sheet: {editing.check_reason}</span>}
      </div>

      <div className="nl-row">
        <div className="nl-cell" ref={first} style={{ width: 140 }}>Date
          <DateBox value={date} onChange={setDate} onEnter={() => focusNext(document.activeElement)} ariaLabel="Date sprayed" />
        </div>
        <div className="nl-cell" style={{ width: 100 }}>Start time
          <div className="combo">
            <input aria-label="Start time" value={timeText} placeholder="4pm" className={timeText && !time ? "invalid" : ""}
              onFocus={(e) => e.target.select()} onChange={(e) => setTimeText(e.target.value)} onBlur={() => time && setTimeText(fmtTime(time))} onKeyDown={enterNext} />
          </div>
        </div>
        <div className="nl-cell" style={{ width: 190 }}>How
          <Combo value={method} options={METHODS} onChange={(v) => setMethod(v || "spray")} ariaLabel="How it was applied" onEnter={() => focusNext(document.activeElement)} />
        </div>
        <div className="nl-cell" style={{ flex: "1 1 260px" }}>Sprayed by
          <MultiPick values={people} options={userOptions} onChange={setPeople} label={(v) => v} placeholder="Type a name" ariaLabel="Sprayed by" />
        </div>
        {needsLicensed && (
          <div className="nl-cell" style={{ width: 200 }}><span>Licensed person with them<HelpTip id="sprayLicensed" /></span>
            <Combo value={licensedBy} options={licensedOptions} onChange={setLicensedBy} ariaLabel="Licensed person with them" onEnter={() => focusNext(document.activeElement)} />
          </div>
        )}
      </div>
      {needsLicensed && <p className="muted nl-tip">{people.join(" and ")} {people.length > 1 ? "aren't" : "isn't"} licensed, so pick the licensed person who was with them.</p>}

      <div className="spray-mix">
        <div className="spray-mix-head"><span>Product{used.length > 1 ? "s (tank mix)" : ""}</span><span>PCP#</span><span>Group</span><span>Rate</span><span>Amount used</span><span></span></div>
        {mix.map((m, i) => {
          const p = byId.get(Number(m.product_id));
          const last = i === mix.length - 1;
          return (
            <div className="spray-mix-row" key={i}>
              <Combo value={m.product_id} options={productOptions} onChange={(v) => { if (v) pickedLine.current = i; setLine(i, { product_id: v }); }}
                placeholder={i === 0 ? "Type a product" : "+ another product for a tank mix, or Enter"} ariaLabel={`Product ${i + 1}`}
                onCreate={can("spray_products") ? (name) => setAdding({ name, line: i }) : undefined} createLabel="new product"
                onEnter={() => {
                  const here = document.activeElement;
                  // Empty last line: on to the water volume.
                  const picked = pickedLine.current === i;
                  pickedLine.current = null;
                  if (!picked && last && !m.product_id) { (document.querySelector(".spray-form input[aria-label='Water volume']") as HTMLInputElement)?.focus(); return; }
                  focusNext(here);
                }} />
              <span className="muted">{p?.pcp_number ?? ""}</span>
              <span>{p?.group_code ? <span className="chip none">{p.group_code}</span> : ""}</span>
              <input aria-label={`Rate ${i + 1}`} value={m.rate} placeholder={p ? p.label_rate ?? "45 mL/100 L" : ""} tabIndex={m.product_id ? 0 : -1} readOnly={!m.product_id} onChange={(e) => setLine(i, { rate: e.target.value })} onKeyDown={enterNext} />
              <input aria-label={`Amount used ${i + 1}`} value={m.amount} placeholder={p ? "90 mL" : ""} tabIndex={m.product_id ? 0 : -1} readOnly={!m.product_id} onChange={(e) => setLine(i, { amount: e.target.value })} onKeyDown={enterNext} />
              {m.product_id ? <button type="button" className="btn small" tabIndex={-1} onClick={() => setLine(i, { product_id: "" })}>Remove</button> : <span />}
            </div>
          );
        })}
      </div>
      {warnings.map((w) => <div key={w} className="banner warn-banner">{w}<HelpTip id="sprayRotation" /></div>)}

      <div className="nl-row">
        <div className="nl-cell" style={{ width: 130 }}>Water volume (L)
          <input aria-label="Water volume" inputMode="decimal" value={water} placeholder="200" onChange={(e) => setWater(e.target.value.replace(/[^\d.]/g, ""))} onKeyDown={enterNext} />
        </div>
        <div className="nl-cell" style={{ flex: "1 1 220px" }}>For (pest or disease)
          <Combo value={target} options={targetOptions} onChange={setTarget} onCreate={(t) => { setTarget(t); setTimeout(() => focusNext(document.activeElement), 0); }} createLabel="new pest or disease"
            placeholder="spider mite" ariaLabel="Target pest or disease" onEnter={() => focusNext(document.activeElement)} />
        </div>
        <div className="nl-cell" style={{ width: 120 }}><span><Term id="reEntry">Re-entry</Term> (hours)<HelpTip id="sprayReEntry" /></span>
          <input aria-label="Re-entry hours" inputMode="decimal" value={reEntry} onChange={(e) => { setReEntryTouched(true); setReEntry(e.target.value.replace(/[^\d.]/g, "")); }} onKeyDown={enterNext} />
        </div>
        <div className="nl-cell" style={{ alignSelf: "center", paddingTop: 14 }}>
          {until ? <span className="chip warn">{until}</span> : <span className="muted">{reEntry && !time ? "Add the start time to work out when people can go back in." : ""}</span>}
        </div>
      </div>

      <div className="nl-row">
        <div className="nl-cell" style={{ flex: "2 1 360px" }}>Where
          <MultiPick values={locs} options={locOptions} onChange={setLocs} placeholder="R4, C12, or an area like All of prop"
            label={(v) => lists.locations.find((l) => String(l.id) === v)?.code ?? v} expand={(v) => AREAS[v]?.ids ?? [v]} ariaLabel="Where" />
        </div>
        <div className="nl-cell" style={{ flex: "1 1 240px" }}>Where, in words (optional)
          <input aria-label="Where, in words" value={where} placeholder="everything except hostas and ferns" onChange={(e) => setWhere(e.target.value)} onKeyDown={enterNext} />
        </div>
      </div>

      <div className="nl-row">
        <div className="nl-cell" style={{ flex: "1 1 400px" }}>Notes (how well it worked, follow-up)
          <input aria-label="Notes" value={notes} onChange={(e) => setNotes(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter" && !e.ctrlKey && !e.metaKey) { e.preventDefault(); save(); } }} />
        </div>
        <button className="btn primary nl-save" onClick={save} disabled={saving}>{saving ? "Saving…" : editing ? "Save correction" : "Save spray"}</button>
        <button className="btn nl-save" onClick={onClose}>Close</button>
        {editing && can("spray_remove") && <button className="btn nl-save" tabIndex={-1} onClick={() => setConfirmDelete(true)}>Remove…</button>}
      </div>
      {error && <div className="banner err nl-msg">{error}</div>}

      {adding && (
        <ProductForm lists={lists} start={{ name: adding.name }} onClose={() => setAdding(null)}
          onSaved={async (p) => { await onProductsChanged(); setLine(adding.line, { product_id: String(p.id), rate: p.label_rate ?? "" }); setAdding(null); }} />
      )}
      {confirmDelete && editing && (
        <Modal title="Remove this spray record?" onClose={() => setConfirmDelete(false)} help="spray">
          <p>Spray records are never really deleted. It stays in the log, shaded red, with your reason, and no longer counts in reports or rotation warnings.</p>
          <label className="field">Why is it being removed?
            <input autoFocus value={removeReason} onChange={(e) => setRemoveReason(e.target.value)} placeholder="Entered twice by mistake"
              onKeyDown={(e) => { if (e.key === "Enter" && removeReason.trim()) remove(); }} />
          </label>
          <div className="row-end">
            <button className="btn" onClick={() => setConfirmDelete(false)}>Keep it</button>
            <button className="btn" style={{ color: "#8a1f1f" }} disabled={!removeReason.trim()} onClick={remove}>Remove</button>
          </div>
        </Modal>
      )}
    </section>
  );
}

// ---------- products ----------

/** The growers' own list of uses ("mildew", "aphids" …), kept fresh by the Spray screen. */
let USES: SprayUse[] = [];

function ProductForm({ start, onClose, onSaved }: { lists: Lists; start: Partial<SprayProduct>; onClose: () => void; onSaved: (p: SprayProduct) => void }) {
  const [p, setP] = useState<Partial<SprayProduct>>({ kind: "insects and mites", ...start });
  const [error, setError] = useState("");
  const set = (k: keyof SprayProduct, v: unknown) => setP((x) => ({ ...x, [k]: v }));
  async function save() {
    setError("");
    try {
      const body = { name: p.name, pcp_number: p.pcp_number, group_code: p.group_code, kind: p.kind, label_rate: p.label_rate, re_entry_hours: p.re_entry_hours === "" ? null : p.re_entry_hours, notes: p.notes, uses: p.uses ?? [] };
      onSaved(p.id ? await sprayApi.updateProduct(p.id, body) : await sprayApi.createProduct(body));
    } catch (e) { setError((e as Error).message); }
  }
  return (
    <Modal title={p.id ? `Product: ${start.name}` : "New spray product"} onClose={onClose} help="sprayProducts">
      <div onKeyDown={(e) => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); save(); } }} className="spray-product-form">
        <label className="field">Name (as on the label)<input autoFocus value={p.name ?? ""} onChange={(e) => set("name", e.target.value)} onKeyDown={enterNext} /></label>
        <div className="nl-row">
          <label className="field" style={{ width: 140 }}>PCP#<input value={p.pcp_number ?? ""} placeholder="28414" onChange={(e) => set("pcp_number", e.target.value)} onKeyDown={enterNext} /></label>
          <label className="field" style={{ width: 120 }}>Group<input value={p.group_code ?? ""} placeholder="4A, M5, BM02" onChange={(e) => set("group_code", e.target.value)} onKeyDown={enterNext} /></label>
          <div className="field" style={{ flex: "1 1 200px" }}>Type
            <Combo value={p.kind ?? "other"} options={KINDS} onChange={(v) => set("kind", v || "other")} ariaLabel="Type" onEnter={() => focusNext(document.activeElement)} />
          </div>
        </div>
        <div className="field" style={{ marginTop: 10 }}>Used for <span className="muted">(type to pick, or add your own word, e.g. mildew)</span>
          <MultiPick values={p.uses ?? []} options={USES.filter((u) => u.active).map((u) => ({ value: u.name, label: u.name }))}
            onChange={(v) => set("uses", v)} label={(v) => v} placeholder="mildew, rust, aphids …" ariaLabel="Used for"
            onCreate={(t) => setP((x) => ({ ...x, uses: [...(x.uses ?? []).filter((u) => u.toLowerCase() !== t.toLowerCase()), t] }))} createLabel="new use" />
        </div>
        <div className="nl-row">
          <label className="field" style={{ flex: "1 1 180px" }}>Label rate<input value={p.label_rate ?? ""} placeholder="45 mL/100 L" onChange={(e) => set("label_rate", e.target.value)} onKeyDown={enterNext} /></label>
          <label className="field" style={{ width: 140 }}>Re-entry (hours)<input inputMode="decimal" value={p.re_entry_hours ?? ""} onChange={(e) => set("re_entry_hours", e.target.value.replace(/[^\d.]/g, ""))} onKeyDown={enterNext} /></label>
        </div>
        <label className="field">Notes<input value={p.notes ?? ""} onChange={(e) => set("notes", e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); save(); } }} /></label>
        <p className="muted">The group is used to warn when the same group is sprayed again. “Type” keeps insecticide and fungicide groups apart (group 4 means different things for each). “Used for” is your own words, shown on sprays and reports.</p>
        {error && <div className="banner err">{error}</div>}
        <div className="row-end"><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" onClick={save}>Save product</button></div>
      </div>
    </Modal>
  );
}

function Products({ lists, products, onClose, onChanged }: { lists: Lists; products: SprayProduct[]; onClose: () => void; onChanged: () => void }) {
  const [edit, setEdit] = useState<Partial<SprayProduct> | null>(null);
  const [hist, setHist] = useState<SprayProduct | null>(null);
  const [showUses, setShowUses] = useState(false);
  const [sel, setSel] = useState(0);
  const kindLabel = (k: string) => KINDS.find((o) => o.value === k)?.label.replace(/ \(.*/, "") ?? k;
  return (
    <Modal title="Spray products" onClose={() => !edit && !hist && !showUses && onClose()} wide help="sprayProducts">
      <p className="muted" style={{ marginTop: 0 }}>Picking a product in a spray fills these in. Correct a PCP#, group or rate here and it's used from now on; past records keep what was written at the time.</p>
      <div className="scroll" style={{ maxHeight: "60vh" }} tabIndex={0} autoFocus
        onKeyDown={(e) => {
          if (edit || hist || showUses) return;
          if (e.key === "ArrowDown") { e.preventDefault(); setSel((s) => Math.min(s + 1, products.length - 1)); }
          if (e.key === "ArrowUp") { e.preventDefault(); setSel((s) => Math.max(s - 1, 0)); }
          if (e.key === "Enter" && products[sel]) { e.preventDefault(); setEdit(products[sel]); }
          if (e.key.toLowerCase() === "n") { e.preventDefault(); setEdit({}); }
        }}>
        <table className="t">
          <thead><tr><th>Product</th><th>PCP#</th><th>Group</th><th>Type</th><th>Used for</th><th>Label rate</th><th className="num">Re-entry</th><th>Last used</th><th className="num">Times</th><th></th></tr></thead>
          <tbody>
            {products.map((p, i) => (
              <tr key={p.id} className={i === sel ? "sel" : ""} onClick={() => setSel(i)} onDoubleClick={() => can("spray_products") && setEdit(p)}>
                <td><b>{p.name}</b>{!p.active && <span className="muted"> (not used any more)</span>}</td>
                <td>{p.pcp_number}</td>
                <td>{p.group_code && <span className="chip none">{p.group_code}</span>}</td>
                <td>{kindLabel(p.kind)}</td>
                <td style={{ maxWidth: 260 }}>{p.uses.join(", ")}</td>
                <td>{p.label_rate}</td>
                <td className="num">{p.re_entry_hours !== null && p.re_entry_hours !== "" ? `${Number(p.re_entry_hours)} h` : ""}</td>
                <td>{fmtDate(p.last_used)}</td>
                <td className="num">{p.times_used}</td>
                <td style={{ whiteSpace: "nowrap" }}>{can("spray_products") && <button className="btn small" onClick={() => setEdit(p)}>Edit</button>} <button className="btn small" onClick={() => setHist(p)}>History</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="row-end">{can("spray_products") && <button className="btn" onClick={() => setShowUses(true)}>Uses list…</button>}{can("spray_products") && <button className="btn" onClick={() => setEdit({})}>+ New product</button>}<button className="btn primary" onClick={onClose}>Done</button></div>
      {edit && <ProductForm lists={lists} start={edit} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); onChanged(); }} />}
      {hist && <History entity="spray_product" id={hist.id} title={hist.name} onClose={() => setHist(null)} />}
      {showUses && <UsesList onClose={() => setShowUses(false)} onChanged={onChanged} />}
    </Modal>
  );
}

/** Tidy the list of uses: rename (all products follow; same name as another = merged) or take one off the list. */
function UsesList({ onClose, onChanged }: { onClose: () => void; onChanged: () => void }) {
  const [names, setNames] = useState<Record<number, string>>(() => Object.fromEntries(USES.map((u) => [u.id, u.name])));
  const [error, setError] = useState("");
  async function save(u: SprayUse, body: { name?: string; active?: boolean }) {
    setError("");
    try { await sprayApi.updateUse(u.id, body); onChanged(); } catch (e) { setError((e as Error).message); }
  }
  const shown = USES.filter((u) => u.active);
  return (
    <Modal title="What products are used for" help="sprayProducts" onClose={onClose}>
      <p className="muted" style={{ marginTop: 0 }}>Your own words for what each product treats. Rename one and every product with it follows; give it the same name as another and the two are merged. New ones are added right on a product.</p>
      {error && <div className="banner err">{error}</div>}
      <div className="scroll" style={{ maxHeight: "55vh" }}>
        <table className="t">
          <thead><tr><th>Use</th><th className="num">Products</th><th></th></tr></thead>
          <tbody>
            {shown.map((u) => (
              <tr key={u.id}>
                <td><input aria-label={`Rename ${u.name}`} value={names[u.id] ?? u.name} onChange={(e) => setNames((n) => ({ ...n, [u.id]: e.target.value }))}
                  onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); (e.target as HTMLInputElement).blur(); } }}
                  onBlur={() => { const v = (names[u.id] ?? "").trim(); if (v && v !== u.name) save(u, { name: v }); }} /></td>
                <td className="num">{u.products}</td>
                <td><button className="btn small" onClick={() => save(u, { active: false })}>Take off the list</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="row-end"><button className="btn primary" onClick={onClose}>Done</button></div>
    </Modal>
  );
}

// ---------- the screen ----------

export function Spray({ lists }: { lists: Lists }) {
  const paneActive = usePaneActive(); // keys only for the tab you're working in
  const [apps, setApps] = useState<SprayApp[] | null>(null);
  const [products, setProducts] = useState<SprayProduct[]>([]);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [year, setYear] = useState("all");
  const [onlyCheck, setOnlyCheck] = useState(false);
  const [form, setForm] = useState<"new" | SprayApp | null>(null);
  const [showProducts, setShowProducts] = useState(false);
  const [hist, setHist] = useState<SprayApp | null>(null);
  const [sel, setSel] = useState<number | null>(null);
  const [flash, setFlash] = useState("");
  const searchRef = useRef<HTMLInputElement>(null);
  const tableRef = useRef<HTMLDivElement>(null);

  async function load() {
    try {
      const d = await sprayApi.all();
      USES = d.uses ?? []; setApps(d.applications); setProducts(d.products);
      return d.products;
    } catch (e) { setError((e as Error).message); return products; }
  }
  useEffect(() => { load(); const h = () => load(); window.addEventListener("app-refresh", h); return () => window.removeEventListener("app-refresh", h); }, []);

  const years = useMemo(() => [...new Set((apps ?? []).map((a) => a.applied_on.slice(0, 4)))].sort().reverse(), [apps]);
  const haystack = useMemo(() => new Map((apps ?? []).map((a) => [a.id, [
    fmtDate(a.applied_on), a.applied_on, a.method, a.target, a.location_note, locationText(a.location_ids, lists), a.applicators.join(" "), a.licensed_by, a.notes,
    ...a.mix.flatMap((m) => [m.product, m.pcp_number, m.group_code && `group ${m.group_code}`, m.rate, m.amount]),
  ].filter(Boolean).join(" ").toLowerCase()])), [apps, lists]);
  const shown = useMemo(() => {
    const words = search.toLowerCase().split(/\s+/).filter(Boolean);
    return (apps ?? []).filter((a) => (year === "all" || a.applied_on.startsWith(year)) && (!onlyCheck || a.needs_check)
      && words.every((w) => haystack.get(a.id)!.includes(w)));
  }, [apps, search, year, onlyCheck, haystack]);
  const toCheck = (apps ?? []).filter((a) => a.needs_check).length;

  function move(delta: number) {
    if (!shown.length) return;
    const i = shown.findIndex((a) => a.id === sel);
    const next = shown[Math.min(Math.max(i + delta, 0), shown.length - 1)];
    setSel(next.id);
    setTimeout(() => tableRef.current?.querySelector(`tr[data-id="${next.id}"]`)?.scrollIntoView({ block: "nearest" }), 0);
  }

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (!paneActive()) return;
      if (showProducts || hist || document.querySelector(".modal")) return;
      const t = e.target as HTMLElement;
      const typing = t.closest("input, textarea, select, [contenteditable]") !== null;
      const inSearch = t === searchRef.current;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "f") {
        if (inSearch) return;
        e.preventDefault(); searchRef.current?.focus(); searchRef.current?.select(); return;
      }
      if (inSearch && (e.key === "ArrowDown" || e.key === "Enter")) {
        e.preventDefault(); searchRef.current?.blur();
        if (!shown.some((a) => a.id === sel)) setSel(shown[0]?.id ?? null);
        return;
      }
      if (inSearch && e.key === "Escape") { e.preventDefault(); if (search) setSearch(""); else searchRef.current?.blur(); return; }
      if (typing || form || e.ctrlKey || e.metaKey || e.altKey) return;
      const k = e.key.toLowerCase();
      if (e.key === "/") { e.preventDefault(); searchRef.current?.focus(); return; }
      if (k === "n" && can("spray_record")) { e.preventDefault(); setForm("new"); return; }
      if (k === "p" && can("spray_products", "view")) { e.preventDefault(); setShowProducts(true); return; }
      if (e.key === "ArrowDown" || k === "j") { e.preventDefault(); move(1); return; }
      if (e.key === "ArrowUp" || k === "k") { e.preventDefault(); move(-1); return; }
      if (e.key === "PageDown") { e.preventDefault(); move(15); return; }
      if (e.key === "PageUp") { e.preventDefault(); move(-15); return; }
      const a = shown.find((x) => x.id === sel);
      if (e.key === "Enter" && a && can("spray_correct") && !a.removed_at) { e.preventDefault(); setForm(a); return; }
      if (k === "h" && a) { e.preventDefault(); setHist(a); }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [shown, sel, search, form, showProducts, hist]);

  let lastYear = "";
  return (
    <>
      <div className="bar">
        <div style={{ flex: "1 1 260px" }}>
          <h1>Spray records</h1>
          <p className="sub" style={{ margin: "4px 0 0" }}>Every pesticide application, newest first. Kept as a list, like the old sheet.</p>
        </div>
        {can("spray_record") && <button className="btn primary" onClick={() => setForm("new")} title="Shortcut: N">+ New spray</button>}
        {can("spray_products", "view") && <button className="btn" onClick={() => setShowProducts(true)} title="Shortcut: P">Products</button>}
        <button className="btn" onClick={() => window.print()}>Print</button>
      </div>
      {error && <div className="banner err">{error}</div>}
      {flash && <div className="banner info">{flash}</div>}

      {form && (
        <SprayForm key={form === "new" ? "new" : form.id} lists={lists} products={products} apps={(apps ?? []).filter((a) => !a.removed_at)} editing={form === "new" ? null : form}
          onClose={() => setForm(null)} onProductsChanged={load}
          onSaved={async (a) => {
            setForm(null);
            await load();
            if (a.id > 0) { setSel(a.id); setFlash(`Saved: ${fmtDate(a.applied_on)}, ${a.mix.map((m) => m.product).join(" + ")}.`); }
            else setFlash("Spray record removed. It stays in the list, shaded red.");
            setTimeout(() => setFlash(""), 6000);
          }} />
      )}

      <div className="bar no-print">
        <label style={{ flex: "1 1 340px" }}>Search <span className="muted">product, PCP#, group, pest, place, person, notes</span>
          <input ref={searchRef} value={search} onChange={(e) => setSearch(e.target.value)} placeholder="avid R4  ·  group 4  ·  hannah 2026" />
        </label>
        <label>Year
          <select value={year} onChange={(e) => setYear(e.target.value)}>
            <option value="all">All years</option>
            {years.map((y) => <option key={y}>{y}</option>)}
          </select>
        </label>
        {toCheck > 0 && <label className="check"><input type="checkbox" checked={onlyCheck} onChange={(e) => setOnlyCheck(e.target.checked)} /> Only the {toCheck} to check</label>}
        <span className="muted" style={{ alignSelf: "center" }}>{shown.length} of {apps?.length ?? 0}</span>
      </div>

      {apps === null ? <p>Loading…</p> : (
        <div className="scroll spray-list" ref={tableRef}>
          <table className="t">
            <thead><tr><th>Date</th><th>Product</th><th>PCP#</th><th>Group</th><th>Rate</th><th>Used</th><th>For</th><th>Where</th><th>Re-entry</th><th>By</th><th>Notes</th></tr></thead>
            <tbody>
              {shown.length === 0 && <tr><td colSpan={11} className="muted">No spray records match.</td></tr>}
              {shown.map((a) => {
                const y = a.applied_on.slice(0, 4);
                const head = y !== lastYear;
                lastYear = y;
                const rows = a.mix.length ? a.mix : [null];
                const where = [locationText(a.location_ids, lists), a.location_note].filter(Boolean);
                const where1 = a.location_note && a.source_ref ? [a.location_note] : where; // old rows: the text as written
                const until = reEntryUntil(a.applied_on, a.start_time, a.re_entry_hours === null ? null : Number(a.re_entry_hours));
                const span = rows.length;
                return [
                  head && <tr key={`y${y}`} className="group"><td colSpan={11}>{y}</td></tr>,
                  ...rows.map((m, i) => (
                    <tr key={`${a.id}-${i}`} data-id={i === 0 ? a.id : undefined} className={`${a.id === sel ? "sel" : ""} ${i < span - 1 ? "mix-cont" : ""} ${a.removed_at ? "removed" : ""}`}
                      title={a.removed_at ? `Removed by ${a.removed_by}: ${a.removed_reason}` : undefined}
                      onClick={() => setSel(a.id)} onDoubleClick={() => { if (can("spray_correct") && !a.removed_at) setForm(a); }}>
                      {i === 0 && <td rowSpan={span} style={{ whiteSpace: "nowrap" }}>
                        <b>{fmtDate(a.applied_on)}</b>
                        <div className="muted">{fmtTime(a.start_time)}{a.method !== "spray" ? ` · ${a.method}` : ""}</div>
                        {a.needs_check && <span className="chip warn" title={a.check_reason ?? ""}>check</span>}
                        {a.removed_at && <div className="removed-note"><span className="chip bad">removed</span> by {a.removed_by}, {fmtDate(a.removed_at.slice(0, 10))}<div>{a.removed_reason}</div></div>}
                      </td>}
                      <td><b>{m?.product ?? "—"}</b>{span > 1 && i === 0 && <div className="muted">tank mix</div>}</td>
                      <td>{m?.pcp_number}</td>
                      <td>{m?.group_code && <span className="chip none">{m.group_code}</span>}</td>
                      <td>{m?.rate}</td>
                      <td>{m?.amount}{i === span - 1 && a.water_litres ? <div className="muted">in {Number(a.water_litres).toLocaleString()} L water</div> : null}</td>
                      {i === 0 && <>
                        <td rowSpan={span}>{a.target}</td>
                        <td rowSpan={span} style={{ maxWidth: 260 }}>{where1.join(" · ")}</td>
                        <td rowSpan={span} style={{ minWidth: 150, maxWidth: 190 }}>
                          {a.re_entry_hours !== null ? `${Number(a.re_entry_hours)} h` : a.re_entry_note ?? ""}
                          {until && a.applied_on >= addDaysIso(today(), -2) && <div className="reentry-note">{until}</div>}
                        </td>
                        <td rowSpan={span}>{a.applicators.join(", ")}{a.licensed_by && <div className="muted">with {a.licensed_by} (licensed)</div>}</td>
                        <td rowSpan={span} style={{ maxWidth: 260 }}>{a.notes}</td>
                      </>}
                    </tr>
                  )),
                ];
              })}
            </tbody>
          </table>
        </div>
      )}
      {showProducts && <Products lists={lists} products={products} onClose={() => setShowProducts(false)} onChanged={load} />}
      {hist && <History entity="spray" id={hist.id} title={`spray of ${fmtDate(hist.applied_on)}`} onClose={() => setHist(null)} />}
    </>
  );
}
