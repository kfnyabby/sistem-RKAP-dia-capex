import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import bcrypt from 'bcryptjs';
import app from '../src/app';
import db from '../db';

describe('Unit Access Scope on GET /api/units (PIC, Manager, Akuntansi)', () => {
  let akuntansiAgent;
  let picAssignedAgent;
  let mgrAssignedAgent;
  let picNoUnitAgent;

  let cnCompId;
  let cnhCompId;
  let cnUnitIds = [];
  let cnhUnitId = null;
  const tempUnitIds = [];
  const tempUserIds = [];

  const loginAs = async (agent, email, password) => {
    const csrfRes = await agent.get('/api/auth/csrf');
    expect(csrfRes.status).toBe(200);
    const loginRes = await agent
      .post('/api/auth/login')
      .set('X-CSRF-Token', csrfRes.body.csrf_token)
      .send({ email, password });
    expect(loginRes.status).toBe(200);
    return loginRes.body.user;
  };

  beforeAll(async () => {
    const compRes = await db.query("SELECT id, code FROM companies WHERE code IN ('CN', 'CNH')");
    const cnComp = compRes.rows.find((c) => c.code === 'CN');
    const cnhComp = compRes.rows.find((c) => c.code === 'CNH');
    if (!cnComp) {
      throw new Error('Perusahaan CN tidak ditemukan');
    }
    cnCompId = cnComp.id;
    cnhCompId = cnhComp?.id || null;

    // Pastikan minimal 2 unit aktif di CN
    const existingCnUnits = await db.query(
      'SELECT id FROM units WHERE company_id = $1 AND is_active = true ORDER BY id ASC LIMIT 3',
      [cnCompId]
    );
    cnUnitIds = existingCnUnits.rows.map((r) => r.id);

    while (cnUnitIds.length < 2) {
      const idx = cnUnitIds.length + 1;
      const ins = await db.query(
        `INSERT INTO units (company_id, code, name, is_active)
         VALUES ($1, $2, $3, true)
         RETURNING id`,
        [cnCompId, `998${idx}`, `Unit Uji Scope CN ${idx}`]
      );
      cnUnitIds.push(ins.rows[0].id);
      tempUnitIds.push(ins.rows[0].id);
    }

    // Pastikan minimal 1 unit aktif di CNH bila ada
    if (cnhCompId) {
      const existingCnhUnits = await db.query(
        'SELECT id FROM units WHERE company_id = $1 AND is_active = true ORDER BY id ASC LIMIT 1',
        [cnhCompId]
      );
      if (existingCnhUnits.rows.length > 0) {
        cnhUnitId = existingCnhUnits.rows[0].id;
      } else {
        const ins = await db.query(
          `INSERT INTO units (company_id, code, name, is_active)
           VALUES ($1, '9989', 'Unit Uji Scope CNH', true)
           RETURNING id`,
          [cnhCompId]
        );
        cnhUnitId = ins.rows[0].id;
        tempUnitIds.push(ins.rows[0].id);
      }
    }

    const passwordHash = await bcrypt.hash('TestPass123!', 10);

    // 1. User PIC dengan tepat 1 unit CN
    const pic1Res = await db.query(
      `INSERT INTO users (name, email, password_hash, role, is_active)
       VALUES ('PIC Scope Test', 'pic_unit_scope_test@ptcn.id', $1, 'pic', true)
       ON CONFLICT (email) DO UPDATE SET password_hash = $1, role = 'pic', is_active = true
       RETURNING id`,
      [passwordHash]
    );
    const pic1Id = pic1Res.rows[0].id;
    tempUserIds.push(pic1Id);
    await db.query('DELETE FROM user_unit_access WHERE user_id = $1', [pic1Id]);
    await db.query('INSERT INTO user_unit_access (user_id, unit_id) VALUES ($1, $2)', [
      pic1Id,
      cnUnitIds[0],
    ]);

    // 2. User Manager dengan tepat 2 unit CN
    const mgrRes = await db.query(
      `INSERT INTO users (name, email, password_hash, role, is_active)
       VALUES ('Manager Scope Test', 'mgr_unit_scope_test@ptcn.id', $1, 'manager', true)
       ON CONFLICT (email) DO UPDATE SET password_hash = $1, role = 'manager', is_active = true
       RETURNING id`,
      [passwordHash]
    );
    const mgrId = mgrRes.rows[0].id;
    tempUserIds.push(mgrId);
    await db.query('DELETE FROM user_unit_access WHERE user_id = $1', [mgrId]);
    await db.query('INSERT INTO user_unit_access (user_id, unit_id) VALUES ($1, $2), ($1, $3)', [
      mgrId,
      cnUnitIds[0],
      cnUnitIds[1],
    ]);

    // 3. User PIC tanpa unit sama sekali
    const pic0Res = await db.query(
      `INSERT INTO users (name, email, password_hash, role, is_active)
       VALUES ('PIC No Unit Test', 'pic_nounit_scope_test@ptcn.id', $1, 'pic', true)
       ON CONFLICT (email) DO UPDATE SET password_hash = $1, role = 'pic', is_active = true
       RETURNING id`,
      [passwordHash]
    );
    const pic0Id = pic0Res.rows[0].id;
    tempUserIds.push(pic0Id);
    await db.query('DELETE FROM user_unit_access WHERE user_id = $1', [pic0Id]);

    akuntansiAgent = request.agent(app);
    picAssignedAgent = request.agent(app);
    mgrAssignedAgent = request.agent(app);
    picNoUnitAgent = request.agent(app);

    await loginAs(akuntansiAgent, 'dya@ptcn.id', 'password123');
    await loginAs(picAssignedAgent, 'pic_unit_scope_test@ptcn.id', 'TestPass123!');
    await loginAs(mgrAssignedAgent, 'mgr_unit_scope_test@ptcn.id', 'TestPass123!');
    await loginAs(picNoUnitAgent, 'pic_nounit_scope_test@ptcn.id', 'TestPass123!');
  });

  afterAll(async () => {
    try {
      if (tempUserIds.length > 0) {
        await db.query('DELETE FROM user_unit_access WHERE user_id = ANY($1::int[])', [
          tempUserIds,
        ]);
        await db.query(
          "DELETE FROM audit_logs WHERE actor_id = ANY($1::int[]) OR (entity = 'users' AND entity_id = ANY($1::int[]))",
          [tempUserIds]
        );
        await db.query('DELETE FROM users WHERE id = ANY($1::int[])', [tempUserIds]);
      }
      if (tempUnitIds.length > 0) {
        await db.query('DELETE FROM units WHERE id = ANY($1::int[])', [tempUnitIds]);
      }
    } catch (err) {
      console.error('Cleanup error:', err.message);
    }
  });

  it('Akuntansi melihat seluruh unit aktif dan filter company_code bekerja akurat (CN vs CNH)', async () => {
    const resCn = await akuntansiAgent.get('/api/units?is_active=true&company_code=CN');
    expect(resCn.status).toBe(200);
    expect(Array.isArray(resCn.body.data)).toBe(true);
    expect(resCn.body.data.length).toBeGreaterThanOrEqual(2);
    expect(resCn.body.data.every((u) => u.company_code === 'CN')).toBe(true);

    if (cnhUnitId) {
      const resCnh = await akuntansiAgent.get('/api/units?is_active=true&company_code=CNH');
      expect(resCnh.status).toBe(200);
      expect(resCnh.body.data.length).toBeGreaterThanOrEqual(1);
      expect(resCnh.body.data.every((u) => u.company_code === 'CNH')).toBe(true);
    }
  });

  it('PIC hanya menerima unit yang ditugaskan kepadanya via GET /api/units', async () => {
    const res = await picAssignedAgent.get('/api/units?is_active=true&company_code=CN');
    expect(res.status).toBe(200);
    expect(res.body.data.length).toBe(1);
    expect(res.body.data[0].id).toBe(cnUnitIds[0]);
  });

  it('Manager hanya menerima unit yang ditugaskan kepadanya via GET /api/units', async () => {
    const res = await mgrAssignedAgent.get('/api/units?is_active=true&company_code=CN');
    expect(res.status).toBe(200);
    expect(res.body.data.length).toBe(2);
    const returnedIds = res.body.data.map((u) => u.id).sort((a, b) => a - b);
    const expectedIds = [cnUnitIds[0], cnUnitIds[1]].sort((a, b) => a - b);
    expect(returnedIds).toEqual(expectedIds);
  });

  it('PIC tanpa penugasan unit menerima array kosong [] (fail-closed)', async () => {
    const res = await picNoUnitAgent.get('/api/units?is_active=true&company_code=CN');
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual([]);
  });
});
