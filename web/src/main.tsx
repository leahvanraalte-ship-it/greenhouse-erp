import { StrictMode, useEffect, useState } from "react";
import logo from "./millgrove-logo.png";
import { namesToFixCount } from "./FixNames.tsx";
import { PlantNames } from "./PlantNames.tsx";
import { createRoot } from "react-dom/client";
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
import { Allocate } from "./Allocate.tsx";
import { ToDo } from "./ToDo.tsx";
import { loadPrefs } from "./prefs.ts";
import { startAutoRefresh } from "./refresh.ts";
import { OthersInApp, setScreen, startPresence } from "./presence.tsx";
import { LeadTimes, type LeadQuery } from "./LeadTimes.tsx";
import { WorkBar } from "./WorkBar.tsx";
import { Spray } from "./Spray.tsx";
import { Reports } from "./Reports.tsx";
import { Transplanting } from "./Transplanting.tsx";
import { setWorkMode, useWork } from "./work.ts";
import { HelpButton, HelpPanel, setHelpPage } from "./help/Help.tsx";
import type { GuideId } from "./help/index.ts";

type Tab = "orders" | "grid" | "todo" | "allocate" | "lots" | "leadtimes" | "names" | "spray" | "reports" | "seasons" | "backups" | "users";

// The guide F1 / Help opens on each tab (help text is in help/en.ts). Every tab must have one.
export const TAB_GUIDES: Record<Tab, GuideId> = {
  orders: "orders", grid: "grid", todo: "todo", allocate: "allocate", lots: "lots", leadtimes: "leadtimes",
  names: "names", spray: "spray", reports: "reports", seasons: "seasons", backups: "backups", users: "users",
};

// Each tab and the permission that shows it (permissions list in server/src/permissions.ts).
const TABS: { tab: Tab; label: string; perm: () => boolean }[] = [
  { tab: "orders", label: "Orders", perm: () => can("orders_tab", "view") },
  { tab: "grid", label: "Plug Program", perm: () => can("plug_program", "view") },
  { tab: "todo", label: "To do", perm: () => can("todo", "view") },
  { tab: "allocate", label: "Allocate", perm: () => can("allocate", "view") },
  { tab: "lots", label: "Lots", perm: () => can("lots_tab", "view") },
  { tab: "leadtimes", label: "Lead times", perm: () => can("lead_times", "view") },
  { tab: "names", label: "Plant names", perm: () => can("names_tab", "view") },
  { tab: "spray", label: "Spray records", perm: () => can("spray_tab", "view") },
  { tab: "reports", label: "Reports", perm: () => can("reports_tab", "view") },
  { tab: "seasons", label: "Seasons", perm: () => can("past_seasons", "view") }, // closing needs "new_season", counting needs "tray_log"
  { tab: "backups", label: "Backups", perm: () => can("backups", "view") }, // restoring needs "backup_restore"
  { tab: "users", label: "Users", perm: () => can("users", "view") || can("permissions", "view") || can("licence") || can("sign_in_history", "view") },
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
  // A scanned tag opens /lot/L-0123: go straight to that lot.
  const scanned = location.pathname.match(/^\/lot\/(L-\d+)$/)?.[1] ?? "";
  const [tab, setTab] = useState<Tab>(scanned && can("lots_tab", "view") ? "lots" : allowed[0]?.tab ?? "orders");
  const [menu, setMenu] = useState<"" | "open" | "switch" | "password">("");
  const [openLot, setOpenLot] = useState(scanned);
  const [allocPlant, setAllocPlant] = useState(""); // "Open in Allocate" from a lot
  useEffect(() => {
    const h = (e: Event) => { setAllocPlant((e as CustomEvent<string>).detail); setTab("allocate"); };
    window.addEventListener("open-allocate", h);
    return () => window.removeEventListener("open-allocate", h);
  }, []);
  const [newLot, setNewLot] = useState(0); // "+ New lot" opens Lots with the new-lot row ready
  // The work bar's job: seeding and cuttings go to the new-lot row, transplanting has its own screen.
  const work = useWork();
  useEffect(() => {
    if ((work.mode === "seeding" || work.mode === "cuttings") && can("lot_create")) { setTab("lots"); setNewLot((n) => n + 1); }
  }, [work.mode]);
  const transplanting = work.mode === "transplanting";
  // Clicking a tab leaves any job (seeding, cuttings, transplanting) and goes back to Everything.
  const go = (t: Tab) => { if (work.mode !== "normal") setWorkMode("normal"); setTab(t); };
  // A start-by date clicked anywhere opens the Lead times screen with that plant filled in.
  const [leadQuery, setLeadQuery] = useState<LeadQuery | null>(null);
  useEffect(() => startAutoRefresh(), []);
  useEffect(() => { startPresence(); }, []);
  useEffect(() => { setScreen(tab); }, [tab, user]);
  useEffect(() => { setHelpPage(transplanting ? "transplanting" : TAB_GUIDES[tab]); }, [tab, transplanting]);
  useEffect(() => {
    const h = (e: Event) => { setLeadQuery((e as CustomEvent<LeadQuery>).detail); setTab("leadtimes"); };
    window.addEventListener("open-lead-time", h);
    return () => window.removeEventListener("open-lead-time", h);
  }, []);

  // Each person's saved filters load before the screens show, and again when someone else picks their name.
  const [prefsFor, setPrefsFor] = useState<string | null>(null);
  useEffect(() => { api.lists().then(setLists).catch((e) => setError(e.message)); }, []);
  useEffect(() => { setPrefsFor(null); loadPrefs().finally(() => setPrefsFor(user)); }, [user]);
  const ready = lists && prefsFor === user;

  return (
    <>
      <header className="top">
        <div className="brand"><span className="brand-logo"><img src={logo} alt="Millgrove Perennials" /></span>Plugs</div>
        <nav>
          {allowed.map((t) => (
            <button key={t.tab} className={`tab ${!transplanting && tab === t.tab ? "on" : ""}`}
              onClick={() => { if (t.tab === "allocate") setAllocPlant(""); go(t.tab); }}>
              {t.label}{t.tab === "names" && lists && namesToFixCount(lists) > 0 ? ` (${namesToFixCount(lists)} to fix)` : ""}
            </button>
          ))}
          {can("lot_create") && can("lots_tab", "view") && <button className="tab" onClick={() => { go("lots"); setNewLot((n) => n + 1); }}>+ New lot</button>}
        </nav>
        <BackupWarning onOpen={() => go("backups")} />
        <OthersInApp />
        <HelpButton />
        <div className="who" style={{ marginLeft: 0 }}>
          <button className="who-btn" onClick={() => setMenu(menu ? "" : "open")} aria-haspopup="menu">
            <b>{me.user.name}</b> <span className="who-role">{me.roleName}</span> ▾
          </button>
          {menu === "open" && (
            <div className="who-menu" role="menu" onMouseLeave={() => setMenu("")}>
              <button role="menuitem" onClick={() => setMenu("switch")}>Switch user{me.others.length ? ` (${me.others.map((o) => o.name).join(", ")} signed in)` : ""}</button>
              <button role="menuitem" onClick={() => setMenu("password")}>Change my password</button>
              <button role="menuitem" onClick={() => { setMenu(""); signOut(); }}>Sign out</button>
            </div>
          )}
        </div>
      </header>
      <WorkBar key={user} />
      <main>
        {error && <div className="banner err">Can't reach the app server: {error}</div>}
        {ready && !transplanting && tab === "orders" && <Orders key={user} lists={lists} reloadLists={() => api.lists().then(setLists)} />}
        {ready && !transplanting && tab === "grid" && <PlugProgram key={user} lists={lists} />}
        {ready && !transplanting && tab === "todo" && <ToDo key={user} lists={lists} reloadLists={() => api.lists().then(setLists)} />}
        {ready && !transplanting && tab === "allocate" && <Allocate key={`${user}:${allocPlant}`} lists={lists} startPlant={allocPlant} />}
        {ready && !transplanting && tab === "lots" && <Lots key={user} lists={lists} openCode={openLot} onOpened={() => setOpenLot("")} newSignal={newLot} />}
        {ready && !transplanting && tab === "names" && <PlantNames key={user} lists={lists} reloadLists={() => api.lists().then(setLists)} />}
        {ready && !transplanting && tab === "leadtimes" && <LeadTimes key={user} lists={lists} start={leadQuery} />}
        {ready && !transplanting && tab === "spray" && <Spray key={user} lists={lists} />}
        {ready && !transplanting && tab === "reports" && <Reports key={user} lists={lists} />}
        {ready && !transplanting && tab === "seasons" && <Seasons key={user} lists={lists} />}
        {ready && !transplanting && tab === "backups" && <Backups key={user} />}
        {ready && !transplanting && tab === "users" && <Users />}
        {ready && transplanting && <Transplanting key={user} lists={lists} />}
        {ready && !allowed.length && <div className="banner info">Your account doesn't have any screens switched on yet. Ask Leah.</div>}
        {menu === "switch" && <SwitchUser me={me} onClose={() => setMenu("")} />}
        {menu === "password" && <ChangePassword onClose={() => setMenu("")} />}
      </main>
      <HelpPanel />
    </>
  );
}

createRoot(document.getElementById("root")!).render(<StrictMode><Root /></StrictMode>);
