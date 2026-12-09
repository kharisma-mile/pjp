// Model PJP yang dibentuk dari data mentah API MileApp (Task Schedule, Data Source, Vehicle, Task).
// Semua tanggal "ymd" = tanggal WIB (UTC+7). Waktu mentah API = UTC.

export interface RawBundle {
  capturedAt?: string;
  hub: { _id: string; name: string };
  flow: { _id: string; name: string; pages?: any[]; configurations?: any[] };
  schedules: any[];
  outlets: any[];
  vehicles: any[];
  maintenances: any[];
  tasks: any[];
  routingSchedules: any[];
}

export type Periode = "daily" | "weekly" | "monthly" | "byDate" | "custom";

export interface Schedule {
  id: string;
  name: string;
  periode: Periode;
  frequency?: "daily" | "weekly" | "monthly";
  interval?: number;
  activeFrom: number; // ms UTC
  activeUntil: number;
  createdAt: number; // run sebelum schedule dibuat tidak pernah terjadi
  runs: { day?: string; date?: string; time: string }[]; // time "HH:mm" UTC
  outletCode: string;
  salesCode: string; // kode salesman di template (menang atas master outlet)
  winStart?: string; // "HH:mm" UTC, jendela harian task
  winEnd?: string;
  isActive: boolean;
  lastRun?: { status: string; at?: string };
  freq: string; // F4 / F2 / F1 / Harian / Tanggal / lainnya
}

export interface Outlet {
  code: string;
  name: string;
  address: string;
  coord: string;
  salesCode: string;
  duration: number; // menit
  kanal?: string;
}

export interface Salesman {
  code: string;
  email: string;
  name: string;
  vehicleId: string;
  active: boolean;
  workStart: string; // "HH:mm"
  workEnd: string;
}

export interface Maintenance { vehicleId: string; from: number; to: number; notes?: string }

export interface Task {
  id: string;
  outletCode: string;
  salesCode: string;
  assignee: string;
  status: "UNASSIGNED" | "ONGOING" | "DONE" | string;
  start: number;
  end: number;
  ymd: string;
  order?: number;
  eta?: string;
  fromScheduler: boolean;
}

export interface PjpData {
  source: "live" | "snapshot";
  capturedAt?: string;
  hubName: string;
  flowName: string;
  schedules: Schedule[];
  outlets: Map<string, Outlet>;
  salesmen: Salesman[];
  maintenances: Maintenance[];
  tasks: Task[];
  routing: { name: string; at?: string; lastRun?: any }[];
}

const DAY: Record<string, string> = { sun: "sunday", mon: "monday", tue: "tuesday", wed: "wednesday", thu: "thursday", fri: "friday", sat: "saturday" };
const longDay = (d: string) => DAY[d?.slice(0, 3).toLowerCase()] ?? d?.toLowerCase();
export const parseUtc = (s?: string): number => {
  if (!s) return NaN;
  if (/[zZ]|[+-]\d\d:?\d\d$/.test(s)) return Date.parse(s);
  return Date.parse(s.replace(" ", "T") + (s.length <= 10 ? "T00:00:00Z" : s.length <= 16 ? ":00Z" : "Z"));
};
export const ymdWib = (ms: number) => new Date(ms + 7 * 3600e3).toISOString().slice(0, 10);

/** Kolom master outlet untuk tiap peran, dibaca dari flow: komponen initial page (routeAs) -> mapping Data Source. */
function outletColumns(flow: RawBundle["flow"]) {
  const comps: any[] = flow.pages?.[0]?.components ?? [];
  const ds = flow.configurations?.find((c: any) => c.id === "dataSource")?.list?.[0]?.fields ?? [];
  const colOf = (compId?: string) => ds.find((f: any) => f.componentId === compId)?.id ?? compId;
  const byRoute = (r: string) => comps.find((c) => c.routeAs === r)?.id;
  const key = ds.find((f: any) => f.primaryKey);
  return {
    keyComp: key?.componentId ?? "kodeOutlet",
    keyCol: key?.id ?? "dataId",
    comps: { name: byRoute("VisitName"), address: byRoute("Address"), coord: byRoute("Coordinate"), duration: byRoute("VisitDuration"), tag: byRoute("Tag") },
    cols: { name: colOf(byRoute("VisitName")), address: colOf(byRoute("Address")), coord: colOf(byRoute("Coordinate")), duration: colOf(byRoute("VisitDuration")), tag: colOf(byRoute("Tag")) },
  };
}

function freqLabel(s: any) {
  if (s.periode === "weekly") return "F4";
  if (s.periode === "custom" && s.frequency === "weekly") return s.interval === 2 ? "F2" : s.interval === 4 ? "F1" : `${s.interval} minggu`;
  if (s.periode === "daily") return "Harian";
  if (s.periode === "byDate") return "Tanggal";
  return s.periode ?? "lainnya";
}

export function normalize(raw: RawBundle, source: PjpData["source"]): PjpData {
  const m = outletColumns(raw.flow);
  const schedules: Schedule[] = raw.schedules.filter((s) => !s.isDeleted).map((s) => {
    const runs: Schedule["runs"] = [];
    for (const x of s.schedules ?? []) for (const t of x.time ?? []) runs.push({ day: x.day ? longDay(x.day) : undefined, date: x.date, time: t });
    if (!runs.length) for (const x of s.timeSchedules ?? []) {
      if (typeof x === "string") { const [d, t] = x.split(" "); runs.push(/^\d{4}-/.test(d) ? { date: d, time: t } : t ? { day: longDay(d), time: t } : { time: d }); }
      else runs.push({ day: x.day ? longDay(x.day) : undefined, date: x.date, time: x.time });
    }
    return {
      id: s._id, name: s.name, periode: s.periode, frequency: s.frequency, interval: Number(s.interval) || undefined,
      activeFrom: parseUtc(s.startTime), activeUntil: parseUtc(s.endTime), createdAt: parseUtc(s.createdTime) || 0, runs,
      outletCode: s.task?.[m.keyComp] ?? s.task?.content?.[m.keyComp] ?? "",
      salesCode: String(s.task?.[m.comps.tag ?? ""] ?? ""),
      winStart: s.task?.startTime, winEnd: s.task?.endTime,
      isActive: s.isActive !== false,
      lastRun: s.logExecuted?.status ? { status: s.logExecuted.status, at: s.logExecuted.lastExecute } : undefined,
      freq: freqLabel(s),
    };
  });
  const outlets = new Map<string, Outlet>();
  for (const o of raw.outlets) {
    const code = o[m.keyCol] ?? o.dataId;
    if (!code) continue;
    outlets.set(code, { code, name: o[m.cols.name ?? ""] ?? o.namaOutlet ?? code, address: o[m.cols.address ?? ""] ?? "", coord: o[m.cols.coord ?? ""] ?? "",
      salesCode: String(o[m.cols.tag ?? ""] ?? ""), duration: Number(o[m.cols.duration ?? ""]) || 0, kanal: o.kanal });
  }
  const salesmen: Salesman[] = raw.vehicles.flatMap((v) => (v.tags?.length ? v.tags : [v.name]).map((tag: string) => ({
    code: tag, email: v.assignee ?? "", name: String(v.name ?? tag).replace(new RegExp(`^${tag}\\s*`), "") || tag, vehicleId: v._id,
    active: v.isActive !== false, workStart: v.workingTime?.startTime ?? "08:00", workEnd: v.workingTime?.endTime ?? "17:00",
  }))).sort((a, b) => a.code.localeCompare(b.code));
  const tasks: Task[] = raw.tasks.filter((t) => !t.isDeleted).map((t) => {
    const start = parseUtc(t.startTime);
    return { id: t._id, outletCode: t[m.keyComp] ?? "", salesCode: String(t[m.comps.tag ?? ""] ?? ""), assignee: t.assignee?.[0] ?? "", status: t.status,
      start, end: parseUtc(t.endTime), ymd: ymdWib(start), order: t.routePlannedOrder ?? undefined, eta: t.eta ?? undefined, fromScheduler: t.createdFrom === "SCHEDULER" };
  });
  return {
    source, capturedAt: raw.capturedAt, hubName: raw.hub.name, flowName: raw.flow.name, schedules, outlets, salesmen, tasks,
    maintenances: raw.maintenances.map((x) => ({ vehicleId: x.vehicleId, from: parseUtc(x.startTime), to: parseUtc(x.endTime), notes: x.notes ?? undefined })),
    routing: raw.routingSchedules.map((r) => ({ name: r.name, at: r.schedules?.[0]?.time?.[0], lastRun: r.logExecuted })),
  };
}
