// Who is signed in on this browser, and what their role lets them do.
// The server checks every change too; this only hides what someone can't use.
import { useEffect, useState } from "react";

export type Level = "edit" | "view" | "none" | "yes" | "no";
export type Me = {
  user: { id: number; name: string; username: string; role: string; pesticide_licence: boolean; must_change_password: boolean };
  roleName: string;
  perms: Record<string, Level>;
  others: { id: number; name: string; role: string }[]; // also signed in on this browser
};

let me: Me | null = null;
const listeners = new Set<() => void>();
const tell = () => listeners.forEach((f) => f());

export const getMe = () => me;
export const currentUser = () => me?.user.name ?? "";

/** Can the signed-in person see ("view") or change ("edit") this item? Yes counts as both. */
export function can(key: string, need: "view" | "edit" = "edit"): boolean {
  const l = me?.perms[key];
  if (l === "edit" || l === "yes") return true;
  return need === "view" && l === "view";
}

async function post<T>(url: string, body?: unknown): Promise<T> {
  const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body ?? {}) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.message ?? `Something went wrong (${res.status})`);
  return data as T;
}

/** Reloads who is signed in. Null = nobody (show the sign-in screen). */
export async function loadMe(): Promise<Me | null> {
  const res = await fetch("/api/auth/me");
  me = res.ok ? await res.json() : null;
  if (!res.ok && res.status !== 401) throw new Error(`Can't reach the app server (${res.status})`);
  tell();
  return me;
}

export const setupNeeded = async () => {
  const res = await fetch("/api/auth/state");
  if (!res.ok) throw new Error(`Server problem (${res.status})`);
  return ((await res.json()) as { setup_needed: boolean }).setup_needed;
};
export const setup = async (password: string) => { await post("/api/auth/setup", { password }); return loadMe(); };
export const signIn = async (username: string, password: string) => { await post("/api/auth/sign-in", { username, password }); return loadMe(); };
export const signOut = async () => { await post("/api/auth/sign-out"); return loadMe(); };
export const switchTo = async (userId: number | null, signOutCurrent: boolean) => {
  await post("/api/auth/switch", { user_id: userId ?? undefined, sign_out_current: signOutCurrent });
  return loadMe();
};
export const changePassword = async (current: string, password: string) => { await post("/api/auth/password", { current, password }); return loadMe(); };

/** Any call that comes back "Please sign in" (signed out elsewhere, or timed out). */
export function signedOut() { me = null; tell(); }

export function useMe(): Me | null {
  const [, set] = useState(0);
  useEffect(() => { const f = () => set((n) => n + 1); listeners.add(f); return () => { listeners.delete(f); }; }, []);
  return me;
}
