// Forecast kunjungan PJP dari Task Schedule, meniru executor MileApp (web-api/tasks/04-schedule.md §5):
// weekly = hari cocok; custom = hari cocok dan floor(selisih sejak startTime / unit) % interval == 0.
import { ymdWib, type Outlet, type PjpData, type Salesman, type Schedule, type Task } from "./model";

export type VisitStatus = "Selesai" | "Dirute" | "Belum dirute" | "Terlewat" | "Tidak terbentuk" | "Rencana";
export type Risk = "Outlet tidak ada di master" | "Tanpa koordinat" | "Tanpa kode salesman" | "Salesman tanpa vehicle" | "Salesman cuti" | "Outlet dobel di hari yang sama";

export interface Visit {
  ymd: string;
  runAt: number;
  schedule: Schedule;
  outletCode: string;
  outlet?: Outlet;
  salesCode: string;
  task?: Task;
  status: VisitStatus;
  risks: Risk[];
}

export interface Forecast {
  now: number;
  today: string;
  dates: string[];
  visits: Visit[];
  extra: Task[]; // task di periode yang tidak punya rencana (extra call / manual)
  inactive: Schedule[];
}

const DAY_MS = 864e5;
const WEEKDAY = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
const hmMs = (hm: string) => { const [h, m] = hm.split(":").map(Number); return (h * 60 + (m || 0)) * 60e3; };
export const addDays = (ymd: string, n: number) => new Date(Date.parse(ymd + "T00:00:00Z") + n * DAY_MS).toISOString().slice(0, 10);
export const dateRange = (from: string, to: string) => { const out: string[] = []; for (let d = from; d <= to; d = addDays(d, 1)) out.push(d); return out; };
export const weekdayOf = (ymd: string) => new Date(ymd + "T00:00:00Z").getUTCDay();

function unitDiff(from: number, at: number, unit: Schedule["frequency"]) {
  if (unit === "monthly") { const a = new Date(from), b = new Date(at); return (b.getUTCFullYear() - a.getUTCFullYear()) * 12 + b.getUTCMonth() - a.getUTCMonth() - (b.getUTCDate() < a.getUTCDate() ? 1 : 0); }
  return Math.floor((at - from) / (unit === "weekly" ? 7 * DAY_MS : DAY_MS));
}

/** Tanggal kunjungan (WIB) yang dihasilkan satu schedule di rentang [from, to]. */
export function occurrences(s: Schedule, from: string, to: string): { ymd: string; runAt: number }[] {
  const out: { ymd: string; runAt: number }[] = [];
  for (const d of dateRange(addDays(from, -1), to)) {
    const day0 = Date.parse(d + "T00:00:00Z");
    for (const r of s.runs) {
      if (!r.time) continue;
      const wd = WEEKDAY[new Date(day0).getUTCDay()];
      let ok = false;
      if (s.periode === "byDate") ok = r.date === d;
      else if (s.periode === "daily") ok = true;
      else if (s.periode === "weekly") ok = r.day === wd;
      else if (s.periode === "monthly") ok = r.date ? Number(r.date.slice(-2)) === new Date(day0).getUTCDate() : r.day === wd;
      else if (s.periode === "custom") ok = !r.day || r.day === wd;
      if (!ok) continue;
      const runAt = day0 + hmMs(r.time);
      if (runAt < s.activeFrom || runAt > s.activeUntil || runAt < s.createdAt) continue;
      if (s.periode === "custom" && s.interval && unitDiff(s.activeFrom, runAt, s.frequency) % s.interval !== 0) continue;
      const ymd = ymdWib(s.winStart ? day0 + hmMs(s.winStart) : runAt);
      if (ymd >= from && ymd <= to) out.push({ ymd, runAt });
    }
  }
  return out;
}

export function buildForecast(data: PjpData, from: string, to: string, nowMs: number): Forecast {
  const now = nowMs;
  const today = ymdWib(now);
  const sales = new Map(data.salesmen.map((s) => [s.code, s]));
  const taskIdx = new Map<string, Task[]>();
  for (const t of data.tasks) if (t.ymd >= from && t.ymd <= to) { const k = `${t.outletCode}|${t.ymd}`; taskIdx.set(k, [...(taskIdx.get(k) ?? []), t]); }
  const used = new Set<string>();
  const visits: Visit[] = [];
  const inactive: Schedule[] = [];
  for (const s of data.schedules) {
    if (!s.isActive) { inactive.push(s); continue; }
    for (const o of occurrences(s, from, to)) {
      const outlet = data.outlets.get(s.outletCode);
      const task = (taskIdx.get(`${s.outletCode}|${o.ymd}`) ?? []).find((t) => !used.has(t.id));
      if (task) used.add(task.id);
      const salesCode = task?.salesCode || s.salesCode || outlet?.salesCode || "";
      let status: VisitStatus;
      if (task) status = task.status === "DONE" ? "Selesai" : task.end < now ? "Terlewat" : task.status === "ONGOING" ? "Dirute" : "Belum dirute";
      else status = o.runAt + 10 * 60e3 < now ? "Tidak terbentuk" : "Rencana";
      visits.push({ ymd: o.ymd, runAt: o.runAt, schedule: s, outletCode: s.outletCode, outlet, salesCode, task, status, risks: [] });
    }
  }
  // risiko, hanya relevan untuk kunjungan yang belum terjadi
  const dup = new Map<string, number>();
  for (const v of visits) dup.set(`${v.outletCode}|${v.ymd}`, (dup.get(`${v.outletCode}|${v.ymd}`) ?? 0) + 1);
  for (const v of visits) {
    const r: Risk[] = [];
    if (!v.outlet) r.push("Outlet tidak ada di master");
    else if (!v.outlet.coord) r.push("Tanpa koordinat");
    if (v.outlet && !v.salesCode) r.push("Tanpa kode salesman");
    const sm = sales.get(v.salesCode);
    if (v.salesCode && !sm) r.push("Salesman tanpa vehicle");
    if (sm && onLeave(data, sm, v.ymd)) r.push("Salesman cuti");
    if ((dup.get(`${v.outletCode}|${v.ymd}`) ?? 0) > 1) r.push("Outlet dobel di hari yang sama");
    v.risks = v.status === "Rencana" || v.status === "Belum dirute" ? r : [];
  }
  visits.sort((a, b) => a.ymd.localeCompare(b.ymd) || (a.task?.order ?? 999) - (b.task?.order ?? 999) || a.outletCode.localeCompare(b.outletCode));
  const extra = data.tasks.filter((t) => t.ymd >= from && t.ymd <= to && !used.has(t.id));
  return { now, today, dates: dateRange(from, to), visits, extra, inactive };
}

/** Maintenance memblok seluruh hari yang disentuh (kedua ujung termasuk). */
export function onLeave(data: PjpData, s: Salesman, ymd: string) {
  return data.maintenances.some((m) => m.vehicleId === s.vehicleId && ymdWib(m.from) <= ymd && ymdWib(m.to) >= ymd);
}

export const capacityMin = (s?: Salesman) => {
  if (!s) return 540;
  const [a, b] = [s.workStart, s.workEnd].map((x) => hmMs(x) / 60e3);
  return b > a ? b - a : 540;
};

export const DONE_LIKE: VisitStatus[] = ["Selesai"];
export const MISSED: VisitStatus[] = ["Terlewat", "Tidak terbentuk"];
export const FUTURE: VisitStatus[] = ["Rencana", "Belum dirute", "Dirute"];
