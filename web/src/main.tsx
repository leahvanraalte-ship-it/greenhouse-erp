import { StrictMode, useEffect, useState } from "react";
import { namesToFixCount } from "./FixNames.tsx";
import { PlantNames } from "./PlantNames.tsx";
import { createRoot } from "react-dom/client";
import "./style.css";
import { api, currentUser, type Lists } from "./api.ts";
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

type Tab = "orders" | "grid" | "todo" | "allocate" | "lots" | "leadtimes" | "names" | "spray" | "reports";

function App() {
  const [lists, setLists] = useState<Lists | null>(null);
  const [error, setError] = useState("");
  const [user, setUser] = useState(currentUser());
  // A scanned tag opens /lot/L-0123: go straight to that lot.
  const scanned = location.pathname.match(/^\/lot\/(L-\d+)$/)?.[1] ?? "";
  const [tab, setTab] = useState<Tab>(scanned ? "lots" : "orders");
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
    if (work.mode === "seeding" || work.mode === "cuttings") { setTab("lots"); setNewLot((n) => n + 1); }
  }, [work.mode]);
  const transplanting = work.mode === "transplanting";
  // Clicking a tab leaves any job (seeding, cuttings, transplanting) and goes back to Everything.
  const go = (t: Tab) => { if (work.mode !== "normal") setWorkMode("normal"); setTab(t); };
  // A start-by date clicked anywhere opens the Lead times screen with that plant filled in.
  const [leadQuery, setLeadQuery] = useState<LeadQuery | null>(null);
  useEffect(() => startAutoRefresh(), []);
  useEffect(() => { startPresence(); }, []);
  useEffect(() => { setScreen(tab); }, [tab, user]);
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

  function pickUser(name: string) {
    localStorage.setItem("user", name);
    setUser(name);
  }

  return (
    <>
      <header className="top">
        <div className="brand">Plugs</div>
        <nav>
          <button className={`tab ${!transplanting && tab === "orders" ? "on" : ""}`} onClick={() => go("orders")}>Orders</button>
          <button className={`tab ${!transplanting && tab === "grid" ? "on" : ""}`} onClick={() => go("grid")}>Plug Program</button>
          <button className={`tab ${!transplanting && tab === "todo" ? "on" : ""}`} onClick={() => go("todo")}>To do</button>
          <button className={`tab ${!transplanting && tab === "allocate" ? "on" : ""}`} onClick={() => { setAllocPlant(""); go("allocate"); }}>Allocate</button>
          <button className={`tab ${!transplanting && tab === "lots" ? "on" : ""}`} onClick={() => go("lots")}>Lots</button>
          <button className={`tab ${!transplanting && tab === "leadtimes" ? "on" : ""}`} onClick={() => go("leadtimes")}>Lead times</button>
          <button className={`tab ${!transplanting && tab === "names" ? "on" : ""}`} onClick={() => go("names")}>Plant names{lists && namesToFixCount(lists) > 0 ? ` (${namesToFixCount(lists)} to fix)` : ""}</button>
          <button className={`tab ${!transplanting && tab === "spray" ? "on" : ""}`} onClick={() => go("spray")}>Spray records</button>
          <button className={`tab ${!transplanting && tab === "reports" ? "on" : ""}`} onClick={() => go("reports")}>Reports</button>
          <button className="tab" onClick={() => { go("lots"); setNewLot((n) => n + 1); }}>+ New lot</button>
        </nav>
        <OthersInApp />
        <label className="who">
          Who's working?
          <select value={user} onChange={(e) => pickUser(e.target.value)}>
            <option value="">Pick your name</option>
            {lists?.users.map((u) => <option key={u.name}>{u.name}</option>)}
          </select>
        </label>
      </header>
      <WorkBar key={user} />
      <main>
        {error && <div className="banner err">Can't reach the app server: {error}</div>}
        {!user && <div className="banner info">Pick your name at the top right before making changes, so the history shows who did what.</div>}
        {ready && !transplanting && tab === "orders" && <Orders key={user} lists={lists} reloadLists={() => api.lists().then(setLists)} />}
        {ready && !transplanting && tab === "grid" && <PlugProgram key={user} lists={lists} />}
        {ready && !transplanting && tab === "todo" && <ToDo key={user} lists={lists} reloadLists={() => api.lists().then(setLists)} />}
        {ready && !transplanting && tab === "allocate" && <Allocate key={`${user}:${allocPlant}`} lists={lists} startPlant={allocPlant} />}
        {ready && !transplanting && tab === "lots" && <Lots key={user} lists={lists} openCode={openLot} onOpened={() => setOpenLot("")} newSignal={newLot} />}
        {ready && !transplanting && tab === "names" && <PlantNames key={user} lists={lists} reloadLists={() => api.lists().then(setLists)} />}
        {ready && !transplanting && tab === "leadtimes" && <LeadTimes key={user} lists={lists} start={leadQuery} />}
        {ready && !transplanting && tab === "spray" && <Spray key={user} lists={lists} />}
        {ready && !transplanting && tab === "reports" && <Reports key={user} lists={lists} />}
        {ready && transplanting && <Transplanting key={user} lists={lists} />}
      </main>
    </>
  );
}

createRoot(document.getElementById("root")!).render(<StrictMode><App /></StrictMode>);
