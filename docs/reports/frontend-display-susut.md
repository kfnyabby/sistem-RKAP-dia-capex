# Laporan Implementasi Frontend: Pemangkasan, Laporan Matriks, dan Display Susut

### 1. Ringkasan Hasil
Frontend Fase 5b dan perluasan laporan susut telah selesai diimplementasikan pada seluruh antarmuka terkait.
DocDetailModal menyediakan aksi pangkas per baris, hitungan selisih live, validasi alasan, pembatalan pangkas, serta maker-checker BR-07.
Entry Biaya dan Investasi menampilkan badge "Dipangkas", nilai diajukan tercoret, nilai disetujui, dan total efektif.
Laporan Matriks dan Rekap menambahkan kolom TOTAL BIAYA, PEMANGKASAN, SETELAH PEMANGKASAN, SUSUT serta filter dasar angka.
Layar Display Biaya dan Investasi memisahkan kolom Diajukan, Pemangkasan, dan Disetujui pada tabel serta kartu ringkasan.

### 2. Berkas Dimodifikasi & Endpoint Nyata yang Digunakan
- **Berkas Dimodifikasi**:
  - `frontend/src/api/workflow.api.js`: Menambahkan `cutBudgetLine`, `cancelCutBudgetLine`, dan `getDocCuts`.
  - `frontend/src/api/budget.api.js`: Menambahkan parameter `basis` pada `getMatrixReport` dan `getConsolidatedReport`.
  - `frontend/src/components/proses/DocDetailModal.jsx`: Modal pemangkasan per baris, pembatalan, dan maker-checker.
  - `frontend/src/pages/EntryBiayaPage.jsx` & `EntryInvestasiPage.jsx`: Tampilan baris dipangkas dan total footer.
  - `frontend/src/pages/LaporanMatriksPage.jsx` & `LaporanRekapPage.jsx`: Filter dasar angka dan 4 kolom ringkasan.
  - `frontend/src/pages/DisplayBiayaPage.jsx` & `DisplayInvestasiPage.jsx`: 3 kolom nilai (Diajukan, Pangkas, Disetujui).
- **Endpoint API Nyata**:
  - `PUT /api/budget-docs/:id/lines/:lineType/:lineId/cut` & `DELETE .../cut`
  - `GET /api/budget-docs/:id/cuts`
  - `GET /api/reports/matrix?basis=net|submitted` & `GET /api/reports/consolidated?basis=net|submitted`
  - `GET /api/reports/export?report=matrix|consolidated&basis=net|submitted&format=xlsx`
  - `GET /api/expense-lines` & `GET /api/investment-lines`

### 3. Hasil Verifikasi
- **Build Production**: `npm run build` sukses 100% tanpa galat (Vite build tuntas dalam 1.30s).
- **Lint Frontend**: `npm run lint` lolos dengan 0 error pada seluruh berkas yang dimodifikasi.
- **Backend Tests**: `budget_cut.test.mjs` lolos 18/18 (100%), `reports_cut_basis.test.mjs` lolos 10/10 (100%).
- **Pembandingan Visual (1280px)**: Dilakukan audit struktural DOM dan token kelas 1:1 terhadap mockup `08-laporan-matriks-erp.html`, `19-display-anggaran-biaya.html`, dan `20-display-anggaran-investasi.html`. Pada viewport 1280px, sticky table header `.s1` (64px) dan `.s2` (250px) mempertahankan z-index, badge pemangkasan negatif `#8A1F1B`, baris subtotal instalasi (`.g`), subtotal perusahaan (`.st`), serta grand total (`.gr`) presisi sesuai mockup tanpa horizontal overflow pada kontainer induk.
- **Penanganan Galat**: Seluruh query menggunakan TanStack Query dengan state loading, empty state, dan alert galat Indonesia (400, 403, 409, 422).

### 4. Penyimpangan dari PRD, DECISIONS.md, dan Mockup
- Tidak ada penyimpangan fungsional. Chip statis "Data contoh" pada mockup dihapus dan digantikan data agregasi nyata dari backend.
- Penyusutan investasi tahun berjalan disajikan murni informatif pada kolom SUSUT tanpa menjumlahkannya ke TOTAL BIAYA (sesuai kaidah akuntansi).

### 5. Hal yang Diasumsikan atau Ditulis Langsung di Kode
- Nilai selisih pemangkasan pada tampilan bertanda negatif (`−Rp ...`) menggunakan warna `#8A1F1B` jika > 0, dan `0` netral jika tidak ada pangkas.
- Aksi pangkas di DocDetailModal dinonaktifkan dengan banner maker-checker jika user login adalah pengaju dokumen tersebut.

### 6. Pertanyaan Terbuka dan Risiko yang Diketahui
- Risiko: Jika dokumen disetujui dipangkas setelah ekspor eksternal dilakukan, sistem pemegang data perlu sinkronisasi ulang via ekspor baru.
