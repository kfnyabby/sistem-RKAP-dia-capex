const db = require('../../db');

/**
 * Menyimpan sekumpulan baris realisasi pemakaian logistik dalam satu chunk query SQL berparameter.
 */
const bulkInsertChunk = async (lines, client = db) => {
  if (!lines || lines.length === 0) return 0;

  const valueRows = [];
  const params = [];
  let pIdx = 1;

  for (const line of lines) {
    const rowPlaceholders = [];
    // 19 kolom:
    // batch_id, sub_journal_id, journal_no, trx_date, unit_id, raw_unit,
    // coa_id, raw_coa_code, raw_coa_name, debit, credit, qty, unit_price,
    // raw_warehouse, raw_item_code, raw_item_name, description, item_id, status
    rowPlaceholders.push(`$${pIdx++}`);
    params.push(line.batch_id);

    rowPlaceholders.push(`$${pIdx++}`);
    params.push(line.sub_journal_id);

    rowPlaceholders.push(`$${pIdx++}`);
    params.push(line.journal_no || null);

    rowPlaceholders.push(`$${pIdx++}`);
    params.push(line.trx_date);

    rowPlaceholders.push(`$${pIdx++}`);
    params.push(line.unit_id || null);

    rowPlaceholders.push(`$${pIdx++}`);
    params.push(line.raw_unit || null);

    rowPlaceholders.push(`$${pIdx++}`);
    params.push(line.coa_id || null);

    rowPlaceholders.push(`$${pIdx++}`);
    params.push(line.raw_coa_code || null);

    rowPlaceholders.push(`$${pIdx++}`);
    params.push(line.raw_coa_name || null);

    rowPlaceholders.push(`$${pIdx++}`);
    params.push(line.debit || 0);

    rowPlaceholders.push(`$${pIdx++}`);
    params.push(line.credit || 0);

    rowPlaceholders.push(`$${pIdx++}`);
    params.push(line.qty || 0);

    rowPlaceholders.push(`$${pIdx++}`);
    params.push(line.unit_price || 0);

    rowPlaceholders.push(`$${pIdx++}`);
    params.push(line.raw_warehouse || null);

    rowPlaceholders.push(`$${pIdx++}`);
    params.push(line.raw_item_code || null);

    rowPlaceholders.push(`$${pIdx++}`);
    params.push(line.raw_item_name || null);

    rowPlaceholders.push(`$${pIdx++}`);
    params.push(line.description || null);

    rowPlaceholders.push(`$${pIdx++}`);
    params.push(line.item_id || null);

    rowPlaceholders.push(`$${pIdx++}`);
    params.push(line.status || 'PREVIEW');

    valueRows.push(`(${rowPlaceholders.join(', ')})`);
  }

  const sql = `
    INSERT INTO journal_lines (
      batch_id,
      sub_journal_id,
      journal_no,
      trx_date,
      unit_id,
      raw_unit,
      coa_id,
      raw_coa_code,
      raw_coa_name,
      debit,
      credit,
      qty,
      unit_price,
      raw_warehouse,
      raw_item_code,
      raw_item_name,
      description,
      item_id,
      status,
      created_at,
      updated_at
    ) VALUES 
    ${valueRows.map((r) => `${r.slice(0, -1)}, NOW(), NOW())`).join(',\n')}
    RETURNING id;
  `;

  const res = await client.query(sql, params);
  return res.rowCount;
};

/**
 * Mencari kunci baris (sub_journal_id) yang sudah terdaftar berstatus CONFIRMED (untuk mode append).
 */
const findExistingSubJournalIds = async (subJournalIds, client = db) => {
  if (!subJournalIds || subJournalIds.length === 0) return new Set();

  const sql = `
    SELECT DISTINCT sub_journal_id
    FROM journal_lines
    WHERE sub_journal_id = ANY($1::varchar[])
      AND status = 'CONFIRMED';
  `;

  const res = await client.query(sql, [subJournalIds]);
  return new Set(res.rows.map((r) => r.sub_journal_id));
};

/**
 * Mengambil daftar bulan unik ('YYYY-MM') yang terdapat pada suatu batch.
 */
const getDistinctMonthsByBatchId = async (batchId, client = db) => {
  const sql = `
    SELECT DISTINCT TO_CHAR(trx_date, 'YYYY-MM') AS month
    FROM journal_lines
    WHERE batch_id = $1
    ORDER BY month ASC;
  `;
  const res = await client.query(sql, [batchId]);
  return res.rows.map((r) => r.month).filter(Boolean);
};

/**
 * Menghapus seluruh baris untuk suatu batch (misal saat rollback).
 */
const deleteByBatchId = async (batchId, client = db) => {
  const res = await client.query('DELETE FROM journal_lines WHERE batch_id = $1', [batchId]);
  return res.rowCount;
};

/**
 * Menghapus baris CONFIRMED milik perusahaan pada daftar bulan yang sama (mendukung file 1 bulan maupun multi-bulan).
 */
const deleteExistingConfirmedLinesByMonths = async (
  companyId,
  months = [],
  excludeBatchId = null,
  client = db
) => {
  if (!Array.isArray(months) || months.length === 0) return 0;

  const sql = `
    DELETE FROM journal_lines jl
    USING import_batches b
    WHERE jl.batch_id = b.id
      AND b.company_id = $1
      AND jl.status = 'CONFIRMED'
      AND TO_CHAR(jl.trx_date, 'YYYY-MM') = ANY($2::text[])
      AND jl.batch_id != COALESCE($3, -1);
  `;
  const res = await client.query(sql, [companyId, months, excludeBatchId]);
  return res.rowCount;
};

/**
 * Menghapus baris berstatus CONFIRMED milik perusahaan dan periode yang sama (fallback).
 */
const deleteExistingConfirmedLines = async (
  companyId,
  period,
  excludeBatchId = null,
  client = db
) => {
  const sql = `
    DELETE FROM journal_lines
    WHERE batch_id IN (
      SELECT id 
      FROM import_batches 
      WHERE company_id = $1 
        AND period = $2 
        AND status = 'CONFIRMED'
        AND id != COALESCE($3, -1)
    );
  `;
  const res = await client.query(sql, [companyId, period, excludeBatchId]);
  return res.rowCount;
};

/**
 * Memperbarui status semua baris pada batch tertentu (misal PREVIEW -> CONFIRMED).
 */
const updateBatchLinesStatus = async (batchId, status, client = db) => {
  const sql = `
    UPDATE journal_lines
    SET status = $2, updated_at = NOW()
    WHERE batch_id = $1;
  `;
  const res = await client.query(sql, [batchId, status]);
  return res.rowCount;
};

/**
 * Memetakan ulang unit_id baris berstatus PREVIEW berdasarkan nama alias unit.
 */
const remapLinesByAlias = async (companyId, aliasName, targetUnitId, client = db) => {
  const sql = `
    UPDATE journal_lines jl
    SET unit_id = $1, updated_at = NOW()
    FROM import_batches b
    WHERE jl.batch_id = b.id
      AND b.company_id = $2
      AND b.status = 'PREVIEW'
      AND LOWER(TRIM(jl.raw_unit)) = LOWER(TRIM($3))
      AND jl.unit_id IS NULL;
  `;
  const res = await client.query(sql, [targetUnitId, companyId, aliasName]);
  return res.rowCount;
};

/**
 * Mengambil agregasi realisasi pemakaian logistik dengan otorisasi unit (fail-closed).
 */
const getRealizationsAggregation = async (
  filters = {},
  accessibleUnitIds = null,
  investmentAssetCoas = ['1.2.1.1.4', '1.2.1.1.6'],
  client = db
) => {
  // Otorisasi Fail-closed: Jika bukan Akuntansi dan tidak punya akses unit, kembalikan kosong
  if (accessibleUnitIds !== null && accessibleUnitIds.length === 0) {
    return [];
  }

  const conditions = ["jl.status = 'CONFIRMED'"];
  const params = [];
  let pIdx = 1;

  // Filter unit akses
  if (accessibleUnitIds !== null) {
    conditions.push(`jl.unit_id = ANY($${pIdx}::int[])`);
    params.push(accessibleUnitIds);
    pIdx++;
  }

  // Filter company_id
  if (filters.company_id) {
    conditions.push(`b.company_id = $${pIdx}`);
    params.push(parseInt(filters.company_id, 10));
    pIdx++;
  }

  // Filter company_code
  if (filters.company_code) {
    conditions.push(`cmp.code = $${pIdx}`);
    params.push(filters.company_code.trim().toUpperCase());
    pIdx++;
  }

  // Filter unit_id spesifik
  if (filters.unit_id) {
    const targetUnitId = parseInt(filters.unit_id, 10);
    if (accessibleUnitIds !== null && !accessibleUnitIds.includes(targetUnitId)) {
      return [];
    }
    conditions.push(`jl.unit_id = $${pIdx}`);
    params.push(targetUnitId);
    pIdx++;
  }

  // Filter coa_id spesifik
  if (filters.coa_id) {
    conditions.push(`jl.coa_id = $${pIdx}`);
    params.push(parseInt(filters.coa_id, 10));
    pIdx++;
  }

  // Filter item_id spesifik
  if (filters.item_id) {
    conditions.push(`jl.item_id = $${pIdx}`);
    params.push(parseInt(filters.item_id, 10));
    pIdx++;
  }

  // Filter rentang bulan ('YYYY-MM')
  if (filters.start_month) {
    conditions.push(`TO_CHAR(jl.trx_date, 'YYYY-MM') >= $${pIdx}`);
    params.push(filters.start_month.trim());
    pIdx++;
  }
  if (filters.end_month) {
    conditions.push(`TO_CHAR(jl.trx_date, 'YYYY-MM') <= $${pIdx}`);
    params.push(filters.end_month.trim());
    pIdx++;
  }

  // Filter tahun ('YYYY')
  if (filters.year) {
    conditions.push(`EXTRACT(YEAR FROM jl.trx_date) = $${pIdx}`);
    params.push(parseInt(filters.year, 10));
    pIdx++;
  }

  // Parameter investmentAssetCoas dipertahankan untuk kompatibilitas baris aset tetap bila ada
  const assetCoasParamIdx = pIdx;
  params.push(investmentAssetCoas);

  const realizationCaseExpr = `
    CASE 
      WHEN EXISTS (
        SELECT 1 FROM unnest($${assetCoasParamIdx}::text[]) AS asset_coa 
        WHERE COALESCE(c.code, jl.raw_coa_code) LIKE (asset_coa || '%')
      ) THEN jl.debit
      ELSE (jl.debit - jl.credit)
    END
  `;

  const whereClause = conditions.join(' AND ');
  const groupBy = (filters.group_by || 'coa').toLowerCase();

  let selectCols;
  let groupByCols;
  let orderByCols;

  if (groupBy === 'coa') {
    selectCols = `
      COALESCE(c.id, 0) AS coa_id,
      COALESCE(c.code, jl.raw_coa_code) AS coa_code,
      COALESCE(c.name, jl.raw_coa_name) AS coa_name,
      COALESCE(c.category, 'biaya') AS coa_category,
      SUM(jl.debit)::bigint AS total_debit,
      SUM(jl.credit)::bigint AS total_credit,
      SUM(${realizationCaseExpr})::bigint AS total_realization,
      COALESCE(SUM(jl.qty), 0)::float8 AS total_qty,
      COUNT(jl.id)::int AS line_count
    `;
    groupByCols =
      "COALESCE(c.id, 0), COALESCE(c.code, jl.raw_coa_code), COALESCE(c.name, jl.raw_coa_name), COALESCE(c.category, 'biaya')";
    orderByCols = 'coa_code ASC NULLS LAST';
  } else if (groupBy === 'unit') {
    selectCols = `
      u.id AS unit_id,
      u.code AS unit_code,
      u.name AS unit_name,
      cmp.code AS company_code,
      SUM(jl.debit)::bigint AS total_debit,
      SUM(jl.credit)::bigint AS total_credit,
      SUM(${realizationCaseExpr})::bigint AS total_realization,
      COALESCE(SUM(jl.qty), 0)::float8 AS total_qty,
      COUNT(jl.id)::int AS line_count
    `;
    groupByCols = 'u.id, u.code, u.name, cmp.code';
    orderByCols = 'u.code ASC NULLS LAST';
  } else if (groupBy === 'month') {
    selectCols = `
      TO_CHAR(jl.trx_date, 'YYYY-MM') AS month,
      SUM(jl.debit)::bigint AS total_debit,
      SUM(jl.credit)::bigint AS total_credit,
      SUM(${realizationCaseExpr})::bigint AS total_realization,
      COALESCE(SUM(jl.qty), 0)::float8 AS total_qty,
      COUNT(jl.id)::int AS line_count
    `;
    groupByCols = "TO_CHAR(jl.trx_date, 'YYYY-MM')";
    orderByCols = 'month ASC';
  } else if (groupBy === 'item') {
    selectCols = `
      it.id AS item_id,
      COALESCE(it.code, jl.raw_item_code) AS item_code,
      COALESCE(it.name, jl.raw_item_name) AS item_name,
      it.uom AS uom,
      COALESCE(it.is_active, false) AS is_active,
      COALESCE(ic.id, c.id) AS coa_id,
      COALESCE(ic.code, c.code, jl.raw_coa_code) AS coa_code,
      COALESCE(ic.name, c.name, jl.raw_coa_name) AS coa_name,
      COALESCE(ic.group_id, c.group_id) AS group_id,
      COALESCE(icg.name, cg.name, 'Lainnya') AS group_name,
      COALESCE(MAX(ip.price), 0)::bigint AS master_price,
      SUM(jl.debit)::bigint AS total_debit,
      SUM(jl.credit)::bigint AS total_credit,
      SUM(${realizationCaseExpr})::bigint AS total_realization,
      COALESCE(SUM(jl.qty), 0)::float8 AS total_qty,
      COUNT(jl.id)::int AS line_count
    `;
    groupByCols = `
      it.id,
      COALESCE(it.code, jl.raw_item_code),
      COALESCE(it.name, jl.raw_item_name),
      it.uom,
      COALESCE(it.is_active, false),
      COALESCE(ic.id, c.id),
      COALESCE(ic.code, c.code, jl.raw_coa_code),
      COALESCE(ic.name, c.name, jl.raw_coa_name),
      COALESCE(ic.group_id, c.group_id),
      COALESCE(icg.name, cg.name, 'Lainnya')
    `;
    orderByCols = 'coa_code ASC NULLS LAST, item_name ASC NULLS LAST';
  } else {
    // Detail breakdown COA + Unit + Bulan
    selectCols = `
      COALESCE(c.id, 0) AS coa_id,
      COALESCE(c.code, jl.raw_coa_code) AS coa_code,
      COALESCE(c.name, jl.raw_coa_name) AS coa_name,
      u.id AS unit_id,
      u.code AS unit_code,
      u.name AS unit_name,
      TO_CHAR(jl.trx_date, 'YYYY-MM') AS month,
      SUM(jl.debit)::bigint AS total_debit,
      SUM(jl.credit)::bigint AS total_credit,
      SUM(${realizationCaseExpr})::bigint AS total_realization,
      COALESCE(SUM(jl.qty), 0)::float8 AS total_qty,
      COUNT(jl.id)::int AS line_count
    `;
    groupByCols =
      "COALESCE(c.id, 0), COALESCE(c.code, jl.raw_coa_code), COALESCE(c.name, jl.raw_coa_name), u.id, u.code, u.name, TO_CHAR(jl.trx_date, 'YYYY-MM')";
    orderByCols = 'month ASC, coa_code ASC NULLS LAST, u.code ASC NULLS LAST';
  }

  const itemExtraJoins =
    groupBy === 'item'
      ? `
    LEFT JOIN coa_groups cg ON c.group_id = cg.id
    LEFT JOIN coas ic ON it.coa_id = ic.id
    LEFT JOIN coa_groups icg ON ic.group_id = icg.id
    LEFT JOIN item_prices ip ON ip.item_id = it.id AND ip.company_id = b.company_id
      `
      : '';

  const sql = `
    SELECT ${selectCols}
    FROM journal_lines jl
    JOIN import_batches b ON jl.batch_id = b.id
    JOIN companies cmp ON b.company_id = cmp.id
    LEFT JOIN coas c ON jl.coa_id = c.id
    LEFT JOIN units u ON jl.unit_id = u.id
    LEFT JOIN items it ON jl.item_id = it.id
    ${itemExtraJoins}
    WHERE ${whereClause}
    GROUP BY ${groupByCols}
    ORDER BY ${orderByCols};
  `;

  const res = await client.query(sql, params);
  return res.rows;
};

module.exports = {
  bulkInsertChunk,
  findExistingSubJournalIds,
  getDistinctMonthsByBatchId,
  deleteByBatchId,
  deleteExistingConfirmedLinesByMonths,
  deleteExistingConfirmedLines,
  updateBatchLinesStatus,
  remapLinesByAlias,
  getRealizationsAggregation,
};
