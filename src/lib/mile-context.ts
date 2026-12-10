/**
 * Opened from a MileApp custom module (type Web), the module URL carries the signed-in user's token:
 * register it as  https://<pages-url>/?token={token}#/pjp  and MileApp replaces {token} when the
 * menu is clicked. The token belongs to the org the user is in, so the app follows whichever org
 * the custom module is installed in, with no login and no org picker.
 *
 * Read once at boot, kept in sessionStorage (same key as the PJP connect dialog), and removed from
 * the address bar so it does not end up in history, bookmarks or screenshots.
 */
import { listOrgs, session } from "@/lib/pjp/api";

export interface MileContext { orgId: string; orgName: string; fromModule: boolean }

let ctx: MileContext | null = null;
export const mileContext = () => ctx;

const KEY = "pjp.mile.org";
const PARAMS = ["token", "access_token"];

/** Takes the token from ?token= or from the hash (#/pjp?token=), ignoring an unreplaced {token}. */
function takeTokenFromUrl(): string | null {
  const url = new URL(window.location.href);
  let token: string | null = null;
  for (const p of PARAMS) { const v = url.searchParams.get(p); if (v) token ??= v; url.searchParams.delete(p); }
  const [route, query] = url.hash.split("?");
  if (query) {
    const hp = new URLSearchParams(query);
    for (const p of PARAMS) { const v = hp.get(p); if (v) token ??= v; hp.delete(p); }
    url.hash = hp.toString() ? `${route}?${hp}` : route;
  }
  if (url.href !== window.location.href) window.history.replaceState(null, "", url.href);
  token = token?.trim().replace(/^Bearer\s+/i, "") ?? null;
  return token && !/^\{.*\}$/.test(token) && !token.includes("%7B") ? token : null;
}

/** Resolves the org behind the token before the app renders. A dead token falls back to demo mode. */
export async function bootMileContext(): Promise<MileContext | null> {
  const fresh = takeTokenFromUrl();
  if (fresh) session.set(fresh);
  const token = session.get();
  if (!token) return null;
  if (!fresh) { try { const c = JSON.parse(sessionStorage.getItem(KEY) ?? "null"); if (c?.orgId) return (ctx = c); } catch { /* */ } }
  try {
    const cur = (await listOrgs(token)).find((o) => o.current);
    if (!cur) throw new Error("no current org");
    ctx = { orgId: cur.id, orgName: cur.name, fromModule: !!fresh || JSON.parse(sessionStorage.getItem(KEY) ?? "{}")?.fromModule === true };
    try { sessionStorage.setItem(KEY, JSON.stringify(ctx)); } catch { /* */ }
    return ctx;
  } catch {
    session.clear();
    try { sessionStorage.removeItem(KEY); } catch { /* */ }
    return null;
  }
}

export function clearMileContext() {
  session.clear();
  ctx = null;
  try { sessionStorage.removeItem(KEY); } catch { /* */ }
}
