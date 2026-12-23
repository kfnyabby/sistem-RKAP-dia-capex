import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import app from '../src/app';
import db from '../db';

describe('Reports Cut Metrics & Basis Test Suite (Matrix & Consolidated)', () => {
  let akuntansiAgent;
  let managerAgent;

  const testYear = 2055;
  let companyId;
  let periodId;
  let orgGroupId;
  let unit1Id;
  let unit2Id;

  let coa1Id;
  let coa2Id;
  let coaDeprId;
  let coaGroupId;
  let coaGroupDeprId;
  let item1Id;
  let item2Id;
  let categoryId;

  let docBiayaUnit1Id;
  let docInvestUnit1Id;
  let docBiayaUnit2Id;

  const binaryParser = (res, callback) => {
    res.setEncoding('binary');
    let data = '';
    res.on('data', (chunk) => {
      data += chunk;
    });
    res.on('end', () => {
      callback(null, Buffer.from(data, 'binary'));
    });
  };

  beforeAll(async () => {
    akuntansiAgent = request.agent(app);
    managerAgent = request.agent(app);

    // 0. Idempotent cleanup sisa pengujian sebelumnya
    await db.query(
      'DELETE FROM budget_docs WHERE period_id IN (SELECT id FROM periods WHERE year = $1)',
      [testYear]
    );
    await db.query(
      "DELETE FROM user_unit_access WHERE unit_id IN (SELECT id FROM units WHERE code IN ('9951', '9952'))"
    );
    await db.query("DELETE FROM units WHERE code IN ('9951', '9952')");
    await db.query('DELETE FROM periods WHERE year = $1', [testYear]);
    await db.query("DELETE FROM org_groups WHERE name = 'Instalasi Bedah Uji 55'");
    await db.query("DELETE FROM items WHERE code IN ('ITM-55-01', 'ITM-55-02')");
    await db.query("DELETE FROM investment_categories WHERE name = 'Peralatan Medis Uji 55'");
    await db.query("DELETE FROM coas WHERE code IN ('5.8.3.55', '5.8.2.55', '5.4.2.55')");

    // 1. Ambil Perusahaan CN
    const compRes = await db.query("SELECT id FROM companies WHERE code = 'CN'");
    companyId = compRes.rows[0].id;

    // 2. Buat Periode 2055
    const periodRes = await db.query(
      `INSERT INTO periods (company_id, year, status, fill_deadline, review_deadline, lock_date, submission_state)
       VALUES ($1, $2, 'PENGISIAN', '2055-12-01', '2055-12-20', '2055-12-31', 'BUKA')
       RETURNING id`,
      [companyId, testYear]
    );
    periodId = periodRes.rows[0].id;

    // 3. Buat Org Group (Instalasi)
    const orgRes = await db.query(
      `INSERT INTO org_groups (company_id, name, type)
       VALUES ($1, 'Instalasi Bedah Uji 55', 'instalasi')
       RETURNING id`,
      [companyId]
    );
    orgGroupId = orgRes.rows[0].id;

    // 4. Buat 2 Unit di bawah Instalasi yang sama
    const u1Res = await db.query(
      `INSERT INTO units (company_id, group_id, code, name, classification)
       VALUES ($1, $2, '9951', 'Unit Bedah Sentral 55', 'MEDIS')
       RETURNING id`,
      [companyId, orgGroupId]
    );
    unit1Id = u1Res.rows[0].id;

    const u2Res = await db.query(
      `INSERT INTO units (company_id, group_id, code, name, classification)
       VALUES ($1, $2, '9952', 'Unit Anestesi 55', 'MEDIS')
       RETURNING id`,
      [companyId, orgGroupId]
    );
    unit2Id = u2Res.rows[0].id;

    // 5. Hubungkan COA & Items
    const cgRes = await db.query('SELECT id FROM coa_groups LIMIT 1');
    coaGroupId = cgRes.rows[0]?.id || null;

    const cgDeprRes = await db.query("SELECT id FROM coa_groups WHERE code = '5.4' LIMIT 1");
    coaGroupDeprId = cgDeprRes.rows[0]?.id || coaGroupId;

    const coa1Res = await db.query(
      `INSERT INTO coas (group_id, code, name, category, is_active)
       VALUES ($1, '5.8.3.55', 'Biaya Cetak 55', 'biaya', true)
       RETURNING id`,
      [coaGroupId]
    );
    coa1Id = coa1Res.rows[0].id;

    const coa2Res = await db.query(
      `INSERT INTO coas (group_id, code, name, category, is_active)
       VALUES ($1, '5.8.2.55', 'Biaya Alat 55', 'biaya', true)
       RETURNING id`,
      [coaGroupId]
    );
    coa2Id = coa2Res.rows[0].id;

    const coaDeprRes = await db.query(
      `INSERT INTO coas (group_id, code, name, category, is_active)
       VALUES ($1, '5.4.2.55', 'Biaya Penyusutan Peralatan Medis 55', 'biaya', true)
       RETURNING id`,
      [coaGroupDeprId]
    );
    coaDeprId = coaDeprRes.rows[0].id;

    const itm1Res = await db.query(
      `INSERT INTO items (code, name, uom, coa_id, is_active)
       VALUES ('ITM-55-01', 'Kertas Cetak 55', 'RIM', $1, true)
       RETURNING id`,
      [coa1Id]
    );
    item1Id = itm1Res.rows[0].id;

    const itm2Res = await db.query(
      `INSERT INTO items (code, name, uom, coa_id, is_active)
       VALUES ('ITM-55-02', 'Spuit Alat 55', 'PCS', $1, true)
       RETURNING id`,
      [coa2Id]
    );
    item2Id = itm2Res.rows[0].id;

    // 6. Buat Kategori Investasi (masa manfaat 48 bulan, COA Penyusutan 5.4.2.55)
    const catRes = await db.query(
      `INSERT INTO investment_categories (name, useful_life_months, depreciation_coa_id)
       VALUES ('Peralatan Medis Uji 55', 48, $1)
       RETURNING id`,
      [coaDeprId]
    );
    categoryId = catRes.rows[0].id;

    // 7. Ambil Pengguna Akuntansi dan Manager untuk Login
    const aktUser = await db.query("SELECT id FROM users WHERE email = 'dya@ptcn.id'");
    const mgrUser = await db.query("SELECT id FROM users WHERE email = 'budi@ptcn.id'");

    // Berikan Manager akses ke Unit 1 & Unit 2
    await db.query(
      'INSERT INTO user_unit_access (user_id, unit_id) VALUES ($1, $2) ON CONFLICT DO NOTHING',
      [mgrUser.rows[0].id, unit1Id]
    );
    await db.query(
      'INSERT INTO user_unit_access (user_id, unit_id) VALUES ($1, $2) ON CONFLICT DO NOTHING',
      [mgrUser.rows[0].id, unit2Id]
    );

    // 8. Buat Dokumen Anggaran dan Baris dengan Angka Pasti yang Bisa Dihitung Tangan:
    // -----------------------------------------------------------------------------------------
    // UNIT 1:
    //   - Biaya Doc:
    //       Line 1 (COA 1): amount = 1.000.000, approved_amount = 700.000, cut = 300.000
    //       Line 2 (COA 2): amount = 500.000, approved_amount = NULL (tidak dipangkas), cut = 0
    //       Total Biaya Unit 1: Usulan = 1.500.000, Potongan = 300.000, Net = 1.200.000
    //   - Investasi Doc:
    //       Line 3: amount = 20.000.000, approved_amount = 12.000.000, cut = 8.000.000
    //       Bulan rencana = 3, masa manfaat = 48 bulan
    //       Penyusutan efektif = (12.000.000 / 48) * (12 - 3) = 250.000 * 9 = 2.250.000
    //       Depreciation Total Unit 1 = 2.250.000
    //
    // UNIT 2:
    //   - Biaya Doc:
    //       Line 4 (COA 1): amount = 800.000, approved_amount = 600.000, cut = 200.000
    //       Total Biaya Unit 2: Usulan = 800.000, Potongan = 200.000, Net = 600.000
    //       Depreciation Total Unit 2 = 0
    //
    // SUB-TOTAL INSTALASI (Unit 1 + Unit 2):
    //   - Total Usulan Biaya = 1.500.000 + 800.000 = 2.300.000
    //   - Total Potongan Biaya = 300.000 + 200.000 = 500.000
    //   - Total Net Biaya = 1.200.000 + 600.000 = 1.800.000
    //   - Total Beban Susut Investasi = 2.250.000 + 0 = 2.250.000 (TIDAK DITAMBAHKAN KE BIAYA)
    // -----------------------------------------------------------------------------------------

    // Dokumen Biaya Unit 1
    const d1 = await db.query(
      `INSERT INTO budget_docs (period_id, unit_id, type, status, total_amount, created_by)
       VALUES ($1, $2, 'BIAYA', 'DIAJUKAN', 1200000, $3)
       RETURNING id`,
      [periodId, unit1Id, aktUser.rows[0].id]
    );
    docBiayaUnit1Id = d1.rows[0].id;

    await db.query(
      `INSERT INTO expense_lines (doc_id, item_id, qty, price_snapshot, amount, approved_amount, cut_reason, cut_by, cut_at, version, created_by)
       VALUES 
       ($1, $2, 10, 100000, 1000000, 700000, 'Pangkas efisiensi 300k', $3, NOW(), 1, $3),
       ($1, $4, 5, 100000, 500000, NULL, NULL, NULL, NULL, 1, $3)`,
      [docBiayaUnit1Id, item1Id, aktUser.rows[0].id, item2Id]
    );

    // Dokumen Investasi Unit 1
    const d2 = await db.query(
      `INSERT INTO budget_docs (period_id, unit_id, type, status, total_amount, created_by)
       VALUES ($1, $2, 'INVESTASI', 'DIAJUKAN', 12000000, $3)
       RETURNING id`,
      [periodId, unit1Id, aktUser.rows[0].id]
    );
    docInvestUnit1Id = d2.rows[0].id;

    await db.query(
      `INSERT INTO investment_lines (doc_id, category_id, coa_id, name, qty, price, amount, approved_amount, cut_reason, cut_by, cut_at, plan_month, useful_life_months, depreciation_amount, version, created_by)
       VALUES ($1, $2, $3, 'Mesin Bedah Modern 55', 1, 20000000, 20000000, 12000000, 'Pangkas spesifikasi 8jt', $4, NOW(), 3, 48, 2250000, 1, $4)`,
      [docInvestUnit1Id, categoryId, coaDeprId, aktUser.rows[0].id]
    );

    // Dokumen Biaya Unit 2
    const d3 = await db.query(
      `INSERT INTO budget_docs (period_id, unit_id, type, status, total_amount, created_by)
       VALUES ($1, $2, 'BIAYA', 'DIAJUKAN', 600000, $3)
       RETURNING id`,
      [periodId, unit2Id, aktUser.rows[0].id]
    );
    docBiayaUnit2Id = d3.rows[0].id;

    await db.query(
      `INSERT INTO expense_lines (doc_id, item_id, qty, price_snapshot, amount, approved_amount, cut_reason, cut_by, cut_at, version, created_by)
       VALUES ($1, $2, 8, 100000, 800000, 600000, 'Pangkas kuantitas 200k', $3, NOW(), 1, $3)`,
      [docBiayaUnit2Id, item1Id, aktUser.rows[0].id]
    );

    // 9. Login Agents
    const csrfAkt = await akuntansiAgent.get('/api/auth/csrf');
    await akuntansiAgent.post('/api/auth/login').set('X-CSRF-Token', csrfAkt.body.csrf_token).send({
      email: 'dya@ptcn.id',
      password: 'password123',
    });

    const csrfMgr = await managerAgent.get('/api/auth/csrf');
    await managerAgent.post('/api/auth/login').set('X-CSRF-Token', csrfMgr.body.csrf_token).send({
      email: 'budi@ptcn.id',
      password: 'password123',
    });
  });

  afterAll(async () => {
    if (periodId) {
      await db.query('DELETE FROM budget_docs WHERE period_id = $1', [periodId]);
      await db.query('DELETE FROM periods WHERE id = $1', [periodId]);
    }
    if (unit1Id || unit2Id) {
      await db.query(
        "DELETE FROM user_unit_access WHERE unit_id IN (SELECT id FROM units WHERE code IN ('9951', '9952'))"
      );
      await db.query("DELETE FROM units WHERE code IN ('9951', '9952')");
    }
    if (orgGroupId) {
      await db.query('DELETE FROM org_groups WHERE id = $1', [orgGroupId]);
    }
    if (item1Id || item2Id) {
      await db.query("DELETE FROM items WHERE code IN ('ITM-55-01', 'ITM-55-02')");
    }
    if (categoryId) {
      await db.query('DELETE FROM investment_categories WHERE id = $1', [categoryId]);
    }
    if (coa1Id || coa2Id || coaDeprId) {
      await db.query("DELETE FROM coas WHERE code IN ('5.8.3.55', '5.8.2.55', '5.4.2.55')");
    }
  });

  describe('1. GET /api/reports/matrix (Matriks Unit x COA)', () => {
    it('Secara default (basis=net), menyajikan nilai efektif serta menempatkan penyusutan investasi langsung pada COA 5.4.x', async () => {
      const res = await akuntansiAgent.get(
        `/api/reports/matrix?period_year=${testYear}&hide_empty=true`
      );
      expect(res.status).toBe(200);
      expect(res.body.basis).toBe('net');
      expect(res.body.period_year).toBe(testYear);

      // Cari perusahaan CN
      const comp = res.body.companies.find((c) => c.code === 'CN');
      expect(comp).toBeDefined();

      // Cari Instalasi Bedah Uji 55
      const inst = comp.instalasi.find((i) => i.name === 'Instalasi Bedah Uji 55');
      expect(inst).toBeDefined();

      // Verifikasi Unit 1: Biaya (700k + 500k = 1.200k net, 1.500k submitted) + Penyusutan 5.4.2.55 (2.250k net, 3.750k submitted)
      const u1 = inst.units.find((u) => u.code === '9951');
      expect(u1).toBeDefined();
      expect(u1.values['5.8.3.55']).toBe(700000);
      expect(u1.values['5.8.2.55']).toBe(500000);
      expect(u1.values['5.4.2.55']).toBe(2250000);
      expect(u1.total).toBe(3450000); // 700k + 500k + 2.250k
      expect(u1.total_submitted).toBe(5250000); // 1.500k + 3.750k
      expect(u1.cut_total).toBe(1800000); // 300k + 1.500k
      expect(u1.total_net).toBe(3450000);
      expect(u1.depreciation_total).toBe(2250000);

      // Verifikasi Unit 2
      const u2 = inst.units.find((u) => u.code === '9952');
      expect(u2).toBeDefined();
      expect(u2.values['5.8.3.55']).toBe(600000);
      expect(u2.total).toBe(600000);
      expect(u2.total_submitted).toBe(800000);
      expect(u2.cut_total).toBe(200000);
      expect(u2.total_net).toBe(600000);
      expect(u2.depreciation_total).toBe(0);

      // Verifikasi Subtotal Instalasi (Unit 1 + Unit 2)
      expect(inst.subtotal.values['5.8.3.55']).toBe(1300000);
      expect(inst.subtotal.values['5.8.2.55']).toBe(500000);
      expect(inst.subtotal.values['5.4.2.55']).toBe(2250000);
      expect(inst.subtotal.total).toBe(4050000);
      expect(inst.subtotal.total_submitted).toBe(6050000);
      expect(inst.subtotal.cut_total).toBe(2000000);
      expect(inst.subtotal.total_net).toBe(4050000);
      expect(inst.subtotal.depreciation_total).toBe(2250000);

      // Verifikasi Subtotal Perusahaan
      expect(comp.subtotal.total).toBe(4050000);
      expect(comp.subtotal.total_submitted).toBe(6050000);
      expect(comp.subtotal.cut_total).toBe(2000000);
      expect(comp.subtotal.total_net).toBe(4050000);
      expect(comp.subtotal.depreciation_total).toBe(2250000);

      // Verifikasi Grand Total Gabungan
      expect(res.body.grand_total.total).toBe(4050000);
      expect(res.body.grand_total.total_submitted).toBe(6050000);
      expect(res.body.grand_total.cut_total).toBe(2000000);
      expect(res.body.grand_total.total_net).toBe(4050000);
      expect(res.body.grand_total.depreciation_total).toBe(2250000);
    });

    it('Saat basis=submitted, menyajikan nilai usulan asli pada sel matriks (termasuk penyusutan sebelum pemangkasan)', async () => {
      const res = await akuntansiAgent.get(
        `/api/reports/matrix?period_year=${testYear}&basis=submitted&hide_empty=true`
      );
      expect(res.status).toBe(200);
      expect(res.body.basis).toBe('submitted');

      const comp = res.body.companies.find((c) => c.code === 'CN');
      const inst = comp.instalasi.find((i) => i.name === 'Instalasi Bedah Uji 55');
      const u1 = inst.units.find((u) => u.code === '9951');
      const u2 = inst.units.find((u) => u.code === '9952');

      // Sel Unit 1 menampilkan usulan awal (termasuk penyusutan 5.4.2.55 sebelum pemangkasan = 3.750.000)
      expect(u1.values['5.8.3.55']).toBe(1000000);
      expect(u1.values['5.8.2.55']).toBe(500000);
      expect(u1.values['5.4.2.55']).toBe(3750000);
      expect(u1.total).toBe(5250000);

      // Sel Unit 2 menampilkan usulan awal
      expect(u2.values['5.8.3.55']).toBe(800000);
      expect(u2.total).toBe(800000);

      // Subtotal Instalasi pada basis submitted
      expect(inst.subtotal.values['5.8.3.55']).toBe(1800000);
      expect(inst.subtotal.values['5.4.2.55']).toBe(3750000);
      expect(inst.subtotal.total).toBe(6050000);

      // Metrik tetap utuh dan tepat
      expect(inst.subtotal.total_submitted).toBe(6050000);
      expect(inst.subtotal.cut_total).toBe(2000000);
      expect(inst.subtotal.total_net).toBe(4050000);
      expect(inst.subtotal.depreciation_total).toBe(2250000);

      expect(res.body.grand_total.total).toBe(6050000);
      expect(res.body.grand_total.total_submitted).toBe(6050000);
      expect(res.body.grand_total.cut_total).toBe(2000000);
      expect(res.body.grand_total.total_net).toBe(4050000);
      expect(res.body.grand_total.depreciation_total).toBe(2250000);
    });

    it('Menolak parameter basis yang tidak valid dengan status 400', async () => {
      const res = await akuntansiAgent.get(
        `/api/reports/matrix?period_year=${testYear}&basis=invalid_val`
      );
      expect(res.status).toBe(400);
      expect(res.body.message).toContain('Parameter basis harus bernilai "net" atau "submitted"');
    });

    it('Manager dengan wewenang unit kerja melihat nilai matriks dan metrik yang sesuai', async () => {
      const res = await managerAgent.get(
        `/api/reports/matrix?period_year=${testYear}&hide_empty=true`
      );
      expect(res.status).toBe(200);
      expect(res.body.grand_total.total).toBe(4050000);
      expect(res.body.grand_total.depreciation_total).toBe(2250000);
    });
  });

  describe('2. GET /api/reports/consolidated (Rekap Gabungan Konsolidasi)', () => {
    it('Secara default (basis=net), subtotal unit, perusahaan, dan grand total memuat 4 metrik', async () => {
      const res = await akuntansiAgent.get(`/api/reports/consolidated?period_year=${testYear}`);
      expect(res.status).toBe(200);
      expect(res.body.basis).toBe('net');

      const comp = res.body.companies.find((c) => c.company_code === 'CN');
      expect(comp).toBeDefined();

      // Unit 1 memuat Biaya (Net: 1.200k, Usulan: 1.500k) + Investasi (Net: 12.000k, Usulan: 20.000k)
      // Total Submitted Unit 1 = 1.500k + 20.000k = 21.500.000
      // Total Cut Unit 1 = 300k + 8.000k = 8.300.000
      // Total Net Unit 1 = 1.200k + 12.000k = 13.200.000
      // Depreciation Total Unit 1 = 2.250.000
      const u1 = comp.units.find((u) => u.code === '9951');
      expect(u1).toBeDefined();
      expect(u1.subtotal.rkap).toBe(13200000);
      expect(u1.subtotal.total_submitted).toBe(21500000);
      expect(u1.subtotal.cut_total).toBe(8300000);
      expect(u1.subtotal.total_net).toBe(13200000);
      expect(u1.subtotal.depreciation_total).toBe(2250000);

      // Unit 2 memuat Biaya (Net: 600k, Usulan: 800k)
      const u2 = comp.units.find((u) => u.code === '9952');
      expect(u2).toBeDefined();
      expect(u2.subtotal.rkap).toBe(600000);
      expect(u2.subtotal.total_submitted).toBe(800000);
      expect(u2.subtotal.cut_total).toBe(200000);
      expect(u2.subtotal.total_net).toBe(600000);
      expect(u2.subtotal.depreciation_total).toBe(0);

      // Subtotal Perusahaan CN & Grand Total
      // Submitted = 21.500.000 + 800.000 = 22.300.000
      // Cut = 8.300.000 + 200.000 = 8.500.000
      // Net = 13.200.000 + 600.000 = 13.800.000
      // Depreciation Total = 2.250.000
      expect(comp.subtotal.rkap).toBe(13800000);
      expect(comp.subtotal.total_submitted).toBe(22300000);
      expect(comp.subtotal.cut_total).toBe(8500000);
      expect(comp.subtotal.total_net).toBe(13800000);
      expect(comp.subtotal.depreciation_total).toBe(2250000);

      expect(res.body.grand_total.rkap).toBe(13800000);
      expect(res.body.grand_total.total_submitted).toBe(22300000);
      expect(res.body.grand_total.cut_total).toBe(8500000);
      expect(res.body.grand_total.total_net).toBe(13800000);
      expect(res.body.grand_total.depreciation_total).toBe(2250000);
    });

    it('Saat basis=submitted, baris RKAP dan total menampilkan nilai usulan awal', async () => {
      const res = await akuntansiAgent.get(
        `/api/reports/consolidated?period_year=${testYear}&basis=submitted`
      );
      expect(res.status).toBe(200);
      expect(res.body.basis).toBe('submitted');

      const comp = res.body.companies.find((c) => c.company_code === 'CN');
      const u1 = comp.units.find((u) => u.code === '9951');

      // Nilai rkap pada basis submitted adalah 21.500.000
      expect(u1.subtotal.rkap).toBe(21500000);
      expect(comp.subtotal.rkap).toBe(22300000);
      expect(res.body.grand_total.rkap).toBe(22300000);

      // 4 metrik tetap konsisten
      expect(res.body.grand_total.total_submitted).toBe(22300000);
      expect(res.body.grand_total.cut_total).toBe(8500000);
      expect(res.body.grand_total.total_net).toBe(13800000);
      expect(res.body.grand_total.depreciation_total).toBe(2250000);
    });

    it('Menolak parameter basis yang tidak valid pada consolidated dengan status 400', async () => {
      const res = await akuntansiAgent.get(
        `/api/reports/consolidated?period_year=${testYear}&basis=salah`
      );
      expect(res.status).toBe(400);
      expect(res.body.message).toContain('Parameter basis harus bernilai "net" atau "submitted"');
    });
  });

  describe('3. GET /api/reports/export (Ekspor Excel Matriks & Konsolidasi)', () => {
    it('Berhasil mengunduh berkas Excel Matriks dengan basis net dan submitted', async () => {
      const resNet = await akuntansiAgent
        .get(`/api/reports/export?report=matrix&format=xlsx&period_year=${testYear}&basis=net`)
        .buffer(true)
        .parse(binaryParser);

      expect(resNet.status).toBe(200);
      expect(resNet.headers['content-type']).toContain(
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
      );
      expect(resNet.body.length).toBeGreaterThan(1000);

      const resSub = await akuntansiAgent
        .get(
          `/api/reports/export?report=matrix&format=xlsx&period_year=${testYear}&basis=submitted`
        )
        .buffer(true)
        .parse(binaryParser);

      expect(resSub.status).toBe(200);
      expect(resSub.headers['content-type']).toContain(
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
      );
      expect(resSub.body.length).toBeGreaterThan(1000);
    });

    it('Berhasil mengunduh berkas Excel Konsolidasi dengan basis net dan submitted', async () => {
      const resNet = await akuntansiAgent
        .get(
          `/api/reports/export?report=consolidated&format=xlsx&period_year=${testYear}&basis=net`
        )
        .buffer(true)
        .parse(binaryParser);

      expect(resNet.status).toBe(200);
      expect(resNet.headers['content-type']).toContain(
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
      );
      expect(resNet.body.length).toBeGreaterThan(1000);

      const resSub = await akuntansiAgent
        .get(
          `/api/reports/export?report=consolidated&format=xlsx&period_year=${testYear}&basis=submitted`
        )
        .buffer(true)
        .parse(binaryParser);

      expect(resSub.status).toBe(200);
      expect(resSub.headers['content-type']).toContain(
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
      );
      expect(resSub.body.length).toBeGreaterThan(1000);
    });

    it('Menolak ekspor dengan parameter basis invalid dengan status 400', async () => {
      const res = await akuntansiAgent.get(
        `/api/reports/export?report=matrix&format=xlsx&period_year=${testYear}&basis=ngawur`
      );
      expect(res.status).toBe(400);
      expect(res.body.message).toContain('Parameter basis harus bernilai "net" atau "submitted"');
    });
  });
});
