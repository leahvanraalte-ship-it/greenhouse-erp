// Keeping screens up to date when several people use the app at once.
// Every screen reloads its data when "app-refresh" fires: about once a minute, when you
// come back to the browser tab, and right after a save was stopped because someone else
// changed the same thing first.
import { useEffect, useRef, useState } from "react";

export const REFRESH_EVENT = "app-refresh";
const EVERY_MS = 60_000;

export const refreshNow = () => window.dispatchEvent(new Event(REFRESH_EVENT));

/** Don't pull new data in while someone is typing or has a form open. */
function busy(): boolean {
  const el = document.activeElement as HTMLElement | null;
  // Search and filter boxes (in a .bar) don't count: refreshing under them is harmless.
  const typing = !!el && !el.closest(".bar") && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT" || el.isContentEditable);
  return typing || !!document.querySelector(".modal");
}

/** Started once by the app. */
export function startAutoRefresh(): () => void {
  const tick = () => { if (document.visibilityState === "visible" && !busy()) refreshNow(); };
  const timer = window.setInterval(tick, EVERY_MS);
  const onFocus = () => { if (!busy()) refreshNow(); };
  const onVisible = () => { if (document.visibilityState === "visible") onFocus(); };
  window.addEventListener("focus", onFocus);
  document.addEventListener("visibilitychange", onVisible);
  return () => { window.clearInterval(timer); window.removeEventListener("focus", onFocus); document.removeEventListener("visibilitychange", onVisible); };
}

/** A screen's way to reload when the app says so. */
export function useAutoRefresh(load: () => unknown) {
  const ref = useRef(load);
  ref.current = load;
  useEffect(() => {
    const h = () => { ref.current(); };
    window.addEventListener(REFRESH_EVENT, h);
    return () => window.removeEventListener(REFRESH_EVENT, h);
  }, []);
}

/**
 * Like useState for a form field that starts from a saved value. If the saved value
 * changes while the form is open (someone else saved first), a field the person hasn't
 * touched follows it, so saving again never quietly puts the old value back.
 */
export function useFollow<T>(saved: T): [T, (v: T) => void] {
  const [value, setValue] = useState(saved);
  const base = useRef(saved);
  useEffect(() => {
    if (base.current === saved) return;
    const was = base.current;
    base.current = saved;
    setValue((cur) => (cur === was ? saved : cur));
  }, [saved]);
  return [value, setValue];
}
