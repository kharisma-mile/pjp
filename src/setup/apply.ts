import type { SetupBackend } from "./backend";
import { CUSTOMER_FIELDS, PRODUCT_FIELDS, vehiclesFor, type MasterKind, type SetupState, type WizardInput } from "./model";

export interface ApplyResult {
  ok: boolean;
  /** Which part failed, so the operator is told what to fix rather than "setup failed". */
  failedAt?: "dataType" | MasterKind;
  message?: string;
  /** Everything done so far. Saved even on failure, so a retry adopts instead of duplicating. */
  setup: SetupState;
}

const messageOf = (e: unknown) => (e instanceof Error ? e.message : String(e));

/**
 * The single write, run on Finish. Order matters: rows need their data type, and vehicles need the
 * salesman users they are assigned to.
 */
export async function applySetup(be: SetupBackend, existing: SetupState | null, input: WizardInput, by: string): Promise<ApplyResult> {
  const setup: SetupState = { ...(existing ?? { step: "review" }), counts: { ...(existing?.counts ?? {}) } };
  const done = async (r: Omit<ApplyResult, "setup">): Promise<ApplyResult> => { await be.saveSetup(setup); return { ...r, setup }; };

  try {
    setup.productDataTypeId = await be.ensureDataType(input.productDataTypeName, input.productDataTypeId || undefined, PRODUCT_FIELDS);
    setup.customerDataTypeId = await be.ensureDataType(input.customerDataTypeName, input.customerDataTypeId || undefined, CUSTOMER_FIELDS);
  } catch (e) {
    return done({ ok: false, failedAt: "dataType", message: messageOf(e) });
  }

  const m = input.master;
  const steps: [MasterKind, () => Promise<{ created: number; updated: number }>][] = [
    ["product", () => be.upsertProducts(setup.productDataTypeId!, m.product.rows)],
    ["salesman", () => be.ensureSalesmen(m.salesman.rows)],
    ["customer", () => be.upsertCustomers(setup.customerDataTypeId!, m.customer.rows)],
    ["vehicle", () => be.ensureVehicles(m.vehicle.mode === "auto" ? vehiclesFor(m.salesman.rows) : m.vehicle.rows)],
  ];
  for (const [kind, run] of steps) {
    if (m[kind].mode === "later") continue;
    if (m[kind].mode === "existing") { setup.counts![kind] = m[kind].rows.length; continue; }
    try {
      const r = await run();
      setup.counts![kind] = r.created + r.updated;
    } catch (e) {
      return done({ ok: false, failedAt: kind, message: messageOf(e) });
    }
  }

  setup.step = "done";
  setup.completedAt = new Date().toISOString();
  setup.completedBy = by;
  return done({ ok: true });
}
