import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import ExcelJS from 'exceljs';
import app from '../src/app';
import db from '../db';

describe('Laporan Biaya per COA (Pemangkasan, Realisasi BR-05, Filter & Export Excel)', () => {
  let aktCookie;
  let picCookie;

  const ts = Date.now().toString().slice(-5);
  const testYear = 2097;

  const cleanup = {
    journalLineIds: [],
    batchIds: [],
    expenseLineIds: [],
    docIds: [],
    itemIds: [],
    coaIds: [],
    groupIds: [],
    periodIds: [],
  };

  let cnCompany;
  let unit1Id; // unit milik PIC rina@ptcn.id
  let unit2Id; // unit lain (bukan milik rina@ptcn.id)
  let groupAId;
  let groupBId;
  let coa1Id;
  let coa2Id;
  let coa1Code;
  let coa2Code;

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

    const pic = await login('rina@ptcn.id');
    picCookie = pic.cookie;

    const compRes = await db.query("SELECT id, code FROM companies WHERE code = 'CN' LIMIT 1");
    cnCompany = compRes.rows[0];

    // Ambil unit yang dipegang PIC dan unit lain di CN (tanpa hardcode ID)
    const picUnitsRes = await db.query(
      `SELECT u.id FROM user_unit_access uua
       JOIN units u ON u.id = uua.unit_id
       WHERE uua.user_id = $1 AND u.company_id = $2
       ORDER BY u.id ASC LIMIT 1`,
      [pic.user.user_id || pic.user.id, cnCompany.id]
    );
    unit1Id = picUnitsRes.rows[0].id;

    const otherUnitRes = await db.query(
      `SELECT id FROM units
       WHERE company_id = $1 AND id <> $2
         AND id NOT IN (SELECT unit_id FROM user_unit_access WHERE user_id = $3)
       ORDER BY id ASC LIMIT 1`,
      [cnCompany.id, unit1Id, pic.user.user_id || pic.user.id]
    );
    unit2Id = otherUnitRes.rows[0].id;

    // 1. Setup Periode Uji khusus tahun 2097
    const pRes = await db.query(
      `INSERT INTO periods (company_id, year, status)
       VALUES ($1, $2, 'PENGISIAN')
       RETURNING id`,
      [cnCompany.id, testYear]
    );
    const periodId = pRes.rows[0].id;
    cleanup.periodIds.push(periodId);

    // 2. Setup 2 Kelompok COA dan 2 COA Biaya
    const gA = await db.query('INSERT INTO coa_groups (code, name) VALUES ($1, $2) RETURNING id', [
      `9.A${ts}`,
      `Kelompok Uji A ${ts}`,
    ]);
    groupAId = gA.rows[0].id;
    cleanup.groupIds.push(groupAId);

    const gB = await db.query('INSERT INTO coa_groups (code, name) VALUES ($1, $2) RETURNING id', [
      `9.B${ts}`,
      `Kelompok Uji B ${ts}`,
    ]);
    groupBId = gB.rows[0].id;
    cleanup.groupIds.push(groupBId);

    coa1Code = `9.A${ts}.1`;
    coa2Code = `9.B${ts}.1`;

    const c1 = await db.query(
      "INSERT INTO coas (code, name, category, group_id, is_active) VALUES ($1, $2, 'biaya', $3, TRUE) RETURNING id",
      [coa1Code, `COA Uji Satu ${ts}`, groupAId]
    );
    coa1Id = c1.rows[0].id;
    cleanup.coaIds.push(coa1Id);

    const c2 = await db.query(
      "INSERT INTO coas (code, name, category, group_id, is_active) VALUES ($1, $2, 'biaya', $3, TRUE) RETURNING id",
      [coa2Code, `COA Uji Dua ${ts}`, groupBId]
    );
    coa2Id = c2.rows[0].id;
    cleanup.coaIds.push(coa2Id);

    // 3. Setup 2 Barang uji
    const it1 = await db.query(
      'INSERT INTO items (code, name, uom, coa_id, is_active) VALUES ($1, $2, $3, $4, TRUE) RETURNING id',
      [`RCOA-1-${ts}`, `Barang COA 1 ${ts}`, 'Pcs', coa1Id]
    );
    cleanup.itemIds.push(it1.rows[0].id);

    const it2 = await db.query(
      'INSERT INTO items (code, name, uom, coa_id, is_active) VALUES ($1, $2, $3, $4, TRUE) RETURNING id',
      [`RCOA-2-${ts}`, `Barang COA 2 ${ts}`, 'Pcs', coa2Id]
    );
    cleanup.itemIds.push(it2.rows[0].id);

    // 4. Setup 2 Dokumen Biaya (unit1 milik PIC, unit2 milik unit lain)
    const d1 = await db.query(
      "INSERT INTO budget_docs (period_id, unit_id, type, status, total_amount) VALUES ($1, $2, 'BIAYA', 'DISETUJUI', 800000) RETURNING id",
      [periodId, unit1Id]
    );
    cleanup.docIds.push(d1.rows[0].id);

    const d2 = await db.query(
      "INSERT INTO budget_docs (period_id, unit_id, type, status, total_amount) VALUES ($1, $2, 'BIAYA', 'DISETUJUI', 500000) RETURNING id",
      [periodId, unit2Id]
    );
    cleanup.docIds.push(d2.rows[0].id);

    // Baris 1 di unit1 (COA 1): diajukan 1.000.000, dipangkas menjadi 800.000 (potongan 200.000)
    const el1 = await db.query(
      `INSERT INTO expense_lines (doc_id, item_id, qty, price_snapshot, amount, approved_amount, cut_reason, note)
       VALUES ($1, $2, 10, 100000, 1000000, 800000, 'Efisiensi uji', 'Catatan biaya uji unit 1') RETURNING id`,
      [d1.rows[0].id, it1.rows[0].id]
    );
    cleanup.expenseLineIds.push(el1.rows[0].id);

    // Baris 2 di unit2 (COA 2): diajukan 500.000, tidak dipangkas
    const el2 = await db.query(
      `INSERT INTO expense_lines (doc_id, item_id, qty, price_snapshot, amount)
       VALUES ($1, $2, 5, 100000, 500000) RETURNING id`,
      [d2.rows[0].id, it2.rows[0].id]
    );
    cleanup.expenseLineIds.push(el2.rows[0].id);

    // 5. Setup Realisasi CONFIRMED untuk COA 1 di unit1 pada tahun pembanding (testYear - 1 = 2096): Rp 200.000
    const comparisonYear = testYear - 1;
    const batchRes = await db.query(
      `INSERT INTO import_batches (company_id, kind, file_name, period, status)
       VALUES ($1, 'realisasi', $2, $3, 'CONFIRMED') RETURNING id`,
      [cnCompany.id, `pemakaian_uji_${ts}.xlsx`, String(comparisonYear)]
    );
    const batchId = batchRes.rows[0].id;
    cleanup.batchIds.push(batchId);

    const jl1 = await db.query(
      `INSERT INTO journal_lines (batch_id, sub_journal_id, journal_no, trx_date, unit_id, coa_id, debit, credit, qty, status)
       VALUES ($1, $2, 'USG-1', $3, $4, $5, 300000, 100000, 2, 'CONFIRMED') RETURNING id`,
      [batchId, `SUB-${ts}-1`, `${comparisonYear}-03-15`, unit1Id, coa1Id]
    );
    cleanup.journalLineIds.push(jl1.rows[0].id);
  });

  afterAll(async () => {
    if (cleanup.journalLineIds.length) {
      await db.query('DELETE FROM journal_lines WHERE id = ANY($1::int[])', [
        cleanup.journalLineIds,
      ]);
    }
    if (cleanup.batchIds.length) {
      await db.query('DELETE FROM import_batches WHERE id = ANY($1::int[])', [cleanup.batchIds]);
    }
    if (cleanup.expenseLineIds.length) {
      await db.query('DELETE FROM expense_lines WHERE id = ANY($1::int[])', [
        cleanup.expenseLineIds,
      ]);
    }
    if (cleanup.docIds.length) {
      await db.query('DELETE FROM budget_docs WHERE id = ANY($1::int[])', [cleanup.docIds]);
    }
    if (cleanup.itemIds.length) {
      await db.query('DELETE FROM items WHERE id = ANY($1::int[])', [cleanup.itemIds]);
    }
    if (cleanup.coaIds.length) {
      await db.query('DELETE FROM coas WHERE id = ANY($1::int[])', [cleanup.coaIds]);
    }
    if (cleanup.groupIds.length) {
      await db.query('DELETE FROM coa_groups WHERE id = ANY($1::int[])', [cleanup.groupIds]);
    }
    if (cleanup.periodIds.length) {
      await db.query('DELETE FROM periods WHERE id = ANY($1::int[])', [cleanup.periodIds]);
    }
  });

  it('Mengembalikan angka diajukan, pemangkasan, disetujui, realisasi BR-05 (null jika kosong), dan % pemakaian per COA', async () => {
    const res = await request(app)
      .get(`/api/reports/expense-by-coa?period_year=${testYear}&company_code=CN`)
      .set('Cookie', aktCookie);

    expect(res.status).toBe(200);
    expect(Array.isArray(res.body)).toBe(true);
    expect(res.body.length).toBe(2);

    const row1 = res.body.find((r) => r.coa_code === coa1Code);
    expect(row1).toBeDefined();
    expect(row1.group_code).toBe(`9.A${ts}`);
    expect(row1.submitted_amount).toBe(1000000);
    expect(row1.cut_amount).toBe(200000);
    expect(row1.amount).toBe(800000);
    expect(row1.realisasi).toBe(200000);
    expect(row1.usage_percent).toBe(25);
    expect(row1.line_count).toBe(1);

    // COA 2 tanpa jurnal realisasi: realisasi dan usage_percent WAJIB null (bukan 0 karangan)
    const row2 = res.body.find((r) => r.coa_code === coa2Code);
    expect(row2).toBeDefined();
    expect(row2.submitted_amount).toBe(500000);
    expect(row2.cut_amount).toBe(0);
    expect(row2.amount).toBe(500000);
    expect(row2.realisasi).toBeNull();
    expect(row2.usage_percent).toBeNull();
  });

  it('Mendukung filter group_id dan pencarian q, serta membatasi cakupan unit untuk PIC', async () => {
    const filteredGroup = await request(app)
      .get(`/api/reports/expense-by-coa?period_year=${testYear}&group_id=${groupBId}`)
      .set('Cookie', aktCookie);
    expect(filteredGroup.status).toBe(200);
    expect(filteredGroup.body.length).toBe(1);
    expect(filteredGroup.body[0].coa_code).toBe(coa2Code);

    const filteredSearch = await request(app)
      .get(`/api/reports/expense-by-coa?period_year=${testYear}&q=${encodeURIComponent(coa1Code)}`)
      .set('Cookie', aktCookie);
    expect(filteredSearch.status).toBe(200);
    expect(filteredSearch.body.length).toBe(1);
    expect(filteredSearch.body[0].coa_code).toBe(coa1Code);

    // PIC hanya melihat COA dari unit yang menjadi wewenangnya (unit1 -> coa1, bukan unit2 -> coa2)
    const picRes = await request(app)
      .get(`/api/reports/expense-by-coa?period_year=${testYear}`)
      .set('Cookie', picCookie);
    expect(picRes.status).toBe(200);
    expect(picRes.body.map((r) => r.coa_code)).toEqual([coa1Code]);
  });

  it('Ekspor Excel expense-by-coa menghasilkan berkas .xlsx valid dengan kolom lengkap dan subtotal kelompok', async () => {
    const res = await request(app)
      .get(
        `/api/reports/export?report=expense-by-coa&format=xlsx&period_year=${testYear}&company_code=CN`
      )
      .set('Cookie', aktCookie)
      .buffer(true)
      .parse((response, callback) => {
        const chunks = [];
        response.on('data', (chunk) => chunks.push(chunk));
        response.on('end', () => callback(null, Buffer.concat(chunks)));
      });

    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toContain('spreadsheetml.sheet');

    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(res.body);
    const ws = wb.worksheets[0];
    expect(ws).toBeDefined();

    const allTexts = [];
    ws.eachRow((row) => {
      row.eachCell((cell) => {
        if (cell.value !== null && cell.value !== undefined) {
          allTexts.push(String(cell.value));
        }
      });
    });

    expect(allTexts.some((t) => t.includes(coa1Code))).toBe(true);
    expect(allTexts.some((t) => t.includes(coa2Code))).toBe(true);
    expect(allTexts.some((t) => /Diajukan/i.test(t))).toBe(true);
    expect(allTexts.some((t) => /Pemangkasan/i.test(t))).toBe(true);
    expect(allTexts.some((t) => /Disetujui/i.test(t))).toBe(true);
    expect(allTexts.some((t) => /Realisasi/i.test(t))).toBe(true);
    expect(allTexts.some((t) => /Subtotal/i.test(t))).toBe(true);
  });

  it('Endpoint detail COA mengembalikan rincian per unit, sinkron dengan ringkasan, dan terisolasi per hak akses unit', async () => {
    // Tambahkan sementara baris COA 1 pada dokumen unit2 (bukan milik PIC) untuk menguji multi-unit & isolasi PIC
    const extraLineRes = await db.query(
      `INSERT INTO expense_lines (doc_id, item_id, qty, price_snapshot, amount, note)
       VALUES ($1, $2, 3, 100000, 300000, 'Usulan tambahan unit 2') RETURNING id`,
      [cleanup.docIds[1], cleanup.itemIds[0]]
    );
    const extraLineId = extraLineRes.rows[0].id;

    try {
      // 1. Akuntansi melihat kedua unit (unit1 + unit2) dan total cocok dengan ringkasan
      const [summaryRes, detailRes] = await Promise.all([
        request(app)
          .get(`/api/reports/expense-by-coa?period_year=${testYear}&company_code=CN`)
          .set('Cookie', aktCookie),
        request(app)
          .get(
            `/api/reports/expense-by-coa/${coa1Id}/details?period_year=${testYear}&company_code=CN`
          )
          .set('Cookie', aktCookie),
      ]);

      expect(summaryRes.status).toBe(200);
      expect(detailRes.status).toBe(200);
      const summaryCoa1 = summaryRes.body.find((r) => r.coa_id === coa1Id);

      expect(detailRes.body.coa.coa_id).toBe(coa1Id);
      expect(detailRes.body.coa.coa_code).toBe(coa1Code);
      expect(detailRes.body.lines.length).toBe(2);
      expect(detailRes.body.totals).toEqual({
        line_count: summaryCoa1.line_count,
        submitted_amount: summaryCoa1.submitted_amount,
        cut_amount: summaryCoa1.cut_amount,
        amount: summaryCoa1.amount,
      });

      const lineUnit1 = detailRes.body.lines.find((l) => l.unit_id === unit1Id);
      expect(lineUnit1).toBeDefined();
      expect(lineUnit1.item_name).toBe(`Barang COA 1 ${ts}`);
      expect(lineUnit1.note).toBe('Catatan biaya uji unit 1');
      expect(lineUnit1.submitted_amount).toBe(1000000);
      expect(lineUnit1.cut_amount).toBe(200000);
      expect(lineUnit1.amount).toBe(800000);
      expect(lineUnit1.cut_reason).toBe('Efisiensi uji');

      // 2. Filter unit_id spesifik oleh Akuntansi
      const unitFilterRes = await request(app)
        .get(
          `/api/reports/expense-by-coa/${coa1Id}/details?period_year=${testYear}&unit_id=${unit2Id}`
        )
        .set('Cookie', aktCookie);
      expect(unitFilterRes.status).toBe(200);
      expect(unitFilterRes.body.lines.length).toBe(1);
      expect(unitFilterRes.body.lines[0].unit_id).toBe(unit2Id);
      expect(unitFilterRes.body.lines[0].submitted_amount).toBe(300000);
      expect(unitFilterRes.body.lines[0].cut_amount).toBe(0);

      // 3. PIC hanya melihat unit miliknya (unit1), tidak melihat unit2
      const picCoa1Res = await request(app)
        .get(`/api/reports/expense-by-coa/${coa1Id}/details?period_year=${testYear}`)
        .set('Cookie', picCookie);
      expect(picCoa1Res.status).toBe(200);
      expect(picCoa1Res.body.lines.map((l) => l.unit_id)).toEqual([unit1Id]);
      expect(picCoa1Res.body.totals.submitted_amount).toBe(1000000);
      expect(picCoa1Res.body.totals.cut_amount).toBe(200000);

      // 4. PIC membuka COA 2 (hanya berisi data unit2) -> daftar kosong, bukan bocor data
      const picCoa2Res = await request(app)
        .get(`/api/reports/expense-by-coa/${coa2Id}/details?period_year=${testYear}`)
        .set('Cookie', picCookie);
      expect(picCoa2Res.status).toBe(200);
      expect(picCoa2Res.body.lines).toEqual([]);
      expect(picCoa2Res.body.totals.line_count).toBe(0);
    } finally {
      await db.query('DELETE FROM expense_lines WHERE id = $1', [extraLineId]);
    }
  });

  it('Endpoint detail COA memvalidasi parameter tidak valid (400), COA tidak ada (404), dan belum login (401)', async () => {
    const unauthRes = await request(app).get(`/api/reports/expense-by-coa/${coa1Id}/details`);
    expect(unauthRes.status).toBe(401);

    const badIdRes = await request(app)
      .get('/api/reports/expense-by-coa/abc/details')
      .set('Cookie', aktCookie);
    expect(badIdRes.status).toBe(400);

    const zeroIdRes = await request(app)
      .get('/api/reports/expense-by-coa/0/details')
      .set('Cookie', aktCookie);
    expect(zeroIdRes.status).toBe(400);

    const badYearRes = await request(app)
      .get(`/api/reports/expense-by-coa/${coa1Id}/details?period_year=bukan-angka`)
      .set('Cookie', aktCookie);
    expect(badYearRes.status).toBe(400);

    const notFoundRes = await request(app)
      .get('/api/reports/expense-by-coa/999999999/details')
      .set('Cookie', aktCookie);
    expect(notFoundRes.status).toBe(404);
  });

  it('Mendeteksi COA belum ditentukan via GET /api/reports/pending-coa dan memblokir ekspor laporan dengan 409 Conflict', async () => {
    // 1. Awalnya tidak ada item/baris tanpa COA pada tahun uji
    const cleanCheck = await request(app)
      .get(`/api/reports/pending-coa?period_year=${testYear}&company_code=CN`)
      .set('Cookie', aktCookie);
    expect(cleanCheck.status).toBe(200);
    expect(cleanCheck.body.has_unassigned_coa).toBe(false);
    expect(cleanCheck.body.total_count).toBe(0);

    // 2. Tambahkan permintaan barang baru berstatus MENUNGGU_COA di unit2 (bukan milik PIC)
    const nirRes = await db.query(
      `INSERT INTO new_item_requests (doc_id, unit_id, name, uom, qty, est_price, amount, status)
       VALUES ($1, $2, $3, 'Box', 2, 250000, 500000, 'MENUNGGU_COA') RETURNING id`,
      [cleanup.docIds[1], unit2Id, `Barang Baru Tanpa COA ${ts}`]
    );
    const nirId = nirRes.rows[0].id;

    try {
      // Akuntansi melihat has_unassigned_coa = true
      const aktPending = await request(app)
        .get(`/api/reports/pending-coa?period_year=${testYear}&company_code=CN`)
        .set('Cookie', aktCookie);
      expect(aktPending.status).toBe(200);
      expect(aktPending.body.has_unassigned_coa).toBe(true);
      expect(aktPending.body.total_count).toBe(1);
      expect(aktPending.body.new_item_requests_count).toBe(1);
      expect(aktPending.body.items[0].item_name).toBe(`Barang Baru Tanpa COA ${ts}`);

      // PIC (hanya unit1) tidak melihat item unit2
      const picPending = await request(app)
        .get(`/api/reports/pending-coa?period_year=${testYear}&company_code=CN`)
        .set('Cookie', picCookie);
      expect(picPending.status).toBe(200);
      expect(picPending.body.has_unassigned_coa).toBe(false);

      // Ekspor seluruh 3 laporan (expense-by-coa, consolidated, matrix) ditolak 409 Conflict
      for (const reportType of ['expense-by-coa', 'consolidated', 'matrix']) {
        const expRes = await request(app)
          .get(
            `/api/reports/export?report=${reportType}&format=xlsx&period_year=${testYear}&company_code=CN`
          )
          .set('Cookie', aktCookie);
        expect(expRes.status).toBe(409);
        expect(expRes.body.code).toBe('UNASSIGNED_COA_EXISTS');
        expect(expRes.body.message).toMatch(/belum ditentukan COA/i);
      }

      // Setelah COA ditentukan, pending menjadi false dan ekspor kembali lolos (200)
      await db.query(
        "UPDATE new_item_requests SET status = 'COA_DITENTUKAN', assigned_coa_id = $1 WHERE id = $2",
        [coa2Id, nirId]
      );

      const resolvedCheck = await request(app)
        .get(`/api/reports/pending-coa?period_year=${testYear}&company_code=CN`)
        .set('Cookie', aktCookie);
      expect(resolvedCheck.status).toBe(200);
      expect(resolvedCheck.body.has_unassigned_coa).toBe(false);

      const expOk = await request(app)
        .get(
          `/api/reports/export?report=expense-by-coa&format=xlsx&period_year=${testYear}&company_code=CN`
        )
        .set('Cookie', aktCookie);
      expect(expOk.status).toBe(200);
    } finally {
      await db.query('DELETE FROM new_item_requests WHERE id = $1', [nirId]);
    }
  });
});
