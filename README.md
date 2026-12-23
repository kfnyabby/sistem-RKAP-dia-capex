# Sistem RKAP (DIA CAPEX) — PT Cipta Nirmala & PT Cipta Nirmala Husada

Aplikasi web terintegrasi untuk penyusunan, validasi berjenjang, konsolidasi, dan pelaporan **Rencana Kerja dan Anggaran Perusahaan (RKAP)** — mencakup **Anggaran Biaya (OPEX)** dan **Anggaran Investasi (CAPEX)** — bagi unit kerja di lingkungan **PT Cipta Nirmala (CN / RS Semen Gresik)** dan **PT Cipta Nirmala Husada (CNH)**.

---

## 1. Tujuan Aplikasi

Sistem ini menggantikan proses penyusunan RKAP berbasis lembar kerja manual yang tersebar di tiap unit kerja dengan satu alur kerja terpusat:

- **Standarisasi pengisian unit**: PIC Unit menyusun anggaran biaya berdasarkan katalog master barang dan harga resmi per perusahaan, sekaligus melihat pembanding pemakaian logistik tahun sebelumnya secara otomatis.
- **Kepatuhan aturan investasi**: Pengajuan belanja modal divalidasi otomatis terhadap ambang batas investasi (`> Rp 5.000.000`), kelengkapan narasi strategis, dan perhitungan estimasi penyusutan.
- **Alur persetujuan akuntabel**: Mendukung pengajuan berjenjang (`DRAFT → DIAJUKAN → DISETUJUI → FINAL`), pengembalian dengan catatan wajib, pemangkasan (*budget cut*) per baris, serta prinsip *maker-checker* (pengaju tidak boleh menyetujui dokumennya sendiri).
- **Konsolidasi siap ERP**: Menyediakan dashboard pemantauan dan tiga format laporan konsolidasi (Rekap per Unit, Matriks Unit × COA format ERP, dan Laporan per COA beserta rincian unit) yang dapat diekspor ke `.xlsx`.

---

## 2. Arsitektur

Aplikasi memakai arsitektur *client-server* terpisah (*monorepo* dua paket: `backend/` dan `frontend/`):

| Lapisan | Teknologi Utama | Keterangan |
|---|---|---|
| **Frontend** | React 19, Vite 8, React Router 7, TanStack Query 5, Axios, Lucide React | SPA dengan pemisahan halaman per modul, *cache* query otomatis, dan pengiriman header CSRF otomatis |
| **Backend** | Node.js (CommonJS), Express 5, Zod 4, ExcelJS 4, Multer 2 | Arsitektur berlapis (*Routes → Middleware → Controllers → Services → Repositories*) |
| **Database** | PostgreSQL (`pg` driver SQL murni, tanpa ORM) | 30 tabel domain terkelola melalui 13 migrasi SQL berurutan di `backend/migrations/` |
| **Keamanan** | `express-session` + `connect-pg-simple`, `bcryptjs`, `helmet`, `express-rate-limit` | Sesi *httpOnly cookie* tersimpan di PostgreSQL, proteksi CSRF (`X-CSRF-Token`), RBAC 3 peran (*PIC Unit*, *Manager*, *Akuntansi*), dan isolasi akses unit *fail-closed* |

Dokumentasi kontrak API resmi (OpenAPI 3.0) tersedia di [`docs/openapi.yaml`](docs/openapi.yaml) dan [`docs/openapi.json`](docs/openapi.json). Panduan alur kode sederhana untuk presentasi dan serah terima tersedia di [`docs/PANDUAN_KODE.md`](docs/PANDUAN_KODE.md).

---

## 3. Struktur Folder

```text
.
├── backend/                     # API Server Express 5 + PostgreSQL
│   ├── db.js                    # Pool koneksi PostgreSQL (mendukung DB_* atau DATABASE_URL)
│   ├── index.mjs                # Entry point server & penjadwal tutup otomatis
│   ├── migrations/              # 13 berkas migrasi SQL berurutan (001–013)
│   ├── scripts/                 # Utilitas CLI (migrate, seed, bootstrap-admin, generate_openapi)
│   ├── seeds/                   # Data awal fiktif untuk pengembangan lokal
│   ├── src/
│   │   ├── app.js               # Konfigurasi Express, keamanan, sesi, CSRF, dan router
│   │   ├── routes/              # Definisi endpoint per modul
│   │   ├── middleware/          # Auth, RBAC, isolasi unit, CSRF, rate limit, error handler
│   │   ├── controllers/         # Penerimaan request HTTP & format response
│   │   ├── services/            # Logika bisnis, kalkulasi, import/export Excel
│   │   ├── repositories/        # Query SQL murni ke PostgreSQL
│   │   └── validators/          # Skema validasi input (Zod)
│   └── tests/                   # Rangkaian tes integrasi & keamanan (Vitest + Supertest)
├── frontend/                    # Aplikasi Web React 19 + Vite 8
│   ├── public/                  # Aset statis (logo & ilustrasi)
│   └── src/
│       ├── api/                 # Klien Axios & fungsi pemanggilan endpoint per modul
│       ├── auth/                # AuthContext & ProtectedRoute (RBAC)
│       ├── components/          # Komponen UI reusable (common, layout, entry, proses, master, laporan, pengaturan)
│       ├── pages/               # Halaman utama aplikasi (Login, Dashboard, Entry, Proses, Display, Laporan, Pengaturan)
│       └── styles/              # Stylesheet desain aplikasi
├── docs/                        # Dokumentasi utama produk, desain, API, & panduan kode
│   ├── PANDUAN_KODE.md          # Penjelasan arsitektur, alur utama, tabel, & aturan bisnis untuk presentasi
│   ├── PRD.md                   # Spesifikasi kebutuhan produk
│   ├── DESIGN.md                # Spesifikasi desain & arsitektur UI
│   ├── openapi.yaml / .json     # Spesifikasi OpenAPI 3.0
│   ├── api/                     # Referensi endpoint API
│   ├── mockup/                  # Mockup referensi antarmuka
│   └── proses-pengembangan/     # Arsip proses pengembangan (AGENTS, CLAUDE, DECISIONS, reports)
├── .gitignore
├── vercel.json                  # Konfigurasi deployment frontend + serverless API
└── README.md
```

---

## 4. Prasyarat & Variabel Lingkungan

### Prasyarat
- **Node.js** `>= 20.x`
- **PostgreSQL** `>= 15.x`
- **npm** `>= 10.x`

### Konfigurasi `.env`
Salin templat konfigurasi backend dan isi nilainya sesuai lingkungan lokal Anda:

```bash
cp backend/.env.example backend/.env
```

> **Catatan keamanan**: Jangan pernah meng-commit `backend/.env` ke Git. Frontend tidak memerlukan file `.env` tersendiri pada mode pengembangan lokal karena Vite meneruskan `/api` ke `http://localhost:5000` melalui `frontend/vite.config.js`.

Daftar variabel di [`backend/.env.example`](backend/.env.example):

| Variabel | Wajib | Keterangan | Contoh |
|---|---|---|---|
| `PORT` | Tidak (default `5000`) | Port server Express | `5000` |
| `DB_HOST` | Ya (jika tanpa `DATABASE_URL`) | Host PostgreSQL | `localhost` |
| `DB_PORT` | Tidak (default `5432`) | Port PostgreSQL | `5432` |
| `DB_USER` | Ya (jika tanpa `DATABASE_URL`) | Username PostgreSQL | `postgres` |
| `DB_PASSWORD` | Ya (jika tanpa `DATABASE_URL`) | Password PostgreSQL | `your_password` |
| `DB_NAME` | Ya (jika tanpa `DATABASE_URL`) | Nama database PostgreSQL | `rkap_db` |
| `DATABASE_URL` | Opsional | Alternatif string koneksi penuh (mis. Supabase / Neon / Vercel) | `postgresql://user:pass@host:5432/rkap_db` |
| `DB_SSL` | Opsional | Aktifkan SSL koneksi database (`true` / `false`) | `true` |
| `SESSION_SECRET` | Ya (produksi) | Kunci acak minimal 32 karakter untuk menandatangani cookie sesi | `ganti_dengan_string_acak_minimal_32_karakter` |
| `CORS_ORIGIN` | Opsional | Daftar origin frontend yang diizinkan (dipisah koma) | `http://localhost:3000,http://127.0.0.1:3000` |
| `INITIAL_ACCOUNTANT_NAME` | Saat bootstrap | Nama akun Akuntansi awal produksi | `Admin Akuntansi` |
| `INITIAL_ACCOUNTANT_EMAIL` | Saat bootstrap | Email akun Akuntansi awal produksi | `akuntansi@ciptanirmala.com` |
| `INITIAL_ACCOUNTANT_PASSWORD` | Saat bootstrap | Password akun Akuntansi awal (min. 8 karakter) | `PasswordAman123!` |

---

## 5. Instalasi, Migrasi, Seed, dan Menjalankan Aplikasi

### 1. Instalasi Dependensi
```bash
npm --prefix backend install
npm --prefix frontend install
```

### 2. Migrasi Basis Data
Menjalankan seluruh migrasi SQL berurutan (`001` sampai `013`) dan mencatat riwayatnya pada tabel `schema_migrations`:
```bash
npm --prefix backend run migrate
```

### 3. Mengisi Data Awal Fiktif (Pengembangan / Demo)
Mengisi master data contoh (perusahaan CN & CNH, unit kerja fiktif, COA, barang, harga, periode, dan akun demo):
```bash
npm --prefix backend run seed
```

### 4. Bootstrap Akun Akuntansi Pertama (Produksi)
Untuk server produksi kosong tanpa data seed, buat akun Akuntansi pertama melalui variabel `INITIAL_ACCOUNTANT_*` di `backend/.env`:
```bash
npm --prefix backend run bootstrap-admin
```
Skrip ini bersifat *idempotent* — akan berhenti aman jika sudah ada akun Akuntansi aktif di database.

### 5. Menjalankan Server Pengembangan
Jalankan di dua terminal terpisah:
```bash
# Terminal 1 — Backend API (http://localhost:5000)
npm --prefix backend run dev

# Terminal 2 — Frontend Vite (http://localhost:3000)
npm --prefix frontend run dev
```
Akses aplikasi di browser pada `http://localhost:3000`.

### 6. Build Produksi Frontend
```bash
npm --prefix frontend run build
```

---

## 6. Akun Demo Fiktif (Hasil `npm run seed`)

Seluruh akun di bawah ini adalah **akun demo fiktif** khusus untuk pengembangan dan presentasi (bukan kredensial produksi):

| Peran | Email | Kata Sandi | Cakupan Akses |
|---|---|---|---|
| **Akuntansi** | `dya@ptcn.id` | `password123` | Akses penuh seluruh unit, validasi final, penentuan COA, import realisasi, laporan, dan pengaturan |
| **Manager** | `budi@ptcn.id` | `password123` | Menelaah dan menyetujui dokumen unit yang ditugaskan (contoh: MCU & Laboratorium) |
| **PIC Unit** | `rina@ptcn.id` | `password123` | Mengisi dan mengajukan anggaran pada unit yang ditugaskan (contoh: MCU) |

---

## 7. Pengujian, Linter, dan Formatter

```bash
# Tes otomatis backend (Vitest + Supertest)
npm --prefix backend test

# Linter ESLint (backend & frontend)
npm --prefix backend run lint
npm --prefix frontend run lint

# Formatter Prettier (backend & frontend)
npm --prefix backend run format
npm --prefix frontend run format

# Verifikasi build produksi frontend
npm --prefix frontend run build
```

---

## 8. Panduan Import Data & Backup Database

### A. Import Master Data (Barang, COA, Kategori, Unit)
- Dapat dilakukan langsung dari layar **Pengaturan → Master Data** (khusus Akuntansi), lengkap dengan tombol unduh templat `.xlsx` resmi.
- Mendukung pratinjau (`dry_run=true`) untuk memeriksa baris baru, pembaruan, dan peringatan sebelum konfirmasi simpan.

### B. Import Realisasi Pemakaian Logistik
- Dilakukan melalui layar **Proses → Realisasi** (`POST /api/realization-imports`) untuk menjadi data pembanding tahun sebelumnya (`tahun_rkap - 1`) pada Entry Anggaran Biaya, Display, dan Dashboard.
- Format berkas `.xlsx` wajib memuat **6 kolom utama**:
  1. `Tanggal Pemakaian`
  2. `Nama Unit`
  3. `ID Barang`
  4. `Nama Barang`
  5. `Input Pemakaian`
  6. `Harga Beli`
- Kolom opsional `Status` (jika tersedia) disaring otomatis hanya untuk baris berstatus `Terproses`. Nama unit dipetakan otomatis ke master unit (termasuk melalui tabel `unit_aliases`), dan impor selalu melalui tahap **Pratinjau (`PREVIEW`)** sebelum dikonfirmasi (**`CONFIRMED`**).

### C. Backup & Restore PostgreSQL
```bash
# Backup (format custom archive)
pg_dump -h localhost -U postgres -d rkap_db -F c -b -v -f backup_rkap.dump

# Restore
pg_restore -h localhost -U postgres -d rkap_db -v -c backup_rkap.dump
```

---

## 9. Proses Pengembangan

Aplikasi ini dikembangkan secara iteratif dengan memanfaatkan **AI coding agent** sebagai asisten rekayasa perangkat lunak di bawah arahan, verifikasi kebutuhan bisnis, dan pengujian langsung oleh pengembang/penulis proyek magang.

Untuk menjaga konsistensi kualitas, keamanan, dan keterlacakan desain selama pengembangan, seluruh catatan proses didokumentasikan secara transparan di folder [`docs/proses-pengembangan/`](docs/proses-pengembangan/):

- **Catatan Keputusan Teknis & Bisnis**: [`docs/proses-pengembangan/DECISIONS.md`](docs/proses-pengembangan/DECISIONS.md) — mencatat setiap keputusan arsitektur, revisi aturan bisnis, dan penyesuaian perilaku aplikasi beserta alasannya.
- **Pedoman Kerja Agent**: [`docs/proses-pengembangan/AGENTS.md`](docs/proses-pengembangan/AGENTS.md) dan [`docs/proses-pengembangan/CLAUDE.md`](docs/proses-pengembangan/CLAUDE.md) — aturan ketat yang membatasi ruang lingkup perubahan, melarang data asli masuk ke repositori, serta mewajibkan verifikasi tes/lint/build.
- **Laporan Fase & Pembersihan**: [`docs/proses-pengembangan/reports/`](docs/proses-pengembangan/reports/) — berisi laporan ringkasan tiap tahapan pengembangan hingga laporan pembersihan akhir repositori ([`pembersihan.md`](docs/proses-pengembangan/reports/pembersihan.md)).
