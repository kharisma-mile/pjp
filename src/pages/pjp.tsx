import { useCallback, useEffect, useMemo, useState } from "react";
import { AlertTriangle, CalendarClock, CheckCircle2, ChevronLeft, ChevronRight, Download, Link2, LogOut, MapPinned, RefreshCw, Route, Store, XCircle } from "lucide-react";
import { PageHeader } from "@/components/page-header";
import { StatCard } from "@/components/stat-card";
import { Button } from "@/components/ui/button";
import { Badge, badgeVariants, type BadgeProps } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { cn } from "@/lib/utils";
import { useApp } from "@/store/app-store";
import { normalize, ymdWib, type PjpData, type RawBundle, type Salesman } from "@/lib/pjp/model";
import { addDays, buildForecast, capacityMin, MISSED, onLeave, weekdayOf, type Forecast, type Visit, type VisitStatus } from "@/lib/pjp/forecast";
import { defaultHub, listHubs, listOrgs, loadLive, loadSnapshot, login, session, switchOrg, type OrgChoice } from "@/lib/pjp/api";
import { clearMileContext } from "@/lib/mile-context";

type Mode = "week" | "4w" | "month";
const MODES: { v: Mode; l: string }[] = [{ v: "week", l: "1 minggu" }, { v: "4w", l: "4 minggu" }, { v: "month", l: "Bulan" }];
const HARI = ["Min", "Sen", "Sel", "Rab", "Kam", "Jum", "Sab"];
const BULAN = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];
const dmy = (ymd: string) => `${Number(ymd.slice(8))} ${BULAN[Number(ymd.slice(5, 7)) - 1]}`;
const dmyFull = (ymd: string) => `${dmy(ymd)} ${ymd.slice(0, 4)}`;
const NO_SALES = "(tanpa salesman)";

const STATUS_TONE: Record<VisitStatus, BadgeProps["variant"]> = {
  Selesai: "success", Dirute: "info", "Belum dirute": "warning", Terlewat: "danger", "Tidak terbentuk": "danger", Rencana: "neutral",
};

function period(anchor: string, mode: Mode): [string, string] {
  if (mode === "month") { const f = anchor.slice(0, 8) + "01"; const n = new Date(Date.parse(f + "T00:00:00Z")); n.setUTCMonth(n.getUTCMonth() + 1); return [f, addDays(n.toISOString().slice(0, 10), -1)]; }
  const mon = addDays(anchor, -((weekdayOf(anchor) + 6) % 7));
  return [mon, addDays(mon, mode === "week" ? 6 : 27)];
}
function shift(anchor: string, mode: Mode, dir: number) {
  if (mode === "month") { const d = new Date(Date.parse(anchor.slice(0, 8) + "01T00:00:00Z")); d.setUTCMonth(d.getUTCMonth() + dir); return d.toISOString().slice(0, 10); }
  return addDays(anchor, dir * (mode === "week" ? 7 : 28));
}

interface Live { token: string; hubId: string; hubs: { id: string; name: string }[] }

export function PjpPage() {
  const { toast } = useApp();
  const [raw, setRaw] = useState<RawBundle | null>(null);
  const [source, setSource] = useState<"snapshot" | "live">("snapshot");
  const [live, setLive] = useState<Live | null>(null);
  const [loading, setLoading] = useState<string | null>("Memuat data");
  const [error, setError] = useState<string | null>(null);
  const [mode, setMode] = useState<Mode>("4w");
  const [anchor, setAnchor] = useState<string | null>(null);
  const [salesFilter, setSalesFilter] = useState("all");
  const [cell, setCell] = useState<{ sales: string; ymd: string } | null>(null);
  const [connectOpen, setConnectOpen] = useState(false);
  // A token already in this tab (custom module or earlier connect): go live without asking.
  const [autoDone, setAutoDone] = useState(() => !session.get());
  useEffect(() => {
    if (autoDone) return;
    const token = session.get();
    setLoading("Menghubungkan MileApp");
    (async () => {
      const hubs = await listHubs(token);
      const hubId = await defaultHub(token, hubs);
      if (!hubId) throw new Error("Organisasi ini belum punya hub");
      setLive({ token, hubId, hubs });
    })().catch((e) => { setError(e.message); if (e.status === 401) clearMileContext(); setLoading(null); }).finally(() => setAutoDone(true));
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const data: PjpData | null = useMemo(() => (raw ? normalize(raw, source) : null), [raw, source]);
  const nowMs = useMemo(() => (source === "snapshot" && raw?.capturedAt ? Date.parse(raw.capturedAt) : Date.now()), [raw, source]);
  const today = ymdWib(nowMs);
  const cur = anchor ?? today;
  const [from, to] = period(cur, mode);

  // data per periode: snapshot sekali; live dimuat ulang tiap periode / hub berubah
  const loadLivePeriod = useCallback(async (l: Live, f: string, t: string) => {
    setError(null);
    try { setRaw(await loadLive(l.token, l.hubId, f, t, undefined, (s) => setLoading(s))); setSource("live"); }
    catch (e: any) { setError(e.message); if (e.status === 401) { clearMileContext(); setLive(null); } }
    finally { setLoading(null); }
  }, []);
  useEffect(() => {
    if (live) { void loadLivePeriod(live, from, to); return; }
    if (!autoDone) return;
    setLoading("Memuat snapshot"); setError(null);
    loadSnapshot().then((r) => { setRaw(r); setSource("snapshot"); }).catch((e) => setError(e.message)).finally(() => setLoading(null));
  }, [live, autoDone, live ? from : "", live ? to : ""]); // eslint-disable-line react-hooks/exhaustive-deps

  const fc: Forecast | null = useMemo(() => (data ? buildForecast(data, from, to, nowMs) : null), [data, from, to, nowMs]);

  const rows = useMemo(() => {
    if (!data || !fc) return [] as { code: string; sm?: Salesman }[];
    const r: { code: string; sm?: Salesman }[] = data.salesmen.map((sm) => ({ code: sm.code, sm }));
    const known = new Set(r.map((x) => x.code));
    const unknown = new Set(fc.visits.filter((v) => !known.has(v.salesCode)).map((v) => v.salesCode || NO_SALES));
    for (const c of unknown) r.push({ code: c });
    return salesFilter === "all" ? r : r.filter((x) => x.code === salesFilter);
  }, [data, fc, salesFilter]);

  const visits = useMemo(() => (fc ? fc.visits.filter((v) => salesFilter === "all" || (v.salesCode || NO_SALES) === salesFilter) : []), [fc, salesFilter]);
  const cellVisits = (sales: string, ymd: string) => visits.filter((v) => (v.salesCode || NO_SALES) === sales && v.ymd === ymd);

  if (!data || !fc) {
    return (
      <div className="space-y-4">
        <PageHeader title="PJP" subtitle="Forecast kunjungan dari Task Schedule MileApp" />
        {loading && <p className="text-sm text-muted-foreground">{loading}…</p>}
        {error && <ErrorBox msg={error} onConnect={() => setConnectOpen(true)} />}
        <ConnectDialog open={connectOpen} onOpenChange={setConnectOpen} onDone={(l) => { setLive(l); setAnchor(null); }} />
      </div>
    );
  }

  const due = visits.filter((v) => v.ymd <= today && v.status !== "Rencana" && v.status !== "Dirute" && v.status !== "Belum dirute");
  const done = visits.filter((v) => v.status === "Selesai").length;
  const missed = visits.filter((v) => MISSED.includes(v.status)).length;
  const risky = visits.filter((v) => v.risks.length);
  const byFreq = Object.entries(visits.reduce<Record<string, number>>((a, v) => ((a[v.schedule.freq] = (a[v.schedule.freq] ?? 0) + 1), a), {})).sort().map(([k, n]) => `${k} ${n}`).join(" · ");
  const extra = fc.extra.filter((t) => salesFilter === "all" || (t.salesCode || NO_SALES) === salesFilter);

  const exportCsv = () => {
    const head = ["Tanggal", "Salesman", "Kode Outlet", "Nama Outlet", "Frekuensi", "Status", "Urutan", "ETA", "Risiko", "Task Schedule"];
    const lines = visits.map((v) => [v.ymd, v.salesCode, v.outletCode, v.outlet?.name ?? "", v.schedule.freq, v.status, v.task?.order ?? "", v.task?.eta ?? "", v.risks.join("; "), v.schedule.name]);
    const csv = [head, ...lines].map((r) => r.map((x) => `"${String(x).replace(/"/g, '""')}"`).join(",")).join("\n");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob(["﻿" + csv], { type: "text/csv" }));
    a.download = `pjp-${data.hubName.replace(/\s+/g, "-")}-${from}-${to}.csv`;
    a.click();
  };

  return (
    <div className="space-y-4">
      <PageHeader
        title="PJP"
        subtitle={<span className="flex flex-wrap items-center gap-2">
          Forecast kunjungan dari Task Schedule MileApp · {data.hubName} · flow {data.flowName}
          {source === "snapshot" ? <span className={badgeVariants({ variant: "warning" })}>Snapshot {fmtStamp(raw?.capturedAt)}</span> : <span className={badgeVariants({ variant: "success" })}>Live · {fmtStamp(raw?.capturedAt)}</span>}
        </span>}
        action={<>
          {live ? <>
            <select value={live.hubId} onChange={(e) => { setLive({ ...live, hubId: e.target.value }); setSalesFilter("all"); }} className="h-[38px] rounded-md border border-input bg-background px-2 text-sm">
              {live.hubs.map((h) => <option key={h.id} value={h.id}>{h.name}</option>)}
            </select>
            <Button variant="outline" disabled={!!loading} onClick={() => loadLivePeriod(live, from, to)}><RefreshCw className={cn(loading && "animate-spin")} /> Muat ulang</Button>
            <Button variant="ghost" onClick={() => { clearMileContext(); setLive(null); setAnchor(null); toast({ tone: "info", title: "Kembali ke snapshot" }); }}><LogOut /> Putuskan</Button>
          </> : <Button variant="outline" onClick={() => setConnectOpen(true)}><Link2 /> Hubungkan MileApp</Button>}
          <Button variant="outline" onClick={exportCsv}><Download /> Export CSV</Button>
        </>}
      />
      {error && <ErrorBox msg={error} onConnect={() => setConnectOpen(true)} />}

      <div className="flex flex-wrap items-center gap-2">
        <div className="flex items-center rounded-md border border-input bg-background">
          <button className="px-2 py-2 hover:bg-muted" onClick={() => setAnchor(shift(cur, mode, -1))} aria-label="Periode sebelumnya"><ChevronLeft className="h-4 w-4" /></button>
          <span className="min-w-[190px] px-2 text-center text-sm font-medium">{dmyFull(from)} – {dmyFull(to)}</span>
          <button className="px-2 py-2 hover:bg-muted" onClick={() => setAnchor(shift(cur, mode, 1))} aria-label="Periode berikutnya"><ChevronRight className="h-4 w-4" /></button>
        </div>
        <Button variant="outline" size="sm" onClick={() => setAnchor(null)}>Hari ini</Button>
        <div className="flex rounded-md border border-input bg-background p-0.5">
          {MODES.map((m) => <button key={m.v} onClick={() => setMode(m.v)} className={cn("rounded px-3 py-1.5 text-sm", mode === m.v ? "bg-accent font-medium text-accent-foreground" : "text-muted-foreground hover:text-foreground")}>{m.l}</button>)}
        </div>
        <select value={salesFilter} onChange={(e) => setSalesFilter(e.target.value)} className="h-[34px] rounded-md border border-input bg-background px-2 text-sm">
          <option value="all">Semua salesman</option>
          {data.salesmen.map((s) => <option key={s.code} value={s.code}>{s.code} · {s.name}</option>)}
        </select>
        {loading && <span className="text-xs text-muted-foreground">{loading}…</span>}
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
        <StatCard label="Rencana kunjungan" value={String(visits.length)} hint={byFreq || "—"} icon={CalendarClock} />
        <StatCard label="Selesai / jatuh tempo" value={`${done} / ${due.length}`} hint={due.length ? `${Math.round((done / due.length) * 100)}% kepatuhan` : "Belum ada yang jatuh tempo"} icon={CheckCircle2} tone="success" />
        <StatCard label="Terlewat / tidak terbentuk" value={String(missed)} hint="Kunjungan rencana yang tidak terlaksana" icon={XCircle} tone="danger" />
        <StatCard label="Berisiko" value={String(risky.length)} hint="Akan di-drop atau tidak dirute" icon={AlertTriangle} tone="warning" />
        <StatCard label="Di luar PJP" value={String(extra.length)} hint="Task tanpa jadwal PJP (extra call)" icon={Store} tone="orange" />
      </div>

      <Tabs defaultValue="matrix">
        <TabsList>
          <TabsTrigger value="matrix">Salesman × tanggal</TabsTrigger>
          <TabsTrigger value="outlet">Per outlet</TabsTrigger>
          <TabsTrigger value="warn">Peringatan ({risky.length + fc.inactive.length + extra.length})</TabsTrigger>
          <TabsTrigger value="source">Sumber data</TabsTrigger>
        </TabsList>
        <TabsContent value="matrix"><Matrix rows={rows} dates={fc.dates} today={today} data={data} cellVisits={cellVisits} onOpen={(sales, ymd) => setCell({ sales, ymd })} /></TabsContent>
        <TabsContent value="outlet"><OutletTable visits={visits} today={today} /></TabsContent>
        <TabsContent value="warn"><Warnings risky={risky} fc={fc} extra={extra} /></TabsContent>
        <TabsContent value="source"><SourceInfo data={data} raw={raw!} source={source} /></TabsContent>
      </Tabs>

      <CellDialog cell={cell} onClose={() => setCell(null)} visits={cell ? cellVisits(cell.sales, cell.ymd) : []} sm={data.salesmen.find((s) => s.code === cell?.sales)} data={data} />
      <ConnectDialog open={connectOpen} onOpenChange={setConnectOpen} onDone={(l) => { setLive(l); setAnchor(null); setSalesFilter("all"); }} />
    </div>
  );
}

const fmtStamp = (iso?: string) => { if (!iso) return ""; const w = new Date(Date.parse(iso) + 7 * 3600e3).toISOString(); return `${dmy(w.slice(0, 10))} ${w.slice(11, 16)} WIB`; };

function ErrorBox({ msg, onConnect }: { msg: string; onConnect: () => void }) {
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-md bg-[#FAE5E7] px-3 py-2 text-sm text-[#68121A]">
      <AlertTriangle className="h-4 w-4" /> {msg}
      <button className="ml-auto underline" onClick={onConnect}>Hubungkan ulang</button>
    </div>
  );
}

function Matrix({ rows, dates, today, data, cellVisits, onOpen }: {
  rows: { code: string; sm?: Salesman }[]; dates: string[]; today: string; data: PjpData;
  cellVisits: (s: string, d: string) => Visit[]; onOpen: (s: string, d: string) => void;
}) {
  return (
    <Card>
      <div className="mile-scroll overflow-x-auto">
        <table className="w-full border-separate border-spacing-0 text-sm">
          <thead>
            <tr>
              <th className="sticky left-0 z-10 min-w-[170px] border-b border-border bg-background px-3 py-2 text-left text-xs font-semibold text-muted-foreground">Salesman</th>
              {dates.map((d) => (
                <th key={d} className={cn("min-w-[64px] border-b border-border px-1 py-2 text-center text-xs font-medium", d === today ? "bg-accent text-accent-foreground" : weekdayOf(d) === 0 ? "bg-muted text-muted-foreground" : "text-muted-foreground")}>
                  <div>{HARI[weekdayOf(d)]}</div><div className="font-semibold text-foreground">{dmy(d)}</div>
                </th>
              ))}
              <th className="min-w-[80px] border-b border-border px-2 py-2 text-right text-xs font-semibold text-muted-foreground">Total</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(({ code, sm }) => {
              const cap = capacityMin(sm);
              let total = 0;
              return (
                <tr key={code}>
                  <td className="sticky left-0 z-10 border-b border-border bg-background px-3 py-2">
                    <p className="font-medium">{code}{sm ? ` · ${sm.name}` : ""}</p>
                    <p className="text-xs text-muted-foreground">{sm ? `${sm.email} · ${sm.workStart}–${sm.workEnd}` : code === NO_SALES ? "Outlet tanpa kode salesman" : "Tidak ada vehicle bertag ini"}</p>
                  </td>
                  {dates.map((d) => {
                    const vs = cellVisits(code, d);
                    total += vs.length;
                    const leave = sm ? onLeave(data, sm, d) : false;
                    const min = vs.reduce((n, v) => n + (v.outlet?.duration ?? 0), 0);
                    const past = d < today;
                    const doneN = vs.filter((v) => v.status === "Selesai").length;
                    const missN = vs.filter((v) => MISSED.includes(v.status)).length;
                    const risk = vs.some((v) => v.risks.length);
                    const load = min / cap;
                    const bg = !vs.length ? "" : past || d === today ? (missN ? "bg-[#FAE5E7]" : doneN === vs.length ? "bg-[#D8F8E9]" : "bg-accent/60")
                      : load > 0.9 ? "bg-[#FFF4D1]" : load > 0.5 ? "bg-accent" : "bg-accent/50";
                    return (
                      <td key={d} className={cn("border-b border-l border-border p-0.5 text-center align-top", weekdayOf(d) === 0 && "bg-muted/60", d === today && "ring-1 ring-inset ring-primary/40")}>
                        {leave ? <div className="rounded bg-[repeating-linear-gradient(45deg,#E8E8E8_0,#E8E8E8_4px,transparent_4px,transparent_8px)] px-1 py-1.5 text-[11px] font-medium text-muted-foreground">Cuti{vs.length ? ` · ${vs.length}` : ""}</div> : null}
                        {!leave && vs.length > 0 && (
                          <button onClick={() => onOpen(code, d)} className={cn("w-full rounded px-1 py-1 text-left transition-shadow hover:shadow", bg)} title={`${vs.length} kunjungan · ${min} menit dari ${cap}`}>
                            <div className="flex items-center justify-between gap-1">
                              <span className="text-sm font-bold">{past || d === today ? `${doneN}/${vs.length}` : vs.length}</span>
                              {risk && <AlertTriangle className="h-3 w-3 text-[#9E7700]" />}
                            </div>
                            <div className="mt-0.5 h-1 rounded bg-white/70"><div className={cn("h-1 rounded", load > 0.9 ? "bg-[#FFC105]" : "bg-primary")} style={{ width: `${Math.min(100, load * 100)}%` }} /></div>
                            <div className="mt-0.5 text-[10px] text-muted-foreground">{min} mnt</div>
                          </button>
                        )}
                      </td>
                    );
                  })}
                  <td className="border-b border-l border-border px-2 text-right font-semibold">{total}</td>
                </tr>
              );
            })}
            {!rows.length && <tr><td colSpan={dates.length + 2} className="px-3 py-8 text-center text-muted-foreground">Belum ada salesman (vehicle) di hub ini.</td></tr>}
          </tbody>
        </table>
      </div>
      <div className="flex flex-wrap gap-x-4 gap-y-1 border-t border-border px-3 py-2 text-xs text-muted-foreground">
        <Legend cls="bg-accent/50" l="Rencana (angka = jumlah kunjungan)" /><Legend cls="bg-[#FFF4D1]" l="Padat (>90% jam kerja)" />
        <Legend cls="bg-[#D8F8E9]" l="Hari lalu: semua selesai (selesai/rencana)" /><Legend cls="bg-[#FAE5E7]" l="Ada yang terlewat" />
        <span className="flex items-center gap-1"><AlertTriangle className="h-3 w-3 text-[#9E7700]" /> Berisiko</span>
        <span>Menit = total durasi kunjungan, belum termasuk perjalanan.</span>
      </div>
    </Card>
  );
}
const Legend = ({ cls, l }: { cls: string; l: string }) => <span className="flex items-center gap-1"><span className={cn("h-3 w-3 rounded-sm border border-border", cls)} />{l}</span>;

function CellDialog({ cell, onClose, visits, sm, data }: { cell: { sales: string; ymd: string } | null; onClose: () => void; visits: Visit[]; sm?: Salesman; data: PjpData }) {
  if (!cell) return null;
  const min = visits.reduce((n, v) => n + (v.outlet?.duration ?? 0), 0);
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-3xl">
        <DialogHeader>
          <DialogTitle>{cell.sales}{sm ? ` · ${sm.name}` : ""} · {HARI[weekdayOf(cell.ymd)]}, {dmyFull(cell.ymd)}</DialogTitle>
          <DialogDescription>{visits.length} kunjungan · {min} menit kunjungan dari {capacityMin(sm)} menit jam kerja{sm && onLeave(data, sm, cell.ymd) ? " · salesman cuti" : ""}</DialogDescription>
        </DialogHeader>
        <div className="space-y-2 px-6 py-4">
        <div className="mile-scroll max-h-[60vh] overflow-y-auto">
          <Table>
            <TableHeader><TableRow><TableHead className="w-12">Urut</TableHead><TableHead>Outlet</TableHead><TableHead>Frek</TableHead><TableHead>ETA</TableHead><TableHead>Status</TableHead></TableRow></TableHeader>
            <TableBody>
              {visits.map((v, i) => (
                <TableRow key={v.schedule.id + v.ymd + i}>
                  <TableCell>{v.task?.order ?? "—"}</TableCell>
                  <TableCell>
                    <p className="font-medium">{v.outlet?.name ?? v.outletCode}</p>
                    <p className="text-xs text-muted-foreground">{v.outletCode} · {v.outlet?.address || "alamat kosong"} · {v.outlet?.duration ?? 0} mnt</p>
                    {v.risks.map((r) => <p key={r} className="flex items-center gap-1 text-xs text-[#9E7700]"><AlertTriangle className="h-3 w-3" />{r}</p>)}
                  </TableCell>
                  <TableCell>{v.schedule.freq}</TableCell>
                  <TableCell>{v.task?.eta?.slice(0, 5) ?? "—"}</TableCell>
                  <TableCell><Badge variant={STATUS_TONE[v.status]}>{v.status}</Badge>{v.task?.assignee && <p className="mt-0.5 text-[11px] text-muted-foreground">{v.task.assignee}</p>}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
        <p className="text-xs text-muted-foreground">Urutan dan ETA muncul setelah Routing Schedule hari itu berjalan dan men-dispatch kunjungan.</p>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function OutletTable({ visits, today }: { visits: Visit[]; today: string }) {
  const [q, setQ] = useState("");
  const groups = useMemo(() => {
    const m = new Map<string, Visit[]>();
    for (const v of visits) m.set(v.outletCode, [...(m.get(v.outletCode) ?? []), v]);
    return [...m.entries()].sort((a, b) => (a[1][0].salesCode + a[0]).localeCompare(b[1][0].salesCode + b[0]));
  }, [visits]);
  const shown = groups.filter(([code, vs]) => !q || (code + (vs[0].outlet?.name ?? "")).toLowerCase().includes(q.toLowerCase()));
  return (
    <Card>
      <div className="p-3"><Input placeholder="Cari kode / nama outlet" value={q} onChange={(e) => setQ(e.target.value)} className="max-w-xs" /></div>
      <Table>
        <TableHeader><TableRow><TableHead>Outlet</TableHead><TableHead>Salesman</TableHead><TableHead>Frek</TableHead><TableHead>Kunjungan di periode</TableHead><TableHead>Berikutnya</TableHead></TableRow></TableHeader>
        <TableBody>
          {shown.map(([code, vs]) => {
            const next = vs.find((v) => v.ymd >= today && v.status !== "Selesai");
            return (
              <TableRow key={code}>
                <TableCell><p className="font-medium">{vs[0].outlet?.name ?? code}</p><p className="text-xs text-muted-foreground">{code}{vs[0].outlet?.kanal ? ` · ${vs[0].outlet.kanal}` : ""}</p></TableCell>
                <TableCell>{vs[0].salesCode || "—"}</TableCell>
                <TableCell>{[...new Set(vs.map((v) => v.schedule.freq))].join(", ")}</TableCell>
                <TableCell>
                  <div className="flex flex-wrap gap-1">
                    {vs.map((v, i) => <Badge key={i} variant={STATUS_TONE[v.status]} title={v.status}>{HARI[weekdayOf(v.ymd)]} {dmy(v.ymd)}</Badge>)}
                  </div>
                </TableCell>
                <TableCell className="text-sm">{next ? `${HARI[weekdayOf(next.ymd)]}, ${dmy(next.ymd)}` : "—"}</TableCell>
              </TableRow>
            );
          })}
          {!shown.length && <TableRow><TableCell colSpan={5} className="py-8 text-center text-muted-foreground">Tidak ada kunjungan di periode ini.</TableCell></TableRow>}
        </TableBody>
      </Table>
    </Card>
  );
}

function Warnings({ risky, fc, extra }: { risky: Visit[]; fc: Forecast; extra: Forecast["extra"] }) {
  const empty = !risky.length && !fc.inactive.length && !extra.length;
  return (
    <div className="space-y-4">
      {empty && <Card><CardContent className="py-8 text-center text-sm text-muted-foreground">Tidak ada peringatan di periode ini. Semua kunjungan punya outlet, koordinat, dan salesman dengan vehicle.</CardContent></Card>}
      {risky.length > 0 && (
        <Card>
          <CardHeader><CardTitle className="text-base">Kunjungan berisiko ({risky.length})</CardTitle></CardHeader>
          <Table>
            <TableHeader><TableRow><TableHead>Tanggal</TableHead><TableHead>Outlet</TableHead><TableHead>Salesman</TableHead><TableHead>Risiko</TableHead><TableHead>Dampak</TableHead></TableRow></TableHeader>
            <TableBody>
              {risky.map((v, i) => (
                <TableRow key={i}>
                  <TableCell>{dmy(v.ymd)}</TableCell><TableCell>{v.outlet?.name ?? v.outletCode}<p className="text-xs text-muted-foreground">{v.outletCode}</p></TableCell>
                  <TableCell>{v.salesCode || "—"}</TableCell><TableCell>{v.risks.join(", ")}</TableCell>
                  <TableCell className="text-xs text-muted-foreground">{impact(v.risks)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Card>
      )}
      {fc.inactive.length > 0 && (
        <Card>
          <CardHeader><CardTitle className="text-base">Task Schedule nonaktif ({fc.inactive.length})</CardTitle></CardHeader>
          <CardContent className="text-sm text-muted-foreground">{fc.inactive.map((s) => s.name).join(", ")} — tidak membuat kunjungan sampai diaktifkan.</CardContent>
        </Card>
      )}
      {extra.length > 0 && (
        <Card>
          <CardHeader><CardTitle className="text-base">Task di luar PJP ({extra.length})</CardTitle></CardHeader>
          <Table>
            <TableHeader><TableRow><TableHead>Tanggal</TableHead><TableHead>Outlet</TableHead><TableHead>Salesman</TableHead><TableHead>Status</TableHead><TableHead>Sumber</TableHead></TableRow></TableHeader>
            <TableBody>
              {extra.map((t) => (
                <TableRow key={t.id}><TableCell>{dmy(t.ymd)}</TableCell><TableCell>{t.outletCode || "—"}</TableCell><TableCell>{t.salesCode || "—"}</TableCell><TableCell>{t.status}</TableCell><TableCell>{t.fromScheduler ? "Task Schedule" : "Manual / API"}</TableCell></TableRow>
              ))}
            </TableBody>
          </Table>
        </Card>
      )}
    </div>
  );
}
function impact(r: string[]) {
  if (r.includes("Outlet tidak ada di master") || r.includes("Tanpa koordinat")) return "Tidak ikut routing (tanpa koordinat)";
  if (r.includes("Salesman tanpa vehicle") || r.includes("Salesman cuti")) return "Di-drop routing, pindahkan tag ke vehicle pengganti";
  if (r.includes("Tanpa kode salesman")) return "Bisa jatuh ke salesman mana pun";
  return "Dikunjungi dua kali";
}

function SourceInfo({ data, raw, source }: { data: PjpData; raw: RawBundle; source: string }) {
  const rows: [string, string, number][] = [
    ["Task Schedule (rencana)", "GET /task/schedules?hubId&flowId", raw.schedules.length],
    ["Master outlet (Data Source)", "GET /data?dataTypeId&hubId", raw.outlets.length],
    ["Salesman (vehicle, tag = kode salesman)", "GET /vehicles?hubId", raw.vehicles.length],
    ["Cuti (vehicle maintenance)", "GET /vehicle-maintenances?hubId", raw.maintenances.length],
    ["Realisasi (task, maks 31 hari per request)", "GET /tasks?hubId&flow&timeBy=startTime", raw.tasks.length],
    ["Routing Schedule", "GET /routing/schedules", raw.routingSchedules.length],
  ];
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Card>
        <CardHeader><CardTitle className="text-base">Data yang dibaca ({source === "live" ? "live" : "snapshot"})</CardTitle></CardHeader>
        <Table>
          <TableHeader><TableRow><TableHead>Data</TableHead><TableHead>API MileApp</TableHead><TableHead className="text-right">Baris</TableHead></TableRow></TableHeader>
          <TableBody>{rows.map(([a, b, n]) => <TableRow key={a}><TableCell>{a}</TableCell><TableCell className="font-mono text-xs">{b}</TableCell><TableCell className="text-right">{n}</TableCell></TableRow>)}</TableBody>
        </Table>
        <CardContent className="pt-3 text-xs text-muted-foreground">Halaman ini hanya membaca. Mengubah PJP lewat Task Schedule (single / Bulk) dan master outlet di MileApp.</CardContent>
      </Card>
      <Card>
        <CardHeader><CardTitle className="flex items-center gap-2 text-base"><Route className="h-4 w-4" /> Routing Schedule</CardTitle></CardHeader>
        <CardContent className="space-y-3 text-sm">
          {data.routing.map((r) => (
            <div key={r.name} className="rounded-md border border-border p-2">
              <p className="font-medium">{r.name}</p>
              {r.lastRun?.lastExecute ? <p className="text-xs text-muted-foreground">
                Terakhir {fmtStamp(r.lastRun.lastExecute.replace(" ", "T") + "Z")} · {r.lastRun.status} · {r.lastRun.visitFetched ?? 0} visit
                · tanpa koordinat {r.lastRun.visitWithoutCoordinate ?? 0} · dispatch {r.lastRun.dispatch?.success ?? 0} sukses / {r.lastRun.dispatch?.failed ?? 0} gagal
              </p> : <p className="text-xs text-muted-foreground">Belum pernah jalan</p>}
            </div>
          ))}
          {!data.routing.length && <p className="text-muted-foreground">Belum ada Routing Schedule.</p>}
          <p className="flex items-start gap-1 text-xs text-muted-foreground"><MapPinned className="mt-0.5 h-3 w-3" /> Tanggal kunjungan F2/F1 dihitung dari tanggal mulai Task Schedule, sama seperti executor MileApp.</p>
        </CardContent>
      </Card>
    </div>
  );
}

function ConnectDialog({ open, onOpenChange, onDone }: { open: boolean; onOpenChange: (o: boolean) => void; onDone: (l: Live) => void }) {
  const [tab, setTab] = useState<"login" | "token">("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [tokenText, setTokenText] = useState("");
  const [token, setToken] = useState<string | null>(null);
  const [orgs, setOrgs] = useState<OrgChoice[]>([]);
  const [hubs, setHubs] = useState<{ id: string; name: string }[]>([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const reset = () => { setToken(null); setOrgs([]); setHubs([]); setErr(null); setPassword(""); };
  const run = async (fn: () => Promise<void>) => { setBusy(true); setErr(null); try { await fn(); } catch (e: any) { setErr(e.message); } finally { setBusy(false); } };
  const afterToken = async (t: string) => {
    setToken(t);
    const os = await listOrgs(t).catch(() => []);
    if (os.length > 1) { setOrgs(os); return; }
    setHubs(await listHubs(t));
  };
  const pickOrg = (id: string) => run(async () => {
    const t = orgs.find((o) => o.id === id)?.current ? token! : await switchOrg(token!, id);
    setToken(t); setOrgs([]); setHubs(await listHubs(t));
  });

  return (
    <Dialog open={open} onOpenChange={(o) => { onOpenChange(o); if (!o) reset(); }}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Hubungkan MileApp</DialogTitle>
          <DialogDescription>Membaca Task Schedule, master outlet, vehicle, dan task langsung dari API MileApp. Token hanya disimpan di tab ini.</DialogDescription>
        </DialogHeader>
        <div className="space-y-3 px-6 py-4">
        {!token && <>
          <div className="flex rounded-md border border-input p-0.5 text-sm">
            {(["login", "token"] as const).map((t) => <button key={t} onClick={() => setTab(t)} className={cn("flex-1 rounded px-3 py-1.5", tab === t ? "bg-accent font-medium text-accent-foreground" : "text-muted-foreground")}>{t === "login" ? "Email & password" : "Tempel token"}</button>)}
          </div>
          {tab === "login" ? (
            <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); void run(async () => {
              const r = await login(email, password);
              if ("orgs" in r) { setOrgs(r.orgs); setToken("__pending__"); return; }
              await afterToken(r.token);
            }); }}>
              <div className="space-y-1"><Label htmlFor="pjp-email">Email</Label><Input id="pjp-email" type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} required /></div>
              <div className="space-y-1"><Label htmlFor="pjp-pass">Password</Label><Input id="pjp-pass" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required /></div>
              <Button type="submit" className="w-full" disabled={busy}>{busy ? "Masuk…" : "Masuk"}</Button>
            </form>
          ) : (
            <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); void run(() => afterToken(tokenText.trim().replace(/^Bearer\s+/i, ""))); }}>
              <Textarea rows={4} placeholder="Bearer token dari web MileApp" value={tokenText} onChange={(e) => setTokenText(e.target.value)} required />
              <Button type="submit" className="w-full" disabled={busy}>Pakai token</Button>
            </form>
          )}
        </>}
        {orgs.length > 0 && (
          <div className="space-y-2">
            <Label>Pilih organisasi</Label>
            {orgs.map((o) => (
              <Button key={o.id} variant="outline" className="w-full justify-start" disabled={busy} onClick={() => token === "__pending__"
                ? void run(async () => { const r = await login(email, password, o.id); if ("token" in r) { setOrgs([]); await afterToken(r.token); } })
                : pickOrg(o.id)}>{o.name}{o.current ? " (aktif)" : ""}</Button>
            ))}
          </div>
        )}
        {hubs.length > 0 && (
          <div className="space-y-2">
            <Label>Pilih hub</Label>
            <div className="mile-scroll max-h-64 space-y-1 overflow-y-auto">
              {hubs.map((h) => <Button key={h.id} variant="outline" className="w-full justify-start" onClick={() => { session.set(token!); onDone({ token: token!, hubId: h.id, hubs }); onOpenChange(false); reset(); }}>{h.name}</Button>)}
            </div>
          </div>
        )}
        {err && <p className="text-sm text-destructive">{err}</p>}
        </div>
        <DialogFooter><Button variant="ghost" onClick={() => { onOpenChange(false); reset(); }}>Tutup</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

