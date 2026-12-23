import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import ExcelJS from 'exceljs';
import app from '../src/app';
import db from '../db';
import masterTemplateService from '../src/services/masterTemplate.service';

describe('Master Kategori Biaya (COA Groups) & Kategori Investasi CRUD + Import', () => {
  let aktCookie;
  let aktCsrf;
  let picCookie;
  let picCsrf;

  const createdGroupIds = [];
  const createdInvCatIds = [];
  const createdCoaIds = [];
  const createdDocIds = [];
  const createdInvLineIds = [];

  const uniqueSuffix = Date.now().toString().slice(-5);
  const testGroupCode = `9.${uniqueSuffix}`;
  const testGroupCodeUpdated = `9.${uniqueSuffix}U`;
  const testUsedGroupCode = `9.${uniqueSuffix}X`;
  const testUsedCoaCode = `9.${uniqueSuffix}.1`;
  const testInvCatName = `UJI KATEGORI INV ${uniqueSuffix}`;
  const testInvCatNameUpdated = `UJI KATEGORI INV ${uniqueSuffix} EDITED`;
  const testUsedInvCatName = `UJI KATEGORI TERPAKAI ${uniqueSuffix}`;

  let usedGroupId;
  let usedCoaId;
  let usedInvCatId;
  let sampleDepCoaId;

  const getCsrf = async () => {
    const res = await request(app).get('/api/auth/csrf');
    return {
      csrfToken: res.body.csrf_token,
      cookie: res.headers['set-cookie'],
    };
  };

  const login = async (email, password = 'password123') => {
    const { csrfToken: initCsrf, cookie: initCookie } = await getCsrf();
    const res = await request(app)
      .post('/api/auth/login')
      .set('Cookie', initCookie)
      .set('X-CSRF-Token', initCsrf)
      .send({ email, password });
    return {
      cookie: res.headers['set-cookie'],
      csrfToken: res.body.csrf_token,
      user: res.body.user,
    };
  };

  beforeAll(async () => {
    const akt = await login('dya@ptcn.id');
    aktCookie = akt.cookie;
    aktCsrf = akt.csrfToken;

    const pic = await login('rina@ptcn.id');
    picCookie = pic.cookie;
    picCsrf = pic.csrfToken;

    // Ambil 1 COA yang sudah ada untuk uji depreciation_coa_id
    const coaRes = await db.query('SELECT id FROM coas ORDER BY id ASC LIMIT 1');
    sampleDepCoaId = coaRes.rows[0].id;

    // Setup 1 kelompok biaya yang sedang dipakai oleh COA (uji tolak hapus 409)
    const grpRes = await db.query(
      'INSERT INTO coa_groups (code, name) VALUES ($1, $2) RETURNING id',
      [testUsedGroupCode, 'Kelompok Terpakai Uji']
    );
    usedGroupId = grpRes.rows[0].id;
    createdGroupIds.push(usedGroupId);

    const coaUsedRes = await db.query(
      'INSERT INTO coas (code, name, category, group_id, is_active) VALUES ($1, $2, $3, $4, TRUE) RETURNING id',
      [testUsedCoaCode, 'COA Pengait Kelompok Uji', 'biaya', usedGroupId]
    );
    usedCoaId = coaUsedRes.rows[0].id;
    createdCoaIds.push(usedCoaId);

    // Setup 1 kategori investasi yang sedang dipakai di investment_lines (uji tolak hapus 409)
    const invCatRes = await db.query(
      'INSERT INTO investment_categories (name, useful_life_months, depreciation_coa_id) VALUES ($1, 48, $2) RETURNING id',
      [testUsedInvCatName, sampleDepCoaId]
    );
    usedInvCatId = invCatRes.rows[0].id;
    createdInvCatIds.push(usedInvCatId);

    const periodRes = await db.query('SELECT id FROM periods ORDER BY id ASC LIMIT 1');
    const unitRes = await db.query('SELECT id FROM units ORDER BY id ASC LIMIT 1');
    const periodId = periodRes.rows[0].id;
    const unitId = unitRes.rows[0].id;

    let docId;
    const existingDoc = await db.query(
      "SELECT id FROM budget_docs WHERE period_id = $1 AND unit_id = $2 AND type = 'INVESTASI' LIMIT 1",
      [periodId, unitId]
    );
    if (existingDoc.rows.length > 0) {
      docId = existingDoc.rows[0].id;
    } else {
      const docRes = await db.query(
        "INSERT INTO budget_docs (period_id, unit_id, type, status) VALUES ($1, $2, 'INVESTASI', 'DRAFT') RETURNING id",
        [periodId, unitId]
      );
      docId = docRes.rows[0].id;
      createdDocIds.push(docId);
    }

    const lineRes = await db.query(
      `INSERT INTO investment_lines (doc_id, category_id, coa_id, name, qty, price, amount, plan_month, useful_life_months, depreciation_amount)
       VALUES ($1, $2, $3, 'Aset Uji Kategori', 1, 10000000, 10000000, 1, 48, 2291667)
       RETURNING id`,
      [docId, usedInvCatId, sampleDepCoaId]
    );
    createdInvLineIds.push(lineRes.rows[0].id);
  });

  afterAll(async () => {
    if (createdInvLineIds.length > 0) {
      await db.query('DELETE FROM investment_lines WHERE id = ANY($1::int[])', [createdInvLineIds]);
    }
    if (createdDocIds.length > 0) {
      await db.query('DELETE FROM budget_docs WHERE id = ANY($1::int[])', [createdDocIds]);
    }
    if (createdCoaIds.length > 0) {
      await db.query('DELETE FROM coas WHERE id = ANY($1::int[])', [createdCoaIds]);
    }
    if (createdGroupIds.length > 0) {
      await db.query('DELETE FROM coa_groups WHERE id = ANY($1::int[])', [createdGroupIds]);
      await db.query(
        "DELETE FROM audit_logs WHERE entity = 'coa_groups' AND entity_id = ANY($1::int[])",
        [createdGroupIds]
      );
    }
    if (createdInvCatIds.length > 0) {
      await db.query('DELETE FROM investment_categories WHERE id = ANY($1::int[])', [
        createdInvCatIds,
      ]);
      await db.query(
        "DELETE FROM audit_logs WHERE entity = 'investment_categories' AND entity_id = ANY($1::int[])",
        [createdInvCatIds]
      );
    }
    await db.query('DELETE FROM coas WHERE code = ANY($1::text[])', [
      [
        `6199${uniqueSuffix}A`,
        `6199${uniqueSuffix}B`,
        `6199${uniqueSuffix}C`,
        `6199${uniqueSuffix}ERR`,
      ],
    ]);
    await db.query('DELETE FROM coa_groups WHERE code = ANY($1::text[])', [
      [`8.${uniqueSuffix}`, `8.${uniqueSuffix}A`, `8.${uniqueSuffix}B`],
    ]);
    await db.query("DELETE FROM import_logs WHERE type = 'COAS' AND filename = $1", [
      `Test_Kelompok_COA_${uniqueSuffix}.xlsx`,
    ]);
    await db.query(
      "DELETE FROM audit_logs WHERE entity = 'coas' AND action = 'import_coas' AND new_value->>'filename' = $1",
      [`Test_Kelompok_COA_${uniqueSuffix}.xlsx`]
    );
  });

  describe('1. Otorisasi Role (Khusus Akuntansi)', () => {
    it('Menolak PIC menambah kategori biaya (403)', async () => {
      const res = await request(app)
        .post('/api/coa-groups')
        .set('Cookie', picCookie)
        .set('X-CSRF-Token', picCsrf)
        .send({ code: testGroupCode, name: 'Test PIC' });

      expect(res.status).toBe(403);
    });

    it('Menolak PIC menambah kategori investasi (403)', async () => {
      const res = await request(app)
        .post('/api/investment-categories')
        .set('Cookie', picCookie)
        .set('X-CSRF-Token', picCsrf)
        .send({ name: testInvCatName, useful_life_months: 60 });

      expect(res.status).toBe(403);
    });
  });

  describe('2. CRUD Kategori Biaya (/api/coa-groups)', () => {
    let createdId;

    it('Menolak input kosong dengan status 422', async () => {
      const res = await request(app)
        .post('/api/coa-groups')
        .set('Cookie', aktCookie)
        .set('X-CSRF-Token', aktCsrf)
        .send({ code: '', name: '' });

      expect(res.status).toBe(422);
    });

    it('Akuntansi berhasil menambah kategori biaya baru (201) dan mencatat audit', async () => {
      const res = await request(app)
        .post('/api/coa-groups')
        .set('Cookie', aktCookie)
        .set('X-CSRF-Token', aktCsrf)
        .send({ code: testGroupCode, name: 'Biaya Uji Baru' });

      expect(res.status).toBe(201);
      expect(res.body.data.code).toBe(testGroupCode);
      expect(res.body.data.name).toBe('Biaya Uji Baru');
      createdId = res.body.data.id;
      createdGroupIds.push(createdId);

      const audit = await db.query(
        "SELECT * FROM audit_logs WHERE entity = 'coa_groups' AND entity_id = $1 AND action = 'create_coa_group'",
        [createdId]
      );
      expect(audit.rows.length).toBeGreaterThanOrEqual(1);
    });

    it('Menolak kode kategori biaya ganda dengan status 409', async () => {
      const res = await request(app)
        .post('/api/coa-groups')
        .set('Cookie', aktCookie)
        .set('X-CSRF-Token', aktCsrf)
        .send({ code: testGroupCode, name: 'Biaya Duplikat' });

      expect(res.status).toBe(409);
    });

    it('Akuntansi berhasil mengubah kode dan nama kategori biaya (200)', async () => {
      const res = await request(app)
        .put(`/api/coa-groups/${createdId}`)
        .set('Cookie', aktCookie)
        .set('X-CSRF-Token', aktCsrf)
        .send({ code: testGroupCodeUpdated, name: 'Biaya Uji Diperbarui' });

      expect(res.status).toBe(200);
      expect(res.body.data.code).toBe(testGroupCodeUpdated);
      expect(res.body.data.name).toBe('Biaya Uji Diperbarui');
    });

    it('Menolak hapus kategori biaya yang masih digunakan oleh COA (409)', async () => {
      const res = await request(app)
        .delete(`/api/coa-groups/${usedGroupId}`)
        .set('Cookie', aktCookie)
        .set('X-CSRF-Token', aktCsrf);

      expect(res.status).toBe(409);
      expect(res.body.message).toMatch(/masih digunakan/i);
    });

    it('Akuntansi berhasil menghapus kategori biaya yang belum digunakan (200)', async () => {
      const res = await request(app)
        .delete(`/api/coa-groups/${createdId}`)
        .set('Cookie', aktCookie)
        .set('X-CSRF-Token', aktCsrf);

      expect(res.status).toBe(200);
      const check = await db.query('SELECT id FROM coa_groups WHERE id = $1', [createdId]);
      expect(check.rows.length).toBe(0);
    });
  });

  describe('3. CRUD Kategori Investasi (/api/investment-categories)', () => {
    let createdId;

    it('Menolak input tidak valid (nama kosong atau masa manfaat <= 0) dengan status 422', async () => {
      const res = await request(app)
        .post('/api/investment-categories')
        .set('Cookie', aktCookie)
        .set('X-CSRF-Token', aktCsrf)
        .send({ name: '', useful_life_months: 0 });

      expect(res.status).toBe(422);
    });

    it('Menolak jika depreciation_coa_id tidak terdaftar (422)', async () => {
      const res = await request(app)
        .post('/api/investment-categories')
        .set('Cookie', aktCookie)
        .set('X-CSRF-Token', aktCsrf)
        .send({ name: testInvCatName, useful_life_months: 60, depreciation_coa_id: 9999999 });

      expect(res.status).toBe(422);
    });

    it('Akuntansi berhasil menambah kategori investasi baru (201) dan mencatat audit', async () => {
      const res = await request(app)
        .post('/api/investment-categories')
        .set('Cookie', aktCookie)
        .set('X-CSRF-Token', aktCsrf)
        .send({
          name: testInvCatName,
          useful_life_months: 60,
          depreciation_coa_id: sampleDepCoaId,
        });

      expect(res.status).toBe(201);
      expect(res.body.data.name).toBe(testInvCatName);
      expect(res.body.data.useful_life_months).toBe(60);
      expect(res.body.data.depreciation_coa_id).toBe(sampleDepCoaId);
      createdId = res.body.data.id;
      createdInvCatIds.push(createdId);

      const audit = await db.query(
        "SELECT * FROM audit_logs WHERE entity = 'investment_categories' AND entity_id = $1 AND action = 'create_investment_category'",
        [createdId]
      );
      expect(audit.rows.length).toBeGreaterThanOrEqual(1);
    });

    it('Menolak nama kategori investasi ganda (case-insensitive) dengan status 409', async () => {
      const res = await request(app)
        .post('/api/investment-categories')
        .set('Cookie', aktCookie)
        .set('X-CSRF-Token', aktCsrf)
        .send({
          name: testInvCatName.toLowerCase(),
          useful_life_months: 48,
        });

      expect(res.status).toBe(409);
    });

    it('Akuntansi berhasil mengubah nama, masa manfaat, dan COA penyusutan (200)', async () => {
      const res = await request(app)
        .put(`/api/investment-categories/${createdId}`)
        .set('Cookie', aktCookie)
        .set('X-CSRF-Token', aktCsrf)
        .send({
          name: testInvCatNameUpdated,
          useful_life_months: 72,
          depreciation_coa_id: sampleDepCoaId,
        });

      expect(res.status).toBe(200);
      expect(res.body.data.name).toBe(testInvCatNameUpdated);
      expect(res.body.data.useful_life_months).toBe(72);
    });

    it('Menolak hapus kategori investasi yang masih dipakai pada baris investasi (409)', async () => {
      const res = await request(app)
        .delete(`/api/investment-categories/${usedInvCatId}`)
        .set('Cookie', aktCookie)
        .set('X-CSRF-Token', aktCsrf);

      expect(res.status).toBe(409);
      expect(res.body.message).toMatch(/masih digunakan/i);
    });

    it('Akuntansi berhasil menghapus kategori investasi yang belum digunakan (200)', async () => {
      const res = await request(app)
        .delete(`/api/investment-categories/${createdId}`)
        .set('Cookie', aktCookie)
        .set('X-CSRF-Token', aktCsrf);

      expect(res.status).toBe(200);
      const check = await db.query('SELECT id FROM investment_categories WHERE id = $1', [
        createdId,
      ]);
      expect(check.rows.length).toBe(0);
    });
  });

  describe('4. Perbaikan Import Template 3-Sheet (KATEGORI_BIAYA & KATEGORI_INVESTASI)', () => {
    it('Dry-run template resmi COA & Kategori memiliki kolom KELOMPOK_COA dan membaca ketiga sheet tanpa galat', async () => {
      const { buffer, filename } = await masterTemplateService.generateMasterTemplate('coas');

      const wb = new ExcelJS.Workbook();
      await wb.xlsx.load(buffer);
      const wsCoa = wb.getWorksheet('MASTER_COA');
      expect(wsCoa).toBeDefined();
      expect(wsCoa.getRow(1).getCell(1).value).toBe('KODE_COA');
      expect(wsCoa.getRow(1).getCell(2).value).toBe('NAMA_COA');
      expect(wsCoa.getRow(1).getCell(3).value).toBe('KATEGORI');
      expect(wsCoa.getRow(1).getCell(4).value).toBe('KELOMPOK_COA');
      expect(String(wsCoa.getRow(2).getCell(4).value)).toBe('5.8');

      const res = await request(app)
        .post('/api/coas/import?dry_run=true')
        .set('Cookie', aktCookie)
        .set('X-CSRF-Token', aktCsrf)
        .attach('file', Buffer.from(buffer), {
          filename,
          contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        });

      expect(res.status).toBe(200);
      expect(res.body.summary.coa_read).toBeGreaterThan(0);
      expect(res.body.summary.groups_read).toBeGreaterThan(0);
      expect(res.body.summary.investment_categories_read).toBeGreaterThan(0);
      expect(res.body.summary.unknown_group).toBe(0);
      expect(res.body.row_errors).toEqual([]);
      expect(res.body.preview_coas[0].resolved_group_code).toBe('5.8');
    });

    it('Import COA mendukung kolom KELOMPOK_COA (kode, nama, kode - nama) dan menolak/melewati kelompok tak dikenal', async () => {
      const grpCodeA = `8.${uniqueSuffix}A`;
      const grpNameA = `Kelompok Uji Kode ${uniqueSuffix}`;
      const grpCodeB = `8.${uniqueSuffix}B`;
      const grpNameB = `Kelompok Uji Nama ${uniqueSuffix}`;
      const coaCodeA = `6199${uniqueSuffix}A`;
      const coaCodeB = `6199${uniqueSuffix}B`;
      const coaCodeC = `6199${uniqueSuffix}C`;
      const coaCodeErr = `6199${uniqueSuffix}ERR`;
      const fname = `Test_Kelompok_COA_${uniqueSuffix}.xlsx`;

      const wb = new ExcelJS.Workbook();
      const wsCoa = wb.addWorksheet('MASTER_COA');
      wsCoa.addRow(['KODE_COA', 'NAMA_COA', 'KATEGORI', 'KELOMPOK_COA']);
      wsCoa.addRow([coaCodeA, 'Biaya Uji By Kode', 'biaya', grpCodeA]);
      wsCoa.addRow([coaCodeB, 'Biaya Uji By Nama', 'biaya', grpNameB]);
      wsCoa.addRow([coaCodeC, 'Biaya Uji By Kode Dash Nama', 'biaya', `${grpCodeA} - ${grpNameA}`]);
      wsCoa.addRow([coaCodeErr, 'Biaya Uji Kelompok Salah', 'biaya', 'KELOMPOK_TIDAK_ADA_999']);

      const wsGrp = wb.addWorksheet('KATEGORI_BIAYA');
      wsGrp.addRow(['KODE_KELOMPOK', 'NAMA_KELOMPOK']);
      wsGrp.addRow([grpCodeA, grpNameA]);
      wsGrp.addRow([grpCodeB, grpNameB]);

      const buf = await wb.xlsx.writeBuffer();

      // 1. Dry-run mendeteksi 1 baris Kelompok COA tak dikenal
      const dryRes = await request(app)
        .post('/api/coas/import?dry_run=true')
        .set('Cookie', aktCookie)
        .set('X-CSRF-Token', aktCsrf)
        .attach('file', Buffer.from(buf), {
          filename: fname,
          contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        });

      expect(dryRes.status).toBe(200);
      expect(dryRes.body.summary.coa_read).toBe(4);
      expect(dryRes.body.summary.unknown_group).toBe(1);
      expect(dryRes.body.row_errors.length).toBe(1);
      expect(dryRes.body.row_errors[0].row).toBe(5);
      expect(dryRes.body.row_errors[0].code).toBe(coaCodeErr);

      // 2. Import riil menyimpan 3 COA valid dengan group_id tepat dan melewati baris galat
      const realRes = await request(app)
        .post('/api/coas/import?dry_run=false')
        .set('Cookie', aktCookie)
        .set('X-CSRF-Token', aktCsrf)
        .attach('file', Buffer.from(buf), {
          filename: fname,
          contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        });

      expect(realRes.status).toBe(200);
      expect(realRes.body.row_errors.length).toBe(1);

      const savedRes = await db.query(
        `SELECT c.code, cg.code AS group_code
         FROM coas c
         LEFT JOIN coa_groups cg ON cg.id = c.group_id
         WHERE c.code = ANY($1::text[])`,
        [[coaCodeA, coaCodeB, coaCodeC, coaCodeErr]]
      );
      const mapSaved = new Map(savedRes.rows.map((r) => [r.code, r.group_code]));
      expect(mapSaved.get(coaCodeA)).toBe(grpCodeA);
      expect(mapSaved.get(coaCodeB)).toBe(grpCodeB);
      expect(mapSaved.get(coaCodeC)).toBe(grpCodeA);
      expect(mapSaved.has(coaCodeErr)).toBe(false);
    });

    it('Import 1-sheet KATEGORI_BIAYA saja tidak salah terbaca sebagai Master COA', async () => {
      const wb = new ExcelJS.Workbook();
      const ws = wb.addWorksheet('KATEGORI_BIAYA');
      ws.addRow(['KODE_KELOMPOK', 'NAMA_KELOMPOK']);
      ws.addRow([`8.${uniqueSuffix}`, 'Kelompok Khusus Import']);
      const buf = await wb.xlsx.writeBuffer();

      const res = await request(app)
        .post('/api/coas/import?dry_run=true')
        .set('Cookie', aktCookie)
        .set('X-CSRF-Token', aktCsrf)
        .attach('file', Buffer.from(buf), {
          filename: 'Only_Kategori_Biaya.xlsx',
          contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        });

      expect(res.status).toBe(200);
      expect(res.body.summary.groups_read).toBe(1);
      expect(res.body.summary.coa_read).toBe(0);
    });
  });
});
