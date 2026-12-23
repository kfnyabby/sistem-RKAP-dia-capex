import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import ExcelJS from 'exceljs';
import app from '../src/app';
import db from '../db';

describe('Import Master Barang Sekaligus CN & CNH (company_code=ALL)', () => {
  let aktCookie;
  let aktCsrf;
  let cnCompany;
  let cnhCompany;
  let sampleCoaCode;

  const uniqueCode = `UJI-ALL-${Date.now()}`;
  const testFilename = `uji_all_${Date.now()}.xlsx`;

  const buildWorkbookBuffer = async (price) => {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('MASTER_BARANG');
    ws.addRow([
      'ID_BARANG',
      'KODE_PRODUK',
      'NAMA_BARANG',
      'GOLONGAN',
      'SATUAN_BELI',
      'HPP',
      'COA_BIAYA',
      'STATUS',
    ]);
    ws.addRow([
      uniqueCode,
      `PRD-${uniqueCode}`,
      `Barang Uji ALL ${uniqueCode}`,
      'Umum',
      'Pcs',
      price,
      sampleCoaCode,
      'AKTIF',
    ]);
    return Buffer.from(await wb.xlsx.writeBuffer());
  };

  beforeAll(async () => {
    const csrfRes = await request(app).get('/api/auth/csrf');
    const loginRes = await request(app)
      .post('/api/auth/login')
      .set('Cookie', csrfRes.headers['set-cookie'])
      .set('X-CSRF-Token', csrfRes.body.csrf_token)
      .send({ email: 'dya@ptcn.id', password: 'password123' });

    aktCookie = loginRes.headers['set-cookie'];
    aktCsrf = loginRes.body.csrf_token;

    const compRes = await db.query('SELECT id, code FROM companies ORDER BY id ASC');
    cnCompany = compRes.rows.find((c) => c.code === 'CN');
    cnhCompany = compRes.rows.find((c) => c.code === 'CNH');

    const coaRes = await db.query(
      "SELECT code FROM coas WHERE category = 'biaya' ORDER BY id ASC LIMIT 1"
    );
    sampleCoaCode = coaRes.rows[0].code;
  });

  afterAll(async () => {
    await db.query('DELETE FROM items WHERE code = $1', [uniqueCode]);
    await db.query('DELETE FROM import_logs WHERE filename = $1', [testFilename]);
    await db.query("DELETE FROM audit_logs WHERE entity = 'items' AND new_value::text LIKE $1", [
      `%${testFilename}%`,
    ]);
  });

  it('Import barang baru dengan company_code=ALL menyimpan harga untuk CN dan CNH sekaligus beserta riwayatnya', async () => {
    const buf = await buildWorkbookBuffer(55000);

    const res = await request(app)
      .post('/api/items/import?dry_run=false&company_code=ALL')
      .set('Cookie', aktCookie)
      .set('X-CSRF-Token', aktCsrf)
      .attach('file', buf, {
        filename: testFilename,
        contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      });

    expect(res.status).toBe(200);
    expect(res.body.summary.new_items).toBe(1);

    const itemRes = await db.query('SELECT id FROM items WHERE code = $1', [uniqueCode]);
    expect(itemRes.rows.length).toBe(1);
    const itemId = itemRes.rows[0].id;

    const pricesRes = await db.query(
      'SELECT company_id, price FROM item_prices WHERE item_id = $1 ORDER BY company_id ASC',
      [itemId]
    );
    const cnPrice = pricesRes.rows.find((r) => r.company_id === cnCompany.id);
    const cnhPrice = pricesRes.rows.find((r) => r.company_id === cnhCompany.id);

    expect(Number(cnPrice?.price)).toBe(55000);
    expect(Number(cnhPrice?.price)).toBe(55000);

    const histRes = await db.query(
      'SELECT company_id, old_price, new_price, source FROM item_price_history WHERE item_id = $1',
      [itemId]
    );
    expect(histRes.rows.length).toBe(2);
    expect(histRes.rows.every((h) => Number(h.new_price) === 55000 && h.source === 'import')).toBe(
      true
    );
  });

  it('Import ulang dengan company_code=ALL menghormati update_prices=false dan memperbarui kedua entitas saat update_prices=true', async () => {
    const buf = await buildWorkbookBuffer(60000);

    // Dry-run mendeteksi 2 entri harga akan berubah (CN & CNH)
    const dryRes = await request(app)
      .post('/api/items/import?dry_run=true&company_code=ALL')
      .set('Cookie', aktCookie)
      .set('X-CSRF-Token', aktCsrf)
      .attach('file', buf, {
        filename: testFilename,
        contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      });

    expect(dryRes.status).toBe(200);
    expect(dryRes.body.summary.prices_to_update).toBe(2);

    // update_prices=false tidak menimpa harga lama
    const noUpdRes = await request(app)
      .post('/api/items/import?dry_run=false&company_code=ALL&update_prices=false')
      .set('Cookie', aktCookie)
      .set('X-CSRF-Token', aktCsrf)
      .attach('file', buf, {
        filename: testFilename,
        contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      });
    expect(noUpdRes.status).toBe(200);

    const itemRes = await db.query('SELECT id FROM items WHERE code = $1', [uniqueCode]);
    const itemId = itemRes.rows[0].id;

    const pricesBefore = await db.query(
      'SELECT company_id, price FROM item_prices WHERE item_id = $1',
      [itemId]
    );
    expect(pricesBefore.rows.every((r) => Number(r.price) === 55000)).toBe(true);

    // update_prices=true memperbarui CN dan CNH sekaligus
    const updRes = await request(app)
      .post('/api/items/import?dry_run=false&company_code=ALL&update_prices=true')
      .set('Cookie', aktCookie)
      .set('X-CSRF-Token', aktCsrf)
      .attach('file', buf, {
        filename: testFilename,
        contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      });
    expect(updRes.status).toBe(200);

    const pricesAfter = await db.query(
      'SELECT company_id, price FROM item_prices WHERE item_id = $1',
      [itemId]
    );
    expect(pricesAfter.rows.length).toBe(2);
    expect(pricesAfter.rows.every((r) => Number(r.price) === 60000)).toBe(true);
  });

  it('Tetap menolak company_code tidak valid dengan status 422', async () => {
    const buf = await buildWorkbookBuffer(55000);
    const res = await request(app)
      .post('/api/items/import?dry_run=true&company_code=INVALID_XX')
      .set('Cookie', aktCookie)
      .set('X-CSRF-Token', aktCsrf)
      .attach('file', buf, {
        filename: testFilename,
        contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      });

    expect(res.status).toBe(422);
    expect(res.body.message).toMatch(/tidak ditemukan/i);
  });
});
