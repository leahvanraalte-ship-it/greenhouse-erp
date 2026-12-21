// "Hannah is here too": shows who else has the same screen or record open.
// Each tab reports where it is every 15 seconds (and straight away when that changes).
import { useEffect, useState } from "react";
import { currentUser } from "./api.ts";

type Other = { user: string; screen: string; item: string | null };

const TAB = Math.random().toString(36).slice(2);
let screen = "";
const items: string[] = []; // records open right now, innermost last
let others: Other[] = [];
const listeners = new Set<() => void>();
let timer: number | undefined;

async function report() {
  const user = currentUser();
  if (!user) return;
  try {
    const res = await fetch("/api/presence", {
      method: "PUT", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ tab: TAB, screen, item: items[items.length - 1] ?? null }),
    });
    if (res.ok) { others = await res.json(); listeners.forEach((f) => f()); }
  } catch { /* offline for a moment: try again next time */ }
}

function schedule() {
  window.clearTimeout(timer);
  report();
  timer = window.setTimeout(schedule, 15_000);
}

/** Started once by the app. Says goodbye when the tab closes so the name disappears quickly. */
export function startPresence() {
  schedule();
  const bye = () => navigator.sendBeacon?.("/api/presence", new Blob([JSON.stringify({ tab: TAB, leaving: true })], { type: "application/json" }));
  window.addEventListener("pagehide", bye);
}

export function setScreen(name: string) { screen = name; schedule(); }

/** Marks a record as open (e.g. "order_line:12") while the component is on screen. */
export function useOpenItem(item: string | null | undefined) {
  useEffect(() => {
    if (!item) return;
    items.push(item); schedule();
    return () => { const i = items.lastIndexOf(item); if (i >= 0) items.splice(i, 1); schedule(); };
  }, [item]);
}

export function useOthers(): Other[] {
  const [, bump] = useState(0);
  useEffect(() => { const f = () => bump((n) => n + 1); listeners.add(f); return () => { listeners.delete(f); }; }, []);
  return others;
}

const names = (list: Other[]) => [...new Set(list.map((o) => o.user))];
const join = (n: string[]) => (n.length <= 1 ? n.join("") : `${n.slice(0, -1).join(", ")} and ${n[n.length - 1]}`);

/** A line inside a form: "Hannah also has this open". Registers the record as open too. */
export function OthersHere({ item }: { item: string }) {
  useOpenItem(item);
  const who = names(useOthers().filter((o) => o.item === item));
  if (!who.length) return null;
  return (
    <div className="banner info" style={{ margin: "0 0 12px" }}>
      <b>{join(who)}</b> {who.length === 1 ? "also has" : "also have"} this open. Your saves are still safe: if one of you saves first, the other gets a message instead of overwriting it.
    </div>
  );
}

const SCREEN_NAMES: Record<string, string> = { orders: "Orders", grid: "Plug Program", todo: "To do", allocate: "Allocate", lots: "Lots", leadtimes: "Lead times", locations: "Locations" };

/** For the top bar: everyone else using the app right now, and where. */
export function OthersInApp() {
  const list = useOthers();
  if (!list.length) return null;
  const byUser = new Map<string, Set<string>>();
  for (const o of list) byUser.set(o.user, (byUser.get(o.user) ?? new Set()).add(SCREEN_NAMES[o.screen] ?? o.screen));
  return (
    <span className="here" title="Using the app right now">
      {[...byUser].map(([u, s]) => <span key={u} className="here-chip">{u} <small>· {[...s].join(", ")}</small></span>)}
    </span>
  );
}
