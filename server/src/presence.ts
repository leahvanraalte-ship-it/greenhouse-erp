// Who else is here: each open browser tab says every 15 seconds which screen it's on
// and which record (if any) it has open. Kept in memory only; it's gone after a restart,
// which is fine because tabs report again within seconds.
import type { FastifyInstance, FastifyRequest } from "fastify";
import { allows } from "./permissions.ts";

type Seen = { user: string; tab: string; screen: string; item: string | null; at: number };
const seen = new Map<string, Seen>();
const STALE_MS = 45_000;

export function registerPresenceRoutes(app: FastifyInstance, who: (req: FastifyRequest) => string) {
  app.put<{ Body: { tab: string; screen: string; item?: string | null; leaving?: boolean } }>("/api/presence", async (req) => {
    const user = who(req);
    const { tab, screen, item, leaving } = req.body ?? ({} as never);
    const now = Date.now();
    if (tab) {
      if (leaving) seen.delete(tab);
      else if (user) seen.set(tab, { user, tab, screen: String(screen ?? ""), item: item ? String(item) : null, at: now });
    }
    for (const [k, v] of seen) if (now - v.at > STALE_MS) seen.delete(k);
    if (!allows(req.perms.presence, "view")) return [];
    return [...seen.values()].filter((v) => v.tab !== tab).map(({ user, screen, item }) => ({ user, screen, item }));
  });
}
