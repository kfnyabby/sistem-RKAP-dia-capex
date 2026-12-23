import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { createRequire } from 'module';
import request from 'supertest';
import app from '../src/app';
import db from '../db';
import masterDataService from '../src/services/masterData.service';

const requireCjs = createRequire(import.meta.url);
const cjsDb = requireCjs('../db');

describe('Master Data Bulk Delete (Selected & All) Test Suite', () => {
  let aktCookie;
  let aktCsrf;
  let picCookie;
  let picCsrf;

  const ts = Date.now().toString().slice(-6);

  // Track seluruh ID uji untuk pembersihan 100% terisolasi
  const cleanup = {
    expenseLineIds: [],
    invLineIds: [],
    docIds: [],
    itemIds: [],
    invCatIds: [],
    coaIds: [],
    groupIds: [],
    unitIds: [],
  };

  let freeItem1Id, freeItem2Id, usedItemId;
  let freeCoaId, usedCoaId;
  let freeGroupId, usedGroupId;
  let freeInvCatId, usedInvCatId;
  let freeUnitId, usedUnitId;

  const login = async (email, password = 'password123') => {
    const csrfRes = await request(app).get('/api/auth/csrf');
    const res = await request(app)
      .post('/api/auth/login')
      .set('Cookie', csrfRes.headers['set-cookie'])
      .set('X-CSRF-Token', csrfRes.body.csrf_token)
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

    const compRes = await db.query('SELECT id FROM companies ORDER BY id ASC LIMIT 1');
    const companyId = compRes.rows[0].id;
    const periodRes = await db.query('SELECT id FROM periods ORDER BY id ASC LIMIT 1');
    const periodId = periodRes.rows[0].id;

    // 1. Setup 2 COA Groups (1 bebas, 1 terpakai)
    const gFree = await db.query(
      'INSERT INTO coa_groups (code, name) VALUES ($1, $2) RETURNING id',
      [`BG-F-${ts}`, `Kelompok Bebas ${ts}`]
    );
    freeGroupId = gFree.rows[0].id;
    cleanup.groupIds.push(freeGroupId);

    const gUsed = await db.query(
      'INSERT INTO coa_groups (code, name) VALUES ($1, $2) RETURNING id',
      [`BG-U-${ts}`, `Kelompok Terpakai ${ts}`]
    );
    usedGroupId = gUsed.rows[0].id;
    cleanup.groupIds.push(usedGroupId);

    // 2. Setup 2 COAs (1 bebas, 1 terpakai oleh item & kelompok terpakai)
    const cFree = await db.query(
      "INSERT INTO coas (code, name, category, is_active) VALUES ($1, $2, 'biaya', TRUE) RETURNING id",
      [`BC-F-${ts}`, `COA Bebas ${ts}`]
    );
    freeCoaId = cFree.rows[0].id;
    cleanup.coaIds.push(freeCoaId);

    const cUsed = await db.query(
      "INSERT INTO coas (code, name, category, group_id, is_active) VALUES ($1, $2, 'biaya', $3, TRUE) RETURNING id",
      [`BC-U-${ts}`, `COA Terpakai ${ts}`, usedGroupId]
    );
    usedCoaId = cUsed.rows[0].id;
    cleanup.coaIds.push(usedCoaId);

    // 3. Setup 3 Items (2 bebas, 1 terpakai di expense_lines)
    const i1 = await db.query(
      'INSERT INTO items (code, name, uom, is_active) VALUES ($1, $2, $3, TRUE) RETURNING id',
      [`BI-F1-${ts}`, `Barang Bebas 1 ${ts}`, 'Pcs']
    );
    freeItem1Id = i1.rows[0].id;
    cleanup.itemIds.push(freeItem1Id);

    const i2 = await db.query(
      'INSERT INTO items (code, name, uom, is_active) VALUES ($1, $2, $3, TRUE) RETURNING id',
      [`BI-F2-${ts}`, `Barang Bebas 2 ${ts}`, 'Pcs']
    );
    freeItem2Id = i2.rows[0].id;
    cleanup.itemIds.push(freeItem2Id);

    const iUsed = await db.query(
      'INSERT INTO items (code, name, uom, coa_id, is_active) VALUES ($1, $2, $3, $4, TRUE) RETURNING id',
      [`BI-U-${ts}`, `Barang Terpakai ${ts}`, 'Pcs', usedCoaId]
    );
    usedItemId = iUsed.rows[0].id;
    cleanup.itemIds.push(usedItemId);

    // 4. Setup 2 Units (1 bebas, 1 terpakai di budget_docs)
    const uFree = await db.query(
      'INSERT INTO units (company_id, code, name, is_active) VALUES ($1, $2, $3, TRUE) RETURNING id',
      [companyId, `BU-F-${ts}`, `Unit Bebas ${ts}`]
    );
    freeUnitId = uFree.rows[0].id;
    cleanup.unitIds.push(freeUnitId);

    const uUsed = await db.query(
      'INSERT INTO units (company_id, code, name, is_active) VALUES ($1, $2, $3, TRUE) RETURNING id',
      [companyId, `BU-U-${ts}`, `Unit Terpakai ${ts}`]
    );
    usedUnitId = uUsed.rows[0].id;
    cleanup.unitIds.push(usedUnitId);

    // 5. Setup 2 Investment Categories (1 bebas, 1 terpakai di investment_lines)
    const icFree = await db.query(
      'INSERT INTO investment_categories (name, useful_life_months) VALUES ($1, 60) RETURNING id',
      [`B-INV-FREE-${ts}`]
    );
    freeInvCatId = icFree.rows[0].id;
    cleanup.invCatIds.push(freeInvCatId);

    const icUsed = await db.query(
      'INSERT INTO investment_categories (name, useful_life_months, depreciation_coa_id) VALUES ($1, 48, $2) RETURNING id',
      [`B-INV-USED-${ts}`, usedCoaId]
    );
    usedInvCatId = icUsed.rows[0].id;
    cleanup.invCatIds.push(usedInvCatId);

    // 6. Kaitkan barang & unit & kategori terpakai ke dokumen anggaran uji
    const docBiaya = await db.query(
      "INSERT INTO budget_docs (period_id, unit_id, type, status) VALUES ($1, $2, 'BIAYA', 'DRAFT') RETURNING id",
      [periodId, usedUnitId]
    );
    cleanup.docIds.push(docBiaya.rows[0].id);

    const expLine = await db.query(
      'INSERT INTO expense_lines (doc_id, item_id, qty, price_snapshot, amount) VALUES ($1, $2, 2, 10000, 20000) RETURNING id',
      [docBiaya.rows[0].id, usedItemId]
    );
    cleanup.expenseLineIds.push(expLine.rows[0].id);

    const docInv = await db.query(
      "INSERT INTO budget_docs (period_id, unit_id, type, status) VALUES ($1, $2, 'INVESTASI', 'DRAFT') RETURNING id",
      [periodId, usedUnitId]
    );
    cleanup.docIds.push(docInv.rows[0].id);

    const invLine = await db.query(
      `INSERT INTO investment_lines (doc_id, category_id, coa_id, name, qty, price, amount, plan_month, useful_life_months, depreciation_amount)
       VALUES ($1, $2, $3, 'Aset Uji Bulk', 1, 10000000, 10000000, 1, 48, 2291667) RETURNING id`,
      [docInv.rows[0].id, usedInvCatId, usedCoaId]
    );
    cleanup.invLineIds.push(invLine.rows[0].id);
  });

  afterAll(async () => {
    if (cleanup.expenseLineIds.length) {
      await db.query('DELETE FROM expense_lines WHERE id = ANY($1::int[])', [
        cleanup.expenseLineIds,
      ]);
    }
    if (cleanup.invLineIds.length) {
      await db.query('DELETE FROM investment_lines WHERE id = ANY($1::int[])', [
        cleanup.invLineIds,
      ]);
    }
    if (cleanup.docIds.length) {
      await db.query('DELETE FROM budget_docs WHERE id = ANY($1::int[])', [cleanup.docIds]);
    }
    if (cleanup.itemIds.length) {
      await db.query('DELETE FROM items WHERE id = ANY($1::int[])', [cleanup.itemIds]);
    }
    if (cleanup.invCatIds.length) {
      await db.query('DELETE FROM investment_categories WHERE id = ANY($1::int[])', [
        cleanup.invCatIds,
      ]);
    }
    if (cleanup.coaIds.length) {
      await db.query('DELETE FROM coas WHERE id = ANY($1::int[])', [cleanup.coaIds]);
    }
    if (cleanup.groupIds.length) {
      await db.query('DELETE FROM coa_groups WHERE id = ANY($1::int[])', [cleanup.groupIds]);
    }
    if (cleanup.unitIds.length) {
      await db.query('DELETE FROM units WHERE id = ANY($1::int[])', [cleanup.unitIds]);
    }
    await db.query(
      "DELETE FROM audit_logs WHERE action LIKE 'bulk_delete_%' AND created_at > NOW() - INTERVAL '5 minutes'"
    );
  });

  describe('1. Otorisasi & Validasi Input', () => {
    it('Menolak role non-Akuntansi (PIC) dengan status 403', async () => {
      const res = await request(app)
        .post('/api/master/items/bulk-delete')
        .set('Cookie', picCookie)
        .set('X-CSRF-Token', picCsrf)
        .send({ mode: 'selected', ids: [freeItem1Id] });

      expect(res.status).toBe(403);
    });

    it('Menolak entitas master yang tidak dikenal dengan status 400', async () => {
      const res = await request(app)
        .post('/api/master/unknown-entity/bulk-delete')
        .set('Cookie', aktCookie)
        .set('X-CSRF-Token', aktCsrf)
        .send({ mode: 'selected', ids: [1] });

      expect(res.status).toBe(400);
    });

    it('Menolak mode=selected tanpa ids valid dengan status 422', async () => {
      const res = await request(app)
        .post('/api/master/items/bulk-delete')
        .set('Cookie', aktCookie)
        .set('X-CSRF-Token', aktCsrf)
        .send({ mode: 'selected', ids: [] });

      expect(res.status).toBe(422);
    });

    it('Menolak mode=all tanpa confirm_text "HAPUS SEMUA" dengan status 422', async () => {
      const res = await request(app)
        .post('/api/master/items/bulk-delete')
        .set('Cookie', aktCookie)
        .set('X-CSRF-Token', aktCsrf)
        .send({ mode: 'all', confirm_text: 'hapus' });

      expect(res.status).toBe(422);
      expect(res.body.message).toMatch(/HAPUS SEMUA/);
    });
  });

  describe('2. Hapus Terpilih (mode=selected) pada 5 Entitas Master (Skip Terpakai)', () => {
    it('Barang (items): menghapus 2 barang bebas dan melewati 1 barang terpakai + mencatat audit', async () => {
      const res = await request(app)
        .post('/api/master/items/bulk-delete')
        .set('Cookie', aktCookie)
        .set('X-CSRF-Token', aktCsrf)
        .send({ mode: 'selected', ids: [freeItem1Id, freeItem2Id, usedItemId] });

      expect(res.status).toBe(200);
      expect(res.body.deleted_count).toBe(2);
      expect(res.body.skipped_count).toBe(1);
      expect(res.body.skipped[0].id).toBe(usedItemId);
      expect(res.body.skipped[0].reason).toMatch(/baris anggaran biaya/i);

      const remain = await db.query('SELECT id FROM items WHERE id = ANY($1::int[])', [
        [freeItem1Id, freeItem2Id, usedItemId],
      ]);
      expect(remain.rows.map((r) => r.id)).toEqual([usedItemId]);

      const audit = await db.query(
        "SELECT * FROM audit_logs WHERE entity = 'items' AND action = 'bulk_delete_items' ORDER BY id DESC LIMIT 1"
      );
      expect(audit.rows.length).toBe(1);
    });

    it('COA (coas): menghapus 1 COA bebas dan melewati 1 COA terpakai', async () => {
      const res = await request(app)
        .post('/api/master/coas/bulk-delete')
        .set('Cookie', aktCookie)
        .set('X-CSRF-Token', aktCsrf)
        .send({ mode: 'selected', ids: [freeCoaId, usedCoaId] });

      expect(res.status).toBe(200);
      expect(res.body.deleted_count).toBe(1);
      expect(res.body.skipped_count).toBe(1);
      expect(res.body.skipped[0].id).toBe(usedCoaId);
    });

    it('Kategori Biaya (coa-groups): menghapus 1 kelompok bebas dan melewati 1 kelompok terpakai', async () => {
      const res = await request(app)
        .post('/api/master/coa-groups/bulk-delete')
        .set('Cookie', aktCookie)
        .set('X-CSRF-Token', aktCsrf)
        .send({ mode: 'selected', ids: [freeGroupId, usedGroupId] });

      expect(res.status).toBe(200);
      expect(res.body.deleted_count).toBe(1);
      expect(res.body.skipped_count).toBe(1);
      expect(res.body.skipped[0].id).toBe(usedGroupId);
      expect(res.body.skipped[0].reason).toMatch(/akun COA/i);
    });

    it('Kategori Investasi (investment-categories): menghapus 1 kategori bebas dan melewati 1 kategori terpakai', async () => {
      const res = await request(app)
        .post('/api/master/investment-categories/bulk-delete')
        .set('Cookie', aktCookie)
        .set('X-CSRF-Token', aktCsrf)
        .send({ mode: 'selected', ids: [freeInvCatId, usedInvCatId] });

      expect(res.status).toBe(200);
      expect(res.body.deleted_count).toBe(1);
      expect(res.body.skipped_count).toBe(1);
      expect(res.body.skipped[0].id).toBe(usedInvCatId);
      expect(res.body.skipped[0].reason).toMatch(/baris anggaran investasi/i);
    });

    it('Unit (units): menghapus 1 unit bebas dan melewati 1 unit terpakai', async () => {
      const res = await request(app)
        .post('/api/master/units/bulk-delete')
        .set('Cookie', aktCookie)
        .set('X-CSRF-Token', aktCsrf)
        .send({ mode: 'selected', ids: [freeUnitId, usedUnitId] });

      expect(res.status).toBe(200);
      expect(res.body.deleted_count).toBe(1);
      expect(res.body.skipped_count).toBe(1);
      expect(res.body.skipped[0].id).toBe(usedUnitId);
      expect(res.body.skipped[0].reason).toMatch(/dokumen anggaran/i);
    });
  });

  describe('3. Hapus Semua (mode=all) dengan Mock Transaksi Aman', () => {
    it('mode=all memproses penghapusan baris bebas, melewati baris terpakai, dan mencatat audit dalam transaksi', async () => {
      const queries = [];
      const mockClient = {
        query: vi.fn(async (sql) => {
          queries.push(sql);
          if (sql === 'BEGIN' || sql === 'COMMIT' || sql === 'ROLLBACK') return { rows: [] };
          if (sql.includes('FROM items i')) {
            return {
              rows: [
                {
                  id: 10,
                  code: 'X1',
                  name: 'Barang Bebas',
                  expense_lines: 0,
                  journal_lines: 0,
                  new_item_requests: 0,
                },
                {
                  id: 11,
                  code: 'X2',
                  name: 'Barang Dipakai',
                  expense_lines: 3,
                  journal_lines: 0,
                  new_item_requests: 0,
                },
              ],
            };
          }
          if (sql.includes('DELETE FROM items')) {
            return { rowCount: 1, rows: [{ id: 10 }] };
          }
          if (sql.includes('INSERT INTO audit_logs')) {
            return { rows: [] };
          }
          return { rows: [] };
        }),
        release: vi.fn(),
      };

      const connectSpy = vi.spyOn(cjsDb.pool, 'connect').mockResolvedValueOnce(mockClient);
      try {
        const result = await masterDataService.bulkDeleteMaster(
          'items',
          { mode: 'all', confirm_text: 'HAPUS SEMUA' },
          1
        );
        expect(result.deleted_count).toBe(1);
        expect(result.skipped_count).toBe(1);
        expect(result.skipped[0].id).toBe(11);
        expect(queries.some((q) => q === 'COMMIT')).toBe(true);
        expect(queries.some((q) => q.includes('INSERT INTO audit_logs'))).toBe(true);
      } finally {
        connectSpy.mockRestore();
      }
    });
  });
});
