# Panduan & Handoff Pengerjaan Laporan Magang — Sistem RKAP (DIA CAPEX) RSSG

Dokumen ini disiapkan sebagai **konteks lengkap (handoff)** agar pengerjaan laporan magang/PKL dapat dilanjutkan di percakapan baru tanpa kehilangan konteks, draf yang sudah selesai, referensi ilmiah ber-DOI, maupun detail teknis terbaru dari sistem yang sudah dibangun.

> **Cara memakai di percakapan baru:**
> Cukup kirim pesan di chat baru:
> *"Baca `docs/LAPORAN_MAGANG_HANDOFF.md`, lalu bantu lanjutkan pengerjaan laporan magang mulai dari BAB II / BAB III."*

---

## 1. Aturan Wajib Penulisan (Harus Dipatuhi AI di Percakapan Baru)

1. **Dilarang Halusinasi (Zero Hallucination):**
   - Jangan pernah mengarang fitur, nama tabel, kolom database, alur sistem, atau hasil pengujian yang tidak ada di repositori `c:\projek RKAP`. Seluruh detail teknis **wajib** merujuk pada kode nyata di `backend/`, `frontend/`, `backend/migrations/`, `docs/PRD.md`, dan `docs/DECISIONS.md`.
   - Jangan pernah mengarang sitasi/daftar pustaka. Setiap referensi jurnal tambahan **wajib nyata, memiliki DOI aktif yang terverifikasi, relevan dengan klaim kalimatnya, dan PDF-nya terbuka (*open-access* / bisa diunduh langsung)**.
2. **Gaya Penulisan & Format:**
   - Mengikuti struktur laporan PKL kampus (**Universitas Muhammadiyah Gresik / UMG**).
   - Bahasa Indonesia akademik yang lugas, runtut, tidak bertele-tele, dan tidak terkesan buatan AI. Istilah asing dicetak miring (*italic*).
   - Kerjakan dalam bentuk **teks Markdown dulu** per bab/subbab agar hemat token dan mudah direvisi sebelum dipindahkan ke Word (`.docx`).
   - Kutipan dalam teks dan Daftar Pustaka menggunakan gaya **IEEE (*Institute of Electrical and Electronics Engineers*)** dengan penomoran urut kemunculan (`[1]`, `[2]`, dst.).

---

## 2. Parameter Utama Laporan (Sudah Ditetapkan)

| Parameter | Ketentuan |
| --- | --- |
| **Judul / Topik Sistem** | Analisis, Perancangan, dan Implementasi Sistem RKAP Terintegrasi (DIA CAPEX) Berbasis Web pada Rumah Sakit Semen Gresik |
| **Instansi Tempat Magang** | Rumah Sakit Semen Gresik (RSSG) — mengelola dua entitas: **PT Cipta Nirmala (CN)** dan **Cipta Nirmala Husada (CNH)** |
| **Waktu Pelaksanaan** | **05 Oktober 2026 – 18 Desember 2026** |
| **Cakupan Pembahasan** | **Seluruh sistem (end-to-end)** |
| **Metode Pengembangan** | **Waterfall** (Analisis Kebutuhan → Perancangan → Implementasi → Pengujian) |
| **Metode Pengujian** | **Black Box Testing** |

---

## 3. Kerangka Daftar Isi Lengkap (Sesuai Format Contoh Laporan Kampus)

- **BAB I PENDAHULUAN** *(Sudah selesai — lihat Bagian 4 di bawah)*
  - `1.1` Latar Belakang
  - `1.2` Materi Tugas Khusus
  - `1.3` Tujuan Tugas Khusus
  - `1.4` Waktu dan Tempat Tugas Khusus
  - `1.5` Sistematika Penulisan
- **BAB II PROFIL TEMPAT KERJA PRAKTIK** *(Belum — butuh data profil resmi RSSG dari penulis)*
  - `2.1` Sejarah Rumah Sakit Semen Gresik
  - `2.2` Visi dan Misi
  - `2.3` Struktur Organisasi
- **BAB III ANALISIS DAN PERANCANGAN SISTEM** *(Mengikuti format resmi contoh laporan UMG)*
  - `3.1` Analisis Sistem (proses penyusunan RKAP manual menggunakan Excel & surel, daftar permasalahan, dan kesimpulan analisis)
  - `3.2` Hasil Analisis (solusi Sistem RKAP Terintegrasi beserta Diagram Alur / *Flowchart* prosedur sistem)
  - `3.3` Perancangan Sistem
    - `3.3.1` Diagram Konteks (3 entitas: PIC Unit, Manager, Akuntansi)
    - `3.3.2` Diagram Berjenjang (*Top Level* dan *Level 0*)
    - `3.3.3` *Data Flow Diagram* (Level 0)
  - `3.4` Basis Data (*Database*)
    - `3.4.1` Struktur Tabel (`Nama Field | Tipe Data | Ukuran | Keterangan` dari migrasi `001` s.d. `013`)
    - `3.4.2` *Entity Relationship Diagram* (ERD)
  - `3.5` Perancangan Antarmuka (*Interface*) (desain *wireframe* halaman-halaman utama sistem)
  - `3.6` Spesifikasi Kebutuhan Perangkat Keras dan Perangkat Lunak
    - `3.6.1` Perangkat Keras
    - `3.6.2` Perangkat Lunak
- **BAB IV IMPLEMENTASI DAN PENGUJIAN SISTEM** *(Belum — siap disusun dari halaman UI & skenario uji sistem)*
  - `4.1` Implementasi Sistem (penjelasan antarmuka tiap halaman + tempat tangkapan layar)
  - `4.2` Pengujian Sistem (konsep pengujian fungsional *Black Box*)
  - `4.3` Hasil Pengujian dengan Metode *Black Box* (tabel skenario pengujian per fitur: Fitur, Skenario, Hasil yang Diharapkan, Hasil Pengujian, Kesimpulan)
- **BAB V PENUTUP** *(Belum)*
  - `5.1` Kesimpulan (menjawab langsung 4 poin pada `1.3 Tujuan Tugas Khusus`)
  - `5.2` Saran
- **DAFTAR PUSTAKA** *(Draf awal 7 referensi ber-DOI sudah terverifikasi — lihat Bagian 5)*

---

## 4. Draf BAB I yang Sudah Selesai (Diperbarui dengan Revisi Sistem s.d. 13 Desember 2026)

> **Catatan pembaruan:** Poin realisasi dan laporan pada `1.2` telah diselaraskan dengan revisi terbaru sistem (impor realisasi pemakaian logistik tahun sebelumnya serta laporan Rekap per Unit, Matriks Unit × COA format ERP, dan Laporan per COA).

### BAB I — PENDAHULUAN

#### 1.1 Latar Belakang

Perkembangan teknologi informasi mendorong organisasi untuk mengelola data dan proses kerjanya secara digital agar lebih cepat, akurat, dan dapat ditelusuri. Pada organisasi pelayanan kesehatan, kebutuhan ini semakin besar karena pengambilan keputusan keuangan melibatkan banyak unit kerja dan data dalam jumlah besar. Salah satu proses yang sangat bergantung pada ketepatan data adalah penyusunan Rencana Kerja dan Anggaran Perusahaan (RKAP), karena RKAP menjadi acuan pengendalian biaya dan investasi selama satu tahun berjalan. Penelitian terdahulu menunjukkan bahwa proses perencanaan di rumah sakit yang semula terpisah-pisah dapat diintegrasikan melalui sistem informasi perencanaan berbasis web [1], serta pengelolaan anggaran yang semula berbasis *spreadsheet* manual dapat dialihkan ke sistem informasi berbasis web dengan alur pengajuan, persetujuan, dan pemantauan realisasi yang terstruktur untuk meningkatkan transparansi dan menekan kesalahan manusia [2].

Rumah Sakit Semen Gresik (RSSG) dikelola oleh dua perusahaan, yaitu PT Cipta Nirmala (CN) dan Cipta Nirmala Husada (CNH), dengan puluhan unit kerja yang terdiri dari instalasi pelayanan medik, penunjang medik, rawat inap, serta unit-unit klinik. Setiap tahun, seluruh unit menyampaikan usulan Anggaran Biaya dan Anggaran Investasi (*capital expenditure*/Capex) kepada bagian Akuntansi untuk dikonsolidasikan menjadi RKAP.

Berdasarkan pengamatan selama kegiatan magang, penyusunan RKAP tersebut masih dilakukan secara manual menggunakan *spreadsheet*. Setiap unit mengisi satu berkas Excel yang memuat sekitar 3.000 baris master barang, lalu mengirimkannya kepada Akuntansi melalui surel. Cara ini menimbulkan beberapa permasalahan:

1. pengumpulan data sering terlambat karena berkas dikirim setelah batas waktu (*close*);
2. format berkas antarunit tidak seragam sehingga konsolidasi harus dikerjakan ulang secara manual;
3. tidak ada validasi otomatis, misalnya batas nilai investasi dan kewajiban pengisian; pada berkas yang dianalisis ditemukan angka tersimpan sebagai teks dan 16 barang di master CN tanpa kode akun (COA);
4. pemantauan realisasi pemakaian terhadap anggaran dilakukan secara manual dan periodik;
5. tidak ada jejak audit, sehingga perubahan data sulit ditelusuri (siapa, kapan, dan nilai sebelumnya).

Permasalahan tersebut sejalan dengan temuan Panko [3] bahwa kesalahan pada *spreadsheet* merupakan hal yang umum terjadi, terlebih ketika satu berkas diisi dan digandakan oleh banyak pengguna. Akar permasalahannya adalah belum adanya sistem digital terintegrasi untuk pengelolaan RKAP di RSSG.

Oleh karena itu, dibutuhkan sebuah sistem informasi berbasis web yang memungkinkan unit mengisi anggaran langsung di sistem, Manager memvalidasi, dan Akuntansi mengonsolidasikan serta memantau perbandingan realisasi melalui *dashboard* tanpa pengolahan data manual. Karena sistem digunakan oleh peran dengan kewenangan berbeda (PIC unit, Manager, dan Akuntansi), pengaturan hak akses berbasis peran (*role-based access control*) perlu diterapkan agar setiap pengguna hanya dapat mengakses data sesuai kewenangannya [4].

Pengembangan sistem pada kegiatan magang ini menggunakan metode *waterfall*, yaitu pengembangan yang dikerjakan secara berurutan mulai dari analisis kebutuhan, perancangan, implementasi, hingga pengujian [5], [6]. Metode ini dipilih karena kebutuhan sistem telah dirumuskan sejak awal melalui analisis proses RKAP yang berjalan, sehingga tahapan dapat didokumentasikan secara runtut. Pengujian fungsional sistem dilakukan dengan metode *black box* yang berfokus pada kesesuaian keluaran sistem terhadap masukan tanpa melihat kode program [7].

Berdasarkan uraian tersebut, pada kegiatan magang ini dilakukan analisis, perancangan, dan implementasi **Sistem RKAP Terintegrasi (DIA CAPEX) pada Rumah Sakit Semen Gresik** sebagai aplikasi web yang mencakup pengelolaan master data, penyusunan anggaran biaya dan investasi, alur persetujuan berjenjang, pengaturan periode dan batas waktu pengajuan, impor realisasi pemakaian logistik, laporan rekapitulasi anggaran, dan jejak audit. Diharapkan sistem ini mempercepat konsolidasi, meningkatkan akurasi data, dan memperkuat pengendalian anggaran.

#### 1.2 Materi Tugas Khusus

Materi tugas khusus yang dikerjakan adalah analisis kebutuhan, perancangan, implementasi, dan pengujian sistem informasi RKAP berbasis web secara menyeluruh pada RSSG, yang meliputi:

1. pengelolaan master data (barang logistik beserta harga per perusahaan, bagan akun standar/COA, kelompok kategori biaya, kategori investasi, dan unit kerja) beserta unduh *template* dan impor data dari berkas Excel;
2. pengelolaan pengguna, penugasan unit kerja, dan hak akses berbasis peran untuk tiga peran, yaitu PIC unit, Manager, dan Akuntansi;
3. penyusunan Anggaran Biaya (termasuk sinkronisasi otomatis harga master pada dokumen draf dan pengajuan barang baru yang belum memiliki COA) serta Anggaran Investasi oleh unit kerja (termasuk rekap khusus Laptop & PC dan perhitungan otomatis penyusutan investasi);
4. alur validasi dokumen anggaran berjenjang (`DRAFT`, `DIAJUKAN`, `DISETUJUI`, `DIKEMBALIKAN`, `FINAL`), penentuan COA barang baru oleh Akuntansi, pemangkasan nilai anggaran per baris beserta alasan, dan riwayat status dokumen;
5. pengaturan periode RKAP, batas waktu pengisian dan validasi, serta buka/tutup akses pengajuan per periode maupun *override* per unit;
6. impor data realisasi pemakaian logistik tahun sebelumnya dari berkas Excel beserta pemetaan nama unit (*unit alias*) sebagai pembanding kuantitas dan nilai rupiah usulan RKAP;
7. *dashboard*, tampilan baca-saja lintas unit (*display*), laporan anggaran (Rekap per Unit, Matriks Unit × COA format ERP, dan Laporan per COA beserta ekspor Excel), serta pencatatan jejak audit (*audit trail*).

#### 1.3 Tujuan Tugas Khusus

Tujuan tugas khusus ini adalah merancang, membangun, dan menguji sistem informasi RKAP berbasis web pada RSSG menggunakan metode *waterfall* yang:

1. memungkinkan unit kerja mengisi usulan anggaran biaya dan investasi langsung di sistem tanpa pengiriman berkas Excel melalui surel;
2. menyediakan validasi data otomatis dan alur persetujuan berjenjang antara PIC unit, Manager, dan Akuntansi;
3. menyediakan konsolidasi anggaran dan perbandingan dengan realisasi pemakaian tahun sebelumnya secara otomatis melalui *dashboard* dan laporan;
4. mencatat setiap perubahan data pada jejak audit.

#### 1.4 Waktu dan Tempat Tugas Khusus

Pelaksanaan tugas khusus ini dilakukan pada:

- **Tanggal** : 05 Oktober 2026 – 18 Desember 2026
- **Tempat** : Rumah Sakit Semen Gresik, **[isi alamat lengkap RSSG, misal: Jl. RA. Kartini No. 280, Kesemen, Sukorame, Kec. Gresik, Kabupaten Gresik, Jawa Timur 61111 — pastikan sesuai surat PKL]**

#### 1.5 Sistematika Penulisan

Pada penulisan laporan ini digunakan sistematika sebagai berikut:

- **BAB I : Pendahuluan** — Berisi latar belakang, materi tugas khusus, tujuan tugas khusus, waktu dan tempat tugas khusus, serta sistematika penulisan.
- **BAB II : Profil Tempat Kerja Praktik** — Berisi sejarah, visi dan misi, serta struktur organisasi Rumah Sakit Semen Gresik.
- **BAB III : Analisis dan Perancangan Sistem** — Berisi analisis sistem, hasil analisis (*flowchart*), perancangan sistem (Diagram Konteks, Diagram Berjenjang, dan *Data Flow Diagram* Level 0), perancangan basis data (struktur tabel dan *Entity Relationship Diagram*), perancangan antarmuka (*interface*), serta spesifikasi kebutuhan perangkat keras dan perangkat lunak.
- **BAB IV : Implementasi dan Pengujian Sistem** — Berisi implementasi antarmuka sistem, pengujian sistem, dan hasil pengujian dengan metode *black box*.
- **BAB V : Penutup** — Berisi kesimpulan dan saran.

---

## 5. Daftar Pustaka Terverifikasi (IEEE Style + DOI + Link Unduh PDF)

Seluruh referensi di bawah ini telah diverifikasi metadata Crossref-nya, diurutkan sesuai nomor kemunculan pertama dalam teks (standar IEEE), dan dapat diunduh:

- `[1]` A. Asyhadi, Mery, and M. T. Amril, "Analysis and design of a web-based hospital planning information system based on the Enterprise Application Integration framework," *Jurnal Manajemen Teknologi dan Sistem Informasi (JMS)*, vol. 6, no. 2, pp. 1366–1375, Sep. 2026, doi: 10.33998/jms.2026.6.2.2759.
- `[2]` A. F. Diva and R. A. Putri, "A web-based school budget management information system using the Zero-Based Budgeting method," *Journal of Dinda: Data Science, Information Technology, and Data Analytics*, vol. 6, no. 2, pp. 114–119, 2026, doi: 10.20895/dinda.v6i2.11912.
  - *Link halaman:* https://journals.telkomuniversity.ac.id/dinda/article/view/11912
  - *Link PDF langsung:* https://journals.telkomuniversity.ac.id/dinda/article/download/11912/3598
- `[3]` R. R. Panko, "What we know about spreadsheet errors," *Journal of Organizational and End User Computing*, vol. 10, no. 2, pp. 15–21, 1998, doi: 10.4018/joeuc.1998040102.
- `[4]` R. S. Sandhu, E. J. Coyne, H. L. Feinstein, and C. E. Youman, "Role-based access control models," *Computer*, vol. 29, no. 2, pp. 38–47, Feb. 1996, doi: 10.1109/2.485845.
- `[5]` A. F. Diansyah, M. R. Rahman, R. Handayani, D. D. Nur Cahyo, and E. Utami, "Comparative analysis of software development lifecycle methods in software development: A systematic literature review," *International Journal of Advances in Data and Information Systems*, vol. 4, no. 2, pp. 97–106, 2023, doi: 10.25008/ijadis.v4i2.1295.
- `[6]` F. R. Putri and A. Suharso, "Systematic literature review penggunaan metodologi pengembangan sistem informasi," *INFOTECH journal*, vol. 9, no. 2, pp. 377–382, 2023, doi: 10.31949/infotech.v9i2.6270.
- `[7]` A. Sakinah, F. P. Aditiawan, and A. L. Nurlaili, "Pengujian pada aplikasi manajemen aset menggunakan black box testing," *JATI (Jurnal Mahasiswa Teknik Informatika)*, vol. 8, no. 3, pp. 2814–2823, 2024, doi: 10.36040/jati.v8i3.9524.

**Referensi Cadangan (Bahasa Indonesia, Konteks Anggaran Perusahaan + Metode Waterfall, Open-Access PDF):**
- E. Mulfiani, A. Selao, Marlina, and Masnur, "Sistem informasi rencana anggaran biaya pada perusahaan CV Patodongi," *Jurnal Unitek*, vol. 18, no. 2, pp. 335–345, 2025, doi: 10.52072/unitek.v18i2.1411.
  - *Link PDF langsung:* https://ejurnal.itbriaupesisir.ac.id/index.php/unitek/article/download/1411/765

---

## 6. Ringkasan Teknis Sistem Nyata (Sumber Kebenaran untuk BAB III & BAB IV)

Saat menulis BAB III dan BAB IV di percakapan baru, **selalu cek berkas sumber di repositori** dan gunakan fakta berikut (jangan merujuk bagian lama PRD yang pernah menyebut TypeScript/Prisma/Jurnal Buku Besar karena sudah diperbarui di `AGENTS.md` dan `docs/DECISIONS.md`):

### 6.1 Arsitektur & Teknologi (*Software Requirement*)
- **Frontend (`frontend/`):** JavaScript (JSX), **React 19**, **Vite 8**, `react-router-dom`, `@tanstack/react-query`, `axios`, CSS kustom (`frontend/src/styles/mockup.css`), komponen dropdown pencarian langsung `SearchableSelect`.
- **Backend (`backend/`):** JavaScript (CommonJS), **Node.js** + **Express 5**, koneksi PostgreSQL via driver `pg` **tanpa ORM** (parameterized SQL `$1, $2, ...`), autentikasi sesi berbasis database (`express-session` + `connect-pg-simple`), *password hashing* (`argon2`/`bcrypt`), proteksi CSRF & *rate limiting* login, validasi input (`zod`), ekspor & impor spreadsheet (`exceljs`), pengujian otomatis (`vitest` + `supertest`, 22 berkas uji di `backend/tests/*.test.mjs`).
- **Database:** **PostgreSQL** (dihosting di Supabase), uang disimpan sebagai bilangan bulat Rupiah (`BIGINT`) tanpa *float*, dikelola lewat 13 berkas migrasi SQL berurutan (`backend/migrations/001_create_p0_tables.sql` s.d. `013_realization_logistics_usage.sql`).
- **Deployment:** Vercel.

### 6.2 Peran Pengguna (RBAC)
1. **PIC Unit (`pic`):** Hanya dapat melihat dan mengisi dokumen anggaran pada unit kerja yang ditugaskan kepadanya (`user_units`).
2. **Manager (`manager`):** Memiliki akses pada unit-unit dalam cakupan tanggung jawabnya; dapat mengajukan dokumen sekaligus menelaah, memangkas nilai per baris, menyetujui, atau mengembalikan dokumen unit (dibatasi prinsip *maker-checker* **BR-07**: pengaju tidak boleh menyetujui dokumennya sendiri).
3. **Akuntansi (`akuntansi`):** Akses lintas seluruh unit CN dan CNH; mengelola Master Data, Pengguna & Penugasan Unit, Periode & Override Akses Pengajuan, Penentuan COA Barang Baru, Impor Realisasi Pemakaian Logistik, Validasi/Finalisasi Massal & Pembukaan Kembali (*Reopen*) Dokumen `FINAL`, Laporan & Ekspor Excel, serta Jejak Audit.

### 6.3 Modul & Aturan Bisnis Kunci yang Terimplementasi
1. **Master Data (`PengaturanMasterPage.jsx`):**
   - Tab **Barang** (kode, nama, golongan, satuan, COA biaya, harga terpisah per perusahaan CN & CNH di `item_prices` + riwayat perubahan harga `item_price_history`), **COA**, **Kategori Biaya (`coa_groups`)**, **Kategori Investasi (`investment_categories`)**, **Unit Kerja (`units` & `org_groups`)**, dan **Referensi**.
   - Fitur unduh *template* `.xlsx` (termasuk kolom *Kelompok COA* pada sheet COA), simulasi impor (*dry run*), dan impor massal (mendukung impor harga per perusahaan atau `CN & CNH` sekaligus — Keputusan #103).
2. **Entry Anggaran Biaya (`EntryBiayaPage.jsx`):**
   - Tambah barang dari katalog master, simpan otomatis (*auto-save* dengan *debounce* & *optimistic locking* kolom `version` untuk mencegah bentrok edit).
   - **Sinkronisasi Harga Master Otomatis (Keputusan #108, memperbarui BR-03):** Perubahan harga di Master Barang otomatis memperbarui `price_snapshot` dan total dokumen biaya yang masih `DRAFT` atau `DIKEMBALIKAN` (tercatat sebagai `AUTO_SYNC_DOC_PRICES`), sedangkan dokumen `DIAJUKAN`, `DISETUJUI`, dan `FINAL` tetap terkunci (*immutable*).
   - **Permintaan Barang Baru (`new_item_requests`, BR-17 & BR-18):** PIC dapat mengusulkan barang yang belum ada di master; status `MENUNGGU_COA` belum masuk ke total resmi sampai Akuntansi menetapkan COA dan memasukkannya ke Master Barang di layar **Penentuan COA** (`PenentuanCoaPage.jsx`).
   - Menampilkan pembanding realisasi pemakaian logistik tahun sebelumnya (`tahun RKAP - 1`) per barang dalam **Qty dan Rupiah**.
3. **Entry Anggaran Investasi & Rekap Laptop/PC (`EntryInvestasiPage.jsx`, `LaptopPcPage.jsx`):**
   - Validasi ambang nilai investasi **> Rp 5.000.000** (BR-01, dibaca dinamis dari tabel `settings`).
   - Penentuan otomatis akun COA penyusutan dan masa manfaat (bulan) berdasarkan Kategori Investasi (BR-15).
   - Kalkulasi otomatis beban penyusutan tahun RKAP berjalan: `Jumlah ÷ masa manfaat × (12 − bulan rencana)` dengan Januari = 1 (BR-16), dihitung dari nilai efektif setelah pemangkasan (Keputusan #98).
   - Wajib mengisi 4 kolom justifikasi strategis (Strategi Objektif, *Counter Measure*/KPI, Program Kerja, *Strategic Action*).
   - Tab khusus **Investasi: Laptop & PC** untuk memantau dan merekap pengajuan kategori PC/Laptop lintas unit.
4. **Validasi Berjenjang & Pemangkasan Anggaran (`ValidasiPage.jsx`):**
   - Alur status: `DRAFT` → `DIAJUKAN` → `DISETUJUI` / `DIKEMBALIKAN` (wajib mengisi catatan pengembalian — BR-08; otomatis membuka akses pengisian unit selama *deadline* validasi belum lewat — BR-14) → `FINAL` (terkunci; hanya Akuntansi yang dapat melakukan *Finalisasi Massal* maupun *Buka Kembali / Reopen* dokumen `FINAL` untuk ditinjau ulang dengan alasan wajib — BR-06).
   - Modal telaah rincian dokumen dilengkapi komentar per baris dan fitur **Pemangkasan Anggaran** (`approved_amount`, `cut_reason`, Keputusan #96–#101) tanpa menghapus nilai usulan awal (`amount`).
5. **Periode & Akses Pengajuan (`PengaturanPeriodePage.jsx`):**
   - Pengaturan *fill deadline*, *review deadline*, *lock date*, penutupan otomatis saat tenggat lewat, serta *override* buka/tutup akses pengajuan per unit (`submission_access`).
6. **Impor Realisasi Pemakaian Logistik (`RealisasiPage.jsx` — Keputusan #106, Migrasi `013`):**
   - Mengunggah berkas Excel pemakaian logistik tahun sebelumnya (`tahun RKAP - 1`) dengan 5 kolom wajib (`Tanggal Pemakaian`, `Nama Unit`, `ID Barang`, `Nama Barang`, `Input Pemakaian`) dan kolom opsional (`Status Transaksi` — hanya menghitung `Terproses`, `Total Harga`/`Harga Beli` dengan *fallback* `Input Pemakaian × Harga Master`, `ID Pemakaian`, `Nama Gudang`).
   - Dilengkapi pratinjau batch (`PREVIEW` → `CONFIRMED`), mode `replace_month` / `append`, dan pemetaan nama unit yang belum dikenali ke Master Unit lewat `unit_aliases`.
7. **Dashboard, Display, Laporan & Kontrol Ekspor (`DashboardPage.jsx`, `DisplayBiayaPage.jsx`, `DisplayInvestasiPage.jsx`, `LaporanRekapPage.jsx`, `LaporanMatriksPage.jsx`, `LaporanPerCoaPage.jsx`):**
   - **Dashboard:** KPI ringkasan anggaran, progres pengajuan unit, grafik perbandingan RKAP vs Realisasi `tahun - 1`, dan daftar peringatan pemakaian.
   - **Display Biaya & Investasi:** Tampilan baca-saja lintas unit dengan filter lengkap dan ekspor Excel.
   - **Tiga Layar Laporan (seluruhnya dengan *sticky/freeze table header*):**
     1. *Rekap per Unit (`LaporanRekapPage.jsx`)*: rekap gabungan CN dan CNH berjenjang per perusahaan, unit, dan COA (pilihan dasar angka *Setelah pemangkasan / net* atau *Sebelum pemangkasan / diajukan*).
     2. *Matriks Unit × COA Format ERP (`LaporanMatriksPage.jsx` — Keputusan #105 & #107)*: matriks seluruh unit aktif × kolom COA kategori biaya (`4.x` s.d. `5.99.4`), beban penyusutan investasi langsung masuk ke kolom COA penyusutan (`5.4`, `5.4.1`–`5.4.4`), kolom kiri (`Company` & `Unit`) dan baris header di-*freeze* saat scroll horizontal/vertikal.
     3. *Laporan per COA (`LaporanPerCoaPage.jsx`)*: rekap anggaran biaya per akun COA dilengkapi tombol **Detail** yang membuka *pop-up* rincian per unit (Nama Unit, Keterangan, Nilai Pengajuan, Pemangkasan, Nilai Disetujui).
   - **Peringatan & Blokir Ekspor COA Belum Ditentukan (`PendingCoaAlertBanner.jsx` & `GET /api/reports/pending-coa`):** Menampilkan *banner* peringatan di seluruh layar laporan dan memblokir tombol/endpoint Export Excel (`409 Conflict`) apabila masih terdapat barang atau pengajuan barang baru yang belum ditentukan COA-nya.
8. **Jejak Audit (`PengaturanAuditPage.jsx`):**
   - Menampilkan catatan `audit_logs` (waktu, pengguna, entitas, aksi, detail perubahan data lama vs baru) dengan filter entitas, pengguna, dan rentang tanggal.

### 6.4 Peta Berkas Rujukan Cepat di Repositori
- Kebutuhan awal & aturan bisnis: `docs/PRD.md`
- Seluruh keputusan perubahan desain (#1 s.d. #108): `docs/DECISIONS.md`
- Skema tabel PostgreSQL aktual: `backend/migrations/001_create_p0_tables.sql` s.d. `013_realization_logistics_usage.sql`
- Rute & endpoint backend: `backend/src/routes/`
- Halaman antarmuka frontend: `frontend/src/pages/`
- Skenario pengujian sistem aktual (bahan nyata BAB IV 4.3 *Black Box*): `backend/tests/*.test.mjs`

---

## 7. Checklist Progres & Rencana Tahap Berikutnya

- [x] Membaca format contoh laporan PKL kampus (UMG)
- [x] Menetapkan parameter laporan (05 Okt – 18 Des 2026, metode *Waterfall*, pengujian *Black Box*, cakupan seluruh sistem)
- [x] Mencari & memverifikasi 7+ referensi ilmiah nyata ber-DOI & *open-access* PDF
- [x] Menyelesaikan **BAB I Pendahuluan** (`1.1` s.d. `1.5`) + draf **Daftar Pustaka**
- [ ] **BAB II Profil Tempat Kerja Praktik** (`2.1` Sejarah, `2.2` Visi & Misi, `2.3` Struktur Organisasi RSSG — *siapkan teks resmi dari profil/website/dokumen RSSG agar tidak mengarang*)
- [ ] **BAB III Analisis dan Perancangan Sistem** (`3.1` Analisis Sistem, `3.2` Hasil Analisis / *Flowchart*, `3.3` Perancangan Sistem: Diagram Konteks, Diagram Berjenjang, DFD Level 0, `3.4` Basis Data: Struktur Tabel & ERD, `3.5` Perancangan Antarmuka, `3.6` Spesifikasi Perangkat Keras & Lunak)
- [ ] **BAB IV Implementasi dan Pengujian Sistem** (`4.1` Penjelasan & *Screenshot* Halaman, `4.2` Metode *Black Box*, `4.3` Tabel Hasil Pengujian *Black Box*)
- [ ] **BAB V Penutup** (`5.1` Kesimpulan, `5.2` Saran)
