import type { Callplan, DemoUser, Hari, Opportunity, Outlet, Product, Salesman, Siklus } from "./types";

export const HUBS = ["Jakarta", "Bandung", "Surabaya", "Semarang"];
export const HARI: Hari[] = ["Senin", "Selasa", "Rabu", "Kamis", "Jumat", "Sabtu"];
export const SIKLUS: Siklus[] = ["weekly", "biweekly"];

/** Demo users. Who can do what is decided only by the permissions on the user (no role names in logic). */
export const USERS: DemoUser[] = [
  { id: "U1", name: "Rina Admin", role: "Admin Sales", perms: ["import_callplan", "edit_callplan"] },
  { id: "U2", name: "Dewi Supervisor", role: "Sales Supervisor", perms: ["approve_callplan", "publish_callplan"] },
  { id: "U3", name: "Kharisma", role: "Super Admin", perms: ["import_callplan", "edit_callplan", "approve_callplan", "publish_callplan", "add/dataType", "add/data", "add/user", "add/vehicle"] },
];

export const PRODUCTS: Product[] = [
  { id: "P1", sku: "PL-KR-001", name: "Kursi Plastik Napolly", category: "Furniture", uom: "Pcs", price: 85000 },
  { id: "P2", sku: "PL-EM-002", name: "Ember Tutup 25L", category: "Household", uom: "Pcs", price: 42000 },
  { id: "P3", sku: "PL-BK-003", name: "Baskom Bulat 40cm", category: "Household", uom: "Pcs", price: 18000 },
  { id: "P4", sku: "PL-CT-004", name: "Container Box 50L", category: "Storage", uom: "Pcs", price: 120000 },
  { id: "P5", sku: "PL-GL-005", name: "Gelas Plastik 12oz (isi 50)", category: "Packaging", uom: "Pak", price: 23000 },
  { id: "P6", sku: "PL-TS-006", name: "Tempat Sampah Injak 20L", category: "Household", uom: "Pcs", price: 95000 },
  { id: "P7", sku: "PL-RK-007", name: "Rak Susun 4 Tingkat", category: "Storage", uom: "Pcs", price: 210000 },
  { id: "P8", sku: "PL-MJ-008", name: "Meja Lipat Plastik", category: "Furniture", uom: "Pcs", price: 175000 },
];

export const SALESMEN: Salesman[] = [
  { id: "S1", code: "S01", name: "Haris", hub: "Jakarta", phone: "0812-1100-2201", email: "haris@example.com" },
  { id: "S2", code: "S02", name: "Budi", hub: "Jakarta", phone: "0812-1100-2202", email: "budi@example.com" },
  { id: "S3", code: "S03", name: "Andre", hub: "Bandung", phone: "0812-1100-2203", email: "andre@example.com" },
  { id: "S4", code: "S04", name: "Sari", hub: "Surabaya", phone: "0812-1100-2204", email: "sari@example.com" },
  { id: "S5", code: "S05", name: "Yoga", hub: "Semarang", phone: "0812-1100-2205", email: "yoga@example.com" },
  { id: "S6", code: "S06", name: "Citra", hub: "Jakarta", phone: "0812-1100-2206", email: "citra@example.com" },
  { id: "S7", code: "S07", name: "Dimas", hub: "Bandung", phone: "0812-1100-2207", email: "dimas@example.com" },
  { id: "S8", code: "S08", name: "Rudi", hub: "Surabaya", phone: "0812-1100-2208", email: "rudi@example.com" },
];

const HUB_CENTER: Record<string, [number, number]> = { Jakarta: [-6.2, 106.83], Bandung: [-6.92, 107.61], Surabaya: [-7.27, 112.75], Semarang: [-6.99, 110.42] };
/** Deterministic dummy coordinate within ~6 km of the hub centre. */
function coordOf(id: string, hub: string) {
  const n = Number(id.slice(1));
  const [lat, lng] = HUB_CENTER[hub] ?? [-6.2, 106.83];
  return `${(lat + (((n * 37) % 100) - 50) / 900).toFixed(6)},${(lng + (((n * 61) % 100) - 50) / 900).toFixed(6)}`;
}
const o = (id: string, name: string, hub: string, address: string, owner: string): Outlet =>
  ({ id, code: `OUT-${id.slice(1).padStart(4, "0")}`, name, hub, address, owner, coord: coordOf(id, hub), duration: [15, 20, 30][Number(id.slice(1)) % 3] });
/* ---------- generated dummy data (dense daily schedule) ---------- */

const NAME_A = ["Sumber", "Maju", "Jaya", "Berkah", "Sinar", "Mitra", "Cahaya", "Karya", "Sejahtera", "Makmur", "Abadi", "Lestari", "Mulia", "Harapan", "Rejeki", "Bintang", "Prima", "Sentral"];
const NAME_B = ["Plastik", "Makmur", "Abadi", "Jaya", "Sentosa", "Utama", "Baru", "Mandiri", "Agung", "Sakti", "Indah", "Murni", "Sumber", "Raya", "Kencana", "Gemilang", "Perkasa", "Sukses"];
const STREETS: Record<string, string[]> = {
  Jakarta: ["Jl. Pasar Minggu", "Jl. Pramuka", "Jl. Daan Mogot", "Jl. Gunung Sahari", "Jl. Fatmawati", "Jl. Pemuda"],
  Bandung: ["Jl. Soekarno-Hatta", "Jl. Pasirkaliki", "Jl. Buah Batu", "Jl. Cikutra"],
  Surabaya: ["Jl. Rungkut", "Jl. Darmo", "Jl. Kenjeran", "Jl. Ngagel"],
  Semarang: ["Jl. Pandanaran", "Jl. Majapahit", "Jl. Setiabudi", "Jl. Kaligawe"],
};
const OWNERS = ["Pak Agus", "Bu Sri", "Pak Dedi", "Bu Yanti", "Pak Rahmat", "Bu Wati", "Pak Eko", "Bu Rina", "Pak Tono", "Bu Ani"];
/** Outlets per salesman: 30 → about 4–6 visits per working day. */
export const OUTLETS_PER_SALESMAN = 30;

function generatedOutlets(): Outlet[] {
  const out: Outlet[] = [];
  let n = 100;
  const used = new Set<string>();
  SALESMEN.forEach((sm, si) => {
    for (let i = 0; i < OUTLETS_PER_SALESMAN; i++) {
      let k = si * 37 + i * 7;
      let name = "";
      for (let tries = 0; tries < 1000; tries++, k++) {
        name = `Toko ${NAME_A[k % NAME_A.length]} ${NAME_B[Math.floor(k / NAME_A.length) % NAME_B.length]}`;
        if (NAME_A[k % NAME_A.length] === NAME_B[Math.floor(k / NAME_A.length) % NAME_B.length]) continue;
        if (!used.has(name)) break;
      }
      if (used.has(name)) name = `${name} ${i + 1}`;
      used.add(name);
      const st = STREETS[sm.hub];
      out.push(o(`O${n++}`, name, sm.hub, `${st[i % st.length]} ${10 + ((i * 13) % 180)}, ${sm.hub}`, OWNERS[(si + i) % OWNERS.length]));
    }
  });
  return out;
}

/** Spreads a salesman's generated outlets over Senin–Sabtu; one in three rounds is biweekly, every 5th gets a 2nd visit day. */
function denseLines(salesmanId: string, seq: { n: number }): ReturnType<typeof line>[] {
  const si = SALESMEN.findIndex((s) => s.id === salesmanId);
  const mine = generatedOutlets().filter((x) => Number(x.id.slice(1)) >= 100 + si * OUTLETS_PER_SALESMAN && Number(x.id.slice(1)) < 100 + (si + 1) * OUTLETS_PER_SALESMAN);
  const out: ReturnType<typeof line>[] = [];
  mine.forEach((x, i) => {
    out.push(line(seq.n++, x.id, salesmanId, HARI[i % 6], Math.floor(i / 6) % 3 === 2 ? "biweekly" : "weekly"));
    if (i % 5 === 0) out.push(line(seq.n++, x.id, salesmanId, HARI[(i + 3) % 6], "weekly"));
  });
  return out;
}

export const OUTLETS: Outlet[] = [
  o("O1", "Toko Haris", "Jakarta", "Jl. Pasar Baru 12, Jakarta Pusat", "Pak Haris"),
  o("O2", "Toko Sandhy", "Jakarta", "Jl. Tebet Raya 45, Jakarta Selatan", "Pak Sandhy"),
  o("O3", "Toko Frengky", "Jakarta", "Jl. Mangga Dua 8, Jakarta Utara", "Pak Frengky"),
  o("O4", "Toko Mile", "Jakarta", "Jl. Kemang Raya 20, Jakarta Selatan", "Bu Mila"),
  o("O5", "Toko Sumber Rejeki", "Jakarta", "Jl. Cempaka Putih 3, Jakarta Pusat", "Pak Hendra"),
  o("O6", "Toko Maju Jaya", "Jakarta", "Jl. Kramat Jati 77, Jakarta Timur", "Bu Lina"),
  o("O7", "Toko Plastik Abadi", "Bandung", "Jl. Kosambi 15, Bandung", "Pak Ujang"),
  o("O8", "Toko Sinar Baru", "Bandung", "Jl. Cibadak 40, Bandung", "Bu Euis"),
  o("O9", "Toko Berkah", "Surabaya", "Jl. Pasar Atom 9, Surabaya", "Pak Slamet"),
  o("O10", "Toko Sentosa", "Surabaya", "Jl. Kapasan 21, Surabaya", "Bu Ning"),
  o("O11", "Toko Laris", "Semarang", "Jl. Johar 5, Semarang", "Pak Joko"),
  ...generatedOutlets(),
];


export const OPPS: Opportunity[] = [
  { id: "OP-001", name: "Order perdana kursi", outletName: "Toko Sumber Rejeki", salesmanId: "S1", value: 8500000, stage: "Prospek", nextFollowUp: "2026-11-25" },
  { id: "OP-002", name: "Restock container box", outletName: "Toko Maju Jaya", salesmanId: "S2", value: 12000000, stage: "Dijadwalkan", nextFollowUp: "2026-11-20" },
  { id: "OP-003", name: "Produk baru rak susun", outletName: "Toko Plastik Abadi", salesmanId: "S3", value: 6300000, stage: "Negosiasi", nextFollowUp: "2026-11-19" },
  { id: "OP-004", name: "Proyek meja lipat sekolah", outletName: "Toko Berkah", salesmanId: "S4", value: 35000000, stage: "Negosiasi", nextFollowUp: "2026-11-27" },
  { id: "OP-005", name: "Gelas plastik katering", outletName: "Toko Laris", salesmanId: "S5", value: 4600000, stage: "Menang", nextFollowUp: "2026-11-20" },
  { id: "OP-006", name: "Ember grosir", outletName: "Toko Sentosa", salesmanId: "S4", value: 3100000, stage: "Batal", nextFollowUp: "2026-11-18" },
  { id: "OP-007", name: "Toko baru – paket starter", outletName: "Toko Cahaya Indah", salesmanId: "S6", value: 5200000, stage: "Prospek", nextFollowUp: "2026-11-21" },
  { id: "OP-008", name: "Tempat sampah perkantoran", outletName: "Toko Prima Jaya", salesmanId: "S1", value: 18700000, stage: "Negosiasi", nextFollowUp: "2026-11-24" },
  { id: "OP-009", name: "Container box gudang", outletName: "Toko Mitra Agung", salesmanId: "S7", value: 22400000, stage: "Dijadwalkan", nextFollowUp: "2026-11-17" },
  { id: "OP-010", name: "Kursi acara hajatan", outletName: "Toko Karya Sentosa", salesmanId: "S8", value: 9800000, stage: "Prospek", nextFollowUp: "2026-11-26" },
  { id: "OP-011", name: "Baskom & ember pasar", outletName: "Toko Rejeki Plastik", salesmanId: "S2", value: 7400000, stage: "Menang", nextFollowUp: "2026-11-16" },
  { id: "OP-012", name: "Rak susun minimarket", outletName: "Toko Bintang Utama", salesmanId: "S5", value: 15600000, stage: "Negosiasi", nextFollowUp: "2026-11-22" },
  { id: "OP-013", name: "Meja lipat kantin", outletName: "Toko Harapan Baru", salesmanId: "S3", value: 11200000, stage: "Menang", nextFollowUp: "2026-11-14" },
  { id: "OP-014", name: "Gelas plastik kafe", outletName: "Toko Sinar Jaya", salesmanId: "S6", value: 3900000, stage: "Dijadwalkan", nextFollowUp: "2026-11-25" },
];

/** Monthly sales target per salesman (Nov 2026). */
export const TARGETS: Record<string, number> = { S1: 180000000, S2: 160000000, S3: 150000000, S4: 170000000, S5: 140000000, S6: 150000000, S7: 130000000, S8: 140000000 };

function line(n: number, outletId: string, salesmanId: string, hari: Hari, siklus: Siklus) { return { id: `L${n}`, outletId, salesmanId, hari, siklus }; }
const seq = { n: 100 };

export const CALLPLANS: Callplan[] = [
  {
    id: "CP-202611-001", hub: "Jakarta", startDate: "2026-11-09", endDate: "2026-11-20", status: "Published", fileName: "callplan_jakarta_9-20nov.xlsx",
    lines: [line(1, "O1", "S1", "Senin", "weekly"), line(2, "O2", "S1", "Selasa", "biweekly"), line(3, "O5", "S2", "Rabu", "weekly"), line(4, "O6", "S2", "Kamis", "weekly"), ...denseLines("S1", seq), ...denseLines("S2", seq), ...denseLines("S6", seq)],
    createdBy: "Rina Admin", createdAt: "2026-11-06 09:12", updatedBy: "Dewi Supervisor", updatedAt: "2026-11-07 10:05",
    audit: [
      { at: "2026-11-06 09:12", by: "Rina Admin", action: "Import", note: "Import dari callplan_jakarta_9-20nov.xlsx" },
      { at: "2026-11-06 14:30", by: "Rina Admin", action: "Edit", note: "Toko Sandhy: siklus weekly → biweekly" },
      { at: "2026-11-07 09:40", by: "Dewi Supervisor", action: "Approve" },
      { at: "2026-11-07 10:05", by: "Dewi Supervisor", action: "Publish", note: "Dikirim ke Mile Field sebagai jadwal kunjungan" },
    ],
  },
  {
    id: "CP-202611-002", hub: "Surabaya", startDate: "2026-11-23", endDate: "2026-12-04", status: "Approved", fileName: "callplan_sby_23nov-4des.xlsx",
    lines: [line(5, "O9", "S4", "Senin", "weekly"), line(6, "O10", "S4", "Rabu", "biweekly"), ...denseLines("S4", seq), ...denseLines("S8", seq)],
    createdBy: "Rina Admin", createdAt: "2026-11-19 08:30", updatedBy: "Dewi Supervisor", updatedAt: "2026-11-20 16:10",
    audit: [
      { at: "2026-11-19 08:30", by: "Rina Admin", action: "Import", note: "Import dari callplan_sby_23nov-4des.xlsx" },
      { at: "2026-11-20 16:10", by: "Dewi Supervisor", action: "Approve" },
    ],
  },
  {
    id: "CP-202611-003", hub: "Bandung", startDate: "2026-11-30", endDate: "2026-12-11", status: "Draft", fileName: "callplan_bdg.xlsx",
    lines: [line(7, "O7", "S3", "Selasa", "weekly"), line(8, "O8", "S3", "Kamis", "biweekly"), ...denseLines("S3", seq), ...denseLines("S7", seq)],
    createdBy: "Rina Admin", createdAt: "2026-11-21 11:00", updatedBy: "Rina Admin", updatedAt: "2026-11-21 11:00",
    audit: [{ at: "2026-11-21 11:00", by: "Rina Admin", action: "Import", note: "Import dari callplan_bdg.xlsx" }],
  },
  ...(["Bandung", "Surabaya", "Semarang"] as const).map((hub, i): Callplan => ({
    id: `CP-202611-00${4 + i}`, hub, startDate: "2026-11-09", endDate: "2026-11-20", status: "Published", fileName: `callplan_${hub.toLowerCase()}_9-20nov.xlsx`,
    lines: SALESMEN.filter((s) => s.hub === hub).flatMap((s) => denseLines(s.id, seq)),
    createdBy: "Rina Admin", createdAt: "2026-11-06 09:30", updatedBy: "Dewi Supervisor", updatedAt: "2026-11-07 10:20",
    audit: [
      { at: "2026-11-06 09:30", by: "Rina Admin", action: "Import", note: `Import dari callplan_${hub.toLowerCase()}_9-20nov.xlsx` },
      { at: "2026-11-07 09:50", by: "Dewi Supervisor", action: "Approve" },
      { at: "2026-11-07 10:20", by: "Dewi Supervisor", action: "Publish", note: "Dikirim ke Mile Field sebagai jadwal kunjungan" },
    ],
  })),
];

