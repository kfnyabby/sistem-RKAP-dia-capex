import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import app from '../src/app';
import db from '../db';

describe('Budget Cut (Pemangkasan Anggaran) Test Suite - Fase 5b', () => {
  let picAgent;
  let managerAgent;
  let managerLainAgent;
  let akuntansiAgent;

  let picUserId;
  let managerUserId;
  let managerLainId;

  let unit1Id;
  let unit2Id;
  let testPeriodId;
  let testItemId;
  let testCategoryId;
  let testCategoryUsefulLife;

  let docBiayaId;
  let docInvestId;
  let docMakerCheckerId;

  let expenseLineId;
  let investLineId;
  let makerCheckerLineId;

  beforeAll(async () => {
    picAgent = request.agent(app);
    managerAgent = request.agent(app);
    managerLainAgent = request.agent(app);
    akuntansiAgent = request.agent(app);

    // 1. Ambil data pengguna
    const usersRes = await db.query(
      "SELECT id, email, role FROM users WHERE email IN ('rina@ptcn.id', 'budi@ptcn.id', 'dya@ptcn.id')"
    );
    for (const u of usersRes.rows) {
      if (u.role === 'pic') picUserId = u.id;
      if (u.role === 'manager') managerUserId = u.id;
    }

    // 2. Ambil data unit
    const unitsRes = await db.query(
      "SELECT id, code FROM units WHERE code IN ('9001', '9002', '9910', '9920') ORDER BY id ASC LIMIT 2"
    );
    unit1Id = unitsRes.rows[0].id;
    unit2Id = unitsRes.rows[1].id;

    // Pastikan penugasan unit
    await db.query(
      'INSERT INTO user_unit_access (user_id, unit_id) VALUES ($1, $2) ON CONFLICT DO NOTHING',
      [managerUserId, unit1Id]
    );
    await db.query(
      'INSERT INTO user_unit_access (user_id, unit_id) VALUES ($1, $2) ON CONFLICT DO NOTHING',
      [managerUserId, unit2Id]
    );

    // Buat user manager lain yang HANYA memiliki akses ke unit3Id (atau unit tanpa akses ke unit1/unit2)
    const unit3Res = await db.query(
      'SELECT id FROM units WHERE id NOT IN ($1, $2) ORDER BY id ASC LIMIT 1',
      [unit1Id, unit2Id]
    );
    const unit3Id = unit3Res.rows[0]?.id || 3;

    const mgrLainRes = await db.query(
      "SELECT id FROM users WHERE email = 'manager_lain_5b@ptcn.id'"
    );
    if (mgrLainRes.rows.length > 0) {
      managerLainId = mgrLainRes.rows[0].id;
    } else {
      const insMgr = await db.query(
        `INSERT INTO users (name, email, password_hash, role, is_active)
         VALUES ('Manager Luar', 'manager_lain_5b@ptcn.id', (SELECT password_hash FROM users WHERE email = 'budi@ptcn.id'), 'manager', true)
         RETURNING id`
      );
      managerLainId = insMgr.rows[0].id;
    }
    await db.query(
      'INSERT INTO user_unit_access (user_id, unit_id) VALUES ($1, $2) ON CONFLICT DO NOTHING',
      [managerLainId, unit3Id]
    );

    // 3. Ambil data master item dan kategori investasi
    const itemRes = await db.query('SELECT id, coa_id FROM items LIMIT 1');
    testItemId = itemRes.rows[0].id;

    const catRes = await db.query(
      'SELECT id, useful_life_months, depreciation_coa_id FROM investment_categories WHERE useful_life_months > 0 LIMIT 1'
    );
    testCategoryId = catRes.rows[0].id;
    testCategoryUsefulLife = parseInt(catRes.rows[0].useful_life_months, 10);

    // 4. Buat periode khusus pengujian
    const compRes = await db.query("SELECT id FROM companies WHERE code = 'CN'");
    const companyId = compRes.rows[0]?.id || 1;

    const periodRes = await db.query(
      `INSERT INTO periods (company_id, year, status, fill_deadline, review_deadline, lock_date, submission_state, auto_close)
       VALUES ($1, 2045, 'PENGISIAN', '2045-12-01', '2045-12-20', '2045-12-31', 'BUKA', true)
       ON CONFLICT (company_id, year) 
       DO UPDATE SET submission_state = 'BUKA', status = 'PENGISIAN'
       RETURNING id`,
      [companyId]
    );
    testPeriodId = periodRes.rows[0].id;

    // 5. Buat dokumen anggaran pengujian
    // Doc 1: Biaya (Unit 1, dibuat oleh PIC)
    const doc1 = await db.query(
      `INSERT INTO budget_docs (period_id, unit_id, type, status, total_amount, created_by)
       VALUES ($1, $2, 'BIAYA', 'DRAFT', 1000000, $3)
       RETURNING id`,
      [testPeriodId, unit1Id, picUserId]
    );
    docBiayaId = doc1.rows[0].id;

    // Doc 2: Investasi (Unit 1, dibuat oleh PIC)
    const doc2 = await db.query(
      `INSERT INTO budget_docs (period_id, unit_id, type, status, total_amount, created_by)
       VALUES ($1, $2, 'INVESTASI', 'DRAFT', 20000000, $3)
       RETURNING id`,
      [testPeriodId, unit1Id, picUserId]
    );
    docInvestId = doc2.rows[0].id;

    // Doc 3: Maker-checker test (Unit 2, dibuat oleh Manager)
    const doc3 = await db.query(
      `INSERT INTO budget_docs (period_id, unit_id, type, status, total_amount, created_by)
       VALUES ($1, $2, 'BIAYA', 'DIAJUKAN', 500000, $3)
       RETURNING id`,
      [testPeriodId, unit2Id, managerUserId]
    );
    docMakerCheckerId = doc3.rows[0].id;

    // 6. Buat baris anggaran
    // Expense line di Doc 1
    const elRes = await db.query(
      `INSERT INTO expense_lines (doc_id, item_id, qty, price_snapshot, amount, version, created_by)
       VALUES ($1, $2, 10, 100000, 1000000, 1, $3)
       RETURNING id`,
      [docBiayaId, testItemId, picUserId]
    );
    expenseLineId = elRes.rows[0].id;

    // Investment line di Doc 2 (qty: 2, price: 10000000, amount: 20000000, plan_month: 3, useful_life_months: 48)
    // Penyusutan awal = (20000000 / 48) * (12 - 3) = 3750000
    const ilRes = await db.query(
      `INSERT INTO investment_lines (doc_id, category_id, name, qty, price, amount, plan_month, useful_life_months, depreciation_amount, version, created_by)
       VALUES ($1, $2, 'Server Rak Uji', 2, 10000000, 20000000, 3, 48, 3750000, 1, $3)
       RETURNING id`,
      [docInvestId, testCategoryId, picUserId]
    );
    investLineId = ilRes.rows[0].id;

    // Expense line di Doc 3 (Maker-checker)
    const mcRes = await db.query(
      `INSERT INTO expense_lines (doc_id, item_id, qty, price_snapshot, amount, version, created_by)
       VALUES ($1, $2, 5, 100000, 500000, 1, $3)
       RETURNING id`,
      [docMakerCheckerId, testItemId, managerUserId]
    );
    makerCheckerLineId = mcRes.rows[0].id;

    // 7. Login Agents
    // PIC
    const csrfPic = await picAgent.get('/api/auth/csrf');
    await picAgent.post('/api/auth/login').set('X-CSRF-Token', csrfPic.body.csrf_token).send({
      email: 'rina@ptcn.id',
      password: 'password123',
    });

    // Manager Unit 1
    const csrfMgr = await managerAgent.get('/api/auth/csrf');
    await managerAgent.post('/api/auth/login').set('X-CSRF-Token', csrfMgr.body.csrf_token).send({
      email: 'budi@ptcn.id',
      password: 'password123',
    });

    // Manager Lain (Unit 2)
    const csrfMgrLain = await managerLainAgent.get('/api/auth/csrf');
    await managerLainAgent
      .post('/api/auth/login')
      .set('X-CSRF-Token', csrfMgrLain.body.csrf_token)
      .send({
        email: 'manager_lain_5b@ptcn.id',
        password: 'password123',
      });

    // Akuntansi
    const csrfAcc = await akuntansiAgent.get('/api/auth/csrf');
    await akuntansiAgent.post('/api/auth/login').set('X-CSRF-Token', csrfAcc.body.csrf_token).send({
      email: 'dya@ptcn.id',
      password: 'password123',
    });
  });

  afterAll(async () => {
    if (testPeriodId) {
      await db.query('DELETE FROM budget_docs WHERE period_id = $1', [testPeriodId]);
      await db.query('DELETE FROM periods WHERE id = $1', [testPeriodId]);
    }
    if (managerLainId) {
      await db.query('DELETE FROM audit_logs WHERE actor_id = $1', [managerLainId]);
      await db.query('DELETE FROM user_unit_access WHERE user_id = $1', [managerLainId]);
      await db.query('DELETE FROM users WHERE id = $1', [managerLainId]);
    }
  });

  describe('1. Validasi Status Dokumen yang Dilarang', () => {
    it('menolak pemangkasan pada dokumen yang masih berstatus DRAFT (422)', async () => {
      const csrf = await managerAgent.get('/api/auth/csrf');
      const res = await managerAgent
        .put(`/api/budget-docs/${docBiayaId}/lines/expense/${expenseLineId}/cut`)
        .set('X-CSRF-Token', csrf.body.csrf_token)
        .send({
          approved_amount: 800000,
          reason: 'Pemotongan awal',
        });

      expect(res.status).toBe(422);
      expect(res.body.message).toContain('DRAFT');
    });
  });

  describe('2. Otorisasi Role, Cakupan Unit, dan Maker-Checker', () => {
    beforeAll(async () => {
      // Ubah status docBiayaId dan docInvestId menjadi DIAJUKAN
      await db.query("UPDATE budget_docs SET status = 'DIAJUKAN' WHERE id IN ($1, $2)", [
        docBiayaId,
        docInvestId,
      ]);
    });

    it('menolak role PIC melakukan pemangkasan anggaran (403)', async () => {
      const csrf = await picAgent.get('/api/auth/csrf');
      const res = await picAgent
        .put(`/api/budget-docs/${docBiayaId}/lines/expense/${expenseLineId}/cut`)
        .set('X-CSRF-Token', csrf.body.csrf_token)
        .send({
          approved_amount: 800000,
          reason: 'PIC coba potong sendiri',
        });

      expect(res.status).toBe(403);
    });

    it('menolak Manager dari unit lain memangkas dokumen di luar cakupan wewenangnya (403)', async () => {
      const csrf = await managerLainAgent.get('/api/auth/csrf');
      const res = await managerLainAgent
        .put(`/api/budget-docs/${docBiayaId}/lines/expense/${expenseLineId}/cut`)
        .set('X-CSRF-Token', csrf.body.csrf_token)
        .send({
          approved_amount: 800000,
          reason: 'Manager luar memangkas',
        });

      expect(res.status).toBe(403);
      expect(res.body.message).toContain('akses');
    });

    it('menolak Manager memangkas dokumen yang dibuat/diajukan oleh dirinya sendiri (Maker-Checker BR-07) (403)', async () => {
      const csrf = await managerAgent.get('/api/auth/csrf');
      const res = await managerAgent
        .put(`/api/budget-docs/${docMakerCheckerId}/lines/expense/${makerCheckerLineId}/cut`)
        .set('X-CSRF-Token', csrf.body.csrf_token)
        .send({
          approved_amount: 300000,
          reason: 'Manager pangkas dokumennya sendiri',
        });

      expect(res.status).toBe(403);
      expect(res.body.message).toContain('maker-checker');
    });

    it('mengizinkan Akuntansi memangkas dokumen yang diajukan oleh Manager (200)', async () => {
      const csrf = await akuntansiAgent.get('/api/auth/csrf');
      const res = await akuntansiAgent
        .put(`/api/budget-docs/${docMakerCheckerId}/lines/expense/${makerCheckerLineId}/cut`)
        .set('X-CSRF-Token', csrf.body.csrf_token)
        .send({
          approved_amount: 400000,
          reason: 'Akuntansi memangkas dokumen manager',
        });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.approved_amount).toBe(400000);
      expect(res.body.data.effective_amount).toBe(400000);
    });
  });

  describe('3. Validasi Batas Nilai & Alasan Pemangkasan', () => {
    it('menolak pemangkasan dengan nilai approved_amount negatif (422)', async () => {
      const csrf = await managerAgent.get('/api/auth/csrf');
      const res = await managerAgent
        .put(`/api/budget-docs/${docBiayaId}/lines/expense/${expenseLineId}/cut`)
        .set('X-CSRF-Token', csrf.body.csrf_token)
        .send({
          approved_amount: -50000,
          reason: 'Nilai minus',
        });

      expect(res.status).toBe(422);
    });

    it('menolak pemangkasan dengan nilai approved_amount melebihi nilai usulan awal (422)', async () => {
      const csrf = await managerAgent.get('/api/auth/csrf');
      const res = await managerAgent
        .put(`/api/budget-docs/${docBiayaId}/lines/expense/${expenseLineId}/cut`)
        .set('X-CSRF-Token', csrf.body.csrf_token)
        .send({
          approved_amount: 1500000, // Nilai asli: 1000000
          reason: 'Lebih dari usulan',
        });

      expect(res.status).toBe(422);
      expect(res.body.message).toContain('tidak boleh melebihi');
    });

    it('menolak pemangkasan tanpa alasan atau alasan kosong (400)', async () => {
      const csrf = await managerAgent.get('/api/auth/csrf');
      const res = await managerAgent
        .put(`/api/budget-docs/${docBiayaId}/lines/expense/${expenseLineId}/cut`)
        .set('X-CSRF-Token', csrf.body.csrf_token)
        .send({
          approved_amount: 700000,
          reason: '   ',
        });

      expect(res.status).toBe(400);
      expect(res.body.message).toContain('Alasan');
    });

    it('menolak pemangkasan dengan tipe baris yang tidak valid (400)', async () => {
      const csrf = await managerAgent.get('/api/auth/csrf');
      const res = await managerAgent
        .put(`/api/budget-docs/${docBiayaId}/lines/invalid_type/${expenseLineId}/cut`)
        .set('X-CSRF-Token', csrf.body.csrf_token)
        .send({
          approved_amount: 700000,
          reason: 'Tipe salah',
        });

      expect(res.status).toBe(400);
      expect(res.body.message).toContain('Tipe baris tidak valid');
    });
  });

  describe('4. Eksekusi Pemangkasan & Efek ke Total Dokumen dan Penyusutan', () => {
    it('berhasil memangkas baris anggaran biaya oleh Manager dan mengupdate total dokumen (200)', async () => {
      const csrf = await managerAgent.get('/api/auth/csrf');
      const res = await managerAgent
        .put(`/api/budget-docs/${docBiayaId}/lines/expense/${expenseLineId}/cut`)
        .set('X-CSRF-Token', csrf.body.csrf_token)
        .send({
          approved_amount: 750000,
          reason: 'Rasionalisasi kuota barang operasional',
        });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.approved_amount).toBe(750000);
      expect(res.body.data.effective_amount).toBe(750000);
      expect(res.body.data.cut_amount).toBe(250000);
      expect(res.body.doc_total).toBe(750000);

      // Verifikasi di database
      const docCheck = await db.query('SELECT total_amount FROM budget_docs WHERE id = $1', [
        docBiayaId,
      ]);
      expect(parseInt(docCheck.rows[0].total_amount, 10)).toBe(750000);

      // Verifikasi notifikasi terkirim ke pembuat dokumen (PIC)
      const notifCheck = await db.query(
        "SELECT * FROM notifications WHERE user_id = $1 AND title = 'Pemangkasan Baris Anggaran' ORDER BY id DESC LIMIT 1",
        [picUserId]
      );
      expect(notifCheck.rows.length).toBe(1);
      expect(notifCheck.rows[0].body).toContain('750.000');
    });

    it('berhasil memangkas baris investasi oleh Akuntansi dan menghitung ulang penyusutan dari nilai efektif (200)', async () => {
      // Nilai awal: 20.000.000, useful_life: 48, plan_month: 3
      // Dipangkas menjadi: 12.000.000
      // Penyusutan baru = ROUND((12000000 / 48) * (12 - 3)) = ROUND(250000 * 9) = 2.250.000
      const csrf = await akuntansiAgent.get('/api/auth/csrf');
      const res = await akuntansiAgent
        .put(`/api/budget-docs/${docInvestId}/lines/investment/${investLineId}/cut`)
        .set('X-CSRF-Token', csrf.body.csrf_token)
        .send({
          approved_amount: 12000000,
          reason: 'Pengurangan spesifikasi server',
        });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.approved_amount).toBe(12000000);
      expect(res.body.data.cut_amount).toBe(8000000);
      expect(res.body.doc_total).toBe(12000000);

      // Verifikasi nilai penyusutan pada baris investasi
      const lineCheck = await db.query(
        'SELECT approved_amount, depreciation_amount FROM investment_lines WHERE id = $1',
        [investLineId]
      );
      expect(parseInt(lineCheck.rows[0].approved_amount, 10)).toBe(12000000);
      expect(parseInt(lineCheck.rows[0].depreciation_amount, 10)).toBe(2250000);
    });

    it('berhasil melakukan pemangkasan saat status dokumen DISETUJUI (200)', async () => {
      await db.query("UPDATE budget_docs SET status = 'DISETUJUI' WHERE id = $1", [docBiayaId]);

      const csrf = await akuntansiAgent.get('/api/auth/csrf');
      const res = await akuntansiAgent
        .put(`/api/budget-docs/${docBiayaId}/lines/expense/${expenseLineId}/cut`)
        .set('X-CSRF-Token', csrf.body.csrf_token)
        .send({
          approved_amount: 600000,
          reason: 'Penyesuaian akhir oleh akuntansi pada status DISETUJUI',
        });

      expect(res.status).toBe(200);
      expect(res.body.data.approved_amount).toBe(600000);
      expect(res.body.doc_total).toBe(600000);
    });
  });

  describe('5. Pengambilan Daftar Pemangkasan Dokumen (GET /cuts)', () => {
    it('mengembalikan daftar seluruh baris yang dipangkas beserta ringkasan pemangkasan (200)', async () => {
      const res = await managerAgent.get(`/api/budget-docs/${docBiayaId}/cuts`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.cuts.length).toBe(1);
      expect(res.body.cuts[0].line_id).toBe(expenseLineId);
      expect(res.body.cuts[0].original_amount).toBe(1000000);
      expect(res.body.cuts[0].approved_amount).toBe(600000);
      expect(res.body.cuts[0].cut_amount).toBe(400000);
      expect(res.body.cuts[0].cut_reason).toContain('akuntansi');
      expect(res.body.summary.total_lines_cut).toBe(1);
      expect(res.body.summary.total_cut_amount).toBe(400000);
    });
  });

  describe('6. Pembatalan Pemangkasan (DELETE /cut)', () => {
    it('menolak PIC membatalkan pemangkasan (403)', async () => {
      const csrf = await picAgent.get('/api/auth/csrf');
      const res = await picAgent
        .delete(`/api/budget-docs/${docBiayaId}/lines/expense/${expenseLineId}/cut`)
        .set('X-CSRF-Token', csrf.body.csrf_token);

      expect(res.status).toBe(403);
    });

    it('berhasil membatalkan pemangkasan baris biaya dan mengembalikan nilai efektif ke semula (200)', async () => {
      const csrf = await managerAgent.get('/api/auth/csrf');
      const res = await managerAgent
        .delete(`/api/budget-docs/${docBiayaId}/lines/expense/${expenseLineId}/cut`)
        .set('X-CSRF-Token', csrf.body.csrf_token);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.approved_amount).toBeNull();
      expect(res.body.data.effective_amount).toBe(1000000);
      expect(res.body.doc_total).toBe(1000000);

      // Verifikasi di DB
      const check = await db.query(
        'SELECT approved_amount, cut_reason, cut_by FROM expense_lines WHERE id = $1',
        [expenseLineId]
      );
      expect(check.rows[0].approved_amount).toBeNull();
      expect(check.rows[0].cut_reason).toBeNull();
      expect(check.rows[0].cut_by).toBeNull();
    });

    it('berhasil membatalkan pemangkasan baris investasi dan memulihkan penyusutan awal (200)', async () => {
      const csrf = await akuntansiAgent.get('/api/auth/csrf');
      const res = await akuntansiAgent
        .delete(`/api/budget-docs/${docInvestId}/lines/investment/${investLineId}/cut`)
        .set('X-CSRF-Token', csrf.body.csrf_token);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.approved_amount).toBeNull();
      expect(res.body.doc_total).toBe(20000000);

      // Verifikasi penyusutan kembali ke 3.750.000
      const check = await db.query(
        'SELECT approved_amount, depreciation_amount FROM investment_lines WHERE id = $1',
        [investLineId]
      );
      expect(check.rows[0].approved_amount).toBeNull();
      expect(parseInt(check.rows[0].depreciation_amount, 10)).toBe(3750000);
    });
  });

  describe('7. Pembersihan Otomatis Pemangkasan saat PIC Mengubah Baris', () => {
    it('otomatis menghapus pemangkasan lama ketika PIC mengubah baris biaya pada dokumen DIKEMBALIKAN', async () => {
      // 1. Pangkas dulu baris biaya
      const csrfMgr = await managerAgent.get('/api/auth/csrf');
      await managerAgent
        .put(`/api/budget-docs/${docBiayaId}/lines/expense/${expenseLineId}/cut`)
        .set('X-CSRF-Token', csrfMgr.body.csrf_token)
        .send({
          approved_amount: 500000,
          reason: 'Pangkas sebelum dikembalikan',
        });

      // 2. Ubah status dokumen ke DIKEMBALIKAN
      await db.query("UPDATE budget_docs SET status = 'DIKEMBALIKAN' WHERE id = $1", [docBiayaId]);

      // 3. PIC memperbarui baris biaya (ubah qty dari 10 menjadi 8)
      const csrfPic = await picAgent.get('/api/auth/csrf');
      const updateRes = await picAgent
        .put(`/api/budget-docs/${docBiayaId}/expense-lines`)
        .set('X-CSRF-Token', csrfPic.body.csrf_token)
        .send({
          lines: [
            {
              id: expenseLineId,
              item_id: testItemId,
              qty: 8,
              note: 'Revisi jumlah barang oleh PIC',
            },
          ],
        });

      expect(updateRes.status).toBe(200);

      // 4. Verifikasi field pemangkasan direset ke NULL
      const check = await db.query(
        'SELECT qty, amount, approved_amount, cut_reason, cut_by FROM expense_lines WHERE id = $1',
        [expenseLineId]
      );
      expect(check.rows[0].qty).toBe(8);
      expect(parseInt(check.rows[0].amount, 10)).toBe(800000);
      expect(check.rows[0].approved_amount).toBeNull();
      expect(check.rows[0].cut_reason).toBeNull();
      expect(check.rows[0].cut_by).toBeNull();

      // Total dokumen terupdate menjadi 800.000
      const docCheck = await db.query('SELECT total_amount FROM budget_docs WHERE id = $1', [
        docBiayaId,
      ]);
      expect(parseInt(docCheck.rows[0].total_amount, 10)).toBe(800000);
    });

    it('otomatis menghapus pemangkasan lama ketika PIC mengubah baris investasi pada dokumen DIKEMBALIKAN', async () => {
      // 1. Pangkas dulu baris investasi
      const csrfAcc = await akuntansiAgent.get('/api/auth/csrf');
      await akuntansiAgent
        .put(`/api/budget-docs/${docInvestId}/lines/investment/${investLineId}/cut`)
        .set('X-CSRF-Token', csrfAcc.body.csrf_token)
        .send({
          approved_amount: 15000000,
          reason: 'Pangkas sebelum revisi',
        });

      // 2. Ubah status dokumen ke DIKEMBALIKAN
      await db.query("UPDATE budget_docs SET status = 'DIKEMBALIKAN' WHERE id = $1", [docInvestId]);

      // 3. PIC memperbarui baris investasi (ubah qty dari 2 menjadi 3, total 30.000.000)
      const lineBefore = await db.query('SELECT version FROM investment_lines WHERE id = $1', [
        investLineId,
      ]);
      const currentVer = lineBefore.rows[0].version;

      const csrfPic = await picAgent.get('/api/auth/csrf');
      const updateRes = await picAgent
        .put(`/api/investment-lines/${investLineId}`)
        .set('X-CSRF-Token', csrfPic.body.csrf_token)
        .send({
          category_id: testCategoryId,
          name: 'Server Rak Uji Revisi',
          qty: 3,
          price: 10000000,
          plan_month: 3,
          version: currentVer,
          strategic_objective: 'Peningkatan kapasitas server',
          kpi: 'Uptime 99.9%',
          work_program: 'Modernisasi DC',
          strategic_action: 'Pengadaan unit baru',
        });

      expect(updateRes.status).toBe(200);

      // 4. Verifikasi pemangkasan direset dan penyusutan dihitung ulang dari 30.000.000
      const expectedDepr = Math.round((30000000 / testCategoryUsefulLife) * 9);
      const check = await db.query(
        'SELECT qty, amount, approved_amount, cut_reason, depreciation_amount FROM investment_lines WHERE id = $1',
        [investLineId]
      );
      expect(check.rows[0].qty).toBe(3);
      expect(parseInt(check.rows[0].amount, 10)).toBe(30000000);
      expect(check.rows[0].approved_amount).toBeNull();
      expect(check.rows[0].cut_reason).toBeNull();
      expect(parseInt(check.rows[0].depreciation_amount, 10)).toBe(expectedDepr);

      // Total dokumen terupdate menjadi 30.000.000
      const docCheck = await db.query('SELECT total_amount FROM budget_docs WHERE id = $1', [
        docInvestId,
      ]);
      expect(parseInt(docCheck.rows[0].total_amount, 10)).toBe(30000000);
    });
  });
});
