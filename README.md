# SFA — PJP Demo

Demo SFA: Callplan dan PJP. Frontend-only (React + Vite), data dummy disimpan di browser (localStorage). Demo lama (`sales-ops-web`) tetap dipakai terpisah.

## Menu
- **Dashboard** — jumlah callplan per status, siklus berjalan / berikutnya per Hub, aktivitas terakhir
- **Master** — Product, Outlet, Salesman (referensi untuk validasi import)
- **Sales** — Pipeline (kanban), Callplan

## Callplan
1. **Import** — form: Hub, start cycle date, end cycle date + file Excel kolom `Toko | Salesman | Hari | Siklus` (format persis contoh klien; baris info `start date cycle : … | Hub : …` di atas header otomatis mengisi form). Tombol *Template* dan *Pakai contoh file* tersedia.
2. Hasilnya **callplan baru berstatus Draft** dengan ID `CP-YYYYMM-NNN`.
3. **Edit** (hanya Draft) → **Approve** → **Publish** (dikirim ke Mile Field sebagai jadwal kunjungan).
4. **Callplan yang sudah Approved/Published tidak bisa diedit.** Perubahan = import callplan baru untuk siklus berikutnya.

### Aturan validasi
| Aturan | Hasil |
|---|---|
| Siklus beririsan dengan callplan lain di Hub yang sama (Draft/Approved/Published) — **slicing** | Ditolak (import, edit tanggal, approve) |
| Siklus sama persis dengan callplan lain di Hub yang sama — **redundant** | Ditolak |
| End cycle date < start cycle date | Ditolak |
| Toko / Salesman tidak ada di master, atau beda Hub | Baris error, dilewati |
| Hari bukan Senin–Sabtu, siklus bukan weekly/biweekly | Baris error, dilewati |
| Baris duplikat (toko + salesman + hari sama) dalam file | Baris kedua error, dilewati |

Tanggal kunjungan: `weekly` = setiap hari tersebut dalam siklus; `biweekly` = minggu ke-1, 3, 5… dihitung dari start cycle date.

### Audit trail
Setiap callplan menyimpan created by/at, updated by/at, dan log aksi **Import, Edit, Approve, Publish** (siapa, kapan, keterangan perubahan).

### Akses (demo)
Hak akses hanya dari permission user: `import_callplan`, `edit_callplan`, `approve_callplan`, `publish_callplan`. Ganti user lewat menu kanan atas (Admin Sales / Sales Supervisor / Super Admin). *Reset data demo* ada di menu yang sama.

## Jalankan
```bash
npm install
npm run dev      # http://localhost:5181
npm run build    # output dist/ (base relatif, bisa di GitHub Pages)
```

## Setup wizard (gate)

A fresh org opens on **Setup** until it is finished: Kebutuhan → Izin → Data Source → Master Data → Review. Nothing is written until **Selesai**; then data sources are adopted or created and Product, Customer, Salesman and Vehicle are upserted (matched on kode / email / Kode Salesman, so a re-run never duplicates). Master data comes from sample rows, one Excel file (sheets Product, Customer, Salesman, Vehicle) or "isi nanti"; vehicles can be generated one per salesman.

Built to move into a `mile-v4-ui-plugin-sdk` plugin with little change (pattern from branch `custom-module/png-order-import`):

| POC | Plugin |
|---|---|
| `src/setup/model.ts`, `apply.ts`, `master-import.ts` | copy as is (pure logic, same names as the SDK wizard) |
| `src/setup/backend.ts` local implementation in `store/app-store.tsx` | implementation on `usePluginHost().http`, mapping in the header of `backend.ts` |
| `pages/setup.tsx` (shadcn components) | same component tree with `@mile/ui` (Button, Badge, Card, Input, Label, Table) |
| `setup` in localStorage | `configApi.patch({ setup })` in org-data |
| gate in `App.tsx` | gate in the plugin's main page (`isSetupComplete`) |

## Open from a MileApp custom module

Register a custom module of type **Web**. mile-v4-ui (`src/lib/plugins/resolveModuleUrl.ts`) opens it in one of two ways, and both work:

| Registered URL | What v4 opens |
|---|---|
| `https://kharisma-mile.github.io/pjp/?st={SHORT_TOKEN}#/pjp` (recommended) | `{SHORT_TOKEN}` replaced by a one-time token; the app trades it for the bearer via `POST /short-token/resolve` |
| `https://kharisma-mile.github.io/pjp/#/pjp` | v4 appends `?token=<login token>` at the end (inside the hash) |

v4 does not replace a `{token}` placeholder (that was v3); an old `?token={token}` URL still works because the appended token is read too.

On load the app takes the token, removes it from the address bar, keeps it in sessionStorage for the tab, and reads the org it belongs to (`GET /organizations`). So the page follows whichever org the module is installed in:

- PJP goes live straight away on the hub with the most Task Schedules (switchable), no login dialog.
- Setup wizard and master pages (Product, Outlet, Salesman, Vehicle) work on the org: permissions from the user's role, data sources listed and adopted from `/api/v4/data-types`, rows read from `/api/v4/data`, `/vehicles`, `/users` (`src/lib/mile-master.ts`, `src/setup/mile-backend.ts`). Writing master rows to a real org (import / sample) is not enabled yet.
- Local POC data (setup record, callplans) is stored per org id.
- The topbar shows `MileApp · <org>`. A missing, used or expired token falls back to demo mode.
