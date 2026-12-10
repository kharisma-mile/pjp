import type { Callplan, Hari, Outlet, Salesman, TaskSchedulePayload } from "@/data/types";
import { visitDates } from "@/lib/callplan";

/**
 * Publish = one Mile Field Task Schedule per callplan line, with a FULL task template,
 * the same way the Task Schedule web form fills it (riset 2026-12-09):
 * - the web form injects every outlet field from the Data Source; an API schedule with only
 *   kodeOutlet produces tasks with an empty title, so we write title + all outlet fields here;
 * - values in the template win over Data Source auto-fill, so kodeSalesman comes from the
 *   callplan line (the callplan is the source of truth, master outlet plotting is not touched);
 * - outlet fields are a snapshot of the master at Publish. Later master changes reach Mile Field
 *   only through the next cycle's callplan or a re-publish (PUT template).
 */

export const FLOW_NAME = "Kunjungan Outlet";
/** Task created 07:05 WIB; visit window 08:00–17:00 WIB. MileApp schedule times are UTC. */
export const TASK_AT_UTC = "00:05";
export const WINDOW_UTC = { start: "01:00", end: "10:00" };

const DAY: Record<Hari, string> = { Senin: "monday", Selasa: "tuesday", Rabu: "wednesday", Kamis: "thursday", Jumat: "friday", Sabtu: "saturday" };

export interface PublishIssue { lineId: string; message: string }

export function buildTaskSchedules(cp: Callplan, outlets: Outlet[], salesmen: Salesman[]): { schedules: TaskSchedulePayload[]; issues: PublishIssue[] } {
  const schedules: TaskSchedulePayload[] = [];
  const issues: PublishIssue[] = [];
  for (const l of cp.lines) {
    const o = outlets.find((x) => x.id === l.outletId);
    const sm = salesmen.find((x) => x.id === l.salesmanId);
    if (!o || !sm) { issues.push({ lineId: l.id, message: `Baris ${l.id}: ${!o ? "outlet" : "salesman"} tidak ada di master` }); continue; }
    if (!o.coord) issues.push({ lineId: l.id, message: `${o.name}: koordinat kosong, kunjungan tidak bisa dirute` });

    // weekly: native weekly schedule. biweekly: exact dates (weeks 1, 3, 5 from the cycle start),
    // so the result never depends on where Mile Field anchors a custom interval.
    const cyc: Pick<TaskSchedulePayload, "periode" | "timeSchedules" | "schedules"> = l.siklus === "weekly"
      ? { periode: "weekly", timeSchedules: [{ day: DAY[l.hari].slice(0, 3), time: TASK_AT_UTC }], schedules: [{ day: DAY[l.hari], time: [TASK_AT_UTC] }] }
      : (() => {
          const dates = visitDates(cp.startDate, cp.endDate, l.hari, l.siklus);
          return { periode: "byDate" as const, timeSchedules: dates.map((date) => ({ date, time: TASK_AT_UTC })), schedules: dates.map((date) => ({ date, time: [TASK_AT_UTC] })) };
        })();
    if (!cyc.schedules.length) { issues.push({ lineId: l.id, message: `${o.name} (${l.hari}, ${l.siklus}): tidak ada tanggal kunjungan dalam siklus` }); continue; }

    schedules.push({
      name: `${cp.id} ${o.code} ${l.hari} ${l.siklus}`,
      flow: FLOW_NAME,
      hub: cp.hub,
      lineId: l.id,
      task: {
        title: o.name,
        kodeOutlet: o.code,
        namaOutlet: o.name,
        alamat: o.address,
        koordinat: o.coord,
        durasi: o.duration,
        kodeSalesman: sm.code,
        startTime: WINDOW_UTC.start,
        endTime: WINDOW_UTC.end,
      },
      startTime: `${cp.startDate} 00:00`,
      endTime: `${cp.endDate} 23:59`,
      ...cyc,
    });
  }
  return { schedules, issues };
}

/** Request body as sent to POST /task/schedule (lineId is internal; flowId/hubId are resolved at send time). */
export const toRequestBody = ({ lineId: _l, hub: _h, ...rest }: TaskSchedulePayload) => rest;

export function downloadSchedulesJson(cp: Callplan, schedules: TaskSchedulePayload[]) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([JSON.stringify(schedules.map(toRequestBody), null, 2)], { type: "application/json" }));
  a.download = `task-schedule-${cp.id}.json`;
  a.click();
}
