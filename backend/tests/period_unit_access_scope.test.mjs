import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import app from '../src/app';
import db from '../db';

describe('Period & Unit Access Company Scope (Opsi 1)', () => {
  let akuntansiAgent;
  let cnCompId;
  let cnhCompId;
  let cnPeriodId;
  let cnhPeriodId;
  let cnUnitId;
  let cnhUnitId;
  let createdTempCnUnit = false;
  let createdTempCnhUnit = false;
  const createdAccessIds = [];

  beforeAll(async () => {
    akuntansiAgent = request.agent(app);

    const csrfRes = await akuntansiAgent.get('/api/auth/csrf');
    expect(csrfRes.status).toBe(200);

    const loginRes = await akuntansiAgent
      .post('/api/auth/login')
      .set('X-CSRF-Token', csrfRes.body.csrf_token)
      .send({ email: 'dya@ptcn.id', password: 'password123' });
    expect(loginRes.status).toBe(200);

    const compRes = await db.query("SELECT id, code FROM companies WHERE code IN ('CN', 'CNH')");
    const cnComp = compRes.rows.find((c) => c.code === 'CN');
    const cnhComp = compRes.rows.find((c) => c.code === 'CNH');
    if (!cnComp || !cnhComp) {
      throw new Error('Perusahaan CN atau CNH tidak ditemukan di database');
    }
    cnCompId = cnComp.id;
    cnhCompId = cnhComp.id;

    // Cari unit aktif CN
    const cnUnitRes = await db.query(
      'SELECT id FROM units WHERE company_id = $1 AND is_active = true ORDER BY id ASC LIMIT 1',
      [cnCompId]
    );
    if (cnUnitRes.rows.length > 0) {
      cnUnitId = cnUnitRes.rows[0].id;
    } else {
      const ins = await db.query(
        `INSERT INTO units (company_id, code, name, is_active)
         VALUES ($1, '9991', 'Unit Uji CN Scope', true)
         RETURNING id`,
        [cnCompId]
      );
      cnUnitId = ins.rows[0].id;
      createdTempCnUnit = true;
    }

    // Cari unit aktif CNH
    const cnhUnitRes = await db.query(
      'SELECT id FROM units WHERE company_id = $1 AND is_active = true ORDER BY id ASC LIMIT 1',
      [cnhCompId]
    );
    if (cnhUnitRes.rows.length > 0) {
      cnhUnitId = cnhUnitRes.rows[0].id;
    } else {
      const ins = await db.query(
        `INSERT INTO units (company_id, code, name, is_active)
         VALUES ($1, '9992', 'Unit Uji CNH Scope', true)
         RETURNING id`,
        [cnhCompId]
      );
      cnhUnitId = ins.rows[0].id;
      createdTempCnhUnit = true;
    }

    // Buat periode uji terisolasi (tahun 2037) untuk CN dan CNH
    const cnPeriodRes = await db.query(
      `INSERT INTO periods (company_id, year, status, fill_deadline, review_deadline, lock_date, submission_state, auto_close)
       VALUES ($1, 2037, 'PENGISIAN', '2037-06-01', '2037-06-15', '2037-06-30', 'BUKA', true)
       ON CONFLICT (company_id, year)
       DO UPDATE SET status = 'PENGISIAN', submission_state = 'BUKA'
       RETURNING id`,
      [cnCompId]
    );
    cnPeriodId = cnPeriodRes.rows[0].id;

    const cnhPeriodRes = await db.query(
      `INSERT INTO periods (company_id, year, status, fill_deadline, review_deadline, lock_date, submission_state, auto_close)
       VALUES ($1, 2037, 'PENGISIAN', '2037-07-01', '2037-07-15', '2037-07-30', 'BUKA', true)
       ON CONFLICT (company_id, year)
       DO UPDATE SET status = 'PENGISIAN', submission_state = 'BUKA'
       RETURNING id`,
      [cnhCompId]
    );
    cnhPeriodId = cnhPeriodRes.rows[0].id;

    await db.query('DELETE FROM submission_access WHERE period_id = ANY($1::int[])', [
      [cnPeriodId, cnhPeriodId],
    ]);
  });

  afterAll(async () => {
    try {
      const periodIds = [cnPeriodId, cnhPeriodId].filter(Boolean);
      if (periodIds.length > 0) {
        const accessRows = await db.query(
          'SELECT id FROM submission_access WHERE period_id = ANY($1::int[])',
          [periodIds]
        );
        const idsToDelete = [
          ...new Set([...createdAccessIds, ...accessRows.rows.map((r) => r.id)]),
        ];
        if (idsToDelete.length > 0) {
          await db.query(
            "DELETE FROM audit_logs WHERE entity = 'submission_access' AND entity_id = ANY($1::int[])",
            [idsToDelete]
          );
        }
        await db.query('DELETE FROM submission_access WHERE period_id = ANY($1::int[])', [
          periodIds,
        ]);
        await db.query(
          "DELETE FROM notifications WHERE title LIKE 'Status Akses Pengajuan Unit%' AND created_at > NOW() - INTERVAL '1 hour'"
        );
        await db.query('DELETE FROM periods WHERE id = ANY($1::int[])', [periodIds]);
      }

      if (createdTempCnUnit && cnUnitId) {
        await db.query('DELETE FROM units WHERE id = $1', [cnUnitId]);
      }
      if (createdTempCnhUnit && cnhUnitId) {
        await db.query('DELETE FROM units WHERE id = $1', [cnhUnitId]);
      }
    } catch (err) {
      console.error('Cleanup error:', err.message);
    }
  });

  it('GET /api/periods/:cnPeriodId/unit-access hanya mengembalikan unit ber-company_code CN', async () => {
    const res = await akuntansiAgent.get(`/api/periods/${cnPeriodId}/unit-access`);
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(Array.isArray(res.body.data)).toBe(true);
    expect(res.body.data.length).toBeGreaterThan(0);
    expect(res.body.data.every((u) => u.company_code === 'CN')).toBe(true);
    expect(res.body.data.some((u) => u.unit_id === cnUnitId)).toBe(true);
    expect(res.body.data.some((u) => u.company_code === 'CNH' || u.unit_id === cnhUnitId)).toBe(
      false
    );
  });

  it('GET /api/periods/:cnhPeriodId/unit-access hanya mengembalikan unit ber-company_code CNH', async () => {
    const res = await akuntansiAgent.get(`/api/periods/${cnhPeriodId}/unit-access`);
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(Array.isArray(res.body.data)).toBe(true);
    expect(res.body.data.length).toBeGreaterThan(0);
    expect(res.body.data.every((u) => u.company_code === 'CNH')).toBe(true);
    expect(res.body.data.some((u) => u.unit_id === cnhUnitId)).toBe(true);
    expect(res.body.data.some((u) => u.company_code === 'CN' || u.unit_id === cnUnitId)).toBe(
      false
    );
  });

  it('POST /api/submission-access menolak override lintas PT (periode CN + unit CNH) dengan 422', async () => {
    const csrfRes = await akuntansiAgent.get('/api/auth/csrf');
    const res = await akuntansiAgent
      .post('/api/submission-access')
      .set('X-CSRF-Token', csrfRes.body.csrf_token)
      .send({
        period_id: cnPeriodId,
        unit_id: cnhUnitId,
        doc_type: 'SEMUA',
        state: 'TUTUP',
        reason: 'Uji tolak lintas perusahaan',
      });

    expect(res.status).toBe(422);
    expect(res.body.message).toMatch(/tidak termasuk dalam entitas perusahaan/i);

    const dbCheck = await db.query(
      'SELECT * FROM submission_access WHERE period_id = $1 AND unit_id = $2',
      [cnPeriodId, cnhUnitId]
    );
    expect(dbCheck.rows.length).toBe(0);
  });

  it('POST /api/submission-access/bulk menolak campuran unit lintas PT (422) dan melakukan rollback atomis', async () => {
    const csrfRes = await akuntansiAgent.get('/api/auth/csrf');
    const res = await akuntansiAgent
      .post('/api/submission-access/bulk')
      .set('X-CSRF-Token', csrfRes.body.csrf_token)
      .send({
        period_id: cnPeriodId,
        unit_ids: [cnUnitId, cnhUnitId],
        doc_type: 'SEMUA',
        state: 'TUTUP',
        reason: 'Uji rollback atomis bulk lintas perusahaan',
      });

    expect(res.status).toBe(422);
    expect(res.body.message).toMatch(/tidak termasuk dalam entitas perusahaan/i);

    // Pastikan unit CN yang sempat sebaris ikut di-rollback dan tidak tersimpan
    const dbCheck = await db.query(
      'SELECT * FROM submission_access WHERE period_id = $1 AND unit_id = ANY($2::int[])',
      [cnPeriodId, [cnUnitId, cnhUnitId]]
    );
    expect(dbCheck.rows.length).toBe(0);
  });

  it('POST /api/submission-access dan /bulk untuk unit yang se-PT dengan periode berhasil dan tercatat di audit_logs', async () => {
    // 1. Single override untuk CNH
    const csrfSingle = await akuntansiAgent.get('/api/auth/csrf');
    const singleRes = await akuntansiAgent
      .post('/api/submission-access')
      .set('X-CSRF-Token', csrfSingle.body.csrf_token)
      .send({
        period_id: cnhPeriodId,
        unit_id: cnhUnitId,
        doc_type: 'SEMUA',
        state: 'TUTUP',
        reason: 'Penutupan sementara unit CNH',
      });

    expect(singleRes.status).toBe(200);
    expect(singleRes.body.success).toBe(true);
    expect(singleRes.body.data.period_id).toBe(cnhPeriodId);
    expect(singleRes.body.data.unit_id).toBe(cnhUnitId);
    createdAccessIds.push(singleRes.body.data.id);

    // 2. Bulk override untuk CN (menggunakan unit CN yang valid)
    const csrfBulk = await akuntansiAgent.get('/api/auth/csrf');
    const bulkRes = await akuntansiAgent
      .post('/api/submission-access/bulk')
      .set('X-CSRF-Token', csrfBulk.body.csrf_token)
      .send({
        period_id: cnPeriodId,
        unit_ids: [cnUnitId],
        doc_type: 'SEMUA',
        state: 'BUKA',
        deadline_override: '2037-06-10',
        reason: 'Perpanjangan pengisian unit CN',
      });

    expect(bulkRes.status).toBe(200);
    expect(bulkRes.body.success).toBe(true);
    expect(Array.isArray(bulkRes.body.data)).toBe(true);
    expect(bulkRes.body.data.length).toBe(1);
    const bulkAccessId = bulkRes.body.data[0].id;
    createdAccessIds.push(bulkAccessId);

    const auditCheck = await db.query(
      "SELECT * FROM audit_logs WHERE entity = 'submission_access' AND entity_id = ANY($1::int[])",
      [[singleRes.body.data.id, bulkAccessId]]
    );
    expect(auditCheck.rows.length).toBe(2);
  });
});
