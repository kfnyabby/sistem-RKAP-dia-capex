# Laporan Fase 5b: Pemangkasan Anggaran (Budget Cuts)

### 1. Ringkasan Hasil
Fase 5b berhasil mengimplementasikan sistem pemangkasan anggaran (budget cuts) backend untuk DIA CAPEX.
Manager (unit wewenang, non-maker) dan Akuntansi dapat memangkas baris anggaran biaya dan investasi pada status DIAJUKAN/DISETUJUI.
Nilai efektif COALESCE(approved_amount, amount) otomatis mengupdate total dokumen, penyusutan investasi, dashboard, dan laporan.
Notifikasi in-app otomatis dikirim ke pembuat dokumen, seluruh aksi dicatat atomik lewat AuditService, dan pembatalan pemangkasan didukung penuh.
Pembaruan baris anggaran oleh PIC pada status DIKEMBALIKAN otomatis mereset pemangkasan ke nilai usulan baru.

### 2. Migrasi dan Endpoint Baru
- Migrasi: `012_add_cut_fields_to_budget_lines.sql` (tambah approved_amount, cut_reason, cut_by, cut_at pada expense_lines dan investment_lines).
- PUT `/api/budget-docs/:id/lines/:lineType/:lineId/cut`: memangkas nilai baris anggaran (approved_amount & reason).
- DELETE `/api/budget-docs/:id/lines/:lineType/:lineId/cut`: membatalkan pemangkasan baris anggaran.
- GET `/api/budget-docs/:id/cuts`: mengambil seluruh baris terpotong beserta ringkasan nilai awal, nilai disetujui, dan selisih pangkas.

### 3. Hasil Verifikasi
- Test Suite: 14 berkas tes lolos 100%, 219 lulus dari 219 pengujian (0 gagal). Uji `budget_cut.test.mjs` lolos 18/18.
- Lint backend: `npm run lint` lolos 0 error (1 warning pra-ada di `master_delete.test.mjs`).
- Build frontend: `npm run build` berhasil tuntas dalam 2.04 detik.

### 4. Penyimpangan dari PRD, DECISIONS.md, dan Mockup
- Tidak ada penyimpangan. Seluruh spesifikasi batas nilai (0 ≤ approved_amount ≤ amount), alasan wajib, otorisasi role & wewenang unit, maker-checker BR-07, dan status DIAJUKAN/DISETUJUI dipatuhi penuh.

### 5. Hal yang Diasumsikan atau Ditulis Langsung di Kode
- Parameter `:lineType` pada URL menggunakan slug huruf kecil `'expense'` dan `'investment'` untuk konsistensi RESTful API.
- Nilai `approved_amount = 0` diperbolehkan (artinya baris dipangkas habis/ditiadakan anggarannya).
- Pembatalan pemangkasan baris investasi menghitung ulang penyusutan kembali ke nilai usulan awal (`amount`).

### 6. Pertanyaan Terbuka dan Risiko yang Diketahui
- Risiko: Jika dokumen berstatus DISETUJUI dipangkas oleh Akuntansi setelah diekspor ke sistem lain, integrasi eksternal perlu sinkronisasi ulang.
- Pertanyaan terbuka: Apakah PIC perlu diberikan visual indikator riwayat pemangkasan lama ketika dokumen berstatus DIKEMBALIKAN dibuka kembali di frontend? (Akan difinalisasi pada pengerjaan UI).
