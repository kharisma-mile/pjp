/**
 * Opened from a MileApp custom module (type Web). How mile-v4-ui opens it
 * (src/lib/plugins/resolveModuleUrl.ts):
 * - URL contains {SHORT_TOKEN}: replaced by a one-time short token, which POST /short-token/resolve
 *   (public, CORS open) turns into the user's bearer. Recommended:
 *     https://<pages-url>/?st={SHORT_TOKEN}#/pjp
 * - any other URL: v4 appends `token=<login token>` with `?` or `&` at the very end, which lands
 *   inside the hash (#/pjp?token=… or #/pjp&token=…). v3 instead replaced a {token} placeholder.
 * Both are read here. The token belongs to the org the user is in, so the app follows whichever
 * org the module is installed in, with no login and no org picker.
 *
 * Read once at boot, kept in sessionStorage (same key as the PJP connect dialog), and removed from
 * the address bar so it does not end up in history, bookmarks or screenshots.
 */
import { ApiError, listOrgs, session } from "@/lib/pjp/api";

export interface MileContext { orgId: string; orgName: string; fromModule: boolean }

let ctx: MileContext | null = null;
export const mileContext = () => ctx;

const KEY = "pjp.mile.org";
const API = "https://apiweb.mile.app/api/v3";
const TOKEN_PARAMS = ["token", "access_token"];
const SHORT_PARAMS = ["st", "shortToken", "short_token"];
const ALL = [...TOKEN_PARAMS, ...SHORT_PARAMS];

/** An unreplaced placeholder ({token}, {SHORT_TOKEN}, or its URL-encoded form) is not a token. */
const real = (v: string | null) => (v && !/^(\{|%7B)/i.test(v.trim()) ? v.trim().replace(/^Bearer\s+/i, "") : null);

/** Takes token / short token from the query or from anywhere in the hash, then cleans the URL. */
function takeFromUrl(): { token: string | null; shortToken: string | null } {
  const url = new URL(window.location.href);
  const found: Record<string, string> = {};
  const pick = (params: URLSearchParams) => {
    for (const k of ALL) for (const v of params.getAll(k)) { const r = real(v); if (r) found[k] = r; }
    for (const k of ALL) params.delete(k);
  };
  pick(url.searchParams);
  // hash = "#/pjp", "#/pjp?token=x", "#/pjp?token={token}&token=x" or "#/pjp&token=x"
  const m = url.hash.match(/^(#[^?&]*)[?&]?(.*)$/);
  if (m && m[2]) {
    const hp = new URLSearchParams(m[2]);
    pick(hp);
    url.hash = hp.toString() ? `${m[1]}?${hp}` : m[1];
  }
  if (url.href !== window.location.href) window.history.replaceState(null, "", url.href);
  return {
    token: TOKEN_PARAMS.map((k) => found[k]).find(Boolean) ?? null,
    shortToken: SHORT_PARAMS.map((k) => found[k]).find(Boolean) ?? null,
  };
}

async function resolveShortToken(shortToken: string): Promise<string> {
  const r = await fetch(`${API}/short-token/resolve`, { method: "POST", headers: { Accept: "application/json", "Content-Type": "application/json" }, body: JSON.stringify({ shortToken }) });
  const j = await r.json().catch(() => ({}));
  const bearer = j?.data?.bearerToken;
  if (!r.ok || !bearer) throw new ApiError(r.status, j?.message ?? "Short token tidak valid atau sudah dipakai");
  return bearer;
}

/** Resolves the org behind the token before the app renders. A dead token falls back to demo mode. */
export async function bootMileContext(): Promise<MileContext | null> {
  const got = takeFromUrl();
  let fresh = got.token;
  if (!fresh && got.shortToken) fresh = await resolveShortToken(got.shortToken).catch(() => null);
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
