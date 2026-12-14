// Each person's filters and settings, saved under their name so they follow them to any computer.
import { useEffect, useRef, useState } from "react";
import { currentUser } from "./api.ts";

let cache: Record<string, Record<string, unknown>> = {};

/** Load the current person's saved settings. Call before showing the screens. */
export async function loadPrefs(): Promise<void> {
  cache = {};
  if (!currentUser()) return;
  const res = await fetch("/api/prefs", { headers: { "X-User": currentUser() } });
  if (res.ok) cache = await res.json();
}

const timers: Record<string, ReturnType<typeof setTimeout>> = {};
function save(screen: string) {
  if (!currentUser()) return;
  clearTimeout(timers[screen]);
  timers[screen] = setTimeout(() => {
    fetch(`/api/prefs/${screen}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json", "X-User": currentUser() },
      body: JSON.stringify(cache[screen] ?? {}),
    }).catch(() => {});
  }, 600);
}

/** Like useState, but remembered for this person on this screen. */
export function usePref<T>(screen: string, key: string, fallback: T): [T, (v: T) => void] {
  const saved = cache[screen]?.[key];
  const [value, setValue] = useState<T>(saved === undefined ? fallback : (saved as T));
  const first = useRef(true);
  useEffect(() => {
    if (first.current) { first.current = false; return; }
    cache[screen] = { ...(cache[screen] ?? {}), [key]: value };
    save(screen);
  }, [screen, key, value]);
  return [value, setValue];
}
