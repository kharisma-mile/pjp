import { useEffect, useMemo, useRef, useState } from "react";
import { CheckCircle2, Download, FileSpreadsheet, RotateCcw, Upload } from "lucide-react";
import { PageHeader } from "@/components/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Alert } from "@/pages/callplan-list";
import { navigate, navigateNow } from "@/lib/nav";
import { fmtDate } from "@/lib/format";
import { cn } from "@/lib/utils";
import { SAMPLE, useApp } from "@/store/app-store";
import { applySetup } from "@/setup/apply";
import { downloadMasterTemplate, parseMasterWorkbook } from "@/setup/master-import";
import {
  BLANK_INPUT, crossCheck, dataTypeNameProblem, isSetupComplete, MASTER_KINDS, MASTER_LABEL, nameIsFree, REQUIRED_FIELDS, REQUIRED_PERMISSIONS,
  reviewOf, SOURCE_FIELDS, STEP_LABEL, stepOrder, validateDataSource, vehiclesFor,
  type DataTypeSummary, type MasterKind, type MasterMode, type MasterRows, type SetupState, type SourceKind, type WizardInput, type WizardStep,
} from "@/setup/model";

/**
 * Setup page. Before setup is complete it is the gate the whole app renders in place of every
 * page (as png-order-import does); afterwards it shows what was set up and can run again.
 */
export function SetupPage() {
  const { setup } = useApp();
  // Open until the operator leaves the done screen, not until the record says complete:
  // otherwise the gate lifts the moment Finish saves and the result is never shown.
  const [open, setOpen] = useState(() => !isSetupComplete(setup));
  if (!open && isSetupComplete(setup)) return <SetupSummary setup={setup!} onRerun={() => setOpen(true)} />;
  return <SetupWizard onFinished={() => setOpen(false)} />;
}

function SetupSummary({ setup, onRerun }: { setup: SetupState; onRerun: () => void }) {
  const { dataTypes, products, outlets, salesmen, vehicles, mile, liveMaster, reloadMaster } = useApp();
  const dtName = (id?: string) => (mile ? (id === setup.productDataTypeId ? liveMaster.source?.product : liveMaster.source?.customer) : dataTypes.find((d) => d._id === id)?.name) ?? "—";
  const rows: [string, string, number][] = [
    ["Product", dtName(setup.productDataTypeId), products.length], ["Customer", dtName(setup.customerDataTypeId), outlets.length],
    ["Salesman", "User (role worker)", salesmen.length], ["Vehicle", "Vehicle (tag = Kode Salesman)", vehicles.length],
  ];
  return (
    <div className="space-y-4">
      <PageHeader title="Setup" subtitle={`Selesai ${fmtDate(setup.completedAt!.slice(0, 10))} oleh ${setup.completedBy}`}
        action={<>{mile && <Button variant="outline" disabled={liveMaster.loading} onClick={reloadMaster}>Muat ulang dari MileApp</Button>}<Button variant="outline" onClick={onRerun}><RotateCcw /> Jalankan ulang setup</Button></>} />
      {mile && <p className="text-sm text-muted-foreground">Master dibaca langsung dari organisasi <b>{mile.orgName}</b>{liveMaster.loading ? " (memuat…)" : ""}.{liveMaster.error ? ` Gagal: ${liveMaster.error}` : ""}</p>}
      <Card>
        <Table>
          <TableHeader><TableRow><TableHead>Master</TableHead><TableHead>Disimpan di</TableHead><TableHead>Jumlah</TableHead></TableRow></TableHeader>
          <TableBody>{rows.map(([k, where, n]) => <TableRow key={k}><TableCell className="font-medium">{k}</TableCell><TableCell>{where}</TableCell><TableCell>{n}</TableCell></TableRow>)}</TableBody>
        </Table>
        {!mile && <p className="border-t border-border px-4 py-2 text-xs text-muted-foreground">Jalankan ulang untuk menambah atau memperbarui master lewat Excel. Data yang sudah ada dicocokkan dengan kode (Product, Customer), email (Salesman) atau Kode Salesman (Vehicle), tidak dibuat dobel.</p>}
      </Card>
    </div>
  );
}

const SOURCE_LABEL: Record<SourceKind, string> = { product: "Product", customer: "Customer (outlet)" };
const MODE_LABEL: Record<MasterMode, string> = { sample: "Data contoh", import: "Import Excel", auto: "Otomatis, 1 per salesman", existing: "Pakai data di MileApp", later: "Isi nanti" };
const MODES: Record<MasterKind, MasterMode[]> = {
  product: ["sample", "import", "later"], customer: ["sample", "import", "later"], salesman: ["sample", "import", "later"], vehicle: ["auto", "import", "later"],
};
/** Opened from MileApp: masters come from the org; writing rows to a real org is not enabled yet. */
const LIVE_MODES: MasterMode[] = ["existing", "later"];
const sampleRows = (k: MasterKind): MasterRows[MasterKind] =>
  k === "product" ? SAMPLE.products : k === "customer" ? SAMPLE.outlets : k === "salesman" ? SAMPLE.salesmen : [];

function SetupWizard({ onFinished }: { onFinished: () => void }) {
  const { setupBackend: be, user, loadSampleTransactions, mile } = useApp();
  const modesOf = (k: MasterKind) => (mile ? LIVE_MODES : MODES[k]);
  const [previewing, setPreviewing] = useState(false);
  const [liveRows, setLiveRows] = useState<Partial<Record<MasterKind, unknown[]>>>({});
  const [step, setStep] = useState<WizardStep>("intro");
  const [input, setInput] = useState<WizardInput>(BLANK_INPUT);
  const [existing, setExisting] = useState<SetupState | null>(null);
  const [dataTypes, setDataTypes] = useState<DataTypeSummary[]>([]);
  const [granted, setGranted] = useState<Set<string> | null>(null);
  const [knownCodes, setKnownCodes] = useState<string[]>([]);
  const [withSampleTx, setWithSampleTx] = useState(true);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const [done, setDone] = useState<SetupState | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  // Read-only loads. Permissions are re-read when the demo user changes.
  useEffect(() => {
    void Promise.all([be.loadSetup(), be.listDataTypes(), be.salesCodes()]).then(([s, types, codes]) => {
      setExisting(s); setDataTypes(types); setKnownCodes(codes);
      if (mile && !s?.productDataTypeId && !s?.customerDataTypeId) {
        const byName = (n: string) => types.find((t) => t.name.toLowerCase() === n.toLowerCase());
        const p = byName("Product"), c = byName("Customer");
        setInput((x) => ({ ...x, productDataTypeId: p?._id ?? "", productDataTypeName: p?.name ?? x.productDataTypeName, customerDataTypeId: c?._id ?? "", customerDataTypeName: c?.name ?? x.customerDataTypeName }));
      }
      if (s?.productDataTypeId || s?.customerDataTypeId) {
        const nameOf = (id?: string) => types.find((t) => t._id === id)?.name;
        setInput((c) => ({ ...c, productDataTypeId: s.productDataTypeId ?? "", productDataTypeName: nameOf(s.productDataTypeId) ?? c.productDataTypeName,
          customerDataTypeId: s.customerDataTypeId ?? "", customerDataTypeName: nameOf(s.customerDataTypeId) ?? c.customerDataTypeName }));
      }
    });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { void be.permissions().then(setGranted); }, [user.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const order = stepOrder();
  const at = order.indexOf(step);

  const nameProblem = (name: string): string | null => {
    switch (dataTypeNameProblem(name)) {
      case "empty": return "Isi nama data source.";
      case "space": return "Tanpa spasi. Pakai tanda hubung atau garis bawah.";
      case "character": return "Hanya huruf, angka, tanda hubung dan garis bawah.";
      default: return nameIsFree(name, dataTypes) ? null : "Nama sudah dipakai. Pilih dari daftar di atas atau ganti nama.";
    }
  };
  const sourceCheck = (k: SourceKind) => {
    const id = input[`${k}DataTypeId`];
    if (id) {
      if (input.productDataTypeId === input.customerDataTypeId) return "Product dan Customer harus memakai data source yang berbeda.";
      const c = validateDataSource(dataTypes.find((d) => d._id === id), k); return c.ok ? null : `Field wajib belum ada: ${c.missing.join(", ")}`;
    }
    if (!input.productDataTypeId && !input.customerDataTypeId && input.productDataTypeName.trim().toLowerCase() === input.customerDataTypeName.trim().toLowerCase())
      return "Nama data source Product dan Customer tidak boleh sama.";
    return nameProblem(input[`${k}DataTypeName`]);
  };
  const cross = useMemo(() => crossCheck(input, knownCodes), [input, knownCodes]);
  const masterProblem = (k: MasterKind) => {
    const m = input.master[k];
    if (m.mode !== "import") return null;
    if (m.errors.length) return `${m.errors.length} baris bermasalah`;
    return m.rows.length ? null : "Upload file Excel";
  };
  const bothSample = input.master.customer.mode === "sample" && input.master.salesman.mode === "sample";

  const valid: Record<WizardStep, boolean> = {
    intro: true,
    permissions: !!granted && REQUIRED_PERMISSIONS.every((p) => granted.has(p)),
    dataSources: !sourceCheck("product") && !sourceCheck("customer"),
    masterData: MASTER_KINDS.every((k) => !masterProblem(k)) && cross.length === 0,
    review: true,
  };

  const setMaster = <K extends MasterKind>(k: K, patch: Partial<WizardInput["master"][K]>) =>
    setInput((c) => ({ ...c, master: { ...c.master, [k]: { ...c.master[k], ...patch } } }));
  const pickMode = (k: MasterKind, mode: MasterMode) =>
    mode === "existing" ? setMaster(k, { mode, rows: liveRows[k] ?? [], errors: [], fileName: undefined } as Partial<WizardInput["master"][MasterKind]>) :
    setMaster(k, { mode, rows: mode === "sample" ? sampleRows(k) : [], errors: [], fileName: undefined } as Partial<WizardInput["master"][MasterKind]>);

  const onFile = async (f: File) => {
    const parsed = parseMasterWorkbook(await f.arrayBuffer());
    const found = MASTER_KINDS.filter((k) => parsed[k]);
    if (!found.length) { setNote(`${f.name}: tidak ada sheet Product, Customer, Salesman atau Vehicle.`); return; }
    setInput((c) => {
      const master = { ...c.master };
      for (const k of found) (master as Record<MasterKind, unknown>)[k] = { mode: "import", rows: parsed[k]!.rows, errors: parsed[k]!.errors, fileName: f.name };
      return { ...c, master };
    });
    setNote(`${f.name}: ${found.map((k) => `${MASTER_LABEL[k]} ${parsed[k]!.rows.length} baris${parsed[k]!.errors.length ? ` (${parsed[k]!.errors.length} error)` : ""}`).join(", ")}`);
  };

  /** Live mode: the master step starts from the rows already in the org for the chosen data sources. */
  const goNext = async () => {
    const to = order[at + 1];
    if (to === "masterData" && mile && be.preview) {
      setPreviewing(true);
      try {
        const m = await be.preview({ productDataTypeId: input.productDataTypeId || undefined, customerDataTypeId: input.customerDataTypeId || undefined });
        const rows: Record<MasterKind, unknown[]> = { product: m.products, customer: m.outlets, salesman: m.salesmen, vehicle: m.vehicles };
        setKnownCodes(m.vehicles.map((v) => v.tag).filter(Boolean));
        setLiveRows(rows);
        setInput((c) => {
          const master = { ...c.master };
          for (const k of MASTER_KINDS) (master as Record<MasterKind, unknown>)[k] = { mode: rows[k].length ? "existing" : "later", rows: rows[k], errors: [] };
          return { ...c, master };
        });
      } catch (e) { setNote(`Gagal membaca master dari MileApp: ${e instanceof Error ? e.message : e}`); }
      finally { setPreviewing(false); }
    }
    setStep(to);
  };

  /** The one write. Everything before this was collection. */
  const finish = async () => {
    setBusy(true); setNote("");
    // Keep this page mounted once the gate lifts: the setup route renders the same SetupPage.
    navigateNow("setup");
    try {
      const r = await applySetup(be, existing, input, user.name);
      setExisting(r.setup);
      if (!r.ok) { setNote(`Berhenti di ${r.failedAt === "dataType" ? "data source" : MASTER_LABEL[r.failedAt!]}: ${r.message ?? "gagal"}. Yang sudah dibuat tetap tersimpan; jalankan lagi setelah diperbaiki.`); return; }
      if (bothSample && withSampleTx) loadSampleTransactions();
      setDone(r.setup);
    } finally { setBusy(false); }
  };

  if (done) {
    return (
      <div className="space-y-4">
        <PageHeader title="Setup SFA" />
        <Card><CardContent className="flex flex-col items-start gap-3 p-6">
          <p className="flex items-center gap-2 text-base font-semibold"><CheckCircle2 className="h-5 w-5 text-[#1E7B4E]" /> Setup selesai</p>
          <p className="text-sm text-muted-foreground">{MASTER_KINDS.map((k) => `${MASTER_LABEL[k]} ${done.counts?.[k] ?? 0}`).join(" · ")}</p>
          <Button onClick={() => { onFinished(); navigate("dashboard"); }}>Buka Dashboard</Button>
        </CardContent></Card>
      </div>
    );
  }

  const review = reviewOf(input);

  return (
    <div className="space-y-4">
      <PageHeader title="Setup SFA" subtitle="Siapkan data source dan master data sebelum memakai Callplan dan PJP. Tidak ada yang dibuat sampai langkah terakhir." />

      <ol className="flex flex-wrap gap-2">
        {order.map((s, i) => (
          <li key={s} className={cn("flex items-center gap-2 rounded-full border px-3 py-1 text-sm",
            i === at ? "border-primary bg-accent font-semibold text-accent-foreground" : i < at ? "border-border text-foreground" : "border-border text-muted-foreground")}>
            <span className={cn("flex h-5 w-5 items-center justify-center rounded-full text-[11px]", i <= at ? "bg-primary text-primary-foreground" : "bg-muted")}>{i < at ? "✓" : i + 1}</span>
            {STEP_LABEL[s]}
          </li>
        ))}
      </ol>

      <Card>
        <CardContent className="space-y-4 p-6">
          {step === "intro" && (
            <div className="space-y-3 text-sm">
              <p className="font-semibold">Kebutuhan dan ketersediaan resource</p>
              <p className="text-muted-foreground">SFA butuh empat master. Wizard memakai yang sudah ada di organisasi, dan hanya membuat yang belum ada.</p>
              <Table>
                <TableHeader><TableRow><TableHead>Master</TableHead><TableHead>Di MileApp</TableHead><TableHead>Dipakai untuk</TableHead></TableRow></TableHeader>
                <TableBody>
                  <TableRow><TableCell className="font-medium">Product</TableCell><TableCell>Data Source</TableCell><TableCell>Order dan target</TableCell></TableRow>
                  <TableRow><TableCell className="font-medium">Customer</TableCell><TableCell>Data Source</TableCell><TableCell>Callplan, isi task kunjungan, routing</TableCell></TableRow>
                  <TableRow><TableCell className="font-medium">Salesman</TableCell><TableCell>User (role worker)</TableCell><TableCell>Login Mile Field, assignee task</TableCell></TableRow>
                  <TableRow><TableCell className="font-medium">Vehicle</TableCell><TableCell>Vehicle, tag = Kode Salesman</TableCell><TableCell>Routing Schedule dan dispatch ke salesman</TableCell></TableRow>
                </TableBody>
              </Table>
            </div>
          )}

          {step === "permissions" && (
            <div className="space-y-3 text-sm">
              <p className="font-semibold">Izin user yang menjalankan setup</p>
              <ul className="space-y-1.5">
                {REQUIRED_PERMISSIONS.map((p) => (
                  <li key={p} className="flex items-center gap-3"><span className="w-32 font-mono text-xs">{p}</span>
                    <Badge variant={granted?.has(p) ? "success" : "danger"}>{granted?.has(p) ? "ada" : "tidak ada"}</Badge></li>
                ))}
              </ul>
              {!valid.permissions && <Alert tone="warning">User {user.name} belum punya semua izin. Minta admin menambahkannya ke role, atau ganti user (menu kanan atas).</Alert>}
            </div>
          )}

          {step === "dataSources" && (
            <div className="grid gap-6 md:grid-cols-2">
              {(["product", "customer"] as const).map((k) => {
                const id = input[`${k}DataTypeId`];
                const problem = sourceCheck(k);
                return (
                  <div key={k} className="space-y-2 text-sm">
                    <Label htmlFor={`${k}-source`}>{SOURCE_LABEL[k]}</Label>
                    <select id={`${k}-source`} className="h-9 w-full rounded-md border border-input bg-background px-2 text-sm" value={id}
                      onChange={(e) => { const dt = dataTypes.find((d) => d._id === e.target.value);
                        setInput((c) => ({ ...c, [`${k}DataTypeId`]: e.target.value, ...(dt ? { [`${k}DataTypeName`]: dt.name } : { [`${k}DataTypeName`]: BLANK_INPUT[`${k}DataTypeName`] }) })); }}>
                      <option value="">Buat data source baru</option>
                      {dataTypes.map((d) => <option key={d._id} value={d._id}>Pakai "{d.name}"</option>)}
                    </select>
                    {!id && <Input value={input[`${k}DataTypeName`]} onChange={(e) => setInput((c) => ({ ...c, [`${k}DataTypeName`]: e.target.value }))} />}
                    {problem ? <p className="text-destructive">{problem}</p> : <p className="text-[#1E7B4E]">{id ? "Field wajib lengkap, data source ini dipakai." : "Akan dibuat saat Selesai."}</p>}
                    <p className="text-xs text-muted-foreground">Field: {SOURCE_FIELDS[k].map((f) => (REQUIRED_FIELDS[k].includes(f.id) ? `${f.id}*` : f.id)).join(", ")} (* wajib)</p>
                  </div>
                );
              })}
            </div>
          )}

          {step === "masterData" && (
            <div className="space-y-4 text-sm">
              {mile ? <p className="text-muted-foreground">Data dibaca dari organisasi <b>{mile.orgName}</b>. Import Excel dan data contoh ke organisasi MileApp belum diaktifkan di POC.</p> :
              <div className="flex flex-wrap items-center gap-2">
                <Button variant="outline" size="sm" onClick={() => downloadMasterTemplate(false)}><Download /> Template Excel</Button>
                <Button variant="outline" size="sm" onClick={() => downloadMasterTemplate(true)}><FileSpreadsheet /> Contoh isi</Button>
                <Button size="sm" onClick={() => fileRef.current?.click()}><Upload /> Upload Excel</Button>
                <input ref={fileRef} type="file" accept=".xlsx,.xls" className="hidden" onChange={async (e) => { const f = e.target.files?.[0]; if (f) await onFile(f); e.target.value = ""; }} />
                <span className="text-xs text-muted-foreground">Satu file, sheet Product, Customer, Salesman, Vehicle. Sheet yang tidak ada dilewati.</span>
              </div>}
              {note && <p className="rounded-md bg-muted px-3 py-2 text-xs">{note}</p>}
              <Table>
                <TableHeader><TableRow><TableHead>Master</TableHead><TableHead>Sumber</TableHead><TableHead>Baris</TableHead><TableHead>Status</TableHead></TableRow></TableHeader>
                <TableBody>
                  {MASTER_KINDS.map((k) => {
                    const m = input.master[k];
                    const n = k === "vehicle" && m.mode === "auto" ? vehiclesFor(input.master.salesman.rows).length : m.rows.length;
                    const problem = masterProblem(k);
                    return (
                      <TableRow key={k}>
                        <TableCell className="font-medium">{MASTER_LABEL[k]}</TableCell>
                        <TableCell>
                          <select className="h-8 rounded-md border border-input bg-background px-2 text-sm" value={m.mode} onChange={(e) => pickMode(k, e.target.value as MasterMode)}>
                            {modesOf(k).map((x) => <option key={x} value={x}>{MODE_LABEL[x]}</option>)}
                          </select>
                          {m.fileName && <span className="ml-2 text-xs text-muted-foreground">{m.fileName}</span>}
                        </TableCell>
                        <TableCell>{m.mode === "later" ? "—" : n}</TableCell>
                        <TableCell>{problem ? <Badge variant="danger">{problem}</Badge> : m.mode === "later" ? <Badge variant="neutral">dilewati</Badge> : <Badge variant="success">siap</Badge>}</TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
              {MASTER_KINDS.filter((k) => input.master[k].errors.length).map((k) => (
                <Alert key={k} tone="danger">
                  <b>{MASTER_LABEL[k]}</b>: {input.master[k].errors.slice(0, 6).join(" · ")}{input.master[k].errors.length > 6 ? ` · dan ${input.master[k].errors.length - 6} lainnya` : ""}
                </Alert>
              ))}
              {cross.length > 0 && <Alert tone="danger">{cross.slice(0, 6).join(" · ")}{cross.length > 6 ? ` · dan ${cross.length - 6} lainnya` : ""}</Alert>}
              {bothSample && (
                <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={withSampleTx} onChange={(e) => setWithSampleTx(e.target.checked)} /> Muat juga contoh callplan dan pipeline</label>
              )}
            </div>
          )}

          {step === "review" && (
            <div className="grid gap-4 text-sm md:grid-cols-3">
              <ReviewList title="Dipakai (sudah ada)" items={review.willAdopt} />
              <ReviewList title="Dibuat / diperbarui" items={[...review.willCreate, ...(bothSample && withSampleTx ? ["Contoh callplan dan pipeline"] : [])]} />
              <ReviewList title="Dilewati" items={review.willSkip} />
              {note && <div className="md:col-span-3"><Alert tone="danger">{note}</Alert></div>}
            </div>
          )}
        </CardContent>
        <div className="flex items-center justify-between border-t border-border px-6 py-3">
          <span className="text-xs text-muted-foreground">Langkah {at + 1} dari {order.length}</span>
          <div className="flex gap-2">
            <Button variant="outline" disabled={at === 0 || busy} onClick={() => { setNote(""); setStep(order[at - 1]); }}>Kembali</Button>
            {step !== "review"
              ? <Button disabled={!valid[step] || previewing} onClick={() => { setNote(""); void goNext(); }}>{previewing ? "Membaca MileApp…" : "Lanjut"}</Button>
              : <Button disabled={busy} onClick={finish}>{busy ? "Memproses…" : "Selesai"}</Button>}
          </div>
        </div>
      </Card>
    </div>
  );
}

function ReviewList({ title, items }: { title: string; items: string[] }) {
  return (
    <Card>
      <CardHeader className="pb-2"><CardTitle className="text-sm">{title}</CardTitle></CardHeader>
      <CardContent>{items.length ? <ul className="list-disc space-y-1 pl-4">{items.map((x) => <li key={x}>{x}</li>)}</ul> : <p className="text-muted-foreground">—</p>}</CardContent>
    </Card>
  );
}
