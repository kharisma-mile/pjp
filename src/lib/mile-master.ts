/**
 * Master data read live from the MileApp org behind the custom-module token (read only).
 *
 * | POC master | MileApp source                                                        |
 * |------------|-----------------------------------------------------------------------|
 * | Product    | Data Source (v4 data type) picked in setup, else the one named Product |
 * | Outlet     | Data Source picked in setup, else the one named Customer              |
 * | Vehicle    | GET /vehicles (tag = Kode Salesman, assignee = salesman email)        |
 * | Salesman   | GET /users: field users, plus anyone assigned to a vehicle             |
 *
 * Field ids follow the PJP Customer type; common alternatives are accepted so an adopted data type
 * with slightly different names still shows something sensible.
 */
import type { Outlet, Product, Salesman, Vehicle } from "@/data/types";
import type { DataTypeSummary } from "@/setup/model";

const V3 = "https://apiweb.mile.app/api/v3";
const V4 = "https://apiweb.mile.app/api/v4";

async function get(base: string, path: string, token: string): Promise<any> {
  const r = await fetch(base + path, { headers: { Accept: "application/json", Authorization: `Bearer ${token}` } });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j?.status === false) throw Object.assign(new Error(j?.message ?? `HTTP ${r.status} ${path}`), { status: r.status });
  return j;
}

/** Laravel paginator under `key` (or `data`), or a plain array. */
async function pages(base: string, path: string, token: string, key: string, max = 20): Promise<any[]> {
  const out: any[] = [];
  for (let page = 1; page <= max; page++) {
    const j = await get(base, `${path}${path.includes("?") ? "&" : "?"}page=${page}`, token);
    const b = j?.[key] ?? j?.data ?? j;
    const rows = Array.isArray(b) ? b : b?.data ?? [];
    out.push(...rows);
    if (Array.isArray(b) || !b?.last_page || page >= b.last_page) break;
  }
  return out;
}

export async function listLiveDataTypes(token: string): Promise<DataTypeSummary[]> {
  const j = await get(V4, "/data-types?limit=-1", token);
  return (j?.data_types?.data ?? j?.data ?? []).map((d: any) => ({ _id: d._id, name: d.name, fields: (d.fields ?? []).map((f: any) => ({ id: f.id, title: f.title })) }));
}

export interface LiveMaster {
  products: Product[];
  outlets: Outlet[];
  salesmen: Salesman[];
  vehicles: Vehicle[];
  source: { product?: string; customer?: string };
}

const pick = (o: any, ...keys: string[]) => { for (const k of keys) if (o?.[k] !== undefined && o[k] !== null && o[k] !== "") return o[k]; return undefined; };
const str = (v: unknown) => (v === undefined || v === null ? "" : Array.isArray(v) ? v.join(", ") : typeof v === "object" ? JSON.stringify(v) : String(v));

export async function loadLiveMaster(token: string, ids: { productDataTypeId?: string; customerDataTypeId?: string }, types?: DataTypeSummary[]): Promise<LiveMaster> {
  const dts = types ?? (await listLiveDataTypes(token));
  const byName = (n: string) => dts.find((d) => d.name.toLowerCase() === n.toLowerCase());
  const productDt = dts.find((d) => d._id === ids.productDataTypeId) ?? byName("Product");
  const customerDt = dts.find((d) => d._id === ids.customerDataTypeId) ?? byName("Customer");

  const [hubsJ, productRows, customerRows, vehicleRows, userRows] = await Promise.all([
    get(V3, "/hubs", token),
    productDt ? pages(V4, `/data?dataTypeId=${productDt._id}&limit=500`, token, "data") : Promise.resolve([]),
    customerDt ? pages(V4, `/data?dataTypeId=${customerDt._id}&limit=500`, token, "data") : Promise.resolve([]),
    pages(V3, "/vehicles?limit=100", token, "vehicles"),
    pages(V3, "/users?limit=100", token, "users"),
  ]);
  const hubName = new Map<string, string>((hubsJ?.data ?? hubsJ?.hubs ?? []).map((h: any) => [h._id, h.name]));
  const hubOf = (id: unknown) => hubName.get(Array.isArray(id) ? id[0] : String(id ?? "")) ?? "—";

  const products: Product[] = productRows.map((r, i) => ({
    id: r._id ?? `LP${i}`, sku: str(r.dataId), name: str(pick(r, "productName", "name", "nama")) || str(r.dataId),
    category: str(pick(r, "category", "kategori")) || "—", uom: str(pick(r, "uom", "satuan")) || "—",
    price: Number(pick(r, "price", "productPrice", "harga")) || 0,
  }));
  const outlets: Outlet[] = customerRows.map((r, i) => ({
    id: r._id ?? `LO${i}`, code: str(r.dataId), name: str(pick(r, "namaOutlet", "customerName", "name")) || str(r.dataId),
    hub: hubOf(r.hubId), address: str(pick(r, "customerAddress", "alamat", "address")), owner: str(pick(r, "pemilik", "owner")) || "—",
    coord: str(pick(r, "customerCoordinate", "koordinat", "coordinate")), duration: Number(pick(r, "durasi", "duration")) || 0,
    salesCode: str(pick(r, "kodeSalesman")) || undefined,
  }));
  const vehicles: Vehicle[] = vehicleRows.filter((v) => !v.isDeleted).map((v) => ({
    id: v._id, name: str(v.name), hub: hubOf(v.hubId), tag: (v.tags ?? [])[0] ?? "", assignee: str(v.assignee),
    workStart: v.workingTime?.startTime ?? "—", workEnd: v.workingTime?.endTime ?? "—",
  }));
  const tagOf = new Map(vehicles.filter((v) => v.assignee).map((v) => [v.assignee.toLowerCase(), v.tag]));
  const salesmen: Salesman[] = userRows
    .filter((u) => tagOf.has(String(u.email ?? "").toLowerCase()) || /field|worker|driver|sales/i.test(str(u.role?.name ?? u.roleName ?? u.role)))
    .map((u) => ({
      id: u._id, code: tagOf.get(String(u.email).toLowerCase()) ?? "—", name: str(u.name), hub: hubOf(u.hubId ?? u.hubIds),
      phone: str(pick(u, "phone", "phoneNumber")) || "—", email: str(u.email),
    }))
    .sort((a, b) => a.code.localeCompare(b.code));
  return { products, outlets, salesmen, vehicles, source: { product: productDt?.name, customer: customerDt?.name } };
}
