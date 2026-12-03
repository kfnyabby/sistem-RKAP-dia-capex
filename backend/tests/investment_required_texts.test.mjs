import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import app from '../src/app';
import db from '../db';

describe('Investment Required Text Fields Validation', () => {
  let akuntansiAgent;
  let cnCompId;
  let testUnitId;
  let testPeriodId;
  let testDocId;
  let categoryId;
  let priorityId;
  let safePrice = 15000000;
  let createdTempUnit = false;
  let createdTempCategory = false;
  let createdTempPriority = false;
  const createdLineIds = [];

  const validTextPayload = {
    strategic_objective: 'Meningkatkan kapasitas pelayanan diagnostik',
    kpi: 'Waktu tunggu pemeriksaan turun 25%',
    work_program: 'Pengadaan dan peremajaan alat medis utama',
    strategic_action: 'Pembelian unit baru dan pelatihan operator',
  };

  beforeAll(async () => {
    akuntansiAgent = request.agent(app);

    const csrfRes = await akuntansiAgent.get('/api/auth/csrf');
    expect(csrfRes.status).toBe(200);

    const loginRes = await akuntansiAgent
      .post('/api/auth/login')
      .set('X-CSRF-Token', csrfRes.body.csrf_token)
      .send({ email: 'dya@ptcn.id', password: 'password123' });
    expect(loginRes.status).toBe(200);

    // Ambil CN company id
    const compRes = await db.query("SELECT id FROM companies WHERE code = 'CN'");
    if (compRes.rows.length === 0) {
      throw new Error('Perusahaan CN tidak ditemukan');
    }
    cnCompId = compRes.rows[0].id;

    // Ambil unit aktif CN
    const unitRes = await db.query(
      'SELECT id FROM units WHERE company_id = $1 AND is_active = true ORDER BY id ASC LIMIT 1',
      [cnCompId]
    );
    if (unitRes.rows.length > 0) {
      testUnitId = unitRes.rows[0].id;
    } else {
      const ins = await db.query(
        `INSERT INTO units (company_id, code, name, is_active)
         VALUES ($1, '9998', 'Unit Uji Investasi Required', true)
         RETURNING id`,
        [cnCompId]
      );
      testUnitId = ins.rows[0].id;
      createdTempUnit = true;
    }

    // Ambil kategori investasi & prioritas secara dinamis
    const catRes = await db.query('SELECT id FROM investment_categories ORDER BY id ASC LIMIT 1');
    if (catRes.rows.length > 0) {
      categoryId = catRes.rows[0].id;
    } else {
      const ins = await db.query(
        `INSERT INTO investment_categories (name, useful_life_months)
         VALUES ('Kategori Uji Required', 60)
         RETURNING id`
      );
      categoryId = ins.rows[0].id;
      createdTempCategory = true;
    }

    const prioRes = await db.query('SELECT id FROM priorities ORDER BY id ASC LIMIT 1');
    if (prioRes.rows.length > 0) {
      priorityId = prioRes.rows[0].id;
    } else {
      const ins = await db.query(
        `INSERT INTO priorities (name) VALUES ('Prioritas Uji Required') RETURNING id`
      );
      priorityId = ins.rows[0].id;
      createdTempPriority = true;
    }

    // Baca threshold investasi dari settings agar harga uji selalu lolos BR-01
    const thRes = await db.query("SELECT value FROM settings WHERE key = 'investment_threshold'");
    const thresholdVal = parseInt(thRes.rows[0]?.value || 5000000, 10) || 5000000;
    safePrice = thresholdVal + 5000000;

    // Buat periode uji terisolasi tahun 2038 dan dokumen INVESTASI DRAFT
    const periodRes = await db.query(
      `INSERT INTO periods (company_id, year, status, fill_deadline, review_deadline, lock_date, submission_state, auto_close)
       VALUES ($1, 2038, 'PENGISIAN', '2038-11-30', '2038-12-15', '2038-12-31', 'BUKA', true)
       ON CONFLICT (company_id, year)
       DO UPDATE SET status = 'PENGISIAN', submission_state = 'BUKA', fill_deadline = '2038-11-30'
       RETURNING id`,
      [cnCompId]
    );
    testPeriodId = periodRes.rows[0].id;

    const docRes = await db.query(
      `INSERT INTO budget_docs (period_id, unit_id, type, status, total_amount)
       VALUES ($1, $2, 'INVESTASI', 'DRAFT', 0)
       ON CONFLICT (period_id, unit_id, type)
       DO UPDATE SET status = 'DRAFT', total_amount = 0
       RETURNING id`,
      [testPeriodId, testUnitId]
    );
    testDocId = docRes.rows[0].id;

    await db.query('DELETE FROM submission_access WHERE period_id = $1', [testPeriodId]);
  });

  afterAll(async () => {
    try {
      const linesInDoc = testDocId
        ? await db.query('SELECT id FROM investment_lines WHERE doc_id = $1', [testDocId])
        : { rows: [] };
      const allLineIds = [...new Set([...createdLineIds, ...linesInDoc.rows.map((r) => r.id)])];
      if (allLineIds.length > 0) {
        await db.query(
          "DELETE FROM audit_logs WHERE entity = 'investment_lines' AND entity_id = ANY($1::int[])",
          [allLineIds]
        );
        await db.query('DELETE FROM investment_lines WHERE id = ANY($1::int[])', [allLineIds]);
      }

      if (testPeriodId) {
        await db.query('DELETE FROM submission_access WHERE period_id = $1', [testPeriodId]);
        await db.query('DELETE FROM budget_docs WHERE period_id = $1', [testPeriodId]);
        await db.query('DELETE FROM periods WHERE id = $1', [testPeriodId]);
      }
      if (createdTempCategory && categoryId) {
        await db.query('DELETE FROM investment_categories WHERE id = $1', [categoryId]);
      }
      if (createdTempPriority && priorityId) {
        await db.query('DELETE FROM priorities WHERE id = $1', [priorityId]);
      }
      if (createdTempUnit && testUnitId) {
        await db.query('DELETE FROM units WHERE id = $1', [testUnitId]);
      }
    } catch (err) {
      console.error('Cleanup error:', err.message);
    }
  });

  it('POST /api/budget-docs/:id/investment-lines menolak (422) bila salah satu dari 4 kotak teks kosong atau hanya spasi', async () => {
    const requiredCases = [
      { key: 'strategic_objective', value: '' },
      { key: 'kpi', value: '   ' },
      { key: 'work_program', value: '' },
      { key: 'strategic_action', value: '   ' },
    ];

    for (const tc of requiredCases) {
      const csrfRes = await akuntansiAgent.get('/api/auth/csrf');
      const payload = {
        category_id: categoryId,
        priority_id: priorityId,
        name: 'Alat Uji Mandatory',
        qty: 1,
        price: safePrice,
        plan_month: 3,
        ...validTextPayload,
        [tc.key]: tc.value,
      };

      const res = await akuntansiAgent
        .post(`/api/budget-docs/${testDocId}/investment-lines`)
        .set('X-CSRF-Token', csrfRes.body.csrf_token)
        .send(payload);

      expect(res.status).toBe(422);
      expect(res.body.message).toMatch(/wajib diisi/i);
    }
  });

  it('POST /api/budget-docs/:id/investment-lines berhasil (201) saat keempat kotak teks terisi dan menyimpan nilai ter-trim', async () => {
    const csrfRes = await akuntansiAgent.get('/api/auth/csrf');
    const res = await akuntansiAgent
      .post(`/api/budget-docs/${testDocId}/investment-lines`)
      .set('X-CSRF-Token', csrfRes.body.csrf_token)
      .send({
        category_id: categoryId,
        priority_id: priorityId,
        name: 'Alat Uji Lengkap',
        qty: 1,
        price: safePrice,
        plan_month: 4,
        strategic_objective: `  ${validTextPayload.strategic_objective}  `,
        kpi: `  ${validTextPayload.kpi}  `,
        work_program: `  ${validTextPayload.work_program}  `,
        strategic_action: `  ${validTextPayload.strategic_action}  `,
      });

    expect(res.status).toBe(201);
    expect(res.body.success).toBe(true);
    const created = res.body.data;
    createdLineIds.push(created.id);

    expect(created.strategic_objective).toBe(validTextPayload.strategic_objective);
    expect(created.kpi).toBe(validTextPayload.kpi);
    expect(created.work_program).toBe(validTextPayload.work_program);
    expect(created.strategic_action).toBe(validTextPayload.strategic_action);
  });

  it('PUT /api/investment-lines/:id menolak (422) saat salah satu dari 4 kotak teks dikosongkan', async () => {
    const lineId = createdLineIds[0];
    expect(lineId).toBeDefined();

    const csrfRes = await akuntansiAgent.get('/api/auth/csrf');
    const res = await akuntansiAgent
      .put(`/api/investment-lines/${lineId}`)
      .set('X-CSRF-Token', csrfRes.body.csrf_token)
      .send({
        category_id: categoryId,
        priority_id: priorityId,
        name: 'Alat Uji Lengkap',
        qty: 1,
        price: safePrice,
        plan_month: 4,
        ...validTextPayload,
        kpi: '   ',
      });

    expect(res.status).toBe(422);
    expect(res.body.message).toMatch(/wajib diisi/i);
  });
});
