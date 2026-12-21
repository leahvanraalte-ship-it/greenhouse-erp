import { StrictMode, useEffect, useState } from "react";
import logo from "./millgrove-logo.png";
import { namesToFixCount } from "./FixNames.tsx";
import { PlantNames } from "./PlantNames.tsx";
import { createRoot } from "react-dom/client";
import "@fontsource-variable/fraunces/opsz.css";
import "@fontsource-variable/fraunces/opsz-italic.css";
import "@fontsource-variable/nunito-sans/index.css";
import "@fontsource-variable/nunito-sans/wght-italic.css";
import "./style.css";
import { api, type Lists } from "./api.ts";
import { can, loadMe, signOut, useMe } from "./auth.ts";
import { ChangePassword, SignIn, SwitchUser } from "./SignIn.tsx";
import { Users } from "./Users.tsx";
import { Seasons } from "./Seasons.tsx";
import { BackupWarning, Backups } from "./Backups.tsx";
import { Orders } from "./Orders.tsx";
import { Lots } from "./Lots.tsx";
import { PlugProgram } from "./PlugProgram.tsx";
import { Millgrove } from "./Millgrove.tsx";
import { Allocate } from "./Allocate.tsx";
import { ToDo } from "./ToDo.tsx";
import { loadPrefs } from "./prefs.ts";
import { startAutoRefresh } from "./refresh.ts";
import { OthersInApp, setScreen, startPresence } from "./presence.tsx";
import { LeadTimes, type LeadQuery } from "./LeadTimes.tsx";
import { WorkBar } from "./WorkBar.tsx";
import { Spray } from "./Spray.tsx";
import { Locations } from "./Locations.tsx";
import { Reports } from "./Reports.tsx";
import { Transplanting } from "./Transplanting.tsx";
import { setWorkMode, useWork, workMode } from "./work.ts";
import { HelpButton, HelpPanel, setHelpPage } from "./help/Help.tsx";
import type { GuideId } from "./help/index.ts";
import { Panes, TabStrip, focusedTab, loadLayout, navigate, addTab, openScreen, saveLayout, show, update, type Layout, type OpenTab, type Screen } from "./tabs.tsx";

type Tab = Screen;

// The guide F1 / Help opens on each tab (help text is in help/en.ts). Every tab must have one.
export const TAB_GUIDES: Record<Tab, GuideId> = {
  orders: "orders", grid: "grid", millgrove: "millgrove", todo: "todo", allocate: "allocate", lots: "lots", leadtimes: "leadtimes",
  names: "names", spray: "spray", locations: "locations", reports: "reports", seasons: "seasons", backups: "backups", users: "users",
};

// Each tab and the permission that shows it (permissions list in server/src/permissions.ts).
const TABS: { tab: Tab; label: string; perm: () => boolean }[] = [
  { tab: "orders", label: "Orders", perm: () => can("orders_tab", "view") },
  { tab: "grid", label: "Plug Program", perm: () => can("plug_program", "view") },
  { tab: "millgrove", label: "Millgrove", perm: () => can("millgrove", "view") },
  { tab: "todo", label: "To do", perm: () => can("todo", "view") },
  { tab: "allocate", label: "Allocate", perm: () => can("allocate", "view") },
  { tab: "lots", label: "Lots", perm: () => can("lots_tab", "view") },
  { tab: "leadtimes", label: "Lead times", perm: () => can("lead_times", "view") },
  { tab: "names", label: "Plant names", perm: () => can("names_tab", "view") },
  { tab: "spray", label: "Spray records", perm: () => can("spray_tab", "view") },
  { tab: "locations", label: "Locations", perm: () => can("locations", "view") }, // changing needs edit
  { tab: "reports", label: "Reports", perm: () => can("reports_tab", "view") },
  { tab: "seasons", label: "Seasons", perm: () => can("past_seasons", "view") }, // closing needs "new_season", counting needs "tray_log"
  { tab: "backups", label: "Backups", perm: () => can("backups", "view") }, // restoring needs "backup_restore"
  { tab: "users", label: "Users", perm: () => can("users", "view") || can("permissions", "view") || can("licence") || can("sign_in_history", "view") },
];

// The side menu groups related pages. Expect these to change when 1 gallon production comes in.
const GROUPS: { name: string; tabs: Tab[] }[] = [
  { name: "Orders", tabs: ["orders", "grid", "millgrove", "todo"] },
  { name: "Growing", tabs: ["lots", "allocate", "leadtimes", "spray", "locations"] },
  { name: "Plants", tabs: ["names"] },
  { name: "Office", tabs: ["reports", "seasons", "backups", "users"] },
];

/** Signed in? Then the app. Otherwise the sign-in screen. */
function Root() {
  const me = useMe();
  const [checked, setChecked] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => { loadMe().catch((e) => setError(e.message)).finally(() => setChecked(true)); }, []);
  if (error) return <main><div className="banner err">Can't reach the app server: {error}</div></main>;
  if (!checked) return null;
  if (!me) return <SignIn />;
  if (me.user.must_change_password) return <ChangePassword forced />;
  return <App key={me.user.id} />;
}

function App() {
  const [lists, setLists] = useState<Lists | null>(null);
  const [error, setError] = useState("");
  const me = useMe()!;
  const user = me.user.name;
  const allowed = TABS.filter((t) => t.perm());
  const [menu, setMenu] = useState<"" | "open" | "switch" | "password">("");

  // The open tabs (pages), remembered on this computer. A scanned tag opens /lot/L-0123: that lot.
  const [layout, setLayoutNow] = useState<Layout>(() => {
    const scanned = location.pathname.match(/^\/lot\/(L-\d+)$/)?.[1] ?? "";
    const start: OpenTab | null = scanned && can("lots_tab", "view") ? { id: "", screen: "lots", openLot: scanned } : null;
    return loadLayout(allowed.map((t) => t.tab), start);
  });
  const set = (f: (l: Layout) => Layout) => setLayoutNow((l) => f(l));
  useEffect(() => { saveLayout(layout); }, [layout]);
  const cur = focusedTab(layout);
  const tab = cur.screen;

  // The work bar's job: seeding and cuttings go to the new-lot row, transplanting has its own screen.
  const work = useWork();
  const newLotHere = () => set((l) => openScreen(l, "lots", { newLot: Date.now() }, "here"));
  useEffect(() => {
    if ((work.mode === "seeding" || work.mode === "cuttings") && can("lot_create") && can("lots_tab", "view")) newLotHere();
  }, [work.mode]);
  const transplanting = work.mode === "transplanting";
  const leaveJob = () => { if (workMode() !== "normal") setWorkMode("normal"); };
  // Clicking a page name shows it in the tab you're working in; Ctrl+click or the middle button opens it in a new tab.
  const go = (t: Tab, newTab = false) => {
    leaveJob();
    const extra = t === "allocate" ? { allocPlant: "" } : {};
    set((l) => (newTab ? addTab(l, t, extra) : focusedTab(l).screen === t ? l : navigate(l, t, extra)));
  };

  // Other pages asking for one: "Open in Allocate" from a lot, a start-by date opening Lead times.
  useEffect(() => {
    const alloc = (e: Event) => { leaveJob(); set((l) => openScreen(l, "allocate", { allocPlant: (e as CustomEvent<string>).detail })); };
    const lead = (e: Event) => { leaveJob(); set((l) => openScreen(l, "leadtimes", { leadQuery: (e as CustomEvent<LeadQuery>).detail })); };
    window.addEventListener("open-allocate", alloc);
    window.addEventListener("open-lead-time", lead);
    return () => { window.removeEventListener("open-allocate", alloc); window.removeEventListener("open-lead-time", lead); };
  }, []);
  // Alt+1 to Alt+9 jump to that tab.
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (!e.altKey || e.ctrlKey || e.metaKey || !/^[1-9]$/.test(e.key) || document.querySelector(".modal")) return;
      const t = layout.tabs[Number(e.key) - 1];
      if (!t) return;
      e.preventDefault(); leaveJob(); set((l) => show(l, t.id));
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [layout.tabs, work.mode]);

  useEffect(() => startAutoRefresh(), []);
  useEffect(() => { startPresence(); }, []);
  useEffect(() => { setScreen(tab); }, [tab, user]);
  useEffect(() => { setHelpPage(transplanting ? "transplanting" : TAB_GUIDES[tab]); }, [tab, transplanting]);

  // Each person's saved filters load before the screens show, and again when someone else picks their name.
  const [prefsFor, setPrefsFor] = useState<string | null>(null);
  useEffect(() => { api.lists().then(setLists).catch((e) => setError(e.message)); }, []);
  useEffect(() => { setPrefsFor(null); loadPrefs().finally(() => setPrefsFor(user)); }, [user]);
  const ready = lists && prefsFor === user;
  const reloadLists = () => api.lists().then(setLists);

  const label = (t: OpenTab) => {
    const base = TABS.find((x) => x.tab === t.screen)?.label ?? t.screen;
    return t.screen === "allocate" && t.allocPlant ? `${base}: ${t.allocPlant}` : base;
  };

  /** One page, inside its tab. */
  function page(t: OpenTab) {
    if (!lists) return null;
    switch (t.screen) {
      case "orders": return <Orders lists={lists} reloadLists={reloadLists} />;
      case "grid": return <PlugProgram lists={lists} reloadLists={reloadLists} />;
      case "millgrove": return <Millgrove lists={lists} reloadLists={reloadLists} />;
      case "todo": return <ToDo lists={lists} reloadLists={reloadLists} />;
      case "allocate": return <Allocate key={t.allocPlant ?? ""} lists={lists} startPlant={t.allocPlant ?? ""} />;
      case "lots": return <Lots lists={lists} openCode={t.openLot ?? ""} onOpened={() => set((l) => update(l, t.id, { openLot: "" }))} newSignal={t.newLot ?? 0} />;
      case "names": return <PlantNames lists={lists} reloadLists={reloadLists} />;
      case "leadtimes": return <LeadTimes lists={lists} start={(t.leadQuery as LeadQuery | undefined) ?? null} />;
      case "spray": return <Spray lists={lists} />;
      case "locations": return <Locations lists={lists} reloadLists={reloadLists} />;
      case "reports": return <Reports lists={lists} />;
      case "seasons": return <Seasons lists={lists} />;
      case "backups": return <Backups />;
      case "users": return <Users />;
    }
  }

  return (
    <div className={`app ${layout.right && !transplanting ? "app-split" : ""}`}>
      <aside className="side">
        <div className="side-logo"><img src={logo} alt="Millgrove Perennials" /></div>
        {can("lot_create") && can("lots_tab", "view") && <button className="side-new" onClick={() => { leaveJob(); newLotHere(); }}>+ New lot</button>}
        <nav className="side-nav">
          {GROUPS.map((g) => {
            const items = allowed.filter((t) => g.tabs.includes(t.tab));
            if (!items.length) return null;
            return (
              <div key={g.name} className="side-group">
                <div className="side-group-name">{g.name}</div>
                {items.map((t) => {
                  const fix = t.tab === "names" && lists ? namesToFixCount(lists) : 0;
                  return (
                    <button key={t.tab} className={`side-item ${!transplanting && tab === t.tab ? "on" : ""}`}
                      onClick={(e) => go(t.tab, e.ctrlKey || e.metaKey)}
                      onAuxClick={(e) => { if (e.button === 1) { e.preventDefault(); go(t.tab, true); } }}
                      title={fix ? `${fix} plant names to fix` : undefined}>
                      <span>{t.label}</span>{fix > 0 && <span className="side-count">{fix}</span>}
                    </button>
                  );
                })}
              </div>
            );
          })}
        </nav>
        <div className="side-foot">
          <BackupWarning onOpen={() => go("backups")} />
          <OthersInApp />
          <HelpButton />
          <div className="who">
            <button className="who-btn" onClick={() => setMenu(menu ? "" : "open")} aria-haspopup="menu">
              <span className="who-dot" aria-hidden>{me.user.name.slice(0, 1).toUpperCase()}</span>
              <span className="who-text"><b>{me.user.name}</b><span className="who-role">{me.roleName}</span></span>
              <span aria-hidden>▴</span>
            </button>
            {menu === "open" && (
              <div className="who-menu" role="menu" onMouseLeave={() => setMenu("")}>
                <button role="menuitem" onClick={() => setMenu("switch")}>Switch user{me.others.length ? ` (${me.others.map((o) => o.name).join(", ")} signed in)` : ""}</button>
                <button role="menuitem" onClick={() => setMenu("password")}>Change my password</button>
                <button role="menuitem" onClick={() => { setMenu(""); signOut(); }}>Sign out</button>
              </div>
            )}
          </div>
        </div>
      </aside>
      {allowed.length > 0 && <TabStrip layout={layout} set={(f) => { leaveJob(); set(f); }} label={label}
        fresh={allowed.find((t) => t.tab !== tab)?.tab ?? tab} />}
      <WorkBar key={user} />
      {(error || (ready && !allowed.length) || menu === "switch" || menu === "password" || (ready && transplanting)) && <main>
        {error && <div className="banner err">Can't reach the app server: {error}</div>}
        {ready && transplanting && <Transplanting key={user} lists={lists} />}
        {ready && !allowed.length && <div className="banner info">Your account doesn't have any screens switched on yet. Ask Leah.</div>}
        {menu === "switch" && <SwitchUser me={me} onClose={() => setMenu("")} />}
        {menu === "password" && <ChangePassword onClose={() => setMenu("")} />}
      </main>}
      {ready && allowed.length > 0 && <Panes layout={layout} set={set} hidden={transplanting} render={page} />}
      <HelpPanel />
    </div>
  );
}

createRoot(document.getElementById("root")!).render(<StrictMode><Root /></StrictMode>);
