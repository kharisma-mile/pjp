/**
 * SFA setup wizard: pure logic, no React and no storage.
 *
 * Shaped after mile-v4-ui-plugin-sdk, branch custom-module/png-order-import (src/sdk/wizard.ts,
 * src/sdk/setup.ts), so this file moves into the plugin almost as is:
 * - every step gathers and validates; nothing is written until applySetup runs on Finish;
 * - data sources are adopted when they exist (validated on their fields) or created by name;
 * - the setup record says what was created, and isSetupComplete gates the rest of the app.
 *
 * In the plugin, the setup record lives in org-data through configApi (`{ setup }`), and data
 * types / data rows go through /api/v4. See backend.ts for the mapping.
 */
import type { Outlet, Product, Salesman, Vehicle } from "@/data/types";

export type WizardStep = "intro" | "permissions" | "dataSources" | "masterData" | "review";

export function stepOrder(): WizardStep[] {
  return ["intro", "permissions", "dataSources", "masterData", "review"];
}

export const STEP_LABEL: Record<WizardStep, string> = {
  intro: "Kebutuhan",
  permissions: "Izin",
  dataSources: "Data Source",
  masterData: "Master Data",
  review: "Review",
};

/**
 * MileApp permission names the Finish step needs, as published on the role (GET /user ->
 * role.permissions[].name, checked on Demo Ligo 2026-12-10). Creating a user is `invite`; there is
 * no add/user.
 */
export const REQUIRED_PERMISSIONS = ["add/dataType", "add/data", "invite", "add/vehicle"] as const;

/* ---------- data sources (MileApp data types) ---------- */

export interface DataTypeField { id: string; title: string; type: string }
export interface DataTypeSummary { _id: string; name: string; fields?: { id?: string; title?: string }[] }
export type SourceKind = "product" | "customer";

/** Field ids follow the Customer data type already used by the PJP flow (Demo Ligo). dataId = kode. */
export const PRODUCT_FIELDS: DataTypeField[] = [
  { id: "productName", title: "Nama Produk", type: "text" },
  { id: "category", title: "Kategori", type: "text" },
  { id: "uom", title: "Satuan", type: "text" },
  { id: "price", title: "Harga", type: "number" },
];

export const CUSTOMER_FIELDS: DataTypeField[] = [
  { id: "namaOutlet", title: "Nama Outlet", type: "text" },
  { id: "customerAddress", title: "Alamat", type: "text" },
  { id: "customerCoordinate", title: "Koordinat", type: "coordinate" },
  { id: "durasi", title: "Durasi Kunjungan (menit)", type: "number" },
  { id: "kodeSalesman", title: "Kode Salesman", type: "text" },
  { id: "hub", title: "Hub", type: "text" },
  { id: "pemilik", title: "Pemilik", type: "text" },
];

export const SOURCE_FIELDS: Record<SourceKind, DataTypeField[]> = { product: PRODUCT_FIELDS, customer: CUSTOMER_FIELDS };

/** What the app cannot work without. An adopted data type must declare these. */
export const REQUIRED_FIELDS: Record<SourceKind, string[]> = {
  product: ["productName"],
  customer: ["namaOutlet", "customerAddress", "customerCoordinate"],
};

export function validateDataSource(dt: DataTypeSummary | undefined, kind: SourceKind): { ok: boolean; missing: string[] } {
  const declared = new Set((dt?.fields ?? []).map((f) => f.id));
  const missing = REQUIRED_FIELDS[kind].filter((f) => !declared.has(f));
  return { ok: missing.length === 0, missing };
}

/** The API validates names against /^[0-9a-zA-Z-_]*$/ and answers only "format is invalid". */
export function dataTypeNameProblem(name: string): "empty" | "space" | "character" | null {
  const v = name.trim();
  if (!v) return "empty";
  if (/\s/.test(v)) return "space";
  return /^[0-9a-zA-Z_-]+$/.test(v) ? null : "character";
}

export const nameIsFree = (name: string, existing: DataTypeSummary[]) =>
  !existing.some((d) => d.name.trim().toLowerCase() === name.trim().toLowerCase());

/* ---------- master data ---------- */

export type MasterKind = "product" | "customer" | "salesman" | "vehicle";
export const MASTER_KINDS: MasterKind[] = ["product", "customer", "salesman", "vehicle"];
export const MASTER_LABEL: Record<MasterKind, string> = { product: "Product", customer: "Customer", salesman: "Salesman", vehicle: "Vehicle" };

/** sample = demo rows, import = Excel sheet, auto = one vehicle per salesman, existing = rows already in the MileApp org, later = fill in later. */
export type MasterMode = "sample" | "import" | "auto" | "existing" | "later";

export interface MasterRows {
  product: Omit<Product, "id">[];
  customer: Omit<Outlet, "id">[];
  salesman: Omit<Salesman, "id">[];
  vehicle: Omit<Vehicle, "id">[];
}

export interface MasterSource<K extends MasterKind = MasterKind> {
  mode: MasterMode;
  rows: MasterRows[K];
  /** Row-level problems from the import sheet, with the Excel row number. */
  errors: string[];
  fileName?: string;
}

/** What the steps collected. Ids only for data types the operator picked. */
export interface WizardInput {
  productDataTypeId: string;
  productDataTypeName: string;
  customerDataTypeId: string;
  customerDataTypeName: string;
  master: { [K in MasterKind]: MasterSource<K> };
}

export const BLANK_INPUT: WizardInput = {
  productDataTypeId: "",
  productDataTypeName: "Product",
  customerDataTypeId: "",
  customerDataTypeName: "Customer_SFA",
  master: {
    product: { mode: "later", rows: [], errors: [] },
    customer: { mode: "later", rows: [], errors: [] },
    salesman: { mode: "later", rows: [], errors: [] },
    vehicle: { mode: "auto", rows: [], errors: [] },
  },
};

/** Cross-sheet checks: a customer's or vehicle's Kode Salesman must exist among the salesmen. */
export function crossCheck(input: WizardInput, existingSalesCodes: string[]): string[] {
  const codes = new Set([...existingSalesCodes, ...input.master.salesman.rows.map((s) => s.code)]);
  const out: string[] = [];
  if (input.master.customer.mode !== "existing") for (const c of input.master.customer.rows)
    if (c.salesCode && !codes.has(c.salesCode)) out.push(`Customer ${c.code}: Kode Salesman ${c.salesCode} tidak ada`);
  if (input.master.vehicle.mode !== "auto" && input.master.vehicle.mode !== "existing")
    for (const v of input.master.vehicle.rows)
      if (!codes.has(v.tag)) out.push(`Vehicle ${v.name}: Kode Salesman ${v.tag} tidak ada`);
  return out;
}

/** Mile Field routing needs one vehicle per salesman: tag = Kode Salesman, assignee = their email. */
export const vehiclesFor = (sms: Omit<Salesman, "id">[]): Omit<Vehicle, "id">[] =>
  sms.map((s) => ({ name: `${s.code} ${s.name}`, hub: s.hub, tag: s.code, assignee: s.email, workStart: "08:00", workEnd: "17:00" }));

/* ---------- setup record ---------- */

export interface SetupState {
  step: WizardStep | "done";
  productDataTypeId?: string;
  customerDataTypeId?: string;
  /** Rows written per kind on the last run (created + updated). */
  counts?: Partial<Record<MasterKind, number>>;
  completedAt?: string;
  completedBy?: string;
}

/** The gate. A record without both data sources is not a usable setup, whatever its step says. */
export function isSetupComplete(s: SetupState | null | undefined): boolean {
  return Boolean(s?.completedAt && s.productDataTypeId && s.customerDataTypeId);
}

export interface Review { willAdopt: string[]; willCreate: string[]; willSkip: string[] }

export function reviewOf(input: WizardInput): Review {
  const r: Review = { willAdopt: [], willCreate: [], willSkip: [] };
  for (const [id, name] of [[input.productDataTypeId, input.productDataTypeName], [input.customerDataTypeId, input.customerDataTypeName]] as const)
    (id ? r.willAdopt : r.willCreate).push(`Data source "${name}"`);
  const what: Record<MasterKind, string> = {
    product: "baris Product", customer: "baris Customer", salesman: "user Salesman (role worker)", vehicle: "Vehicle (tag = Kode Salesman)",
  };
  for (const k of MASTER_KINDS) {
    const m = input.master[k];
    const n = k === "vehicle" && m.mode === "auto" ? input.master.salesman.rows.length : m.rows.length;
    if (m.mode === "existing") r.willAdopt.push(`${n} ${MASTER_LABEL[k]} yang sudah ada di MileApp`);
    else if (m.mode === "later" || n === 0) r.willSkip.push(`${MASTER_LABEL[k]}: diisi nanti`);
    else r.willCreate.push(`${n} ${what[k]}${m.mode === "sample" ? " (data contoh)" : m.fileName ? ` dari ${m.fileName}` : ""}`);
  }
  return r;
}
