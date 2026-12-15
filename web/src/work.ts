// The work bar: the day being entered (back-dated paper tags) and the job being done.
// Each person has their own; both go back to today / normal the next morning.
import { useEffect, useState } from "react";
import { currentUser, today } from "./api.ts";

export type WorkMode = "normal" | "seeding" | "cuttings" | "transplanting";
type Saved = { date: string; mode: WorkMode; setOn: string };

const key = () => `work:${currentUser() || "-"}`;
function read(): Saved {
  try {
    const s = JSON.parse(localStorage.getItem(key()) ?? "null") as Saved | null;
    if (s && s.setOn === today()) return s;
  } catch { /* fall through */ }
  return { date: today(), mode: "normal", setOn: today() };
}
function write(s: Partial<Saved>) {
  localStorage.setItem(key(), JSON.stringify({ ...read(), ...s, setOn: today() }));
  window.dispatchEvent(new Event("work-changed"));
}

/** The date new entries default to: today, unless the work bar is set to another day. */
export const workDate = () => read().date;
export const workMode = () => read().mode;
export const setWorkDate = (date: string) => write({ date: date || today() });
export const setWorkMode = (mode: WorkMode) => write({ mode });

export function useWork(): Saved {
  const [s, setS] = useState(read);
  useEffect(() => {
    const h = () => setS(read());
    window.addEventListener("work-changed", h);
    // Past midnight the bar goes back to today on its own.
    const t = setInterval(h, 60_000);
    return () => { window.removeEventListener("work-changed", h); clearInterval(t); };
  }, []);
  return s;
}
