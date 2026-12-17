// Users screen: the people who sign in, what each role can do, and who signed in when.
// Kept simple on purpose: Leah runs it and isn't technical.
import { HelpTip } from "./help/Help.tsx";
import { Fragment, useEffect, useState } from "react";
import { can, getMe, loadMe, type Level } from "./auth.ts";
import { fmtDate } from "./api.ts";
import { Modal } from "./parts.tsx";

type Person = {
  id: number; name: string; username: string; role: string; pesticide_licence: boolean; active: boolean;
  must_change_password: boolean; has_password: boolean; password_set_at: string | null; last_sign_in: string | null;
};
type Item = { key: string; n: number; area: string; label: string; covers: string; options: Level[]; later?: boolean; adminKeeps?: boolean };
type Grid = {
  items: Item[]; roles: { role: string; name: string; levels: Record<string, Level> }[];
  changed: { role: string; item: string; changed_at: string; changed_by: string }[]; can_edit: boolean; can_edit_admin: boolean;
};

const ROLE_LIST = [
  { value: "administrator", label: "Administrator" }, { value: "owner", label: "Owner" },
  { value: "grower", label: "Grower" }, { value: "sales", label: "Sales" }, { value: "staff", label: "Staff" },
];
const roleName = (r: string) => ROLE_LIST.find((x) => x.value === r)?.label ?? r;
const LEVEL_NAMES: Record<Level, string> = { edit: "Edit", view: "View", none: "None", yes: "Yes", no: "No" };

async function call<T>(method: string, url: string, body?: unknown): Promise<T> {
  const res = await fetch(url, { method, headers: body === undefined ? undefined : { "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.message ?? `Something went wrong (${res.status})`);
  return data as T;
}
const when = (ts: string | null) => (ts ? `${fmtDate(ts.slice(0, 10))}, ${new Date(ts).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })}` : "");

export function Users({ startTab = "people" }: { startTab?: "people" | "permissions" | "signins" }) {
  const [tab, setTab] = useState(startTab);
  return (
    <>
      <h1>Users</h1>
      <p className="sub">Who can sign in, and what each role is allowed to do.</p>
      <div className="subtabs">
        {(can("users", "view") || can("licence")) && <button className={`btn small ${tab === "people" ? "primary" : ""}`} onClick={() => setTab("people")}>People</button>}
        {(can("permissions", "view") || can("users", "view")) && <button className={`btn small ${tab === "permissions" ? "primary" : ""}`} onClick={() => setTab("permissions")}>Permissions</button>}
        {can("sign_in_history", "view") && <button className={`btn small ${tab === "signins" ? "primary" : ""}`} onClick={() => setTab("signins")}>Sign-in history</button>}
      </div>
      {tab === "people" && <People />}
      {tab === "permissions" && <Permissions />}
      {tab === "signins" && <SignIns />}
    </>
  );
}

// ---------- people ----------

function People() {
  const [people, setPeople] = useState<Person[] | null>(null);
  const [error, setError] = useState("");
  const [flash, setFlash] = useState("");
  const [adding, setAdding] = useState(false);
  const [resetting, setResetting] = useState<Person | null>(null);
  const me = getMe()!;
  const editUsers = can("users");
  const load = () => call<Person[]>("GET", "/api/users").then(setPeople, (e) => setError(e.message));
  useEffect(() => { load(); }, []);

  async function change(p: Person, body: Partial<Person>, msg: string) {
    setError("");
    try { await call("PATCH", `/api/users/${p.id}`, body); setFlash(msg); setTimeout(() => setFlash(""), 4000); await load(); if (p.id === me.user.id) await loadMe(); }
    catch (e) { setError((e as Error).message); setPeople(null); await load(); }
  }
  // Only an Owner can give the Owner role or change an Owner's account.
  const ownerLocked = (p: Person) => p.role === "owner" && me.user.role !== "owner";

  return (
    <>
      {error && <div className="banner err">{error}</div>}
      {flash && <div className="banner ok">{flash}</div>}
      <div className="bar">
        {editUsers && <button className="btn primary" onClick={() => setAdding(true)}>+ Add a person</button>}
        {editUsers && <SessionHours />}
      </div>
      <div className="scroll">
        <table className="t users">
          <thead><tr><th>Name</th><th>Username</th><th>Role</th><th>Pesticide licence</th><th>Account</th><th>Password</th><th>Last signed in</th><th></th></tr></thead>
          <tbody>
            {people === null && <tr><td colSpan={8}>Loading…</td></tr>}
            {people?.map((p) => (
              <tr key={p.id} className={p.active ? "" : "off"}>
                <td><b>{p.name}</b>{p.id === me.user.id && <span className="muted"> (you)</span>}</td>
                <td>
                  {editUsers && !ownerLocked(p) ? (
                    <input aria-label={`${p.name}'s username`} defaultValue={p.username} style={{ width: 130, minHeight: 32, padding: "4px 8px" }} autoCapitalize="none"
                      onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); if (e.key === "Escape") { (e.target as HTMLInputElement).value = p.username; (e.target as HTMLInputElement).blur(); } }}
                      onBlur={(e) => { const v = e.target.value.trim().toLowerCase(); if (v && v !== p.username) change(p, { username: v }, `${p.name} now signs in as "${v}".`); else e.target.value = p.username; }} />
                  ) : p.username}
                </td>
                <td>
                  {editUsers && p.id !== me.user.id && !ownerLocked(p) ? (
                    <select aria-label={`${p.name}'s role`} value={p.role} onChange={(e) => change(p, { role: e.target.value }, `${p.name} is now ${roleName(e.target.value)}.`)}>
                      {ROLE_LIST.filter((r) => r.value !== "owner" || me.user.role === "owner").map((r) => <option key={r.value} value={r.value}>{r.label}</option>)}
                    </select>
                  ) : roleName(p.role)}
                </td>
                <td>
                  {can("licence") ? (
                    <label className="check"><input type="checkbox" checked={p.pesticide_licence}
                      onChange={(e) => change(p, { pesticide_licence: e.target.checked }, `${p.name} ${e.target.checked ? "is" : "is not"} marked as licensed.`)} /> Licensed</label>
                  ) : p.pesticide_licence ? "Licensed" : "No"}
                </td>
                <td>
                  {editUsers && p.id !== me.user.id && !ownerLocked(p) ? (
                    <label className="check"><input type="checkbox" checked={p.active}
                      onChange={(e) => change(p, { active: e.target.checked }, `${p.name}'s account is ${e.target.checked ? "on" : "switched off"}.`)} /> {p.active ? "On" : "Off"}</label>
                  ) : p.active ? "On" : "Off"}
                </td>
                <td>{!p.has_password ? <span className="chip warn">not set</span> : p.must_change_password ? <span className="chip none">temporary</span> : <span className="chip ok">set</span>}</td>
                <td className="muted">{when(p.last_sign_in) || "never"}</td>
                <td>{editUsers && (!ownerLocked(p) || !p.has_password || p.must_change_password) && p.id !== me.user.id && <button className="btn small" onClick={() => setResetting(p)}>{p.has_password ? "Reset password…" : "Set password…"}</button>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="muted">
        Switched-off people can't sign in, but their name stays on everything they entered. Names can't be changed, because old records (sprays, lots, orders) are signed with them.
        A temporary password works once: the person picks their own the next time they sign in.
      </p>
      {adding && <AddPerson onClose={() => setAdding(false)} onSaved={(n) => { setAdding(false); setFlash(`${n} added. Give them their username and temporary password.`); load(); }} />}
      {resetting && <ResetPassword person={resetting} onClose={() => setResetting(null)} onSaved={() => { setResetting(null); setFlash(`Temporary password set for ${resetting.name}.`); load(); }} />}
    </>
  );
}

function SessionHours() {
  const me = getMe();
  const [hours, setHours] = useState("");
  const [saved, setSaved] = useState("");
  useEffect(() => { fetch("/api/lists").then((r) => r.json()).then((l) => setHours(l.settings?.session_hours ?? "12")); }, [me]);
  return (
    <label>Stay signed in for
      <span style={{ display: "flex", gap: 6, alignItems: "center" }}>
        <input type="number" min={1} max={336} value={hours} style={{ width: 80 }} onChange={(e) => setHours(e.target.value)}
          onBlur={() => call("PUT", "/api/auth/session-hours", { hours: Number(hours) }).then(() => { setSaved("saved"); setTimeout(() => setSaved(""), 2000); }, (e) => setSaved(e.message))} />
        hours <span className="muted">{saved}</span>
      </span>
    </label>
  );
}

function AddPerson({ onClose, onSaved }: { onClose: () => void; onSaved: (name: string) => void }) {
  const me = getMe()!;
  const [name, setName] = useState("");
  const [username, setUsername] = useState("");
  const [touchedUser, setTouchedUser] = useState(false);
  const [role, setRole] = useState("staff");
  const [licence, setLicence] = useState(false);
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  async function save() {
    try { await call("POST", "/api/users", { name, username: username || name.toLowerCase(), role, pesticide_licence: licence, password }); onSaved(name); }
    catch (e) { setError((e as Error).message); }
  }
  return (
    <Modal title="Add a person" onClose={onClose} help="users">
      <div className="grid">
        <label className="field">Name <input autoFocus value={name} onChange={(e) => { setName(e.target.value); if (!touchedUser) setUsername(e.target.value.trim().toLowerCase().replace(/\s+/g, ".")); }} placeholder="Andrea" /></label>
        <label className="field">Username <input value={username} onChange={(e) => { setTouchedUser(true); setUsername(e.target.value); }} autoCapitalize="none" /></label>
        <label className="field">Role
          <select value={role} onChange={(e) => setRole(e.target.value)}>
            {ROLE_LIST.filter((r) => r.value !== "owner" || me.user.role === "owner").map((r) => <option key={r.value} value={r.value}>{r.label}</option>)}
          </select>
        </label>
        <label className="field">Temporary password <span className="muted">(at least 8 characters)</span><input value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="off" /></label>
        {can("licence") && <label className="check"><input type="checkbox" checked={licence} onChange={(e) => setLicence(e.target.checked)} /> Has a pesticide licence</label>}
      </div>
      {error && <div className="banner err" style={{ marginTop: 12 }}>{error}</div>}
      <div className="row-end"><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" onClick={save}>Add</button></div>
    </Modal>
  );
}

function ResetPassword({ person, onClose, onSaved }: { person: Person; onClose: () => void; onSaved: () => void }) {
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  return (
    <Modal title={`Temporary password for ${person.name}`} onClose={onClose} help="users">
      <p className="sub" style={{ marginTop: 0 }}>{person.name} signs in with this once, then picks their own. Anywhere they're signed in now is signed out.</p>
      <label className="field">Temporary password <span className="muted">(at least 8 characters)</span><input autoFocus value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="off" /></label>
      {error && <div className="banner err" style={{ marginTop: 12 }}>{error}</div>}
      <div className="row-end">
        <button className="btn" onClick={onClose}>Cancel</button>
        <button className="btn primary" onClick={() => call("POST", `/api/users/${person.id}/password`, { password }).then(onSaved, (e) => setError(e.message))}>Set password</button>
      </div>
    </Modal>
  );
}

// ---------- permissions grid ----------

function Permissions() {
  const [grid, setGrid] = useState<Grid | null>(null);
  const [error, setError] = useState("");
  const [showLater, setShowLater] = useState(true);
  const load = () => call<Grid>("GET", "/api/permissions").then(setGrid, (e) => setError(e.message));
  useEffect(() => { load(); }, []);
  if (!grid) return error ? <div className="banner err">{error}</div> : <p>Loading…</p>;

  async function set(role: string, item: string, level: string) {
    setError("");
    try { await call("PUT", "/api/permissions", { role, item, level }); await load(); await loadMe(); }
    catch (e) { setError((e as Error).message); }
  }
  const areas = [...new Set(grid.items.map((i) => i.area))];
  return (
    <>
      <p className="sub">
        <HelpTip id="permissionsLevels" /><b>Edit</b> can see and change it. <b>View</b> can see it only. <b>None</b> hides it. Single buttons are <b>Yes</b> or <b>No</b>.
        The Owner always has everything. {grid.can_edit_admin ? "As Owner you can also change the Administrator column." : "Only the Owner can change the Administrator column."}
      </p>
      {error && <div className="banner err">{error}</div>}
      <label className="check" style={{ marginBottom: 10 }}><input type="checkbox" checked={showLater} onChange={(e) => setShowLater(e.target.checked)} /> Show items that aren't built yet</label>
      <div className="scroll">
        <table className="t perms">
          <thead><tr><th>#</th><th>Item</th>{grid.roles.map((r) => <th key={r.role} className="lvl">{r.name}</th>)}</tr></thead>
          <tbody>
            {areas.map((area) => (
              <Fragment key={area}>
                <tr className="group"><td colSpan={2 + grid.roles.length}>{area}</td></tr>
                {grid.items.filter((i) => i.area === area && (showLater || !i.later)).map((i) => (
                  <tr key={i.key}>
                    <td className="muted">{i.n}</td>
                    <td><b>{i.label}</b>{i.later && <span className="chip none" style={{ marginLeft: 6 }}>not built yet</span>}<div className="muted">{i.covers}</div></td>
                    {grid.roles.map((r) => {
                      const lvl = r.levels[i.key];
                      const fixed = r.role === "owner" || (r.role === "administrator" && (!grid.can_edit_admin || i.adminKeeps)) || !grid.can_edit;
                      const ch = grid.changed.find((c) => c.role === r.role && c.item === i.key);
                      return (
                        <td key={r.role} className={`lvl lvl-${lvl}`} title={ch ? `Changed by ${ch.changed_by}, ${when(ch.changed_at)}` : undefined}>
                          {fixed ? <span className="lvl-fixed">{LEVEL_NAMES[lvl]}</span> : (
                            <select aria-label={`${r.name}: ${i.label}`} value={lvl} onChange={(e) => set(r.role, i.key, e.target.value)}>
                              {i.options.map((o) => <option key={o} value={o}>{LEVEL_NAMES[o]}</option>)}
                            </select>
                          )}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </Fragment>
            ))}
          </tbody>
        </table>
      </div>
      <p className="muted">Changes take effect straight away. Each change is kept in the history with who made it.</p>
    </>
  );
}

// ---------- sign-in history ----------

function SignIns() {
  const [rows, setRows] = useState<{ at: string; who: string; outcome: string; ip: string | null }[] | null>(null);
  const [error, setError] = useState("");
  useEffect(() => { call<typeof rows>("GET", "/api/sign-ins").then(setRows, (e) => setError(e.message)); }, []);
  return (
    <>
      {error && <div className="banner err">{error}</div>}
      <div className="scroll">
        <table className="t">
          <thead><tr><th>When</th><th>Who</th><th>What happened</th><th>Computer</th></tr></thead>
          <tbody>
            {rows === null && !error && <tr><td colSpan={4}>Loading…</td></tr>}
            {rows?.map((r, i) => (
              <tr key={i}><td>{when(r.at)}</td><td>{r.who}</td>
                <td>{["wrong password", "unknown user", "switched off"].includes(r.outcome) ? <span className="chip bad">{r.outcome}</span> : r.outcome}</td>
                <td className="muted">{r.ip}</td></tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
