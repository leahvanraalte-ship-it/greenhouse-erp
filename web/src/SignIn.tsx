// Sign-in screen, first-run setup, and "set your own password".
import { useEffect, useState } from "react";
import { changePassword, getMe, setup, setupNeeded, signIn, switchTo, type Me } from "./auth.ts";
import { Modal } from "./parts.tsx";
import logo from "./millgrove-logo.png";

/** Shown when nobody is signed in on this browser (or to add another person on it). */
export function SignIn({ startName = "", onCancel }: { startName?: string; onCancel?: () => void }) {
  const [first, setFirst] = useState<boolean | null>(onCancel ? false : null);
  const [username, setUsername] = useState(startName);
  const [password, setPassword] = useState("");
  const [again, setAgain] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [down, setDown] = useState("");
  // If the server can't answer (database not running or not set up), say so instead of showing a sign-in that can't work.
  useEffect(() => { if (first === null) setupNeeded().then(setFirst, () => setDown("The app can't reach its database, so nobody can sign in yet. Make sure the database is running (docker compose up -d), then reload this page.")); }, [first]);
  if (down) return <div className="signin-page"><div className="signin"><div className="signin-brand"><img src={logo} alt="Millgrove Perennials" /><span>Plugs</span></div><div className="banner err">{down}</div></div></div>;

  async function go(e: React.FormEvent) {
    e.preventDefault();
    setError(""); setBusy(true);
    try {
      if (first) {
        if (password !== again) throw new Error("The two passwords don't match.");
        await setup(password);
      } else {
        await signIn(username, password);
      }
    } catch (err) { setError((err as Error).message); setPassword(""); }
    setBusy(false);
  }

  if (first === null) return null;
  return (
    <div className="signin-page">
      <form className="signin" onSubmit={go}>
        <div className="signin-brand"><img src={logo} alt="Millgrove Perennials" /><span>Plugs</span></div>
        {first ? (
          <>
            <h1>Welcome</h1>
            <p className="sub">First time here. Set the Administrator's password (Leah). Then you can add everyone else on the Users screen.</p>
            <label className="field">New password <input type="password" autoFocus value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" /></label>
            <label className="field">Type it again <input type="password" value={again} onChange={(e) => setAgain(e.target.value)} autoComplete="new-password" /></label>
          </>
        ) : (
          <>
            <h1>{onCancel ? "Sign in another person" : "Sign in"}</h1>
            <label className="field">Username <input autoFocus={!startName} value={username} onChange={(e) => setUsername(e.target.value)} autoComplete="username" autoCapitalize="none" /></label>
            <label className="field">Password <input type="password" autoFocus={!!startName} value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" /></label>
          </>
        )}
        {error && <div className="banner err">{error}</div>}
        <div className="row-end">
          {onCancel && <button type="button" className="btn" onClick={onCancel}>Cancel</button>}
          <button className="btn primary" disabled={busy}>{busy ? "Signing in…" : first ? "Set password and sign in" : "Sign in"}</button>
        </div>
        {!first && <p className="muted">Forgot your password? Ask Leah to set a temporary one.</p>}
      </form>
    </div>
  );
}

/** Right after a temporary password, or from the menu: pick your own password. */
export function ChangePassword({ forced, onClose }: { forced?: boolean; onClose?: () => void }) {
  const [current, setCurrent] = useState("");
  const [password, setPassword] = useState("");
  const [again, setAgain] = useState("");
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);
  async function go(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    if (password !== again) { setError("The two passwords don't match."); return; }
    try { await changePassword(current, password); setDone(true); if (!forced) setTimeout(() => onClose?.(), 1200); }
    catch (err) { setError((err as Error).message); }
  }
  const body = (
    <form onSubmit={go} className="grid" style={{ gridTemplateColumns: "1fr" }}>
      {forced && <p className="sub" style={{ margin: 0 }}>Hi {getMe()?.user.name}. You signed in with a temporary password. Pick your own to carry on.</p>}
      {!forced && <label className="field">Current password <input type="password" autoFocus value={current} onChange={(e) => setCurrent(e.target.value)} autoComplete="current-password" /></label>}
      <label className="field">New password <span className="muted">(at least 8 characters)</span><input type="password" autoFocus={forced} value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" /></label>
      <label className="field">Type it again <input type="password" value={again} onChange={(e) => setAgain(e.target.value)} autoComplete="new-password" /></label>
      {error && <div className="banner err">{error}</div>}
      {done && <div className="banner ok">Password changed.</div>}
      <div className="row-end">
        {!forced && <button type="button" className="btn" onClick={onClose}>Cancel</button>}
        <button className="btn primary">Save password</button>
      </div>
    </form>
  );
  if (forced) return <div className="signin-page"><div className="signin"><div className="signin-brand"><img src={logo} alt="Millgrove Perennials" /><span>Plugs</span></div><h1>Set your password</h1>{body}</div></div>;
  return <Modal title="Change your password" onClose={onClose!} help="start">{body}</Modal>;
}

/** Switch user: pick someone still signed in here (no password), or sign in someone else. */
export function SwitchUser({ me, onClose }: { me: Me; onClose: () => void }) {
  const [signOutMe, setSignOutMe] = useState(false);
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState("");
  async function to(id: number | null) {
    try { await switchTo(id, signOutMe); onClose(); } catch (e) { setError((e as Error).message); }
  }
  if (adding) {
    return (
      <div className="modal-back">
        <SignIn onCancel={() => setAdding(false)} />
      </div>
    );
  }
  return (
    <Modal title="Switch user" onClose={onClose} help="start">
      <p className="sub" style={{ marginTop: 0 }}>{me.user.name} is working now.</p>
      <label className="check" style={{ marginBottom: 12 }}>
        <input type="checkbox" checked={signOutMe} onChange={(e) => setSignOutMe(e.target.checked)} />
        Sign {me.user.name} out on this computer (leave it unticked to switch back later without the password)
      </label>
      <div className="switch-list">
        {me.others.map((o) => (
          <button key={o.id} className="btn" onClick={() => to(o.id)}>{o.name} <span className="muted">signed in here, no password needed</span></button>
        ))}
        <button className="btn primary" onClick={async () => {
          if (signOutMe) {
            try { const left = await switchTo(null, true); if (!left) { onClose(); return; } } catch (e) { setError((e as Error).message); return; }
          }
          setAdding(true);
        }}>Someone else: sign in…</button>
      </div>
      {error && <div className="banner err" style={{ marginTop: 12 }}>{error}</div>}
    </Modal>
  );
}
