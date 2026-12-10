export type Hari = "Senin" | "Selasa" | "Rabu" | "Kamis" | "Jumat" | "Sabtu";
export type Siklus = "weekly" | "biweekly";
export type CallplanStatus = "Draft" | "Approved" | "Published";
export type AuditAction = "Import" | "Edit" | "Approve" | "Publish";

export interface Product { id: string; sku: string; name: string; category: string; uom: string; price: number }
/** code / coord / duration are the fields copied into the Mile Field Task Schedule template at Publish. */
export interface Outlet { id: string; code: string; name: string; hub: string; address: string; owner: string; coord: string; duration: number }
/** code = Mile Field vehicle tag (Kode Salesman) used for dispatch. */
export interface Salesman { id: string; code: string; name: string; hub: string; phone: string }

export interface CallplanLine { id: string; outletId: string; salesmanId: string; hari: Hari; siklus: Siklus }

export interface AuditEntry { at: string; by: string; action: AuditAction; note?: string }

export interface Callplan {
  id: string;
  hub: string;
  startDate: string; // YYYY-MM-DD
  endDate: string;
  status: CallplanStatus;
  fileName: string;
  lines: CallplanLine[];
  createdBy: string;
  createdAt: string;
  updatedBy: string;
  updatedAt: string;
  audit: AuditEntry[];
  /** Task Schedule payloads written at Publish (snapshot of master data at that moment). */
  published?: { at: string; schedules: TaskSchedulePayload[] };
}

/** Body of POST /task/schedule (MileApp API v3). Times are UTC. */
export interface TaskSchedulePayload {
  name: string;
  flow: string;
  hub: string;
  lineId: string;
  task: {
    title: string;
    kodeOutlet: string;
    namaOutlet: string;
    alamat: string;
    koordinat: string;
    durasi: number;
    kodeSalesman: string;
    startTime: string;
    endTime: string;
  };
  startTime: string;
  endTime: string;
  periode: "weekly" | "byDate";
  timeSchedules: { day?: string; date?: string; time: string }[];
  schedules: { day?: string; date?: string; time: string[] }[];
}

export type OppStage = "Prospek" | "Dijadwalkan" | "Negosiasi" | "Menang" | "Batal";
export interface Opportunity { id: string; name: string; outletName: string; salesmanId: string; value: number; stage: OppStage; nextFollowUp: string }

export interface DemoUser { id: string; name: string; role: string; perms: string[] }
