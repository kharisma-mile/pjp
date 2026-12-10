/**
 * SetupBackend on the real MileApp API, used when the page is opened from a custom module.
 * This is the implementation the plugin will carry (with the host's `http` instead of fetch and
 * configApi instead of loadSetup/saveSetup).
 *
 * Current POC scope: read permissions, list and adopt data sources, create a missing data source
 * (POST /api/v4/data-type, SDK ensureDataType shape), and use the master rows already in the org.
 * Writing master rows (import / sample) to a real org is not enabled yet.
 */
import { listLiveDataTypes, loadLiveMaster } from "@/lib/mile-master";
import type { SetupBackend } from "./backend";
import type { DataTypeField, SetupState } from "./model";

const V3 = "https://apiweb.mile.app/api/v3";
const V4 = "https://apiweb.mile.app/api/v4";

async function call(base: string, method: string, path: string, token: string, body?: unknown): Promise<any> {
  const r = await fetch(base + path, {
    method, body: body ? JSON.stringify(body) : undefined,
    headers: { Accept: "application/json", Authorization: `Bearer ${token}`, ...(body ? { "Content-Type": "application/json" } : {}) },
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j?.status === false) throw new Error(j?.message ?? `HTTP ${r.status}`);
  return j;
}

/** Same shape as mile-v4-ui-plugin-sdk provisioning.ts withPrimaryKey (max 5 columns shown). */
function withPrimaryKey(fields: DataTypeField[]) {
  return [
    { id: "dataId", title: "id", type: "primaryKey", required: true, visible: true, show: true, optionData: [], primaryKey: true, dragDisabled: true, default: null, description: null },
    ...fields.map((f, i) => ({ ...f, required: false, visible: true, show: i < 4, optionData: [], primaryKey: false, default: null, description: null })),
  ];
}

const NOT_YET = "Menulis master ke organisasi MileApp belum diaktifkan di POC. Pilih \"Pakai data di MileApp\" atau \"Isi nanti\".";

export function mileSetupBackend(token: string, store: { load: () => SetupState | null; save: (s: SetupState) => void }): SetupBackend {
  return {
    permissions: async () => {
      const j = await call(V3, "GET", "/user", token);
      const perms: any[] = (j?.data ?? j)?.role?.permissions ?? [];
      return new Set(perms.filter((p) => p.access).map((p) => String(p.name)));
    },
    listDataTypes: () => listLiveDataTypes(token),
    ensureDataType: async (name, adoptId, fields) => {
      const types = await listLiveDataTypes(token);
      const found = types.find((t) => t._id === adoptId) ?? types.find((t) => t.name === name);
      if (found) return found._id;
      const j = await call(V4, "POST", "/data-type", token, { name, fields: withPrimaryKey(fields) });
      return j?.data_type?._id ?? j?.data?._id ?? (await listLiveDataTypes(token)).find((t) => t.name === name)?._id ?? "";
    },
    upsertProducts: async () => { throw new Error(NOT_YET); },
    upsertCustomers: async () => { throw new Error(NOT_YET); },
    ensureSalesmen: async () => { throw new Error(NOT_YET); },
    ensureVehicles: async () => { throw new Error(NOT_YET); },
    salesCodes: async () => (await loadLiveMaster(token, {})).vehicles.map((v) => v.tag).filter(Boolean),
    preview: (ids) => loadLiveMaster(token, ids),
    loadSetup: async () => store.load(),
    saveSetup: async (s) => store.save(s),
  };
}
