-- Migrasi 013: Realisasi Pemakaian Logistik (Penggantian Logika Realisasi)
-- Menambahkan kolom kuantitas pemakaian, harga satuan, gudang, serta metadata barang mentah
-- pada tabel journal_lines secara aditif (tanpa menghapus kolom lama).

ALTER TABLE journal_lines ADD COLUMN IF NOT EXISTS qty NUMERIC(18,3) NOT NULL DEFAULT 0;
ALTER TABLE journal_lines ADD COLUMN IF NOT EXISTS unit_price BIGINT NOT NULL DEFAULT 0;
ALTER TABLE journal_lines ADD COLUMN IF NOT EXISTS raw_warehouse VARCHAR(255);
ALTER TABLE journal_lines ADD COLUMN IF NOT EXISTS raw_item_code VARCHAR(100);
ALTER TABLE journal_lines ADD COLUMN IF NOT EXISTS raw_item_name VARCHAR(255);

CREATE INDEX IF NOT EXISTS idx_journal_lines_unit_item_date ON journal_lines(unit_id, item_id, trx_date);
