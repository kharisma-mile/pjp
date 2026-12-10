/**
 * One workbook, one sheet per master: Product, Customer, Salesman, Vehicle. The wizard reads every
 * sheet it finds; a missing sheet leaves that master untouched. Validation is per row, with the
 * Excel row number, so the operator can fix the file and upload it again.
 */
import * as XLSX from "xlsx";
import { HUBS } from "@/data/seed";
import type { MasterKind, MasterRows } from "./model";

interface Col { h: string; key: string; required?: boolean; num?: boolean }

const COLS: Record<MasterKind, Col[]> = {
  product: [
    { h: "Kode", key: "sku", required: true }, { h: "Nama", key: "name", required: true }, { h: "Kategori", key: "category" },
    { h: "Satuan", key: "uom", required: true }, { h: "Harga", key: "price", required: true, num: true },
  ],
  customer: [
    { h: "Kode", key: "code", required: true }, { h: "Nama", key: "name", required: true }, { h: "Hub", key: "hub", required: true },
    { h: "Alamat", key: "address", required: true }, { h: "Pemilik", key: "owner" }, { h: "Koordinat", key: "coord", required: true },
    { h: "Durasi (menit)", key: "duration", num: true }, { h: "Kode Salesman", key: "salesCode" },
  ],
  salesman: [
    { h: "Kode", key: "code", required: true }, { h: "Nama", key: "name", required: true }, { h: "Hub", key: "hub", required: true },
    { h: "Email", key: "email", required: true }, { h: "Telepon", key: "phone" },
  ],
  vehicle: [
    { h: "Nama", key: "name", required: true }, { h: "Hub", key: "hub", required: true }, { h: "Kode Salesman", key: "tag", required: true },
    { h: "Email Salesman", key: "assignee", required: true }, { h: "Jam Mulai", key: "workStart" }, { h: "Jam Selesai", key: "workEnd" },
  ],
};

export const SHEET: Record<MasterKind, string> = { product: "Product", customer: "Customer", salesman: "Salesman", vehicle: "Vehicle" };

const SAMPLE: Record<MasterKind, (string | number)[][]> = {
  product: [["PL-KR-001", "Kursi Plastik Napolly", "Furniture", "Pcs", 85000]],
  customer: [["OUT-0001", "Toko Haris", "Jakarta", "Jl. Pasar Baru 12, Jakarta Pusat", "Pak Haris", "-6.166667,106.833333", 30, "S01"]],
  salesman: [["S01", "Haris", "Jakarta", "haris@example.com", "0812-1100-2201"]],
  vehicle: [["S01 Haris", "Jakarta", "S01", "haris@example.com", "08:00", "17:00"]],
};

export function downloadMasterTemplate(sample: boolean) {
  const wb = XLSX.utils.book_new();
  for (const k of Object.keys(COLS) as MasterKind[]) {
    const ws = XLSX.utils.aoa_to_sheet([COLS[k].map((c) => c.h), ...(sample ? SAMPLE[k] : [])]);
    ws["!cols"] = COLS[k].map((c) => ({ wch: Math.max(14, c.h.length + 4) }));
    XLSX.utils.book_append_sheet(wb, ws, SHEET[k]);
  }
  XLSX.writeFile(wb, sample ? "contoh_master_sfa.xlsx" : "template_master_sfa.xlsx");
}

const COORD = /^-?\d{1,2}(\.\d+)?,\s*-?\d{1,3}(\.\d+)?$/;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
const norm = (v: unknown) => String(v ?? "").trim();

export interface ParsedSheet<K extends MasterKind = MasterKind> { rows: MasterRows[K]; errors: string[] }
export type ParsedWorkbook = Partial<{ [K in MasterKind]: ParsedSheet<K> }>;

/** Reads every master sheet present. Sheet names are matched case-insensitively. */
export function parseMasterWorkbook(buf: ArrayBuffer): ParsedWorkbook {
  const wb = XLSX.read(buf, { type: "array" });
  const out: ParsedWorkbook = {};
  for (const k of Object.keys(COLS) as MasterKind[]) {
    const name = wb.SheetNames.find((n) => n.trim().toLowerCase() === SHEET[k].toLowerCase());
    if (!name) continue;
    (out as Record<MasterKind, ParsedSheet>)[k] = parseSheet(k, XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[name], { header: 1, raw: true, defval: "" }));
  }
  return out;
}

function parseSheet(kind: MasterKind, grid: unknown[][]): ParsedSheet {
  const cols = COLS[kind];
  const header = (grid[0] ?? []).map((c) => norm(c).toLowerCase());
  const idx = cols.map((c) => header.indexOf(c.h.toLowerCase()));
  const missingCols = cols.filter((c, i) => c.required && idx[i] < 0).map((c) => c.h);
  if (missingCols.length) return { rows: [], errors: [`Sheet ${SHEET[kind]}: kolom ${missingCols.join(", ")} tidak ditemukan`] };

  const rows: Record<string, unknown>[] = [];
  const errors: string[] = [];
  const seen = new Map<string, number>();
  grid.slice(1).forEach((r, i) => {
    const rowNo = i + 2;
    const rec: Record<string, unknown> = {};
    cols.forEach((c, ci) => { rec[c.key] = idx[ci] >= 0 ? norm(r[idx[ci]]) : ""; });
    if (cols.every((c) => !rec[c.key])) return; // blank line
    const err: string[] = [];
    for (const c of cols) {
      const v = rec[c.key] as string;
      if (c.required && !v) err.push(`${c.h} kosong`);
      if (c.num && v) {
        // "Rp 85.000" and "85,000" are fine; "mahal" is not (stripping it leaves nothing)
        const digits = v.replace(/[^\d-]/g, "");
        if (!/^-?\d+$/.test(digits)) err.push(`${c.h} "${v}" bukan angka`); else rec[c.key] = Number(digits);
      }
    }
    if ("hub" in rec && rec.hub && !HUBS.includes(rec.hub as string)) err.push(`Hub "${rec.hub}" tidak dikenal (${HUBS.join(", ")})`);
    if (kind === "customer" && rec.coord && !COORD.test(rec.coord as string)) err.push(`Koordinat "${rec.coord}" harus "lat,lng"`);
    if (kind === "salesman" && rec.email && !EMAIL.test(rec.email as string)) err.push(`Email "${rec.email}" tidak valid`);
    if (kind === "vehicle") for (const k of ["workStart", "workEnd"]) if (rec[k] && !HHMM.test(rec[k] as string)) err.push(`Jam "${rec[k]}" harus HH:mm`);
    const key = String(rec[cols[0].key]).toLowerCase();
    if (key && seen.has(key)) err.push(`${cols[0].h} sama dengan baris ${seen.get(key)}`);
    else if (key) seen.set(key, rowNo);
    if (err.length) { errors.push(`Baris ${rowNo}: ${err.join("; ")}`); return; }
    rows.push(finish(kind, rec));
  });
  return { rows: rows as unknown as MasterRows[MasterKind], errors };
}

function finish(kind: MasterKind, r: Record<string, unknown>): Record<string, unknown> {
  if (kind === "customer") return { ...r, duration: (r.duration as number) || 30, salesCode: (r.salesCode as string) || undefined };
  if (kind === "salesman") return { ...r, email: String(r.email).toLowerCase() };
  if (kind === "vehicle") return { ...r, assignee: String(r.assignee).toLowerCase(), workStart: r.workStart || "08:00", workEnd: r.workEnd || "17:00" };
  return r;
}
