import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import type { AuditAction, Callplan, CallplanLine, DemoUser, Opportunity, OppStage, Outlet, Product, Salesman, Vehicle } from "@/data/types";
import { CALLPLANS, OPPS, OUTLETS, PRODUCTS, SALESMEN, USERS } from "@/data/seed";
import type { SetupBackend, UpsertResult } from "@/setup/backend";
import { mileSetupBackend } from "@/setup/mile-backend";
import { loadLiveMaster } from "@/lib/mile-master";
import { session } from "@/lib/pjp/api";
import type { DataTypeSummary, SetupState } from "@/setup/model";
import { findOverlaps, overlapMessage } from "@/lib/callplan";
import { nowStamp } from "@/lib/format";
import { mileContext, type MileContext } from "@/lib/mile-context";
import { buildTaskSchedules } from "@/lib/publish";

export interface Toast { id: number; tone?: "success" | "info" | "warning" | "danger"; title: string; desc?: string }
type Result = { ok: true; id?: string } | { ok: false; error: string };

interface Data {
  callplans: Callplan[]; opps: Opportunity[]; outlets: Outlet[]; salesmen: Salesman[]; products: Product[]; vehicles: Vehicle[]; userId: string;
  /** Mock of the org's MileApp data types (GET /api/v4/data-types). */
  dataTypes: DataTypeSummary[];
  /** Mock of the plugin's org-data config `{ setup }`. null = wizard never finished. */
  setup: SetupState | null;
}
/** Local data is kept per MileApp org, so the same page opened from two orgs' custom modules never mixes. */
const storageKey = () => `callplan-demo-v5${mileContext() ? `:${mileContext()!.orgId}` : ""}`;

/**
 * A fresh org: no master data, setup not run. Two data types already exist, the way a real org
 * would have some: one complete Customer type (adoptable) and an old product type missing fields.
 */
const PRESET_DATA_TYPES: DataTypeSummary[] = [
  { _id: "dt-customer", name: "Customer", fields: ["dataId", "namaOutlet", "customerAddress", "customerCoordinate", "kanal", "kodeSalesman", "durasi"].map((id) => ({ id })) },
  { _id: "dt-produk-lama", name: "Produk_Lama", fields: ["dataId", "productName", "category"].map((id) => ({ id })) },
];
const fresh = (): Data => ({ callplans: [], opps: [], outlets: [], salesmen: [], products: [], vehicles: [], userId: "U3", dataTypes: PRESET_DATA_TYPES, setup: null });

/** Demo transactions reference the sample master ids, so they are loaded only with the sample master. */
export const SAMPLE = { products: PRODUCTS, outlets: OUTLETS, salesmen: SALESMEN, callplans: CALLPLANS, opps: OPPS };
function load(): Data {
  try {
    const raw = localStorage.getItem(storageKey());
    if (raw) return { ...fresh(), ...JSON.parse(raw) };
  } catch { /* ignore */ }
  return fresh();
}

interface Ctx extends Data {
  /** Org of the custom-module token, or null in demo mode. */
  mile: MileContext | null;
  /** Live mode: master pages read the org. null = idle, string = loading step or error. */
  liveMaster: { loading: boolean; error?: string; source?: { product?: string; customer?: string } };
  reloadMaster: () => void;
  user: DemoUser;
  users: DemoUser[];
  can: (perm: string) => boolean;
  switchUser: (id: string) => void;
  resetDemo: () => void;
  importCallplan: (p: { hub: string; startDate: string; endDate: string; fileName: string; lines: Omit<CallplanLine, "id">[] }) => Result;
  editCallplan: (id: string, patch: { startDate: string; endDate: string; lines: CallplanLine[] }, note: string) => Result;
  approveCallplan: (id: string) => Result;
  publishCallplan: (id: string) => Result;
  /** Local implementation of the setup backend; the plugin swaps in one built on the host http. */
  setupBackend: SetupBackend;
  loadSampleTransactions: () => void;
  moveOpp: (id: string, stage: OppStage) => void;
  addOpp: (o: Omit<Opportunity, "id">) => void;
  toasts: Toast[];
  toast: (t: Omit<Toast, "id">) => void;
  dismissToast: (id: number) => void;
}

const AppCtx = createContext<Ctx | null>(null);
export const useApp = () => {
  const c = useContext(AppCtx);
  if (!c) throw new Error("useApp outside provider");
  return c;
};

let lineSeq = Date.now();

export function AppProvider({ children }: { children: ReactNode }) {
  const [data, setData] = useState<Data>(load);
  const [toasts, setToasts] = useState<Toast[]>([]);
  useEffect(() => {
    try { localStorage.setItem(storageKey(), JSON.stringify(data)); } catch { /* ignore */ }
  }, [data]);

  const user = USERS.find((u) => u.id === data.userId) ?? USERS[0];
  const can = useCallback((perm: string) => user.perms.includes(perm), [user]);

  const toast = useCallback((t: Omit<Toast, "id">) => {
    const id = Date.now() + Math.random();
    setToasts((x) => [...x, { ...t, id }]);
    setTimeout(() => setToasts((x) => x.filter((y) => y.id !== id)), 4500);
  }, []);

  const log = (c: Callplan, action: AuditAction, note?: string, at = nowStamp()): Callplan => ({
    ...c, updatedBy: user.name, updatedAt: at, audit: [...c.audit, { at, by: user.name, action, note }],
  });
  const find = (id: string) => data.callplans.find((c) => c.id === id);
  const replace = (c: Callplan) => setData((d) => ({ ...d, callplans: d.callplans.map((x) => (x.id === c.id ? c : x)) }));

  const importCallplan: Ctx["importCallplan"] = (p) => {
    if (!can("import_callplan")) return { ok: false, error: "Tidak punya izin import_callplan" };
    if (p.endDate < p.startDate) return { ok: false, error: "End cycle date harus sama atau setelah start cycle date" };
    const ov = findOverlaps(data.callplans, p.hub, p.startDate, p.endDate);
    if (ov.length) return { ok: false, error: overlapMessage(ov[0]) };
    const ym = p.startDate.slice(0, 7).replace("-", "");
    const n = data.callplans.filter((c) => c.id.startsWith(`CP-${ym}-`)).length + 1;
    const id = `CP-${ym}-${String(n).padStart(3, "0")}`;
    const at = nowStamp();
    const cp: Callplan = {
      id, hub: p.hub, startDate: p.startDate, endDate: p.endDate, status: "Draft", fileName: p.fileName,
      lines: p.lines.map((l) => ({ ...l, id: `L${lineSeq++}` })),
      createdBy: user.name, createdAt: at, updatedBy: user.name, updatedAt: at,
      audit: [{ at, by: user.name, action: "Import", note: `${p.lines.length} baris dari ${p.fileName}` }],
    };
    setData((d) => ({ ...d, callplans: [cp, ...d.callplans] }));
    return { ok: true, id };
  };

  const editCallplan: Ctx["editCallplan"] = (id, patch, note) => {
    const c = find(id);
    if (!c) return { ok: false, error: "Callplan tidak ditemukan" };
    if (!can("edit_callplan")) return { ok: false, error: "Tidak punya izin edit_callplan" };
    if (c.status !== "Draft") return { ok: false, error: `Callplan sudah ${c.status}, tidak bisa diedit` };
    if (patch.endDate < patch.startDate) return { ok: false, error: "End cycle date harus sama atau setelah start cycle date" };
    const ov = findOverlaps(data.callplans, c.hub, patch.startDate, patch.endDate, id);
    if (ov.length) return { ok: false, error: overlapMessage(ov[0]) };
    replace(log({ ...c, ...patch }, "Edit", note));
    return { ok: true };
  };

  const approveCallplan: Ctx["approveCallplan"] = (id) => {
    const c = find(id);
    if (!c) return { ok: false, error: "Callplan tidak ditemukan" };
    if (!can("approve_callplan")) return { ok: false, error: "Tidak punya izin approve_callplan" };
    if (c.status !== "Draft") return { ok: false, error: `Status ${c.status}, hanya Draft yang bisa di-approve` };
    if (!c.lines.length) return { ok: false, error: "Callplan tidak punya baris" };
    const ov = findOverlaps(data.callplans, c.hub, c.startDate, c.endDate, id);
    if (ov.length) return { ok: false, error: overlapMessage(ov[0]) };
    replace(log({ ...c, status: "Approved" }, "Approve"));
    return { ok: true };
  };

  const publishCallplan: Ctx["publishCallplan"] = (id) => {
    const c = find(id);
    if (!c) return { ok: false, error: "Callplan tidak ditemukan" };
    if (!can("publish_callplan")) return { ok: false, error: "Tidak punya izin publish_callplan" };
    if (c.status !== "Approved") return { ok: false, error: "Hanya callplan Approved yang bisa di-publish" };
    const { schedules, issues } = buildTaskSchedules(c, data.outlets, data.salesmen);
    const blocking = issues.filter((i) => !i.message.includes("koordinat"));
    if (blocking.length) return { ok: false, error: blocking[0].message + (blocking.length > 1 ? ` (+${blocking.length - 1} lainnya)` : "") };
    const at = nowStamp();
    replace(log({ ...c, status: "Published", published: { at, schedules } }, "Publish", `${schedules.length} Task Schedule dikirim ke Mile Field (template lengkap per outlet)`, at));
    return { ok: true };
  };

  // Writes go through setData(fn) so sequential awaits in applySetup compose on the latest state.
  const dataRef = useRef(data);
  dataRef.current = data;
  const upsert = <T extends { id: string }>(key: "products" | "outlets" | "salesmen" | "vehicles", rows: Omit<T, "id">[], keyOf: (r: Omit<T, "id">) => string, prefix: string): UpsertResult => {
    const list = dataRef.current[key] as unknown as T[];
    const byKey = new Map(list.map((x) => [keyOf(x).toLowerCase(), x]));
    let created = 0, updated = 0, n = list.length;
    const next = [...list];
    const ids = new Set(list.map((x) => x.id));
    const newId = () => { while (ids.has(`${prefix}${++n}`)); return `${prefix}${n}`; };
    for (const r of rows) {
      const hit = byKey.get(keyOf(r).toLowerCase());
      if (hit) { next[next.indexOf(hit)] = { ...hit, ...r, id: hit.id }; updated++; continue; }
      // sample rows carry their seed id, so the sample callplans still point at them
      const given = (r as Partial<T>).id;
      const x = { ...r, id: given && !ids.has(given) ? given : newId() } as T;
      ids.add(x.id); next.push(x); byKey.set(keyOf(r).toLowerCase(), x); created++;
    }
    dataRef.current = { ...dataRef.current, [key]: next };
    setData((d) => ({ ...d, [key]: next }));
    return { created, updated };
  };
  const localBackend: SetupBackend = {
    permissions: async () => new Set(user.perms),
    listDataTypes: async () => dataRef.current.dataTypes,
    ensureDataType: async (name, adoptId, fields) => {
      const types = dataRef.current.dataTypes;
      const found = types.find((t) => t._id === adoptId) ?? types.find((t) => t.name === name);
      if (found) return found._id;
      const dt: DataTypeSummary = { _id: `dt-${name.toLowerCase()}`, name, fields: [{ id: "dataId" }, ...fields.map((f) => ({ id: f.id, title: f.title }))] };
      dataRef.current = { ...dataRef.current, dataTypes: [...types, dt] };
      setData((d) => ({ ...d, dataTypes: [...d.dataTypes, dt] }));
      return dt._id;
    },
    upsertProducts: async (_dt, rows) => upsert<Product>("products", rows, (r) => r.sku, "P"),
    upsertCustomers: async (_dt, rows) => upsert<Outlet>("outlets", rows, (r) => r.code, "O"),
    ensureSalesmen: async (rows) => upsert<Salesman>("salesmen", rows, (r) => r.email, "S"),
    ensureVehicles: async (rows) => upsert<Vehicle>("vehicles", rows, (r) => r.tag, "V"),
    salesCodes: async () => dataRef.current.salesmen.map((s) => s.code),
    loadSetup: async () => dataRef.current.setup,
    saveSetup: async (st) => { dataRef.current = { ...dataRef.current, setup: st }; setData((d) => ({ ...d, setup: st })); },
  };
  // Opened from a MileApp custom module: setup and master pages work on the real org.
  const mile = mileContext();
  const setupBackend: SetupBackend = mile && session.get()
    ? mileSetupBackend(session.get(), { load: () => dataRef.current.setup, save: localBackend.saveSetup as unknown as (s: SetupState) => void })
    : localBackend;

  const [liveMaster, setLiveMaster] = useState<Ctx["liveMaster"]>({ loading: false });
  const [reloadTick, setReloadTick] = useState(0);
  const setupDone = !!data.setup?.completedAt;
  useEffect(() => {
    if (!mile || !session.get() || !setupDone) return;
    let live = true;
    setLiveMaster({ loading: true });
    loadLiveMaster(session.get(), { productDataTypeId: data.setup?.productDataTypeId, customerDataTypeId: data.setup?.customerDataTypeId })
      .then((m) => { if (!live) return; setData((d) => ({ ...d, products: m.products, outlets: m.outlets, salesmen: m.salesmen, vehicles: m.vehicles })); setLiveMaster({ loading: false, source: m.source }); })
      .catch((e) => live && setLiveMaster({ loading: false, error: e.message }));
    return () => { live = false; };
  }, [setupDone, data.setup?.productDataTypeId, data.setup?.customerDataTypeId, reloadTick]); // eslint-disable-line react-hooks/exhaustive-deps

  const value: Ctx = {
    ...data,
    mile,
    liveMaster,
    reloadMaster: () => setReloadTick((n) => n + 1),
    user,
    users: USERS,
    can,
    switchUser: (id) => setData((d) => ({ ...d, userId: id })),
    resetDemo: () => setData({ ...fresh(), userId: data.userId }),
    importCallplan,
    editCallplan,
    approveCallplan,
    publishCallplan,
    setupBackend,
    loadSampleTransactions: () => setData((d) => ({ ...d, callplans: d.callplans.length ? d.callplans : SAMPLE.callplans, opps: d.opps.length ? d.opps : SAMPLE.opps })),
    moveOpp: (id, stage) => setData((d) => ({ ...d, opps: d.opps.map((o) => (o.id === id ? { ...o, stage } : o)) })),
    addOpp: (o) => setData((d) => ({ ...d, opps: [...d.opps, { ...o, id: `OP-${String(d.opps.length + 1).padStart(3, "0")}` }] })),
    toasts,
    toast,
    dismissToast: (id) => setToasts((x) => x.filter((y) => y.id !== id)),
  };
  return <AppCtx.Provider value={value}>{children}</AppCtx.Provider>;
}
