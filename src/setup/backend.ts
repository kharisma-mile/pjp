/**
 * Everything the wizard writes goes through this interface, so the wizard and applySetup do not
 * know where data lives. The POC passes a local implementation (store.tsx). The plugin passes
 * one built on the host's `http` (usePluginHost):
 *
 * | Method           | Plugin implementation                                                  |
 * |------------------|------------------------------------------------------------------------|
 * | permissions      | GET /permissions (names), as png-order-import SetupPage                |
 * | listDataTypes    | GET /api/v4/data-types?limit=-1                                        |
 * | ensureDataType   | SDK ensureDataType (POST /api/v4/data-type, adopt by name)             |
 * | upsertData       | GET /api/v4/data?dataTypeId=&dataId= then POST / PUT /api/v4/data      |
 * | ensureSalesmen   | users by email: GET /users, invite (permission `invite`, role field)   |
 * | ensureVehicles   | GET /vehicles?hubId=, POST /vehicle {name, hubId, tags:[kode], assignee}|
 * | load/saveSetup   | configApi.load() / configApi.patch({ setup })                          |
 *
 * Every method adopts what exists instead of creating a second one, so a re-run is safe.
 */
import type { DataTypeField, DataTypeSummary, MasterRows, SetupState } from "./model";
import type { LiveMaster } from "@/lib/mile-master";

export interface UpsertResult { created: number; updated: number }

export interface SetupBackend {
  permissions(): Promise<Set<string>>;
  listDataTypes(): Promise<DataTypeSummary[]>;
  /** Adopts `adoptId` when given, else finds by name, else creates. Returns the id. */
  ensureDataType(name: string, adoptId: string | undefined, fields: DataTypeField[]): Promise<string>;
  upsertProducts(dataTypeId: string, rows: MasterRows["product"]): Promise<UpsertResult>;
  upsertCustomers(dataTypeId: string, rows: MasterRows["customer"]): Promise<UpsertResult>;
  ensureSalesmen(rows: MasterRows["salesman"]): Promise<UpsertResult>;
  ensureVehicles(rows: MasterRows["vehicle"]): Promise<UpsertResult>;
  /** Codes already known, for cross-sheet checks before anything is written. */
  salesCodes(): Promise<string[]>;
  /** Rows already in the org for the chosen data sources (live backend only). */
  preview?(ids: { productDataTypeId?: string; customerDataTypeId?: string }): Promise<LiveMaster>;
  loadSetup(): Promise<SetupState | null>;
  saveSetup(s: SetupState): Promise<void>;
}
