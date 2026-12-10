// Klien API MileApp (apiweb.mile.app, CORS terbuka). Read-only kecuali login / switch organisasi.
// Token disimpan di sessionStorage (hilang saat tab ditutup).
import { ymdWib, type RawBundle } from "./model";

const API = "https://apiweb.mile.app/api/v3";
const KEY = "pjp.mile.token";

export const session = {
  get: () => { try { return sessionStorage.getItem(KEY) ?? ""; } catch { return ""; } },
  set: (t: string) => { try { sessionStorage.setItem(KEY, t); } catch { /* mode privat */ } },
  clear: () => { try { sessionStorage.removeItem(KEY); } catch { /* */ } },
};

export class ApiError extends Error { constructor(public status: number, msg: string) { super(msg); } }

async function call<T = any>(method: string, path: string, token?: string, body?: unknown): Promise<T> {
  const r = await fetch(API + path, {
    method,
    headers: { Accept: "application/json", ...(body ? { "Content-Type": "application/json" } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j?.status === false) throw new ApiError(r.status, j?.message ?? `HTTP ${r.status}`);
  return j;
}

const findToken = (o: any): string | null => {
  if (!o || typeof o !== "object") return null;
  for (const [k, v] of Object.entries(o)) {
    if (/^(access_?token|token)$/i.test(k) && typeof v === "string" && v.length > 40) return v;
    const t = findToken(v); if (t) return t;
  }
  return null;
};

export interface OrgChoice { id: string; name: string; current?: boolean }
export type LoginStep = { token: string } | { orgs: OrgChoice[]; pending: { email: string; password: string } };

/** Login email + password. Akun multi-organisasi mengembalikan daftar org untuk dipilih. MFA belum didukung (pakai token). */
export async function login(email: string, password: string, organizationId?: string): Promise<LoginStep> {
  const j = await call("POST", `/login${organizationId ? "?switchOrg=true" : ""}`, undefined, { email, password, platform: "web", ...(organizationId ? { organizationId } : {}) });
  const orgs: any[] = j?.organizations ?? j?.data?.organizations ?? [];
  if (!organizationId && orgs.length > 1) return { orgs: orgs.map((o) => ({ id: o.organizationId ?? o._id, name: o.organizationName ?? o.name })), pending: { email, password } };
  if (j?.mfaRequired || j?.data?.mfaRequired) throw new ApiError(401, "Akun memakai MFA. Login di web MileApp lalu tempel token.");
  const token = findToken(j);
  if (!token) throw new ApiError(500, "Token tidak ditemukan di respons login");
  return { token };
}

export async function listOrgs(token: string): Promise<OrgChoice[]> {
  const j = await call("GET", "/organizations", token);
  return (j?.data?.organizations ?? []).map((o: any) => ({ id: o.organizationId, name: o.organizationName, current: o.isCurrent }));
}

export async function switchOrg(token: string, organizationId: string): Promise<string> {
  const j = await call("POST", "/organization/switch", token, { organizationId });
  return findToken(j) ?? token;
}

export async function listHubs(token: string): Promise<{ id: string; name: string }[]> {
  const j = await call("GET", "/hubs", token);
  return (j?.data ?? j?.hubs ?? []).map((h: any) => ({ id: h._id, name: h.name }));
}

const pageBody = (j: any, key: string) => j?.[key] ?? j?.data ?? j;

/** Hub to open first: the one with the most Task Schedules in the org, else the first hub. */
export async function defaultHub(token: string, hubs: { id: string }[]): Promise<string | undefined> {
  const rows = await allPages(token, "/task/schedules?limit=500", "taskSchedules", 5).catch(() => []);
  const count = new Map<string, number>();
  for (const s of rows) if (s.hubId && !s.isDeleted) count.set(s.hubId, (count.get(s.hubId) ?? 0) + 1);
  return [...count.entries()].filter(([id]) => hubs.some((h) => h.id === id)).sort((a, b) => b[1] - a[1])[0]?.[0] ?? hubs[0]?.id;
}
async function allPages(token: string, path: string, key: string, max = 40): Promise<any[]> {
  const out: any[] = [];
  for (let page = 1; page <= max; page++) {
    const b = pageBody(await call("GET", `${path}&page=${page}`, token), key);
    const rows = Array.isArray(b) ? b : b?.data ?? [];
    out.push(...rows);
    if (Array.isArray(b) || !b?.last_page || page >= b.last_page) break;
  }
  return out;
}

/** Flow kunjungan = flow dengan schedule terbanyak di hub (atau flowId yang diberikan). */
export async function loadLive(token: string, hubId: string, from: string, to: string, flowId?: string, onStep?: (s: string) => void): Promise<RawBundle> {
  const step = onStep ?? (() => {});
  step("Hub dan Task Schedule");
  const hubs = await listHubs(token);
  const hub = hubs.find((h) => h.id === hubId);
  if (!hub) throw new ApiError(404, "Hub tidak ditemukan");
  const allSchedules = await allPages(token, `/task/schedules?hubId=${hubId}&limit=500`, "taskSchedules");
  const count = new Map<string, number>();
  for (const s of allSchedules) if (s.flowId) count.set(s.flowId, (count.get(s.flowId) ?? 0) + 1);
  const fid = flowId ?? [...count.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
  if (!fid) throw new ApiError(404, "Belum ada Task Schedule di hub ini");
  step("Flow kunjungan");
  const flow = (await call("GET", `/flow/${fid}`, token)).flow;
  const typeId = flow?.configurations?.find((c: any) => c.id === "dataSource")?.list?.[0]?.typeId;
  step("Master outlet");
  const outlets = typeId ? await allPages(token, `/data?dataTypeId=${typeId}&hubId=${hubId}&limit=1000`, "data") : [];
  step("Salesman (vehicle) dan cuti");
  const vehicles = await allPages(token, `/vehicles?hubId=${hubId}&limit=100`, "vehicles");
  const mt = await call("GET", `/vehicle-maintenances?hubId=${hubId}&startTime=${from}T00:00:00Z&limit=1000`, token).catch(() => ({ data: [] }));
  step("Realisasi task");
  // GET /tasks maksimal 31 hari per request; jendela WIB -> UTC
  const tasks: any[] = [];
  const until = Math.min(Date.parse(to + "T16:59:59Z"), Date.now() + 2 * 864e5);
  for (let a = Date.parse(from + "T00:00:00Z") - 7 * 3600e3; a < until; a += 30 * 864e5) {
    const b = Math.min(a + 30 * 864e5 - 1, until);
    tasks.push(...await allPages(token, `/tasks?hubId=${hubId}&flow=${encodeURIComponent(flow.name)}&timeBy=startTime&timeFrom=${new Date(a).toISOString()}&timeTo=${new Date(b).toISOString()}&limit=500`, "tasks"));
  }
  const rs = await call("GET", `/routing/schedules?hubId=${hubId}`, token).catch(() => ({}));
  return {
    capturedAt: new Date().toISOString(), hub: { _id: hub.id, name: hub.name },
    flow: { _id: flow._id, name: flow.name, pages: flow.pages, configurations: flow.configurations },
    schedules: allSchedules.filter((s) => s.flowId === fid), outlets, vehicles, maintenances: mt?.data ?? [], tasks,
    routingSchedules: (pageBody(rs, "routingSchedules")?.data ?? []).filter((r: any) => !r.isDeleted),
  };
}

export async function loadSnapshot(): Promise<RawBundle> {
  const r = await fetch(`${import.meta.env.BASE_URL}pjp-snapshot.json`);
  if (!r.ok) throw new Error("Snapshot tidak tersedia");
  return r.json();
}

export const todayWib = () => ymdWib(Date.now());
