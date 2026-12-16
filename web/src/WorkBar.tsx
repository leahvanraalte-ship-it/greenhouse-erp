// Work bar, under the tabs: the day being entered and the job being done.
//   W          jump to the date (t, y, -2, 12/11, ↑↓ a day at a time), Enter: on to the job
//   Job        n normal, s seeding, c sticking cuttings, t transplanting
import { HelpTip } from "./help/Help.tsx";
import { useEffect, useRef } from "react";
import { fmtDate, today } from "./api.ts";
import { Combo, DateBox, type ComboHandle, type Option } from "./Combo.tsx";
import { can } from "./auth.ts";
import { setWorkDate, setWorkMode, useWork, type WorkMode } from "./work.ts";

const ALL_JOBS: Option[] = [
  { value: "normal", label: "Everything (normal)", keys: "n e" },
  { value: "seeding", label: "Seeding", keys: "s" },
  { value: "cuttings", label: "Sticking cuttings", keys: "c" },
  { value: "transplanting", label: "Transplanting", keys: "t" },
];

export function WorkBar() {
  const w = useWork();
  // Seeding and cuttings make new lots; transplanting records lot steps.
  const JOBS = ALL_JOBS.filter((j) => j.value === "normal" || (j.value === "transplanting" ? can("lot_steps") : can("lot_create")));
  const wrap = useRef<HTMLDivElement>(null);
  const job = useRef<ComboHandle>(null);
  const notToday = w.date !== today();
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t.closest("input, textarea, select, [contenteditable], .modal")) return;
      if (e.key.toLowerCase() === "w" && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault();
        wrap.current?.querySelector<HTMLInputElement>(".wb-date input")?.focus();
      }
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, []);
  return (
    <div ref={wrap} className={`workbar ${notToday ? "back" : ""} ${w.mode !== "normal" ? "moded" : ""}`}>
      <span className="wb-label" title="Shortcut: W">Working on<HelpTip id="workbar" /></span>
      <span className="wb-date"><DateBox value={w.date} onChange={setWorkDate} onEnter={() => job.current?.focus()} ariaLabel="Work date" width={130} /></span>
      {notToday
        ? <span className="wb-note">Not today: new entries are dated <b>{fmtDate(w.date)}</b>. <button className="btn small" onClick={() => setWorkDate(today())}>Back to today</button></span>
        : <span className="muted">today</span>}
      <span className="wb-label" style={{ marginLeft: 16 }}>Job</span>
      <Combo ref={job} value={w.mode} options={JOBS} onChange={(v) => setWorkMode(v as WorkMode)} width={200} ariaLabel="Job"
        onEnter={() => (document.activeElement as HTMLElement)?.blur()} />
      <span className="muted wb-tip">Goes back to today and Everything tomorrow morning.</span>
    </div>
  );
}
