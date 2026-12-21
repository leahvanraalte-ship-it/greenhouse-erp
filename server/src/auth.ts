// Sign-in, switch user, accounts and the permissions grid.
//
// Each browser keeps a list of signed-in people in one cookie (newest-used first). The
// first one is "who is working". Switch user moves someone else to the front; if they
// are still signed in on this browser no password is needed. Sign out ends that sign-in.
import { createHash, randomBytes, scrypt as scryptCb, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { pool, query } from "./db.ts";
import { ITEM, ITEMS, ROLES, ROLE_NAMES, ROUTE_RULES, allows, levelsFor, type Level, type Role } from "./permissions.ts";

const scrypt = promisify(scryptCb) as (pw: string, salt: Buffer, len: number) => Promise<Buffer>;
const COOKIE = "gh_signins";
const MIN_PASSWORD = 8;

export type SessionUser = { id: number; name: string; username: string; role: Role; pesticide_licence: boolean; must_change_password: boolean };

declare module "fastify" {
  interface FastifyRequest { user: SessionUser | null; perms: Record<string, Level> }
}

const bad = (message: string, statusCode = 400) => Object.assign(new Error(message), { statusCode });
const hashToken = (t: string) => createHash("sha256").update(t).digest("hex");

export async function hashPassword(pw: string): Promise<string> {
  const salt = randomBytes(16);
  const key = await scrypt(pw, salt, 64);
  return `scrypt$${salt.toString("hex")}$${key.toString("hex")}`;
}
async function checkPassword(pw: string, stored: string | null): Promise<boolean> {
  if (!stored) return false;
  const [kind, saltHex, keyHex] = stored.split("$");
  if (kind !== "scrypt" || !saltHex || !keyHex) return false;
  const key = await scrypt(pw, Buffer.from(saltHex, "hex"), 64);
  const want = Buffer.from(keyHex, "hex");
  return key.length === want.length && timingSafeEqual(key, want);
}
function passwordProblem(pw: unknown): string | null {
  if (typeof pw !== "string" || pw.length < MIN_PASSWORD) return `Passwords need at least ${MIN_PASSWORD} characters.`;
  return null;
}

// ---------- the cookie ----------
function tokensOf(req: FastifyRequest): string[] {
  const raw = String(req.headers.cookie ?? "");
  const m = raw.split(/;\s*/).find((c) => c.startsWith(`${COOKIE}=`));
  if (!m) return [];
  return decodeURIComponent(m.slice(COOKIE.length + 1)).split(".").filter((t) => /^[a-f0-9]{64}$/.test(t)).slice(0, 10);
}
/** Opened over https (directly, or through the Synology's reverse proxy)? Then the cookie is only ever sent over https. */
function overHttps(req: FastifyRequest): boolean {
  return req.protocol === "https" || String(req.headers["x-forwarded-proto"] ?? "").split(",")[0].trim() === "https";
}
function setTokens(req: FastifyRequest, reply: FastifyReply, tokens: string[]) {
  const v = tokens.join(".");
  reply.header("Set-Cookie", `${COOKIE}=${v}; Path=/; HttpOnly; SameSite=Lax${overHttps(req) ? "; Secure" : ""}; Max-Age=${v ? 60 * 60 * 24 * 30 : 0}`);
}

const USER_COLS = "u.id, u.name, u.username, u.role, u.pesticide_licence, u.must_change_password";

/** Live sign-ins on this browser, in cookie order. Ended or expired ones are dropped. */
async function liveSessions(tokens: string[]) {
  if (!tokens.length) return [];
  const rows = await query(
    `SELECT s.token_hash, ${USER_COLS} FROM sessions s JOIN app_users u ON u.id = s.user_id
     WHERE s.token_hash = ANY($1) AND s.ended_at IS NULL AND s.expires_at > now() AND u.active`,
    [tokens.map(hashToken)],
  );
  return tokens.map((t) => ({ token: t, row: rows.find((r) => r.token_hash === hashToken(t)) })).filter((x) => x.row) as { token: string; row: any }[];
}

async function savedLevels() {
  return query<{ role: string; item: string; level: string }>("SELECT role, item, level FROM role_permissions");
}

async function log(req: FastifyRequest, outcome: string, username: string | null, userId: number | null) {
  await query("INSERT INTO sign_in_log (username, user_id, outcome, ip, user_agent) VALUES ($1,$2,$3,$4,$5)",
    [username, userId, outcome, req.ip, String(req.headers["user-agent"] ?? "").slice(0, 300)]);
}
async function logChange(by: string, id: number, field: string | null, oldV: unknown, newV: unknown, reason?: string | null) {
  if (field && String(oldV ?? "") === String(newV ?? "")) return;
  await query(
    "INSERT INTO change_log (changed_by, entity, entity_id, field, old_value, new_value, reason) VALUES ($1,'user',$2,$3,$4,$5,$6)",
    [by, id, field, oldV === null || oldV === undefined ? null : String(oldV), newV === null || newV === undefined ? null : String(newV), reason || null],
  );
}

async function startSession(req: FastifyRequest, userId: number): Promise<string> {
  const token = randomBytes(32).toString("hex");
  const [h] = await query("SELECT value FROM app_settings WHERE key = 'session_hours'");
  const hours = Math.min(Math.max(Number(h?.value ?? 12) || 12, 1), 24 * 14);
  await query(
    "INSERT INTO sessions (token_hash, user_id, expires_at, ip, user_agent) VALUES ($1,$2, now() + make_interval(hours => $3), $4, $5)",
    [hashToken(token), userId, hours, req.ip, String(req.headers["user-agent"] ?? "").slice(0, 300)],
  );
  return token;
}

const OPEN = new Set(["/api/health", "/api/auth/state", "/api/auth/sign-in", "/api/auth/setup"]);

export function registerAuth(app: FastifyInstance) {
  app.decorateRequest("user", null);
  app.decorateRequest("perms", null as never);

  // Every /api call: who is signed in, and are they allowed to do this?
  app.addHook("preHandler", async (req) => {
    if (!req.url.startsWith("/api/")) return;
    const path = req.routeOptions.url ?? req.url.split("?")[0];
    if (OPEN.has(path)) return;
    const live = await liveSessions(tokensOf(req));
    const first = live[0]?.row;
    if (!first) throw bad("Please sign in.", 401);
    req.user = { id: first.id, name: first.name, username: first.username, role: first.role, pesticide_licence: first.pesticide_licence, must_change_password: first.must_change_password };
    req.perms = levelsFor(req.user.role, await savedLevels());
    query("UPDATE sessions SET last_seen_at = now() WHERE token_hash = $1", [hashToken(live[0].token)]).catch(() => {});
    if (path.startsWith("/api/auth/")) return;
    if (req.user.must_change_password) throw bad("Please set your own password first.", 403);
    const ruleKey = `${req.method} ${path}`;
    const rule = ROUTE_RULES[ruleKey];
    if (rule === undefined) {
      if (req.method === "GET" || req.method === "HEAD") return; // reading lists and records
      if (path.startsWith("/api/users") || path.startsWith("/api/permissions")) return; // checked in the routes below
      throw bad("This change isn't on the permissions list yet, so it's blocked. Ask Leah to decide who can do it.", 403);
    }
    if (rule === null) return;
    const key = typeof rule.key === "function" ? rule.key(req.body) : rule.key;
    if (!allows(req.perms[key], rule.need)) throw noPermission(key);
  });

  // ---------- signing in ----------

  app.get("/api/auth/state", async () => {
    const [r] = await query("SELECT COUNT(*)::int AS n FROM app_users WHERE password_hash IS NOT NULL");
    return { setup_needed: r.n === 0 };
  });

  // First run only: no one has a password yet, so the Administrator sets theirs.
  app.post<{ Body: { password: string } }>("/api/auth/setup", async (req, reply) => {
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      await client.query("LOCK TABLE app_users IN EXCLUSIVE MODE");
      const { rows: [r] } = await client.query("SELECT COUNT(*)::int AS n FROM app_users WHERE password_hash IS NOT NULL");
      if (r.n > 0) throw bad("The app is already set up. Sign in instead.");
      const { rows: [admin] } = await client.query("SELECT id, name, username FROM app_users WHERE role = 'administrator' AND active ORDER BY id LIMIT 1");
      if (!admin) throw bad("There is no Administrator account.");
      const problem = passwordProblem(req.body?.password);
      if (problem) throw bad(problem);
      await client.query("UPDATE app_users SET password_hash = $1, password_set_at = now() WHERE id = $2", [await hashPassword(req.body.password), admin.id]);
      await client.query("COMMIT");
      await logChange(admin.name, admin.id, null, null, null, "Set the first Administrator password");
      const token = await startSession(req, admin.id);
      await log(req, "signed in", admin.username, admin.id);
      setTokens(req, reply, [token, ...tokensOf(req)]);
      return { ok: true };
    } catch (e) {
      await client.query("ROLLBACK");
      throw e;
    } finally {
      client.release();
    }
  });

  app.post<{ Body: { username: string; password: string } }>("/api/auth/sign-in", async (req, reply) => {
    const username = String(req.body?.username ?? "").trim();
    const password = String(req.body?.password ?? "");
    if (!username || !password) throw bad("Enter your username and password.");
    // Slow down guessing: 5 wrong tries in 10 minutes = wait a few minutes.
    const [tries] = await query(
      "SELECT COUNT(*)::int AS n FROM sign_in_log WHERE lower(username) = lower($1) AND outcome = 'wrong password' AND at > now() - interval '10 minutes'",
      [username],
    );
    if (tries.n >= 5) throw bad("Too many wrong passwords. Wait 10 minutes and try again, or ask Leah to reset it.", 429);
    // And from one computer: someone trying many usernames (each under 5 tries) is stopped too.
    const [fromHere] = await query(
      "SELECT COUNT(*)::int AS n FROM sign_in_log WHERE ip = $1 AND outcome IN ('wrong password', 'unknown user') AND at > now() - interval '10 minutes'",
      [req.ip],
    );
    if (fromHere.n >= 20) throw bad("Too many wrong sign-ins from this computer. Wait 10 minutes and try again.", 429);
    const [u] = await query("SELECT id, name, username, active, password_hash FROM app_users WHERE lower(username) = lower($1)", [username]);
    if (!u) { await log(req, "unknown user", username, null); throw bad("That username or password isn't right.", 401); }
    if (!(await checkPassword(password, u.password_hash))) {
      await log(req, "wrong password", u.username, u.id);
      throw bad(u.password_hash ? "That username or password isn't right." : "This account has no password yet. Ask Leah to set one.", 401);
    }
    if (!u.active) { await log(req, "switched off", u.username, u.id); throw bad("This account is switched off. Ask Leah.", 403); }
    const token = await startSession(req, u.id);
    await log(req, "signed in", u.username, u.id);
    // Already signed in on this browser as someone else? Keep them, behind the new person.
    const others = (await liveSessions(tokensOf(req))).filter((x) => x.row.id !== u.id).map((x) => x.token);
    setTokens(req, reply, [token, ...others]);
    return { ok: true };
  });

  app.get("/api/auth/me", async (req) => {
    const live = await liveSessions(tokensOf(req));
    return {
      user: req.user,
      perms: req.perms,
      roleName: ROLE_NAMES[req.user!.role],
      others: live.slice(1).map((x) => ({ id: x.row.id, name: x.row.name, role: x.row.role })),
    };
  });

  // Switch to someone still signed in on this browser (no password), optionally signing the current person out.
  app.post<{ Body: { user_id?: number; sign_out_current?: boolean } }>("/api/auth/switch", async (req, reply) => {
    const live = await liveSessions(tokensOf(req));
    let keep = live;
    if (req.body?.sign_out_current && live[0]) {
      await query("UPDATE sessions SET ended_at = now(), ended_how = 'signed out' WHERE token_hash = $1", [hashToken(live[0].token)]);
      await log(req, "signed out", live[0].row.username, live[0].row.id);
      keep = live.slice(1);
    }
    if (req.body?.user_id) {
      const hit = keep.find((x) => x.row.id === Number(req.body.user_id));
      if (!hit) throw bad("That person isn't signed in on this computer. Sign in with their password.", 400);
      keep = [hit, ...keep.filter((x) => x !== hit)];
      await log(req, "switched to", hit.row.username, hit.row.id);
    }
    setTokens(req, reply, keep.map((x) => x.token));
    return { ok: true, signed_in: keep.length };
  });

  app.post("/api/auth/sign-out", async (req, reply) => {
    const live = await liveSessions(tokensOf(req));
    if (live[0]) {
      await query("UPDATE sessions SET ended_at = now(), ended_how = 'signed out' WHERE token_hash = $1", [hashToken(live[0].token)]);
      await log(req, "signed out", live[0].row.username, live[0].row.id);
    }
    setTokens(req, reply, live.slice(1).map((x) => x.token));
    return { ok: true };
  });

  app.post<{ Body: { current?: string; password: string } }>("/api/auth/password", async (req) => {
    const me = req.user!;
    const [u] = await query("SELECT password_hash FROM app_users WHERE id = $1", [me.id]);
    // Right after a reset (must_change_password) the temporary password was just typed to sign in.
    if (!me.must_change_password && !(await checkPassword(String(req.body?.current ?? ""), u.password_hash))) throw bad("Your current password isn't right.");
    const problem = passwordProblem(req.body?.password);
    if (problem) throw bad(problem);
    await query("UPDATE app_users SET password_hash = $1, must_change_password = FALSE, password_set_at = now() WHERE id = $2", [await hashPassword(req.body.password), me.id]);
    await logChange(me.name, me.id, null, null, null, "Changed own password");
    return { ok: true };
  });

  // ---------- accounts (Users screen) ----------

  const need = (req: FastifyRequest, key: string, lvl: "view" | "edit" = "edit") => {
    if (!allows(req.perms[key], lvl)) throw noPermission(key);
  };

  app.get("/api/users", async (req) => {
    if (!["users", "licence", "permissions"].some((k) => allows(req.perms[k], "view"))) throw noPermission("users");
    return query(
      `SELECT u.id, u.name, u.username, u.role, u.pesticide_licence, u.active, u.must_change_password,
              u.password_hash IS NOT NULL AS has_password, u.password_set_at,
              (SELECT MAX(at) FROM sign_in_log l WHERE l.user_id = u.id AND l.outcome = 'signed in') AS last_sign_in
       FROM app_users u ORDER BY u.active DESC, array_position(ARRAY['administrator','owner','grower','sales','staff'], u.role), u.name`,
    );
  });

  type UserIn = { name?: string; username?: string; role?: Role; pesticide_licence?: boolean; active?: boolean; password?: string };

  // Only an Owner can make someone an Owner or change an Owner's account. Nobody can lock themselves out.
  function checkRoleChange(req: FastifyRequest, target: { id: number; role: Role } | null, b: UserIn) {
    const me = req.user!;
    if (b.role !== undefined && !ROLES.includes(b.role)) throw bad("Pick a role.");
    const touchesOwner = b.role === "owner" || target?.role === "owner";
    if (touchesOwner && me.role !== "owner" && (b.role !== undefined || b.active !== undefined || b.password !== undefined)) {
      throw bad("Only an Owner can give the Owner role or change an Owner's account.", 403);
    }
    if (target && target.id === me.id && ((b.role !== undefined && b.role !== target.role) || b.active === false)) {
      throw bad("You can't change your own role or switch yourself off. Ask the Owner.", 403);
    }
  }

  app.post<{ Body: UserIn }>("/api/users", async (req) => {
    need(req, "users");
    const b = req.body ?? {};
    const name = String(b.name ?? "").trim().replace(/\s+/g, " ");
    const username = String(b.username ?? name).trim().toLowerCase();
    if (!name) throw bad("Enter the person's name.");
    if (!/^[a-z0-9._-]{2,30}$/.test(username)) throw bad("Usernames are 2 to 30 letters or numbers (no spaces).");
    checkRoleChange(req, null, b);
    const problem = passwordProblem(b.password);
    if (problem) throw bad(`Temporary password: ${problem}`);
    if (b.pesticide_licence) need(req, "licence");
    const clash = await query("SELECT name FROM app_users WHERE lower(name) = lower($1) OR lower(username) = $2", [name, username]);
    if (clash.length) throw bad(`There's already someone called ${clash[0].name}. Use a different name or username.`);
    const [u] = await query(
      `INSERT INTO app_users (name, username, role, pesticide_licence, password_hash, must_change_password, password_set_at, created_by)
       VALUES ($1,$2,$3,$4,$5,TRUE,now(),$6) RETURNING id`,
      [name, username, b.role ?? "staff", !!b.pesticide_licence, await hashPassword(b.password!), req.user!.name],
    );
    await logChange(req.user!.name, u.id, null, null, null, `Added ${name} as ${ROLE_NAMES[b.role ?? "staff"]}`);
    return { id: u.id };
  });

  app.patch<{ Params: { id: string }; Body: UserIn }>("/api/users/:id", async (req) => {
    const b = req.body ?? {};
    const id = Number(req.params.id);
    const [t] = await query("SELECT id, name, username, role, pesticide_licence, active FROM app_users WHERE id = $1", [id]);
    if (!t) throw bad("That person isn't in the app.", 404);
    if (b.pesticide_licence !== undefined) need(req, "licence");
    if (b.username !== undefined || b.role !== undefined || b.active !== undefined) need(req, "users");
    if (b.name !== undefined && b.name !== t.name) throw bad("Names can't be changed, because old records (sprays, lots, orders) are signed with them.");
    checkRoleChange(req, t, b);
    const by = req.user!.name;
    if (b.username !== undefined) {
      const username = String(b.username).trim().toLowerCase();
      if (!/^[a-z0-9._-]{2,30}$/.test(username)) throw bad("Usernames are 2 to 30 letters or numbers (no spaces).");
      const clash = await query("SELECT name FROM app_users WHERE lower(username) = $1 AND id <> $2", [username, id]);
      if (clash.length) throw bad(`${clash[0].name} already has that username.`);
      await query("UPDATE app_users SET username = $1 WHERE id = $2", [username, id]);
      await logChange(by, id, "username", t.username, username);
    }
    if (b.role !== undefined) {
      await query("UPDATE app_users SET role = $1 WHERE id = $2", [b.role, id]);
      await logChange(by, id, "role", ROLE_NAMES[t.role as Role], ROLE_NAMES[b.role]);
    }
    if (b.pesticide_licence !== undefined) {
      await query("UPDATE app_users SET pesticide_licence = $1 WHERE id = $2", [!!b.pesticide_licence, id]);
      await logChange(by, id, "pesticide licence", t.pesticide_licence ? "yes" : "no", b.pesticide_licence ? "yes" : "no");
    }
    if (b.active !== undefined) {
      await query("UPDATE app_users SET active = $1 WHERE id = $2", [!!b.active, id]);
      if (!b.active) await query("UPDATE sessions SET ended_at = now(), ended_how = 'switched off' WHERE user_id = $1 AND ended_at IS NULL", [id]);
      await logChange(by, id, "account", t.active ? "on" : "off", b.active ? "on" : "off");
    }
    return { ok: true };
  });

  // Set a temporary password; the person picks their own the next time they sign in.
  app.post<{ Params: { id: string }; Body: { password: string } }>("/api/users/:id/password", async (req) => {
    need(req, "users");
    const id = Number(req.params.id);
    const [t] = await query("SELECT id, name, role, password_hash, must_change_password FROM app_users WHERE id = $1", [id]);
    if (!t) throw bad("That person isn't in the app.", 404);
    // Until an Owner has picked their own password, the Administrator can set a temporary one (otherwise no Owner could ever sign in).
    if ((t.password_hash && !t.must_change_password) || t.role !== "owner") checkRoleChange(req, t, { password: "x" });
    if (t.id === req.user!.id) throw bad("Use Change my password (top right) for your own.");
    const problem = passwordProblem(req.body?.password);
    if (problem) throw bad(problem);
    await query("UPDATE app_users SET password_hash = $1, must_change_password = TRUE, password_set_at = now() WHERE id = $2", [await hashPassword(req.body.password), id]);
    await query("UPDATE sessions SET ended_at = now(), ended_how = 'password reset' WHERE user_id = $1 AND ended_at IS NULL", [id]);
    await logChange(req.user!.name, id, null, null, null, `Set a temporary password for ${t.name}`);
    return { ok: true };
  });

  app.get("/api/sign-ins", async (req) => {
    need(req, "sign_in_history", "view");
    return query(
      `SELECT l.at, COALESCE(u.name, l.username) AS who, l.outcome, l.ip
       FROM sign_in_log l LEFT JOIN app_users u ON u.id = l.user_id ORDER BY l.at DESC LIMIT 300`,
    );
  });

  // ---------- the permissions grid ----------

  app.get("/api/permissions", async (req) => {
    if (!["users", "permissions"].some((k) => allows(req.perms[k], "view"))) throw noPermission("permissions");
    const saved = await savedLevels();
    const changed = await query("SELECT role, item, changed_at, changed_by FROM role_permissions");
    return {
      items: ITEMS,
      roles: ROLES.map((r) => ({ role: r, name: ROLE_NAMES[r], levels: levelsFor(r, saved) })),
      changed,
      can_edit: allows(req.perms.permissions, "edit"),
      can_edit_admin: req.user!.role === "owner",
    };
  });

  app.put<{ Body: { role: Role; item: string; level: Level } }>("/api/permissions", async (req) => {
    need(req, "permissions");
    const { role, item, level } = req.body ?? ({} as never);
    const it = ITEM.get(item);
    if (!it) throw bad("That item isn't on the list.");
    if (role === "owner") throw bad("The Owner always has everything.");
    if (!ROLES.includes(role)) throw bad("Pick a role.");
    if (role === "administrator" && req.user!.role !== "owner") throw bad("Only the Owner can change what the Administrator can do.", 403);
    if (role === "administrator" && it.adminKeeps) throw bad("The Administrator always keeps this, so someone can always run the app.");
    if (!it.options.includes(level)) throw bad("Pick one of the choices.");
    const before = levelsFor(role, await savedLevels())[item];
    await query(
      `INSERT INTO role_permissions (role, item, level, changed_by) VALUES ($1,$2,$3,$4)
       ON CONFLICT (role, item) DO UPDATE SET level = EXCLUDED.level, changed_at = now(), changed_by = EXCLUDED.changed_by`,
      [role, item, level, req.user!.name],
    );
    await query(
      "INSERT INTO change_log (changed_by, entity, entity_id, field, old_value, new_value, reason) VALUES ($1,'permission',$2,$3,$4,$5,$6)",
      [req.user!.name, it.n, `${ROLE_NAMES[role]}: ${it.label}`, before, level, null],
    );
    return { ok: true };
  });

  app.put<{ Body: { hours: number } }>("/api/auth/session-hours", async (req) => {
    need(req, "users");
    const h = Number(req.body?.hours);
    if (!(h >= 1 && h <= 24 * 14)) throw bad("Pick between 1 hour and 14 days.");
    await query("INSERT INTO app_settings (key, value) VALUES ('session_hours', $1) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value", [String(h)]);
    return { ok: true };
  });
}

export function noPermission(key: string) {
  const it = ITEM.get(key);
  return bad(`You don't have permission for "${it?.label ?? key}". Ask Leah if you need it.`, 403);
}
