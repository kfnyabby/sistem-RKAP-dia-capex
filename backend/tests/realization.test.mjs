import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import path from 'path';
import fs from 'fs';
import os from 'os';
import ExcelJS from 'exceljs';
import app from '../src/app';
import db from '../db';

describe('Realization Logistics Usage Test Suite', () => {
  let aktDya;
  let mgrBudi;
  let picRina;

  const ts = Date.now().toString().slice(-6);
  const tmpDir = path.join(os.tmpdir(), `rkap-real-test-${ts}`);
  const missingHeaderPath = path.join(tmpDir, 'missing_header.xlsx');
  const fullFormatPath = path.join(tmpDir, 'pemakaian_logistik_full.xlsx');
  const fiveColCleanPath = path.join(tmpDir, 'pemakaian_logistik_5kolom.xlsx');

  const createdBatchIds = [];
  let cnCompanyId;
  let picUnit; // Unit milik PIC Rina
  let otherUnit; // Unit lain di CN
  let testCoaId;
  let testItemId;
  const testCoaCode = `5.8.9.${ts.slice(-3)}`;
  const testItemCode = `99${ts}`;
  const testItemPrice = 12500;
  const unmappedWarehouseName = `GUDANG FIKTIF ${ts}`;
  const unmappedUnitName = `UNIT TAK TERPETA ${ts}`;

  const getCsrf = async () => {
    const res = await request(app).get('/api/auth/csrf');
    expect(res.status).toBe(200);
    return {
      csrfToken: res.body.csrf_token,
      cookie: res.headers['set-cookie'],
    };
  };

  const loginAs = async (email) => {
    const { csrfToken: initCsrf, cookie: initCookie } = await getCsrf();
    const loginRes = await request(app)
      .post('/api/auth/login')
      .set('Cookie', initCookie)
      .set('X-CSRF-Token', initCsrf)
      .send({ email, password: 'password123' });

    expect(loginRes.status).toBe(200);
    return {
      csrfToken: loginRes.body.csrf_token,
      cookie: loginRes.headers['set-cookie'],
      user: loginRes.body.user,
    };
  };

  const waitForBatchStatus = async (batchId, targetStatus = 'PREVIEW', maxWaitMs = 15000) => {
    const startTime = Date.now();
    while (Date.now() - startTime < maxWaitMs) {
      const res = await request(app)
        .get(`/api/realization-imports/${batchId}`)
        .set('Cookie', aktDya.cookie);
      if (res.status === 200 && res.body.data.status === targetStatus) {
        return res.body.data;
      }
      if (res.status === 200 && res.body.data.status === 'FAILED') {
        throw new Error(`Batch gagal: ${res.body.data.error_message}`);
      }
      await new Promise((resolve) => setTimeout(resolve, 200));
    }
    throw new Error(`Timeout menunggu batch ${batchId} mencapai status ${targetStatus}`);
  };

  beforeAll(async () => {
    fs.mkdirSync(tmpDir, { recursive: true });

    aktDya = await loginAs('dya@ptcn.id');
    mgrBudi = await loginAs('budi@ptcn.id');
    picRina = await loginAs('rina@ptcn.id');

    const compRes = await db.query("SELECT id FROM companies WHERE code = 'CN' LIMIT 1");
    cnCompanyId = compRes.rows[0].id;

    // Ambil unit milik PIC Rina & unit lain di CN secara dinamis (tanpa hardcode ID)
    const picUserId = picRina.user.user_id || picRina.user.id;
    const picUnitRes = await db.query(
      `SELECT u.id, u.code, u.name
       FROM user_unit_access uua
       JOIN units u ON u.id = uua.unit_id
       WHERE uua.user_id = $1 AND u.company_id = $2
       ORDER BY u.id ASC LIMIT 1`,
      [picUserId, cnCompanyId]
    );
    picUnit = picUnitRes.rows[0];
    expect(picUnit).toBeDefined();

    const otherUnitRes = await db.query(
      `SELECT id, code, name
       FROM units
       WHERE company_id = $1 AND id <> $2 AND is_active = true
         AND id NOT IN (SELECT unit_id FROM user_unit_access WHERE user_id = $3)
       ORDER BY id ASC LIMIT 1`,
      [cnCompanyId, picUnit.id, picUserId]
    );
    otherUnit = otherUnitRes.rows[0];
    expect(otherUnit).toBeDefined();

    // Buat COA & Barang Master uji dengan harga master di CN
    const coaRes = await db.query(
      `INSERT INTO coas (code, name, category, is_active)
       VALUES ($1, $2, 'biaya', true) RETURNING id`,
      [testCoaCode, `Biaya Logistik Uji ${ts}`]
    );
    testCoaId = coaRes.rows[0].id;

    const itemRes = await db.query(
      `INSERT INTO items (code, name, uom, coa_id, is_active)
       VALUES ($1, $2, 'Box', $3, true) RETURNING id`,
      [testItemCode, `TISSUE UJI FIKTIF ${ts}`, testCoaId]
    );
    testItemId = itemRes.rows[0].id;

    await db.query(
      `INSERT INTO item_prices (item_id, company_id, price)
       VALUES ($1, $2, $3)`,
      [testItemId, cnCompanyId, testItemPrice]
    );

    // 1. Fixture header tidak lengkap
    {
      const wb = new ExcelJS.Workbook();
      const ws = wb.addWorksheet('Data');
      ws.addRow(['ID Pemakaian', 'Tanggal Pemakaian', 'ID Barang', 'Nama Barang']);
      ws.addRow([1001, '2026-01-10 09:00:00', testItemCode, `TISSUE UJI FIKTIF ${ts}`]);
      await wb.xlsx.writeFile(missingHeaderPath);
    }

    // 2. Fixture format penuh (export_input_pemakaian_logistik) + Sheet1 kosong
    {
      const wb = new ExcelJS.Workbook();
      const ws = wb.addWorksheet('export_input_pemakaian_logistik');
      ws.addRow([
        'ID Pemakaian',
        'Tanggal Pemakaian',
        '',
        'Nama Gudang',
        'Nama Unit ', // spasi di akhir seperti file asli
        'ID Barang',
        'Nama Barang',
        'Input Pemakaian',
        'QTY Awal',
        'QTY Akhir',
        'Satuan Beli',
        'Satuan Jual',
        'Harga Beli',
        'Total Harga',
        'Nama Pembuat',
        'Status Transaksi',
      ]);

      // Baris 2: Terproses, unit cocok via [code], barang cocok, Total Harga desimal (7593.84 * 10 = 75938.4 -> 75938)
      ws.addRow([
        5001,
        '2026-01-15 08:30:00',
        2,
        '101-Gudang Non Obat',
        `[${picUnit.code}] ${picUnit.name}`,
        testItemCode,
        `${testItemCode}-TISSUE UJI FIKTIF ${ts}`,
        10,
        100,
        90,
        'Box',
        'Box',
        7593.84,
        75938.4,
        'petugas.uji',
        'Terproses',
      ]);

      // Baris 3: Terproses, bulan berbeda (2026-02), Nama Unit kosong -> fallback ke Nama Gudang (unmapped)
      ws.addRow([
        5002,
        '2026-02-20 10:15:00',
        5,
        unmappedWarehouseName,
        '',
        testItemCode,
        `${testItemCode}-TISSUE UJI FIKTIF ${ts}`,
        4,
        90,
        86,
        'Box',
        'Box',
        10000,
        40000,
        'petugas.uji',
        'Terproses',
      ]);

      // Baris 4: Terproses, unit tidak dikenal + barang tidak dikenal (UNMAPPED_UNIT & UNMATCHED_ITEM)
      ws.addRow([
        5003,
        '2026-02-21 11:00:00',
        9,
        '101-Gudang Non Obat',
        unmappedUnitName,
        '88888888',
        '88888888-BARANG TIDAK ADA',
        2,
        10,
        8,
        'Pcs',
        'Pcs',
        5000,
        10000,
        'petugas.uji',
        'Terproses',
      ]);

      // Baris 5: Pengajuan (duplikat -> WAJIB dilewati)
      ws.addRow([
        5004,
        '2026-01-15 08:30:00',
        2,
        '101-Gudang Non Obat',
        `[${picUnit.code}] ${picUnit.name}`,
        testItemCode,
        `${testItemCode}-TISSUE UJI FIKTIF ${ts}`,
        10,
        100,
        90,
        'Box',
        'Box',
        7593.84,
        75938.4,
        'petugas.uji',
        'Pengajuan',
      ]);

      // Baris 6: Draft kosong (WAJIB dilewati)
      ws.addRow([
        5005,
        '2026-01-16 09:00:00',
        2,
        '101-Gudang Non Obat',
        `[${picUnit.code}] ${picUnit.name}`,
        '',
        '',
        '',
        '',
        '',
        '',
        '',
        '',
        0,
        'petugas.uji',
        'Draft',
      ]);

      wb.addWorksheet('Sheet1'); // Sheet kedua kosong seperti file export asli
      await wb.xlsx.writeFile(fullFormatPath);
    }

    // 3. Fixture ringkas 6 kolom wajib (Tanggal Pemakaian, Nama Unit, ID Barang, Nama Barang, Input Pemakaian, Harga Beli)
    {
      const wb = new ExcelJS.Workbook();
      const ws = wb.addWorksheet('Pemakaian');
      ws.addRow([
        'Tanggal Pemakaian',
        'Nama Unit ',
        'ID Barang',
        'Nama Barang',
        'Input Pemakaian',
        'Harga Beli',
      ]);
      // Baris 2: PIC Unit, Qty = 8, Harga Beli = 12.500 -> Total = 100.000
      ws.addRow([
        '2026-03-10 08:00:00',
        `[${picUnit.code}] ${picUnit.name}`,
        testItemCode,
        `TISSUE UJI FIKTIF ${ts}`,
        8,
        12500,
      ]);
      // Baris 3: Other Unit, Qty = 4, Harga Beli = 12.500 -> Total = 50.000
      ws.addRow([
        '2026-03-12 09:00:00',
        `[${otherUnit.code}] ${otherUnit.name}`,
        testItemCode,
        `TISSUE UJI FIKTIF ${ts}`,
        4,
        12500,
      ]);
      await wb.xlsx.writeFile(fiveColCleanPath);
    }
  });

  afterAll(async () => {
    if (createdBatchIds.length > 0) {
      await db.query('DELETE FROM import_batches WHERE id = ANY($1::int[])', [createdBatchIds]);
    }
    await db.query('DELETE FROM unit_aliases WHERE alias_name IN ($1, $2, $3)', [
      unmappedWarehouseName,
      unmappedUnitName,
      `TEST_ALIAS_${ts}`,
    ]);
    await db.query('DELETE FROM item_prices WHERE item_id = $1', [testItemId]);
    await db.query('DELETE FROM items WHERE id = $1', [testItemId]);
    await db.query('DELETE FROM coas WHERE id = $1', [testCoaId]);
    try {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    } catch {
      // ignore cleanup errors
    }
  });

  describe('1. Validasi Unggah & 5 Kolom Header Wajib', () => {
    it('harus menolak request tanpa file dengan 400 Bad Request', async () => {
      const res = await request(app)
        .post('/api/realization-imports')
        .set('Cookie', aktDya.cookie)
        .set('X-CSRF-Token', aktDya.csrfToken)
        .field('company_code', 'CN');

      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
      expect(res.body.message).toMatch(/wajib diunggah/i);
    });

    it('harus menolak format file bukan .xlsx dengan 400 Bad Request', async () => {
      const res = await request(app)
        .post('/api/realization-imports')
        .set('Cookie', aktDya.cookie)
        .set('X-CSRF-Token', aktDya.csrfToken)
        .field('company_code', 'CN')
        .attach('file', Buffer.from('bukan excel'), 'test.txt');

      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
      expect(res.body.message).toMatch(/tidak didukung/i);
    });

    it('harus menolak file dengan kolom wajib Pemakaian Logistik yang hilang dengan 400 Bad Request', async () => {
      const res = await request(app)
        .post('/api/realization-imports')
        .set('Cookie', aktDya.cookie)
        .set('X-CSRF-Token', aktDya.csrfToken)
        .field('company_code', 'CN')
        .attach('file', missingHeaderPath);

      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
      expect(res.body.message).toMatch(/Kolom header wajib tidak ditemukan/i);
      expect(res.body.message).toMatch(/NAMA UNIT/i);
      expect(res.body.message).toMatch(/INPUT PEMAKAIAN/i);
      expect(res.body.message).toMatch(/HARGA BELI/i);
    });

    it('harus menolak mode import yang tidak valid dengan 400 Bad Request', async () => {
      const res = await request(app)
        .post('/api/realization-imports')
        .set('Cookie', aktDya.cookie)
        .set('X-CSRF-Token', aktDya.csrfToken)
        .field('company_code', 'CN')
        .field('mode', 'invalid_mode')
        .attach('file', fiveColCleanPath);

      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
      expect(res.body.message).toMatch(/Mode import tidak valid/i);
    });
  });

  describe('2. Pemrosesan Format Penuh (Filter Terproses, Fallback Gudang, Pemetaan Unit & Rollback)', () => {
    let batchId;

    it('harus menyaring status Terproses saja, membaca multi-bulan, dan mendeteksi fallback Nama Gudang', async () => {
      const res = await request(app)
        .post('/api/realization-imports')
        .set('Cookie', aktDya.cookie)
        .set('X-CSRF-Token', aktDya.csrfToken)
        .field('company_code', 'CN')
        .field('mode', 'replace_month')
        .attach('file', fullFormatPath);

      expect(res.status).toBe(202);
      batchId = res.body.data.batch_id;
      createdBatchIds.push(batchId);

      const batchData = await waitForBatchStatus(batchId, 'PREVIEW');
      expect(batchData.status).toBe('PREVIEW');
      expect(batchData.rows_read).toBe(5);
      expect(batchData.rows_used).toBe(3); // 3 baris Terproses
      expect(batchData.rows_skipped).toBe(2); // 1 Pengajuan + 1 Draft kosong
      expect(batchData.rows_without_unit).toBe(2); // 1 fallback Nama Gudang + 1 unit tak dikenal
      expect(batchData.period).toBe('2026-01 s.d. 2026-02');
      expect(batchData.raw_summary.total_qty).toBe(16); // 10 + 4 + 2
      expect(batchData.raw_summary.total_amount).toBe(125938); // Math.round(75938.4) + 40000 + 10000
    });

    it('harus menampilkan fallback Nama Gudang & unit tak dikenal di daftar unmapped-units dan menolak konfirmasi 409', async () => {
      const unmappedRes = await request(app)
        .get(`/api/realization-imports/${batchId}/unmapped-units`)
        .set('Cookie', aktDya.cookie);

      expect(unmappedRes.status).toBe(200);
      const rawUnits = unmappedRes.body.data.map((u) => u.raw_unit);
      expect(rawUnits).toContain(unmappedWarehouseName);
      expect(rawUnits).toContain(unmappedUnitName);

      const errRes = await request(app)
        .get(`/api/realization-imports/${batchId}/errors`)
        .set('Cookie', aktDya.cookie);
      expect(errRes.status).toBe(200);
      const errorTypes = errRes.body.data.map((e) => e.error_type);
      expect(errorTypes).toContain('UNMAPPED_UNIT');
      expect(errorTypes).toContain('UNMATCHED_ITEM');

      const confirmRes = await request(app)
        .post(`/api/realization-imports/${batchId}/confirm`)
        .set('Cookie', aktDya.cookie)
        .set('X-CSRF-Token', aktDya.csrfToken);
      expect(confirmRes.status).toBe(409);
    });

    it('harus memetakan alias Nama Gudang via PUT /api/unit-aliases dan mendukung rollback bersih', async () => {
      const aliasRes = await request(app)
        .put('/api/unit-aliases')
        .set('Cookie', aktDya.cookie)
        .set('X-CSRF-Token', aktDya.csrfToken)
        .send({
          company_code: 'CN',
          alias_name: unmappedWarehouseName,
          unit_id: picUnit.id,
        });

      expect(aliasRes.status).toBe(200);
      expect(aliasRes.body.data.remapped_rows).toBe(1);

      const rbRes = await request(app)
        .delete(`/api/realization-imports/${batchId}`)
        .set('Cookie', aktDya.cookie)
        .set('X-CSRF-Token', aktDya.csrfToken);
      expect(rbRes.status).toBe(200);
      expect(rbRes.body.data.status).toBe('ROLLED_BACK');

      const linesCheck = await db.query(
        'SELECT COUNT(*)::int AS total FROM journal_lines WHERE batch_id = $1',
        [batchId]
      );
      expect(linesCheck.rows[0].total).toBe(0);
    });
  });

  describe('3. File 5 Kolom Wajib (Fallback Harga Master, Auto-COA, Qty & Deduplikasi Append)', () => {
    let cleanBatchId;

    it('harus menghitung Rupiah dari Input Pemakaian × Harga Master, menurunkan COA otomatis, dan mengonfirmasi batch', async () => {
      const uploadRes = await request(app)
        .post('/api/realization-imports')
        .set('Cookie', aktDya.cookie)
        .set('X-CSRF-Token', aktDya.csrfToken)
        .field('company_code', 'CN')
        .field('mode', 'replace_month')
        .attach('file', fiveColCleanPath);

      expect(uploadRes.status).toBe(202);
      cleanBatchId = uploadRes.body.data.batch_id;
      createdBatchIds.push(cleanBatchId);

      const batchData = await waitForBatchStatus(cleanBatchId, 'PREVIEW');
      expect(batchData.rows_used).toBe(2);
      expect(batchData.rows_without_unit).toBe(0);
      expect(batchData.period).toBe('2026-03');
      expect(batchData.raw_summary.total_qty).toBe(12); // 8 + 4
      expect(batchData.raw_summary.total_amount).toBe(150000); // 12 * 12500

      const confirmRes = await request(app)
        .post(`/api/realization-imports/${cleanBatchId}/confirm`)
        .set('Cookie', aktDya.cookie)
        .set('X-CSRF-Token', aktDya.csrfToken);
      expect(confirmRes.status).toBe(200);
      expect(confirmRes.body.data.status).toBe('CONFIRMED');
    });

    it('harus mengembalikan total_qty dan total_realization per item dan per COA pada GET /api/realizations', async () => {
      const itemRes = await request(app)
        .get(
          `/api/realizations?group_by=item&unit_id=${picUnit.id}&start_month=2026-03&end_month=2026-03`
        )
        .set('Cookie', aktDya.cookie);

      expect(itemRes.status).toBe(200);
      const itemRow = itemRes.body.data.find((r) => r.item_id === testItemId);
      expect(itemRow).toBeDefined();
      expect(Number(itemRow.total_qty)).toBe(8);
      expect(Number(itemRow.total_realization)).toBe(100000);
      expect(Number(itemRow.master_price)).toBe(12500);
      expect(Number(itemRow.coa_id)).toBe(testCoaId);
      expect(itemRow.coa_code).toBe(testCoaCode);
      expect(itemRow.is_active).toBe(true);

      const coaRes = await request(app)
        .get(
          `/api/realizations?group_by=coa&coa_id=${testCoaId}&start_month=2026-03&end_month=2026-03`
        )
        .set('Cookie', aktDya.cookie);

      expect(coaRes.status).toBe(200);
      const coaRow = coaRes.body.data.find((r) => r.coa_code === testCoaCode);
      expect(coaRow).toBeDefined();
      expect(Number(coaRow.total_qty)).toBe(12);
      expect(Number(coaRow.total_realization)).toBe(150000);
    });

    it('harus melewati baris duplikat pada mode append', async () => {
      const uploadRes = await request(app)
        .post('/api/realization-imports')
        .set('Cookie', aktDya.cookie)
        .set('X-CSRF-Token', aktDya.csrfToken)
        .field('company_code', 'CN')
        .field('mode', 'append')
        .attach('file', fiveColCleanPath);

      expect(uploadRes.status).toBe(202);
      const appendBatchId = uploadRes.body.data.batch_id;
      createdBatchIds.push(appendBatchId);

      await waitForBatchStatus(appendBatchId, 'PREVIEW');

      const appendLines = await db.query(
        'SELECT COUNT(*)::int AS total FROM journal_lines WHERE batch_id = $1',
        [appendBatchId]
      );
      expect(appendLines.rows[0].total).toBe(0);
    });
  });

  describe('4. Otorisasi RBAC, Akses Unit & Audit Trail', () => {
    it('harus menolak PIC dan Manager untuk melakukan import dan pemetaan alias unit (403 Forbidden)', async () => {
      const picRes = await request(app)
        .post('/api/realization-imports')
        .set('Cookie', picRina.cookie)
        .set('X-CSRF-Token', picRina.csrfToken)
        .field('company_code', 'CN')
        .attach('file', fiveColCleanPath);

      expect(picRes.status).toBe(403);

      const mgrRes = await request(app)
        .put('/api/unit-aliases')
        .set('Cookie', mgrBudi.cookie)
        .set('X-CSRF-Token', mgrBudi.csrfToken)
        .send({ company_code: 'CN', alias_name: `TEST_ALIAS_${ts}`, unit_id: picUnit.id });

      expect(mgrRes.status).toBe(403);
    });

    it('harus menerapkan filter unit di repository untuk PIC pada GET /api/realizations', async () => {
      const picRes = await request(app)
        .get(`/api/realizations?group_by=unit&start_month=2026-03&end_month=2026-03`)
        .set('Cookie', picRina.cookie);

      expect(picRes.status).toBe(200);
      const unitIds = picRes.body.data.map((u) => u.unit_id);
      expect(unitIds).toContain(picUnit.id);
      expect(unitIds).not.toContain(otherUnit.id);
    });

    it('harus mencatat mutasi pada audit_logs untuk konfirmasi dan alias unit', async () => {
      const logs = await db.query(
        "SELECT id FROM audit_logs WHERE action IN ('CONFIRM_REALIZATION', 'UPSERT_UNIT_ALIAS') ORDER BY created_at DESC LIMIT 5"
      );
      expect(logs.rows.length).toBeGreaterThan(0);
    });
  });
});
