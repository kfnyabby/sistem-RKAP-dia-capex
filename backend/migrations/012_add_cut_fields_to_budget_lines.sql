-- Migrasi 012: Tambah kolom pemangkasan anggaran (budget cuts) pada expense_lines dan investment_lines (Fase 5b)

ALTER TABLE expense_lines
  ADD COLUMN IF NOT EXISTS approved_amount NUMERIC(15, 2) DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS cut_reason TEXT DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS cut_by INTEGER REFERENCES users(id) ON DELETE SET NULL DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS cut_at TIMESTAMPTZ DEFAULT NULL;

ALTER TABLE investment_lines
  ADD COLUMN IF NOT EXISTS approved_amount NUMERIC(15, 2) DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS cut_reason TEXT DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS cut_by INTEGER REFERENCES users(id) ON DELETE SET NULL DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS cut_at TIMESTAMPTZ DEFAULT NULL;

-- Indeks komposit untuk mempercepat kueri daftar pemangkasan dan filter dokumen
CREATE INDEX IF NOT EXISTS idx_expense_lines_cut ON expense_lines (doc_id) WHERE approved_amount IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_investment_lines_cut ON investment_lines (doc_id) WHERE approved_amount IS NOT NULL;
