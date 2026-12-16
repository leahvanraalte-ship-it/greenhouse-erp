// Growing info for one plant: pH and EC ranges, day and night temperatures, light,
// hardiness zones and growing notes. Shown on the Plant names tab (edit) and as a short
// summary in the lot panel. Every field is optional; blank means "not known yet".
import { useEffect, useState } from "react";
import { api, fmtDate, type GrowingChange, type GrowingInfo } from "./api.ts";
import { can } from "./auth.ts";
import { HelpTip, Term } from "./help/Help.tsx";

const LIGHT: { value: string; label: string }[] = [
  { value: "full sun", label: "Full sun" }, { value: "part sun", label: "Part sun" },
  { value: "part shade", label: "Part shade" }, { value: "shade", label: "Shade" },
];
const NUM_FIELDS = ["ph_min", "ph_max", "ec_min", "ec_max", "day_temp_min", "day_temp_max", "night_temp_min", "night_temp_max"] as const;
const TEXT_FIELDS = ["zone_min", "zone_max", "notes", "source"] as const;
type Form = Record<(typeof NUM_FIELDS)[number] | (typeof TEXT_FIELDS)[number], string> & { light: string[] };

// pH and EC read best with one decimal (6.0, 1.5, 2.25); temperatures without (18, 21.5).
const num = (v: string | null | undefined, decimals = false) => {
  if (v === null || v === undefined || v === "") return "";
  const n = Number(v);
  return decimals && Number.isInteger(n * 10) ? n.toFixed(1) : String(n);
};
const toForm = (g: GrowingInfo | null): Form => ({
  ...Object.fromEntries(NUM_FIELDS.map((f) => [f, num(g?.[f], f.startsWith("ph") || f.startsWith("ec"))])),
  ...Object.fromEntries(TEXT_FIELDS.map((f) => [f, g?.[f] ?? ""])),
  light: g?.light ?? [],
} as Form);

const range = (lo: string | null | undefined, hi: string | null | undefined, unit = "") => {
  const a = num(lo, !unit), b = num(hi, !unit);
  if (!a && !b) return "";
  if (a && b) return a === b ? `${a}${unit}` : `${a}–${b}${unit}`;
  return a ? `${a}${unit} or more` : `up to ${b}${unit}`;
};

/** One line, e.g. "pH 6.0–7.0 · EC 1.0–2.0 · Day 18–24°C · Full sun, part shade · Zone 3–8". Empty when nothing is known. */
export function growingSummary(g: GrowingInfo | null | undefined): string {
  if (!g) return "";
  const parts = [
    range(g.ph_min, g.ph_max) && `pH ${range(g.ph_min, g.ph_max)}`,
    range(g.ec_min, g.ec_max) && `EC ${range(g.ec_min, g.ec_max)}`,
    range(g.day_temp_min, g.day_temp_max) && `Day ${range(g.day_temp_min, g.day_temp_max, "°C")}`,
    range(g.night_temp_min, g.night_temp_max) && `Night ${range(g.night_temp_min, g.night_temp_max, "°C")}`,
    g.light.length ? g.light.map((l, i) => (i ? l : l[0].toUpperCase() + l.slice(1))).join(", ") : "",
    (g.zone_min || g.zone_max) && `Zone ${g.zone_min && g.zone_max ? (g.zone_min === g.zone_max ? g.zone_min : `${g.zone_min}–${g.zone_max}`) : g.zone_min ? `${g.zone_min} and warmer` : `up to ${g.zone_max}`}`,
  ].filter(Boolean);
  return parts.join(" · ");
}

/** The one-line summary for a plant, for panels elsewhere (e.g. the lot panel). Empty if not known or not allowed. */
export function useGrowingSummary(plantId: number | null | undefined): string {
  const [text, setText] = useState("");
  useEffect(() => {
    setText("");
    if (!plantId || !can("growing_info", "view")) return;
    let live = true;
    api.growingInfo(plantId).then((r) => { if (live) setText(growingSummary(r.info)); }).catch(() => {});
    return () => { live = false; };
  }, [plantId]);
  return text;
}

const FIELD_NAMES: Record<string, string> = {
  "ph min": "lowest pH", "ph max": "highest pH", "ec min": "lowest EC", "ec max": "highest EC",
  "day temp min": "day temp low", "day temp max": "day temp high", "night temp min": "night temp low", "night temp max": "night temp high",
  "zone min": "coldest zone", "zone max": "warmest zone", light: "light", notes: "notes", source: "source",
};

/** The editable section on the Plant names tab. */
export function GrowingInfoSection({ plantId, plantName }: { plantId: number; plantName: string }) {
  const editable = can("growing_info", "edit");
  const [info, setInfo] = useState<GrowingInfo | null>(null);
  const [history, setHistory] = useState<GrowingChange[]>([]);
  const [form, setForm] = useState<Form>(toForm(null));
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState("");
  const [flash, setFlash] = useState("");
  const [showHistory, setShowHistory] = useState(false);

  const load = async () => {
    const r = await api.growingInfo(plantId);
    setInfo(r.info); setHistory(r.history); setForm(toForm(r.info)); setLoaded(true);
  };
  useEffect(() => { load().catch((e) => setError(e.message)); }, [plantId]);

  const dirty = JSON.stringify(form) !== JSON.stringify(toForm(info));
  const save = async () => {
    setError(""); setFlash("");
    try {
      const r = await api.saveGrowingInfo(plantId, { ...form, expected_version: info?.row_version ?? null });
      setFlash(r.changed ? `Saved growing info for ${plantName}.` : "Nothing changed.");
      await load();
    } catch (e) {
      setError((e as Error).message);
      if (/while you had it open/.test((e as Error).message)) await load().catch(() => {});
    }
  };
  const set = (f: keyof Form) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setForm({ ...form, [f]: e.target.value });
  const onEnter = (e: React.KeyboardEvent) => { if (e.key === "Enter" && dirty && editable) { e.preventDefault(); save(); } };
  const box = (f: (typeof NUM_FIELDS)[number] | "zone_min" | "zone_max", label: string, width = 70) => (
    <input value={form[f]} onChange={set(f)} onKeyDown={onEnter} disabled={!editable} aria-label={label} placeholder="–"
      inputMode={f.startsWith("zone") ? "text" : "decimal"} style={{ width }} />
  );

  if (!loaded) return <><h3>Growing info</h3><p className="muted">{error || "Loading…"}</p></>;
  if (!editable && !info) return <><h3>Growing info</h3><p className="muted">Nothing filled in yet.</p></>;

  return (
    <>
      <h3>Growing info<HelpTip id="growingInfo" /></h3>
      {error && <div className="banner err">{error}</div>}
      {flash && <div className="banner ok" onClick={() => setFlash("")}>{flash}</div>}
      <table className="t growing">
        <tbody>
          <tr><th><Term id="ph">pH</Term></th><td>{box("ph_min", "Lowest pH")} to {box("ph_max", "Highest pH")}</td></tr>
          <tr><th><Term id="ec">EC</Term> <span className="muted">(mS/cm)</span></th><td>{box("ec_min", "Lowest EC")} to {box("ec_max", "Highest EC")}</td></tr>
          <tr><th>Day temperature <span className="muted">(°C)</span></th><td>{box("day_temp_min", "Lowest day temperature")} to {box("day_temp_max", "Highest day temperature")}</td></tr>
          <tr><th>Night temperature <span className="muted">(°C)</span></th><td>{box("night_temp_min", "Lowest night temperature")} to {box("night_temp_max", "Highest night temperature")}</td></tr>
          <tr><th>Light</th><td>
            {LIGHT.map((l) => (
              <label key={l.value} style={{ display: "inline-flex", alignItems: "center", gap: 4, marginRight: 12 }}>
                <input type="checkbox" disabled={!editable} checked={form.light.includes(l.value)}
                  onChange={(e) => setForm({ ...form, light: e.target.checked ? [...form.light, l.value] : form.light.filter((x) => x !== l.value) })} />{l.label}
              </label>
            ))}
          </td></tr>
          <tr><th><Term id="hardiness">Hardiness zone</Term></th><td>{box("zone_min", "Coldest zone", 60)} to {box("zone_max", "Warmest zone", 60)} <span className="muted">e.g. 3 to 8, or 4b</span></td></tr>
          <tr><th>Growing notes</th><td><textarea value={form.notes} onChange={set("notes")} disabled={!editable} rows={3} style={{ width: "100%" }} aria-label="Growing notes"
            placeholder="Anything worth knowing when growing it: watering, spacing, pests to watch, what it needs to look its best" /></td></tr>
          <tr><th>Source</th><td><input value={form.source} onChange={set("source")} onKeyDown={onEnter} disabled={!editable} style={{ width: "100%" }} aria-label="Source"
            placeholder="Where the numbers came from, e.g. supplier culture sheet" /></td></tr>
        </tbody>
      </table>
      <div className="bar" style={{ marginTop: 6 }}>
        {editable && <button className="btn primary" disabled={!dirty} onClick={save}>Save growing info</button>}
        {editable && dirty && <button className="btn" onClick={() => setForm(toForm(info))}>Undo changes</button>}
        <span className="muted" style={{ fontSize: 12 }}>
          {info ? `Last changed ${fmtDate(info.updated_at.slice(0, 10))}${info.updated_by ? ` by ${info.updated_by}` : ""}` : "Nothing saved yet. Fill in what you know; the rest can stay blank."}
        </span>
        {history.length > 0 && <button className="btn small" onClick={() => setShowHistory(!showHistory)}>{showHistory ? "Hide" : "Show"} changes ({history.length})</button>}
      </div>
      {showHistory && (
        <table className="t" style={{ marginTop: 6 }}>
          <thead><tr><th>When</th><th>Who</th><th>What</th><th>Was</th><th>Now</th></tr></thead>
          <tbody>
            {history.map((h, i) => {
              const f = h.field.replace(/^growing: /, "");
              return (
                <tr key={i}>
                  <td style={{ whiteSpace: "nowrap" }}>{fmtDate(h.changed_at.slice(0, 10))}</td><td>{h.changed_by}</td>
                  <td>{FIELD_NAMES[f] ?? f}</td><td className="muted" style={{ whiteSpace: "normal" }}>{h.old_value ?? "blank"}</td><td style={{ whiteSpace: "normal" }}>{h.new_value ?? "blank"}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </>
  );
}
