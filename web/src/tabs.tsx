// Tabs inside the app, like a web browser: several pages open at once, each keeping its place,
// and any two of them side by side (split screen). Each person's tabs are remembered on this
// computer, so they come back the next time.
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { currentUser } from "./api.ts";
import { HelpTip } from "./help/Help.tsx";

export type Screen = "orders" | "grid" | "millgrove" | "todo" | "allocate" | "lots" | "leadtimes" | "names" | "spray" | "locations" | "reports" | "seasons" | "backups" | "users";

/** One open tab: which page it shows, plus what another page asked it to open. */
export type OpenTab = {
  id: string;
  screen: Screen;
  allocPlant?: string; // Allocate opened on one plant
  openLot?: string; // Lots opened on one lot (scanned tag)
  newLot?: number; // Lots: bump to start a new-lot row
  leadQuery?: unknown; // Lead times opened on one plant
};
export type Side = "left" | "right";
export type Layout = { tabs: OpenTab[]; left: string; right: string | null; focus: Side; ratio: number };

const newId = () => Math.random().toString(36).slice(2, 9);
const other = (s: Side): Side => (s === "left" ? "right" : "left");
export const sideOf = (l: Layout, id: string): Side | null => (l.left === id ? "left" : l.right === id ? "right" : null);
export const focusedTab = (l: Layout): OpenTab => l.tabs.find((t) => t.id === (l.focus === "right" && l.right ? l.right : l.left)) ?? l.tabs[0];

// ---------------------------------------------------------------------------------------------
// Changes to the layout. Each returns a new layout.

/** Show a tab in a pane (the one you're working in, unless told). Already showing in the other one? Go there. */
export function show(l: Layout, id: string, side: Side = l.right ? l.focus : "left"): Layout {
  if (!l.right) return { ...l, left: id, focus: "left" };
  if (l[other(side)] === id) return { ...l, focus: other(side) };
  return { ...l, [side]: id, focus: side };
}

/** The tab you're working in shows another page (like clicking a link in a browser). */
export function navigate(l: Layout, screen: Screen, extra: Partial<OpenTab> = {}): Layout {
  const cur = focusedTab(l);
  return { ...l, tabs: l.tabs.map((t) => (t.id === cur.id ? { id: t.id, screen, ...extra } : t)) };
}

/** A new tab next to the one you're working in, shown there. */
export function addTab(l: Layout, screen: Screen, extra: Partial<OpenTab> = {}, side?: Side): Layout {
  const tab: OpenTab = { id: newId(), screen, ...extra };
  const at = l.tabs.findIndex((t) => t.id === focusedTab(l).id) + 1;
  const tabs = [...l.tabs.slice(0, at), tab, ...l.tabs.slice(at)];
  return show({ ...l, tabs }, tab.id, side);
}

/**
 * Another page asked for this one (e.g. "Open in Allocate" from a lot). Side by side: it opens in
 * the other pane, so the page you came from stays in view. Otherwise it gets its own tab.
 */
export function openScreen(l: Layout, screen: Screen, extra: Partial<OpenTab> = {}, where: "beside" | "here" = "beside"): Layout {
  const cur = focusedTab(l);
  const target: Side = l.right && where === "beside" ? other(l.focus) : l.right ? l.focus : "left";
  if (cur.screen === screen && (where === "here" || !l.right)) return update(l, cur.id, extra);
  const existing = l.tabs.find((t) => t.screen === screen && t.id !== cur.id);
  if (existing) return show(update(l, existing.id, extra), existing.id, target);
  return addTab(l, screen, extra, target);
}

export function update(l: Layout, id: string, extra: Partial<OpenTab>): Layout {
  return { ...l, tabs: l.tabs.map((t) => (t.id === id ? { ...t, ...extra } : t)) };
}

export function closeTab(l: Layout, id: string): Layout {
  if (l.tabs.length <= 1) return l;
  const i = l.tabs.findIndex((t) => t.id === id);
  const tabs = l.tabs.filter((t) => t.id !== id);
  const side = sideOf(l, id);
  if (!side) return { ...l, tabs };
  if (l.right) {
    const keep = l[other(side)]!;
    const next = [tabs[i], tabs[i - 1], ...tabs].find((t) => t && t.id !== keep);
    if (!next) return { ...l, tabs, left: keep, right: null, focus: "left" };
    return { ...l, tabs, [side]: next.id };
  }
  return { ...l, tabs, left: (tabs[i] ?? tabs[i - 1]).id };
}

/** Side by side on or off. Turning it on shows the next tab on the right (or opens one). */
export function toggleSplit(l: Layout, fresh: Screen): Layout {
  if (l.right) return { ...l, left: focusedTab(l).id, right: null, focus: "left" };
  const i = l.tabs.findIndex((t) => t.id === l.left);
  const next = l.tabs[i + 1] ?? l.tabs[i - 1];
  if (next) return { ...l, right: next.id, focus: "right" };
  return addTab(l, fresh, {}, "right");
}

/** Dragging a tab onto the left or right half of the screen. */
export function dropOn(l: Layout, id: string, side: Side): Layout {
  if (!l.right) {
    if (side === "left" || l.left === id) return { ...l, left: id, focus: "left" };
    return { ...l, right: id, focus: "right" };
  }
  if (l[other(side)] === id) return { ...l, left: l.right, right: l.left, focus: side }; // swap sides
  return { ...l, [side]: id, focus: side };
}

/** Dragging a tab along the tab row to put it in another order. */
export function moveTab(l: Layout, id: string, beforeId: string): Layout {
  if (id === beforeId) return l;
  const moving = l.tabs.find((t) => t.id === id);
  if (!moving) return l;
  const rest = l.tabs.filter((t) => t.id !== id);
  const at = rest.findIndex((t) => t.id === beforeId);
  return { ...l, tabs: [...rest.slice(0, at), moving, ...rest.slice(at)] };
}

// ---------------------------------------------------------------------------------------------
// Remembered on this computer, per person (only which pages are open, not what was typed).

const storeKey = () => `tabs:${currentUser() || "-"}`;

export function loadLayout(allowed: Screen[], start: OpenTab | null): Layout {
  let l: Layout | null = null;
  try { l = JSON.parse(localStorage.getItem(storeKey()) ?? "null"); } catch { /* start fresh */ }
  const tabs = (l?.tabs ?? []).filter((t) => allowed.includes(t.screen)).map((t) => ({ id: t.id, screen: t.screen, ...(t.allocPlant ? { allocPlant: t.allocPlant } : {}) }));
  if (!tabs.length) tabs.push({ id: newId(), screen: allowed[0] ?? "orders" });
  const has = (id: string | null | undefined) => !!id && tabs.some((t) => t.id === id);
  let layout: Layout = {
    tabs,
    left: has(l?.left) ? l!.left : tabs[0].id,
    right: has(l?.right) && l!.right !== l!.left ? l!.right : null,
    focus: l?.focus === "right" && has(l?.right) ? "right" : "left",
    ratio: typeof l?.ratio === "number" && l.ratio >= 0.2 && l.ratio <= 0.8 ? l.ratio : 0.5,
  };
  if (start) layout = openScreen(layout, start.screen, start, "here");
  return layout;
}

export function saveLayout(l: Layout) {
  const tabs = l.tabs.map((t) => ({ id: t.id, screen: t.screen, ...(t.allocPlant ? { allocPlant: t.allocPlant } : {}) }));
  try { localStorage.setItem(storeKey(), JSON.stringify({ ...l, tabs })); } catch { /* storage full or off: not remembered */ }
}

// ---------------------------------------------------------------------------------------------
// Which pane a page is in. Pages with their own keyboard keys only listen while they're the one
// you're working in, so a key pressed on the left page doesn't also do something on the right.

const PaneActive = createContext<{ current: boolean }>({ current: true });

/** True while this page is showing and is the one you're working in. */
export function usePaneActive(): () => boolean {
  const ref = useContext(PaneActive);
  return () => ref.current;
}

// ---------------------------------------------------------------------------------------------
// The row of open tabs, under the page names.

export function TabStrip({ layout, set, label, fresh }: {
  layout: Layout; set: (f: (l: Layout) => Layout) => void; label: (t: OpenTab) => string; fresh: Screen;
}) {
  const [drag, setDrag] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const stripRef = useRef<HTMLDivElement>(null);
  const split = !!layout.right;
  const cur = focusedTab(layout);
  const many = layout.tabs.length > 1;
  const end = () => { setDrag(null); setOver(null); };

  return (
    <>
      <div className="tabstrip" ref={stripRef} role="tablist" aria-label="Open tabs">
        {layout.tabs.map((t) => {
          const side = sideOf(layout, t.id);
          const name = label(t);
          return (
            <div key={t.id} role="tab" tabIndex={0} aria-selected={t.id === cur.id}
              className={`otab ${side ? "shown" : ""} ${t.id === cur.id ? "on" : ""} ${over === t.id && drag !== t.id ? "drop-before" : ""}`}
              title={split && side ? `${name} (showing on the ${side})` : name}
              draggable
              onDragStart={(e) => { e.dataTransfer.setData("text/plain", t.id); e.dataTransfer.effectAllowed = "move"; setDrag(t.id); }}
              onDragEnd={end}
              onDragOver={(e) => { if (drag) { e.preventDefault(); setOver(t.id); } }}
              onDragLeave={() => setOver((o) => (o === t.id ? null : o))}
              onDrop={(e) => { e.preventDefault(); if (drag) set((l) => moveTab(l, drag, t.id)); end(); }}
              onClick={() => set((l) => show(l, t.id))}
              onAuxClick={(e) => { if (e.button === 1 && many) { e.preventDefault(); set((l) => closeTab(l, t.id)); } }}
              onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); set((l) => show(l, t.id)); } }}>
              {split && side && <span className={`otab-side ${side}`} aria-hidden="true" />}
              <span className="otab-name">{name}</span>
              {many && <button type="button" className="otab-x" tabIndex={-1} aria-label={`Close ${name}`}
                onClick={(e) => { e.stopPropagation(); set((l) => closeTab(l, t.id)); }}>×</button>}
            </div>
          );
        })}
        <button type="button" className="otab-new" aria-label="Open another tab" title="Open another tab (shows the same page to start with)"
          onClick={() => set((l) => addTab(l, focusedTab(l).screen))}>+</button>
        <span className="tabstrip-gap" />
        <button type="button" className={`btn small split-btn ${split ? "on" : ""}`} onClick={() => set((l) => toggleSplit(l, fresh))}>
          <span className="split-icon" aria-hidden="true" />{split ? "One page" : "Side by side"}
        </button>
        <HelpTip id="tabsSplit" />
      </div>
      {drag && <DropZones top={stripRef.current?.getBoundingClientRect().bottom ?? 0} split={split}
        onDrop={(side) => { set((l) => dropOn(l, drag, side)); end(); }} />}
    </>
  );
}

function DropZones({ top, split, onDrop }: { top: number; split: boolean; onDrop: (s: Side) => void }) {
  const [hot, setHot] = useState<Side | null>(null);
  const zone = (side: Side, text: string) => (
    <div className={`dropzone ${hot === side ? "hot" : ""}`}
      onDragOver={(e) => { e.preventDefault(); setHot(side); }} onDragLeave={() => setHot(null)}
      onDrop={(e) => { e.preventDefault(); onDrop(side); }}>
      <span>{text}</span>
    </div>
  );
  return (
    <div className="dropzones" style={{ top: Math.max(0, top) }}>
      {zone("left", split ? "Show on the left" : "Show it here")}
      {zone("right", "Show on the right, side by side")}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// The pages themselves. Every open tab stays mounted (hidden when not showing), so going back to
// it finds it just as you left it: same filters, same row, same half-typed box.

export function Panes({ layout, set, hidden, render }: {
  layout: Layout; set: (f: (l: Layout) => Layout) => void; hidden: boolean; render: (t: OpenTab) => ReactNode;
}) {
  const refs = useRef(new Map<string, { current: boolean }>());
  const box = useRef<HTMLDivElement>(null);
  const split = !!layout.right;
  const [resizing, setResizing] = useState(false);

  // Forget tabs that were closed.
  useEffect(() => {
    for (const id of refs.current.keys()) if (!layout.tabs.some((t) => t.id === id)) refs.current.delete(id);
  }, [layout.tabs]);

  function startResize(e: React.PointerEvent) {
    e.preventDefault();
    setResizing(true);
    const move = (ev: PointerEvent) => {
      const r = box.current?.getBoundingClientRect();
      if (!r) return;
      const ratio = Math.min(0.8, Math.max(0.2, (ev.clientX - r.left) / r.width));
      set((l) => ({ ...l, ratio }));
    };
    const up = () => { setResizing(false); window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up); };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  }

  return (
    <div ref={box} className={`workspace ${split ? "split" : ""} ${resizing ? "resizing" : ""}`} style={hidden ? { display: "none" } : undefined}>
      {layout.tabs.map((t) => {
        const side = sideOf(layout, t.id);
        let ref = refs.current.get(t.id);
        if (!ref) { ref = { current: false }; refs.current.set(t.id, ref); }
        ref.current = !hidden && !!side && (!split || side === layout.focus);
        const style: React.CSSProperties = !side ? { display: "none" }
          : split ? { order: side === "left" ? 0 : 2, flex: `${side === "left" ? layout.ratio : 1 - layout.ratio} 1 0` } : {};
        return (
          <div key={t.id} className={`pane ${split && side === layout.focus ? "focused" : ""}`} style={style}
            onMouseDownCapture={() => { if (split && side && side !== layout.focus) set((l) => ({ ...l, focus: side })); }}
            onFocusCapture={() => { if (split && side && side !== layout.focus) set((l) => ({ ...l, focus: side })); }}>
            <PaneActive.Provider value={ref}>
              <div className="pane-scroll"><div className="page">{render(t)}</div></div>
            </PaneActive.Provider>
          </div>
        );
      })}
      {split && <div className="divider" style={{ order: 1 }} role="separator" aria-orientation="vertical" aria-label="Drag to make one side wider"
        title="Drag to make one side wider" onPointerDown={startResize} onDoubleClick={() => set((l) => ({ ...l, ratio: 0.5 }))} />}
    </div>
  );
}
