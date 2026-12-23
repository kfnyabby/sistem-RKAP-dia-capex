const db = require('../../db');

/**
 * Repository Laporan & Matriks RKAP
 * Seluruh kalkulasi total, subtotal, dan agregasi dihitung murni di SQL.
 */

/**
 * 1. Laporan Anggaran Biaya per COA
 */
const getExpenseByCoa = async (filters = {}, accessibleUnitIds = null, client = db) => {
  if (accessibleUnitIds !== null && accessibleUnitIds.length === 0) {
    return [];
  }

  const { company_id, company_code, period_id, period_year, unit_id, group_id, q } = filters;

  const normCompanyCode =
    company_code && String(company_code).trim().toUpperCase() !== 'ALL'
      ? String(company_code).trim().toUpperCase()
      : null;

  const searchPattern = q && String(q).trim() ? `%${String(q).trim()}%` : null;

  const sql = `
    WITH budget_agg AS (
      SELECT
        c.id AS coa_id,
        c.code AS coa_code,
        c.name AS coa_name,
        cg.id AS group_id,
        cg.code AS group_code,
        cg.name AS group_name,
        SUM(el.amount)::bigint AS submitted_amount,
        SUM(el.amount - COALESCE(el.approved_amount, el.amount))::bigint AS cut_amount,
        SUM(COALESCE(el.approved_amount, el.amount))::bigint AS amount,
        COUNT(el.id)::int AS line_count,
        ARRAY_AGG(DISTINCT p.year) AS years
      FROM expense_lines el
      JOIN budget_docs bd ON el.doc_id = bd.id
      JOIN periods p ON bd.period_id = p.id
      JOIN units u ON bd.unit_id = u.id
      JOIN companies cmp ON u.company_id = cmp.id
      JOIN items it ON el.item_id = it.id
      JOIN coas c ON it.coa_id = c.id
      LEFT JOIN coa_groups cg ON c.group_id = cg.id
      WHERE bd.type = 'BIAYA'
        AND ($1::int IS NULL OR bd.period_id = $1)
        AND ($2::int IS NULL OR p.year = $2)
        AND ($3::int[] IS NULL OR bd.unit_id = ANY($3::int[]))
        AND ($4::int IS NULL OR bd.unit_id = $4)
        AND ($5::int IS NULL OR cg.id = $5)
        AND ($6::int IS NULL OR cmp.id = $6)
        AND ($7::varchar IS NULL OR UPPER(cmp.code) = $7)
        AND ($8::text IS NULL OR (c.code ILIKE $8 OR c.name ILIKE $8))
      GROUP BY c.id, c.code, c.name, cg.id, cg.code, cg.name
    ),
    budget_years AS (
      SELECT DISTINCT unnest(years) AS year FROM budget_agg
    ),
    realisasi_agg AS (
      SELECT
        jl.coa_id,
        SUM(jl.debit - jl.credit)::bigint AS realisasi
      FROM journal_lines jl
      JOIN import_batches b ON jl.batch_id = b.id
      JOIN companies cmp ON b.company_id = cmp.id
      WHERE jl.status = 'CONFIRMED'
        AND jl.coa_id IS NOT NULL
        AND ($3::int[] IS NULL OR jl.unit_id = ANY($3::int[]))
        AND ($4::int IS NULL OR jl.unit_id = $4)
        AND ($6::int IS NULL OR b.company_id = $6)
        AND ($7::varchar IS NULL OR UPPER(cmp.code) = $7)
        AND (
          ($2::int IS NOT NULL AND EXTRACT(YEAR FROM jl.trx_date)::int = ($2 - 1))
          OR ($2::int IS NULL AND $1::int IS NOT NULL AND EXTRACT(YEAR FROM jl.trx_date)::int = (SELECT year - 1 FROM periods WHERE id = $1))
          OR ($1::int IS NULL AND $2::int IS NULL AND EXTRACT(YEAR FROM jl.trx_date)::int IN (SELECT year - 1 FROM budget_years))
        )
      GROUP BY jl.coa_id
    )
    SELECT
      ba.coa_id,
      ba.coa_code,
      ba.coa_name,
      ba.group_id,
      ba.group_code,
      ba.group_name,
      ba.submitted_amount,
      ba.cut_amount,
      ba.amount,
      ba.line_count,
      ra.realisasi,
      CASE
        WHEN ba.amount > 0 AND ra.realisasi IS NOT NULL
        THEN ROUND((ra.realisasi::numeric / ba.amount) * 100)::int
        ELSE NULL
      END AS usage_percent
    FROM budget_agg ba
    LEFT JOIN realisasi_agg ra ON ra.coa_id = ba.coa_id
    ORDER BY COALESCE(ba.group_code, 'ZZZ') ASC, ba.coa_code ASC;
  `;

  const params = [
    period_id ? parseInt(period_id, 10) : null,
    period_year ? parseInt(period_year, 10) : null,
    accessibleUnitIds,
    unit_id ? parseInt(unit_id, 10) : null,
    group_id ? parseInt(group_id, 10) : null,
    company_id ? parseInt(company_id, 10) : null,
    normCompanyCode,
    searchPattern,
  ];

  const res = await client.query(sql, params);
  return res.rows;
};

/**
 * 1b. Rincian baris Anggaran Biaya untuk satu COA (pop-up Detail Laporan per COA)
 */
const findCoaSummaryById = async (coaId, client = db) => {
  const sql = `
    SELECT
      c.id AS coa_id,
      c.code AS coa_code,
      c.name AS coa_name,
      cg.id AS group_id,
      cg.code AS group_code,
      cg.name AS group_name
    FROM coas c
    LEFT JOIN coa_groups cg ON c.group_id = cg.id
    WHERE c.id = $1
    LIMIT 1;
  `;
  const res = await client.query(sql, [coaId]);
  return res.rows[0] || null;
};

const getExpenseByCoaDetails = async (
  coaId,
  filters = {},
  accessibleUnitIds = null,
  client = db
) => {
  if (accessibleUnitIds !== null && accessibleUnitIds.length === 0) {
    return [];
  }

  const { company_id, company_code, period_id, period_year, unit_id } = filters;

  const normCompanyCode =
    company_code && String(company_code).trim().toUpperCase() !== 'ALL'
      ? String(company_code).trim().toUpperCase()
      : null;

  const sql = `
    SELECT
      el.id AS line_id,
      el.doc_id,
      bd.status AS doc_status,
      cmp.code AS company_code,
      cmp.name AS company_name,
      u.id AS unit_id,
      u.code AS unit_code,
      u.name AS unit_name,
      it.id AS item_id,
      it.code AS item_code,
      it.name AS item_name,
      it.uom,
      el.qty::int AS qty,
      el.price_snapshot::bigint AS price,
      el.note,
      el.amount::bigint AS submitted_amount,
      (el.amount - COALESCE(el.approved_amount, el.amount))::bigint AS cut_amount,
      COALESCE(el.approved_amount, el.amount)::bigint AS amount,
      el.cut_reason
    FROM expense_lines el
    JOIN budget_docs bd ON el.doc_id = bd.id
    JOIN periods p ON bd.period_id = p.id
    JOIN units u ON bd.unit_id = u.id
    JOIN companies cmp ON u.company_id = cmp.id
    JOIN items it ON el.item_id = it.id
    JOIN coas c ON it.coa_id = c.id
    WHERE bd.type = 'BIAYA'
      AND c.id = $1
      AND ($2::int IS NULL OR bd.period_id = $2)
      AND ($3::int IS NULL OR p.year = $3)
      AND ($4::int[] IS NULL OR bd.unit_id = ANY($4::int[]))
      AND ($5::int IS NULL OR bd.unit_id = $5)
      AND ($6::int IS NULL OR cmp.id = $6)
      AND ($7::varchar IS NULL OR UPPER(cmp.code) = $7)
    ORDER BY cmp.code ASC, COALESCE(u.code, 'ZZZ') ASC, u.name ASC, it.name ASC, el.id ASC;
  `;

  const params = [
    coaId,
    period_id ?? null,
    period_year ?? null,
    accessibleUnitIds,
    unit_id ?? null,
    company_id ?? null,
    normCompanyCode,
  ];

  const res = await client.query(sql, params);
  return res.rows;
};

/**
 * 2. Laporan Rekapitulasi Investasi (per jenis/kategori, prioritas, atau bulan)
 */
const getInvestmentSummary = async (filters = {}, accessibleUnitIds = null, client = db) => {
  if (accessibleUnitIds !== null && accessibleUnitIds.length === 0) {
    return [];
  }

  const { company_id, period_id, unit_id, group_by = 'type' } = filters;
  const groupBy = group_by.toLowerCase();

  const baseWhere = `
    WHERE bd.type = 'INVESTASI'
      AND ($1::int IS NULL OR bd.period_id = $1)
      AND ($2::int[] IS NULL OR bd.unit_id = ANY($2::int[]))
      AND ($3::int IS NULL OR bd.unit_id = $3)
      AND ($4::int IS NULL OR EXISTS (SELECT 1 FROM units u WHERE u.id = bd.unit_id AND u.company_id = $4))
  `;
  const params = [
    period_id ? parseInt(period_id, 10) : null,
    accessibleUnitIds,
    unit_id ? parseInt(unit_id, 10) : null,
    company_id ? parseInt(company_id, 10) : null,
  ];

  if (groupBy === 'priority') {
    const sql = `
      SELECT 
        p.id AS priority_id,
        p.name AS priority_name,
        COUNT(il.id)::int AS count,
        SUM(COALESCE(il.approved_amount, il.amount))::bigint AS amount,
        SUM(il.depreciation_amount)::bigint AS depreciation_amount
      FROM investment_lines il
      JOIN budget_docs bd ON il.doc_id = bd.id
      JOIN priorities p ON il.priority_id = p.id
      ${baseWhere}
      GROUP BY p.id, p.name
      ORDER BY p.id ASC;
    `;
    const res = await client.query(sql, params);
    return res.rows;
  }

  if (groupBy === 'month') {
    const sql = `
      SELECT 
        il.plan_month AS month,
        COUNT(il.id)::int AS count,
        SUM(COALESCE(il.approved_amount, il.amount))::bigint AS amount,
        SUM(il.depreciation_amount)::bigint AS depreciation_amount
      FROM investment_lines il
      JOIN budget_docs bd ON il.doc_id = bd.id
      ${baseWhere}
      GROUP BY il.plan_month
      ORDER BY il.plan_month ASC;
    `;
    const res = await client.query(sql, params);
    return res.rows;
  }

  // Default: group_by === 'type' || group_by === 'category'
  const sql = `
    SELECT 
      ic.id AS category_id,
      ic.name AS investment_type,
      ic.name AS category_name,
      COUNT(il.id)::int AS count,
      SUM(COALESCE(il.approved_amount, il.amount))::bigint AS amount,
      SUM(il.depreciation_amount)::bigint AS depreciation_amount
    FROM investment_lines il
    JOIN budget_docs bd ON il.doc_id = bd.id
    JOIN investment_categories ic ON il.category_id = ic.id
    ${baseWhere}
    GROUP BY ic.id, ic.name
    ORDER BY ic.name ASC;
  `;
  const res = await client.query(sql, params);
  return res.rows;
};

/**
 * 3. Laporan Rekap Gabungan CN dan CNH (Consolidated Report)
 * Hierarki: Perusahaan -> Unit -> Lines (Biaya per COA, Investasi per Kategori)
 * dengan subtotal unit, subtotal perusahaan, dan grand total gabungan.
 */
const getConsolidatedReport = async (
  periodYear,
  companyIds = null,
  type = 'ALL',
  targetUnitId = null,
  accessibleUnitIds = null,
  basis = 'net',
  client = db
) => {
  if (accessibleUnitIds !== null && accessibleUnitIds.length === 0) {
    return {
      period_year: periodYear,
      basis,
      companies: [],
      grand_total: {
        rkap: null,
        realisasi: null,
        total_submitted: 0,
        cut_total: 0,
        total_net: 0,
        depreciation_total: 0,
      },
    };
  }

  // Query detail baris dan subtotal dihitung di SQL
  const sql = `
    WITH raw_lines AS (
      -- 1. Baris Anggaran Biaya
      SELECT 
        cmp.id AS company_id,
        cmp.code AS company_code,
        cmp.name AS company_name,
        u.id AS unit_id,
        u.code AS unit_code,
        u.name AS unit_name,
        'BIAYA' AS kind,
        c.code AS coa_code,
        c.name AS line_name,
        CASE 
          WHEN $6 = 'submitted' THEN SUM(el.amount)::bigint 
          ELSE SUM(COALESCE(el.approved_amount, el.amount))::bigint 
        END AS rkap,
        -- Realisasi Biaya matching unit and coa in that year
        (
          SELECT SUM(jl.debit - jl.credit)::bigint
          FROM journal_lines jl
          JOIN import_batches b ON jl.batch_id = b.id
          WHERE jl.status = 'CONFIRMED'
            AND b.company_id = cmp.id
            AND EXTRACT(YEAR FROM jl.trx_date) = ($1 - 1)
            AND jl.unit_id = u.id
            AND jl.coa_id = c.id
        ) AS realisasi
      FROM expense_lines el
      JOIN budget_docs bd ON el.doc_id = bd.id
      JOIN periods p ON bd.period_id = p.id
      JOIN units u ON bd.unit_id = u.id
      JOIN companies cmp ON u.company_id = cmp.id
      JOIN items it ON el.item_id = it.id
      JOIN coas c ON it.coa_id = c.id
      WHERE p.year = $1
        AND bd.type = 'BIAYA'
        AND ($2::int[] IS NULL OR cmp.id = ANY($2::int[]))
        AND ($3::int[] IS NULL OR u.id = ANY($3::int[]))
        AND ($4::int IS NULL OR u.id = $4)
        AND ($5::varchar IS NULL OR $5 = 'ALL' OR $5 = 'BIAYA')
      GROUP BY cmp.id, cmp.code, cmp.name, u.id, u.code, u.name, c.id, c.code, c.name
      
      UNION ALL
      
      -- 2. Baris Anggaran Investasi
      SELECT 
        cmp.id AS company_id,
        cmp.code AS company_code,
        cmp.name AS company_name,
        u.id AS unit_id,
        u.code AS unit_code,
        u.name AS unit_name,
        'INVESTASI' AS kind,
        COALESCE(c.code, '—') AS coa_code,
        ic.name AS line_name,
        CASE 
          WHEN $6 = 'submitted' THEN SUM(il.amount)::bigint 
          ELSE SUM(COALESCE(il.approved_amount, il.amount))::bigint 
        END AS rkap,
        -- Realisasi Investasi matching unit and coa in that year
        (
          SELECT SUM(jl.debit)::bigint
          FROM journal_lines jl
          JOIN import_batches b ON jl.batch_id = b.id
          LEFT JOIN coas c_asset ON jl.coa_id = c_asset.id
          WHERE jl.status = 'CONFIRMED'
            AND b.company_id = cmp.id
            AND EXTRACT(YEAR FROM jl.trx_date) = ($1 - 1)
            AND jl.unit_id = u.id
            AND (c_asset.code LIKE '1.2.1.1.%' OR COALESCE(c_asset.id, 0) = COALESCE(c.id, -1))
        ) AS realisasi
      FROM investment_lines il
      JOIN budget_docs bd ON il.doc_id = bd.id
      JOIN periods p ON bd.period_id = p.id
      JOIN units u ON bd.unit_id = u.id
      JOIN companies cmp ON u.company_id = cmp.id
      JOIN investment_categories ic ON il.category_id = ic.id
      LEFT JOIN coas c ON il.coa_id = c.id
      WHERE p.year = $1
        AND bd.type = 'INVESTASI'
        AND ($2::int[] IS NULL OR cmp.id = ANY($2::int[]))
        AND ($3::int[] IS NULL OR u.id = ANY($3::int[]))
        AND ($4::int IS NULL OR u.id = $4)
        AND ($5::varchar IS NULL OR $5 = 'ALL' OR $5 = 'INVESTASI')
      GROUP BY cmp.id, cmp.code, cmp.name, u.id, u.code, u.name, ic.name, c.code, c.id
    )
    SELECT 
      company_id,
      company_code,
      company_name,
      unit_id,
      unit_code,
      unit_name,
      kind,
      coa_code,
      line_name,
      rkap,
      realisasi,
      CASE 
        WHEN rkap > 0 AND realisasi IS NOT NULL 
        THEN ROUND((realisasi::numeric / rkap) * 100)::int
        ELSE NULL 
      END AS usage_percent
    FROM raw_lines
    ORDER BY company_id ASC, unit_code ASC, kind ASC, coa_code ASC;
  `;

  // Query SQL untuk kalkulasi subtotal dan grand total secara presisi di database
  const totalsSql = `
    WITH raw_lines AS (
      SELECT 
        cmp.id AS company_id,
        u.id AS unit_id,
        (CASE WHEN $6 = 'submitted' THEN SUM(el.amount) ELSE SUM(COALESCE(el.approved_amount, el.amount)) END)::bigint AS rkap,
        SUM(el.amount)::bigint AS submitted,
        SUM(el.amount - COALESCE(el.approved_amount, el.amount))::bigint AS cut,
        SUM(COALESCE(el.approved_amount, el.amount))::bigint AS net,
        (
          SELECT SUM(jl.debit - jl.credit)::bigint
          FROM journal_lines jl
          JOIN import_batches b ON jl.batch_id = b.id
          WHERE jl.status = 'CONFIRMED'
            AND b.company_id = cmp.id
            AND EXTRACT(YEAR FROM jl.trx_date) = ($1 - 1)
            AND jl.unit_id = u.id
            AND jl.coa_id = it.coa_id
        ) AS realisasi
      FROM expense_lines el
      JOIN budget_docs bd ON el.doc_id = bd.id
      JOIN periods p ON bd.period_id = p.id
      JOIN units u ON bd.unit_id = u.id
      JOIN companies cmp ON u.company_id = cmp.id
      JOIN items it ON el.item_id = it.id
      WHERE p.year = $1
        AND bd.type = 'BIAYA'
        AND ($2::int[] IS NULL OR cmp.id = ANY($2::int[]))
        AND ($3::int[] IS NULL OR u.id = ANY($3::int[]))
        AND ($4::int IS NULL OR u.id = $4)
        AND ($5::varchar IS NULL OR $5 = 'ALL' OR $5 = 'BIAYA')
      GROUP BY cmp.id, u.id, it.coa_id

      UNION ALL

      SELECT 
        cmp.id AS company_id,
        u.id AS unit_id,
        (CASE WHEN $6 = 'submitted' THEN SUM(il.amount) ELSE SUM(COALESCE(il.approved_amount, il.amount)) END)::bigint AS rkap,
        SUM(il.amount)::bigint AS submitted,
        SUM(il.amount - COALESCE(il.approved_amount, il.amount))::bigint AS cut,
        SUM(COALESCE(il.approved_amount, il.amount))::bigint AS net,
        (
          SELECT SUM(jl.debit)::bigint
          FROM journal_lines jl
          JOIN import_batches b ON jl.batch_id = b.id
          LEFT JOIN coas c_asset ON jl.coa_id = c_asset.id
          WHERE jl.status = 'CONFIRMED'
            AND b.company_id = cmp.id
            AND EXTRACT(YEAR FROM jl.trx_date) = ($1 - 1)
            AND jl.unit_id = u.id
            AND (c_asset.code LIKE '1.2.1.1.%' OR COALESCE(c_asset.id, 0) = COALESCE(il.coa_id, -1))
        ) AS realisasi
      FROM investment_lines il
      JOIN budget_docs bd ON il.doc_id = bd.id
      JOIN periods p ON bd.period_id = p.id
      JOIN units u ON bd.unit_id = u.id
      JOIN companies cmp ON u.company_id = cmp.id
      WHERE p.year = $1
        AND bd.type = 'INVESTASI'
        AND ($2::int[] IS NULL OR cmp.id = ANY($2::int[]))
        AND ($3::int[] IS NULL OR u.id = ANY($3::int[]))
        AND ($4::int IS NULL OR u.id = $4)
        AND ($5::varchar IS NULL OR $5 = 'ALL' OR $5 = 'INVESTASI')
      GROUP BY cmp.id, u.id, il.category_id, il.coa_id
    )
    SELECT
      company_id,
      unit_id,
      SUM(rkap)::bigint AS subtotal_rkap,
      SUM(submitted)::bigint AS total_submitted,
      SUM(cut)::bigint AS cut_total,
      SUM(net)::bigint AS total_net,
      CASE WHEN COUNT(realisasi) > 0 THEN SUM(realisasi)::bigint ELSE NULL END AS subtotal_realisasi
    FROM raw_lines
    GROUP BY GROUPING SETS (
      (),
      (company_id),
      (company_id, unit_id)
    );
  `;

  // Query Penyusutan Investasi tahun RKAP dari nilai efektif
  const deprSql = `
    SELECT
      cmp.id AS company_id,
      u.id AS unit_id,
      SUM(il.depreciation_amount)::bigint AS depreciation_total
    FROM investment_lines il
    JOIN budget_docs bd ON il.doc_id = bd.id
    JOIN periods p ON bd.period_id = p.id
    JOIN units u ON bd.unit_id = u.id
    JOIN companies cmp ON u.company_id = cmp.id
    WHERE p.year = $1
      AND bd.type = 'INVESTASI'
      AND ($2::int[] IS NULL OR cmp.id = ANY($2::int[]))
      AND ($3::int[] IS NULL OR u.id = ANY($3::int[]))
      AND ($4::int IS NULL OR u.id = $4)
    GROUP BY GROUPING SETS (
      (),
      (cmp.id),
      (cmp.id, u.id)
    );
  `;

  const params = [
    periodYear,
    companyIds && companyIds.length > 0 ? companyIds : null,
    accessibleUnitIds,
    targetUnitId ? parseInt(targetUnitId, 10) : null,
    type || 'ALL',
    basis || 'net',
  ];

  const deprParams = [
    periodYear,
    companyIds && companyIds.length > 0 ? companyIds : null,
    accessibleUnitIds,
    targetUnitId ? parseInt(targetUnitId, 10) : null,
  ];

  const [linesRes, totalsRes, deprRes] = await Promise.all([
    client.query(sql, params),
    client.query(totalsSql, params),
    client.query(deprSql, deprParams),
  ]);

  let grandDeprTotal = 0;
  const compDeprMap = new Map();
  const unitDeprMap = new Map();

  for (const row of deprRes.rows) {
    const dVal = row.depreciation_total !== null ? Number(row.depreciation_total) : 0;
    if (row.company_id === null && row.unit_id === null) {
      grandDeprTotal = dVal;
    } else if (row.company_id !== null && row.unit_id === null) {
      compDeprMap.set(row.company_id, dVal);
    } else if (row.company_id !== null && row.unit_id !== null) {
      unitDeprMap.set(row.unit_id, dVal);
    }
  }

  // Ekstrak hasil perhitungan SQL ke peta subtotal
  let grandTotalRkap = null;
  let grandTotalRealisasi = null;
  let grandTotalSubmitted = 0;
  let grandTotalCut = 0;
  let grandTotalNet = 0;
  const companyTotalsMap = new Map();
  const unitTotalsMap = new Map();

  for (const row of totalsRes.rows) {
    const rkapVal = row.subtotal_rkap !== null ? Number(row.subtotal_rkap) : null;
    const realisasiVal = row.subtotal_realisasi !== null ? Number(row.subtotal_realisasi) : null;
    const subVal = row.total_submitted !== null ? Number(row.total_submitted) : 0;
    const cutVal = row.cut_total !== null ? Number(row.cut_total) : 0;
    const netVal = row.total_net !== null ? Number(row.total_net) : 0;

    if (row.company_id === null && row.unit_id === null) {
      grandTotalRkap = rkapVal;
      grandTotalRealisasi = realisasiVal;
      grandTotalSubmitted = subVal;
      grandTotalCut = cutVal;
      grandTotalNet = netVal;
    } else if (row.company_id !== null && row.unit_id === null) {
      companyTotalsMap.set(row.company_id, {
        rkap: rkapVal,
        realisasi: realisasiVal,
        total_submitted: subVal,
        cut_total: cutVal,
        total_net: netVal,
        depreciation_total: compDeprMap.get(row.company_id) || 0,
      });
    } else if (row.company_id !== null && row.unit_id !== null) {
      unitTotalsMap.set(row.unit_id, {
        rkap: rkapVal,
        realisasi: realisasiVal,
        total_submitted: subVal,
        cut_total: cutVal,
        total_net: netVal,
        depreciation_total: unitDeprMap.get(row.unit_id) || 0,
      });
    }
  }

  // Strukturisasi respons hierarkis (Perusahaan -> Unit -> Lines)
  const companiesMap = new Map();

  for (const row of linesRes.rows) {
    if (!companiesMap.has(row.company_id)) {
      companiesMap.set(row.company_id, {
        company_id: row.company_id,
        company_code: row.company_code,
        company_name: row.company_name,
        units: [],
        subtotal: companyTotalsMap.get(row.company_id) || {
          rkap: null,
          realisasi: null,
          total_submitted: 0,
          cut_total: 0,
          total_net: 0,
          depreciation_total: 0,
        },
      });
    }

    const comp = companiesMap.get(row.company_id);
    let unitObj = comp.units.find((u) => u.unit_id === row.unit_id);
    if (!unitObj) {
      unitObj = {
        unit_id: row.unit_id,
        code: row.unit_code,
        name: row.unit_name,
        lines: [],
        subtotal: unitTotalsMap.get(row.unit_id) || {
          rkap: null,
          realisasi: null,
          total_submitted: 0,
          cut_total: 0,
          total_net: 0,
          depreciation_total: 0,
        },
      };
      comp.units.push(unitObj);
    }

    unitObj.lines.push({
      kind: row.kind,
      coa_code: row.coa_code,
      name: row.line_name,
      rkap: row.rkap !== null ? Number(row.rkap) : null,
      realisasi: row.realisasi !== null ? Number(row.realisasi) : null,
      usage_percent: row.usage_percent !== null ? Number(row.usage_percent) : null,
    });
  }

  return {
    period_year: periodYear,
    basis,
    companies: Array.from(companiesMap.values()),
    grand_total: {
      rkap: grandTotalRkap,
      realisasi: grandTotalRealisasi,
      total_submitted: grandTotalSubmitted,
      cut_total: grandTotalCut,
      total_net: grandTotalNet,
      depreciation_total: grandDeprTotal,
    },
  };
};

/**
 * 4. Matriks Unit x COA (Format ERP)
 * Kolom: COA dikelompokkan per Jenis COA (coa_groups), dengan TOTAL tiap kelompok.
 * Baris: Perusahaan -> Instalasi/Org Group -> Unit dengan classification dan values { [coa_code]: amount }.
 * Termasuk subtotal per instalasi, subtotal per perusahaan, dan grand total.
 * Opsi hide_empty (default false): bila true, hanya menampilkan unit & kolom COA yang memiliki nilai anggaran.
 */
const getMatrixReport = async (
  periodYear,
  companyIds = null,
  groupIds = null,
  hideEmpty = false,
  accessibleUnitIds = null,
  basis = 'net',
  client = db
) => {
  if (accessibleUnitIds !== null && accessibleUnitIds.length === 0) {
    return {
      period_year: periodYear,
      basis,
      columns: [],
      companies: [],
      grand_total: {
        values: {},
        group_totals: {},
        total: 0,
        total_submitted: 0,
        cut_total: 0,
        total_net: 0,
        depreciation_total: 0,
      },
    };
  }

  // Filter COA biaya format ERP: hanya kode COA 4.x sampai 5.99.4 (termasuk penyusutan 5.4, 5.4.1–5.4.4)
  const matrixCoaFilter = `
    c.code ~ '^(4|5)\\.[0-9]+(\\.[0-9]+)*$'
    AND string_to_array(c.code, '.')::int[] <= ARRAY[5, 99, 4]
  `;

  // 1. Query Agregasi Nilai Sel Unit x COA (Biaya + Penyusutan Investasi masuk ke COA 5.4 / 5.4.x)
  const matrixSql = `
    WITH raw_cells AS (
      -- Baris Anggaran Biaya (COA 4.x s.d. 5.99.4)
      SELECT
        cmp.id AS company_id,
        cmp.code AS company_code,
        cmp.name AS company_name,
        og.id AS group_id,
        COALESCE(og.name, 'Tanpa Instalasi') AS group_name,
        u.id AS unit_id,
        u.code AS unit_code,
        u.name AS unit_name,
        u.classification,
        cg.id AS coa_group_id,
        COALESCE(cg.name, 'Lain-lain') AS coa_group_name,
        c.id AS coa_id,
        c.code AS coa_code,
        c.name AS coa_name,
        CASE
          WHEN $5 = 'submitted' THEN el.amount::bigint
          ELSE COALESCE(el.approved_amount, el.amount)::bigint
        END AS amount
      FROM expense_lines el
      JOIN budget_docs bd ON el.doc_id = bd.id
      JOIN periods p ON bd.period_id = p.id
      JOIN units u ON bd.unit_id = u.id
      JOIN companies cmp ON u.company_id = cmp.id
      LEFT JOIN org_groups og ON u.group_id = og.id
      JOIN items it ON el.item_id = it.id
      JOIN coas c ON it.coa_id = c.id
      LEFT JOIN coa_groups cg ON c.group_id = cg.id
      WHERE p.year = $1
        AND bd.type = 'BIAYA'
        AND ${matrixCoaFilter}
        AND ($2::int[] IS NULL OR cmp.id = ANY($2::int[]))
        AND ($3::int[] IS NULL OR og.id = ANY($3::int[]))
        AND ($4::int[] IS NULL OR u.id = ANY($4::int[]))

      UNION ALL

      -- Beban Penyusutan Investasi ditempatkan langsung pada COA Penyusutan (5.4, 5.4.1–5.4.4, dst.)
      SELECT
        cmp.id AS company_id,
        cmp.code AS company_code,
        cmp.name AS company_name,
        og.id AS group_id,
        COALESCE(og.name, 'Tanpa Instalasi') AS group_name,
        u.id AS unit_id,
        u.code AS unit_code,
        u.name AS unit_name,
        u.classification,
        cg.id AS coa_group_id,
        COALESCE(cg.name, 'Lain-lain') AS coa_group_name,
        c.id AS coa_id,
        c.code AS coa_code,
        c.name AS coa_name,
        CASE
          WHEN $5 = 'submitted' AND il.approved_amount IS NOT NULL AND il.useful_life_months > 0
            THEN ROUND((il.amount::numeric / il.useful_life_months) * GREATEST(0, 12 - il.plan_month))::bigint
          ELSE COALESCE(il.depreciation_amount, 0)::bigint
        END AS amount
      FROM investment_lines il
      JOIN budget_docs bd ON il.doc_id = bd.id
      JOIN periods p ON bd.period_id = p.id
      JOIN units u ON bd.unit_id = u.id
      JOIN companies cmp ON u.company_id = cmp.id
      LEFT JOIN org_groups og ON u.group_id = og.id
      LEFT JOIN investment_categories ic ON il.category_id = ic.id
      JOIN coas c ON c.id = COALESCE(il.coa_id, ic.depreciation_coa_id)
      LEFT JOIN coa_groups cg ON c.group_id = cg.id
      WHERE p.year = $1
        AND bd.type = 'INVESTASI'
        AND (c.code = '5.4' OR c.code LIKE '5.4.%')
        AND ${matrixCoaFilter}
        AND ($2::int[] IS NULL OR cmp.id = ANY($2::int[]))
        AND ($3::int[] IS NULL OR og.id = ANY($3::int[]))
        AND ($4::int[] IS NULL OR u.id = ANY($4::int[]))
    ),
    cell_data AS (
      SELECT
        company_id,
        company_code,
        company_name,
        group_id,
        group_name,
        unit_id,
        unit_code,
        unit_name,
        classification,
        coa_group_id,
        coa_group_name,
        coa_id,
        coa_code,
        coa_name,
        SUM(amount)::bigint AS amount
      FROM raw_cells
      GROUP BY
        company_id, company_code, company_name,
        group_id, group_name,
        unit_id, unit_code, unit_name, classification,
        coa_group_id, coa_group_name,
        coa_id, coa_code, coa_name
    )
    SELECT * FROM cell_data
    ORDER BY company_id ASC, group_name ASC, unit_code ASC, string_to_array(coa_code, '.')::int[] ASC;
  `;

  // 2. Query Subtotals dan Grand Total murni di SQL menggunakan GROUPING SETS
  const subtotalSql = `
    WITH raw_cells AS (
      SELECT
        cmp.id AS company_id,
        og.id AS group_id,
        u.id AS unit_id,
        COALESCE(cg.name, 'Lain-lain') AS coa_group_name,
        c.code AS coa_code,
        (CASE WHEN $5 = 'submitted' THEN el.amount ELSE COALESCE(el.approved_amount, el.amount) END)::bigint AS amount,
        el.amount::bigint AS submitted,
        (el.amount - COALESCE(el.approved_amount, el.amount))::bigint AS cut,
        COALESCE(el.approved_amount, el.amount)::bigint AS net
      FROM expense_lines el
      JOIN budget_docs bd ON el.doc_id = bd.id
      JOIN periods p ON bd.period_id = p.id
      JOIN units u ON bd.unit_id = u.id
      JOIN companies cmp ON u.company_id = cmp.id
      LEFT JOIN org_groups og ON u.group_id = og.id
      JOIN items it ON el.item_id = it.id
      JOIN coas c ON it.coa_id = c.id
      LEFT JOIN coa_groups cg ON c.group_id = cg.id
      WHERE p.year = $1
        AND bd.type = 'BIAYA'
        AND ${matrixCoaFilter}
        AND ($2::int[] IS NULL OR cmp.id = ANY($2::int[]))
        AND ($3::int[] IS NULL OR og.id = ANY($3::int[]))
        AND ($4::int[] IS NULL OR u.id = ANY($4::int[]))

      UNION ALL

      SELECT
        cmp.id AS company_id,
        og.id AS group_id,
        u.id AS unit_id,
        COALESCE(cg.name, 'Lain-lain') AS coa_group_name,
        c.code AS coa_code,
        (CASE
          WHEN $5 = 'submitted' AND il.approved_amount IS NOT NULL AND il.useful_life_months > 0
            THEN ROUND((il.amount::numeric / il.useful_life_months) * GREATEST(0, 12 - il.plan_month))
          ELSE COALESCE(il.depreciation_amount, 0)
        END)::bigint AS amount,
        (CASE
          WHEN il.approved_amount IS NOT NULL AND il.useful_life_months > 0
            THEN ROUND((il.amount::numeric / il.useful_life_months) * GREATEST(0, 12 - il.plan_month))
          ELSE COALESCE(il.depreciation_amount, 0)
        END)::bigint AS submitted,
        GREATEST(0, (CASE
          WHEN il.approved_amount IS NOT NULL AND il.useful_life_months > 0
            THEN ROUND((il.amount::numeric / il.useful_life_months) * GREATEST(0, 12 - il.plan_month))
          ELSE COALESCE(il.depreciation_amount, 0)
        END) - COALESCE(il.depreciation_amount, 0))::bigint AS cut,
        COALESCE(il.depreciation_amount, 0)::bigint AS net
      FROM investment_lines il
      JOIN budget_docs bd ON il.doc_id = bd.id
      JOIN periods p ON bd.period_id = p.id
      JOIN units u ON bd.unit_id = u.id
      JOIN companies cmp ON u.company_id = cmp.id
      LEFT JOIN org_groups og ON u.group_id = og.id
      LEFT JOIN investment_categories ic ON il.category_id = ic.id
      JOIN coas c ON c.id = COALESCE(il.coa_id, ic.depreciation_coa_id)
      LEFT JOIN coa_groups cg ON c.group_id = cg.id
      WHERE p.year = $1
        AND bd.type = 'INVESTASI'
        AND (c.code = '5.4' OR c.code LIKE '5.4.%')
        AND ${matrixCoaFilter}
        AND ($2::int[] IS NULL OR cmp.id = ANY($2::int[]))
        AND ($3::int[] IS NULL OR og.id = ANY($3::int[]))
        AND ($4::int[] IS NULL OR u.id = ANY($4::int[]))
    ),
    cell_data AS (
      SELECT
        company_id,
        group_id,
        unit_id,
        coa_group_name,
        coa_code,
        SUM(amount)::bigint AS amount,
        SUM(submitted)::bigint AS submitted,
        SUM(cut)::bigint AS cut,
        SUM(net)::bigint AS net
      FROM raw_cells
      GROUP BY company_id, group_id, unit_id, coa_group_name, coa_code
    )
    SELECT 
      company_id,
      group_id,
      unit_id,
      coa_group_name,
      coa_code,
      GROUPING(company_id) AS g_comp,
      GROUPING(group_id) AS g_inst,
      GROUPING(unit_id) AS g_unit,
      GROUPING(coa_group_name) AS g_coagrp,
      GROUPING(coa_code) AS g_coa,
      SUM(amount)::bigint AS amount,
      SUM(submitted)::bigint AS total_submitted,
      SUM(cut)::bigint AS cut_total,
      SUM(net)::bigint AS total_net
    FROM cell_data
    GROUP BY GROUPING SETS (
      -- Grand total per coa & group
      (coa_code),
      (coa_group_name),
      (),
      -- Company subtotal per coa & group
      (company_id, coa_code),
      (company_id, coa_group_name),
      (company_id),
      -- Instalasi subtotal per coa & group
      (company_id, group_id, coa_code),
      (company_id, group_id, coa_group_name),
      (company_id, group_id),
      -- Unit summary totals
      (company_id, group_id, unit_id)
    );
  `;

  // 3. Query Penyusutan Investasi (depreciation_total dari nilai efektif) di Matriks
  const deprSql = `
    SELECT 
      u.company_id,
      u.group_id,
      u.id AS unit_id,
      GROUPING(u.company_id) AS g_comp,
      GROUPING(u.group_id) AS g_inst,
      GROUPING(u.id) AS g_unit,
      SUM(il.depreciation_amount)::bigint AS depreciation_total
    FROM investment_lines il
    JOIN budget_docs bd ON il.doc_id = bd.id
    JOIN periods p ON bd.period_id = p.id
    JOIN units u ON bd.unit_id = u.id
    JOIN companies cmp ON u.company_id = cmp.id
    WHERE p.year = $1
      AND bd.type = 'INVESTASI'
      AND ($2::int[] IS NULL OR cmp.id = ANY($2::int[]))
      AND ($3::int[] IS NULL OR u.group_id = ANY($3::int[]))
      AND ($4::int[] IS NULL OR u.id = ANY($4::int[]))
    GROUP BY GROUPING SETS (
      (),
      (u.company_id),
      (u.company_id, u.group_id),
      (u.company_id, u.group_id, u.id)
    );
  `;

  // 4. Query Daftar Kolom COA Aktif (hanya kategori biaya kode 4.x s.d. 5.99.4, urutan numerik natural)
  const columnsSql = hideEmpty
    ? `
      WITH used_coas AS (
        SELECT DISTINCT
          cg.id AS group_id,
          cg.code AS group_code,
          COALESCE(cg.name, 'Lain-lain') AS group_name,
          c.id AS coa_id,
          c.code AS coa_code,
          c.name AS coa_name
        FROM expense_lines el
        JOIN budget_docs bd ON el.doc_id = bd.id
        JOIN periods p ON bd.period_id = p.id
        JOIN units u ON bd.unit_id = u.id
        JOIN items it ON el.item_id = it.id
        JOIN coas c ON it.coa_id = c.id
        LEFT JOIN coa_groups cg ON c.group_id = cg.id
        WHERE p.year = $1
          AND bd.type = 'BIAYA'
          AND ${matrixCoaFilter}
          AND ($2::int[] IS NULL OR u.company_id = ANY($2::int[]))
          AND ($3::int[] IS NULL OR u.group_id = ANY($3::int[]))
          AND ($4::int[] IS NULL OR u.id = ANY($4::int[]))

        UNION

        SELECT DISTINCT
          cg.id AS group_id,
          cg.code AS group_code,
          COALESCE(cg.name, 'Lain-lain') AS group_name,
          c.id AS coa_id,
          c.code AS coa_code,
          c.name AS coa_name
        FROM investment_lines il
        JOIN budget_docs bd ON il.doc_id = bd.id
        JOIN periods p ON bd.period_id = p.id
        JOIN units u ON bd.unit_id = u.id
        LEFT JOIN investment_categories ic ON il.category_id = ic.id
        JOIN coas c ON c.id = COALESCE(il.coa_id, ic.depreciation_coa_id)
        LEFT JOIN coa_groups cg ON c.group_id = cg.id
        WHERE p.year = $1
          AND bd.type = 'INVESTASI'
          AND (c.code = '5.4' OR c.code LIKE '5.4.%')
          AND ${matrixCoaFilter}
          AND ($2::int[] IS NULL OR u.company_id = ANY($2::int[]))
          AND ($3::int[] IS NULL OR u.group_id = ANY($3::int[]))
          AND ($4::int[] IS NULL OR u.id = ANY($4::int[]))
      )
      SELECT *
      FROM used_coas
      ORDER BY
        CASE
          WHEN group_code ~ '^[0-9]+(\\.[0-9]+)*$' THEN string_to_array(group_code, '.')::int[]
          WHEN coa_code LIKE '4.%' THEN ARRAY[4]
          ELSE ARRAY[999]
        END ASC,
        group_id ASC NULLS LAST,
        string_to_array(coa_code, '.')::int[] ASC;
    `
    : `
      SELECT
        cg.id AS group_id,
        cg.code AS group_code,
        COALESCE(cg.name, 'Lain-lain') AS group_name,
        c.id AS coa_id,
        c.code AS coa_code,
        c.name AS coa_name
      FROM coas c
      LEFT JOIN coa_groups cg ON c.group_id = cg.id
      WHERE c.is_active = true
        AND ${matrixCoaFilter}
      ORDER BY
        CASE
          WHEN cg.code ~ '^[0-9]+(\\.[0-9]+)*$' THEN string_to_array(cg.code, '.')::int[]
          WHEN c.code LIKE '4.%' THEN ARRAY[4]
          ELSE ARRAY[999]
        END ASC,
        cg.id ASC NULLS LAST,
        string_to_array(c.code, '.')::int[] ASC;
    `;

  // 5. Daftar seluruh unit aktif sesuai cakupan akses (dipakai saat hideEmpty = false)
  const allUnitsSql = `
    SELECT
      cmp.id AS company_id,
      cmp.code AS company_code,
      cmp.name AS company_name,
      og.id AS group_id,
      COALESCE(og.name, 'Tanpa Instalasi') AS group_name,
      u.id AS unit_id,
      u.code AS unit_code,
      u.name AS unit_name,
      u.classification
    FROM units u
    JOIN companies cmp ON u.company_id = cmp.id
    LEFT JOIN org_groups og ON u.group_id = og.id
    WHERE u.is_active = TRUE
      AND ($1::int[] IS NULL OR cmp.id = ANY($1::int[]))
      AND ($2::int[] IS NULL OR og.id = ANY($2::int[]))
      AND ($3::int[] IS NULL OR u.id = ANY($3::int[]))
    ORDER BY cmp.id ASC, COALESCE(og.name, 'ZZZ') ASC, COALESCE(u.order_no, 0) ASC, COALESCE(u.code, 'ZZZ') ASC, u.name ASC;
  `;

  const params = [
    periodYear,
    companyIds && companyIds.length > 0 ? companyIds : null,
    groupIds && groupIds.length > 0 ? groupIds : null,
    accessibleUnitIds,
    basis || 'net',
  ];

  const deprParams = [
    periodYear,
    companyIds && companyIds.length > 0 ? companyIds : null,
    groupIds && groupIds.length > 0 ? groupIds : null,
    accessibleUnitIds,
  ];

  const unitScopeParams = [
    companyIds && companyIds.length > 0 ? companyIds : null,
    groupIds && groupIds.length > 0 ? groupIds : null,
    accessibleUnitIds,
  ];

  const [cellsRes, totalsRes, deprRes, colsRes, allUnitsRes] = await Promise.all([
    client.query(matrixSql, params),
    client.query(subtotalSql, params),
    client.query(deprSql, deprParams),
    client.query(columnsSql, hideEmpty ? deprParams : []),
    hideEmpty ? Promise.resolve({ rows: [] }) : client.query(allUnitsSql, unitScopeParams),
  ]);

  // Susun Kolom Terkelompok (Columns Header)
  const groupsMap = new Map();
  for (const col of colsRes.rows) {
    const gKey = col.group_id || 'null';
    if (!groupsMap.has(gKey)) {
      groupsMap.set(gKey, {
        group_id: col.group_id,
        group: col.group_name,
        coas: [],
      });
    }
    groupsMap.get(gKey).coas.push({
      id: col.coa_id,
      code: col.coa_code,
      name: col.coa_name,
    });
  }
  const columns = Array.from(groupsMap.values());

  // Ekstrak hasil penyusutan investasi
  let grandDeprTotal = 0;
  const compDeprMap = new Map();
  const instDeprMap = new Map();
  const unitDeprMap = new Map();

  for (const r of deprRes.rows) {
    const dVal = r.depreciation_total !== null ? Number(r.depreciation_total) : 0;
    const gComp = Number(r.g_comp);
    const gInst = Number(r.g_inst);
    const gUnit = Number(r.g_unit);
    if (gComp === 1 && gInst === 1 && gUnit === 1) {
      grandDeprTotal = dVal;
    } else if (gComp === 0 && gInst === 1 && gUnit === 1) {
      compDeprMap.set(r.company_id, dVal);
    } else if (gComp === 0 && gInst === 0 && gUnit === 1) {
      instDeprMap.set(`${r.company_id}_${r.group_id ?? 'NULL'}`, dVal);
    } else if (gComp === 0 && gInst === 0 && gUnit === 0) {
      unitDeprMap.set(r.unit_id, dVal);
    }
  }

  // Susun Peta Subtotal SQL
  const grandTotal = {
    values: {},
    group_totals: {},
    total: 0,
    total_submitted: 0,
    cut_total: 0,
    total_net: 0,
    depreciation_total: grandDeprTotal,
  };
  const compSubtotalsMap = new Map();
  const instSubtotalsMap = new Map();
  const unitTotalsMap = new Map();

  for (const r of totalsRes.rows) {
    const amountVal = r.amount !== null ? Number(r.amount) : 0;
    const subVal = r.total_submitted !== null ? Number(r.total_submitted) : 0;
    const cutVal = r.cut_total !== null ? Number(r.cut_total) : 0;
    const netVal = r.total_net !== null ? Number(r.total_net) : 0;
    const gComp = Number(r.g_comp);
    const gInst = Number(r.g_inst);
    const gUnit = Number(r.g_unit);
    const gCoaGrp = Number(r.g_coagrp);
    const gCoa = Number(r.g_coa);

    if (gComp === 1 && gInst === 1 && gUnit === 1) {
      if (gCoa === 0) grandTotal.values[r.coa_code] = amountVal;
      else if (gCoaGrp === 0) grandTotal.group_totals[r.coa_group_name] = amountVal;
      else {
        grandTotal.total = amountVal;
        grandTotal.total_submitted = subVal;
        grandTotal.cut_total = cutVal;
        grandTotal.total_net = netVal;
      }
    } else if (gComp === 0 && gInst === 1 && gUnit === 1) {
      if (!compSubtotalsMap.has(r.company_id)) {
        compSubtotalsMap.set(r.company_id, {
          values: {},
          group_totals: {},
          total: 0,
          total_submitted: 0,
          cut_total: 0,
          total_net: 0,
          depreciation_total: compDeprMap.get(r.company_id) || 0,
        });
      }
      const cs = compSubtotalsMap.get(r.company_id);
      if (gCoa === 0) cs.values[r.coa_code] = amountVal;
      else if (gCoaGrp === 0) cs.group_totals[r.coa_group_name] = amountVal;
      else {
        cs.total = amountVal;
        cs.total_submitted = subVal;
        cs.cut_total = cutVal;
        cs.total_net = netVal;
      }
    } else if (gComp === 0 && gInst === 0 && gUnit === 1) {
      const instKey = `${r.company_id}_${r.group_id ?? 'NULL'}`;
      if (!instSubtotalsMap.has(instKey)) {
        instSubtotalsMap.set(instKey, {
          values: {},
          group_totals: {},
          total: 0,
          total_submitted: 0,
          cut_total: 0,
          total_net: 0,
          depreciation_total: instDeprMap.get(instKey) || 0,
        });
      }
      const is = instSubtotalsMap.get(instKey);
      if (gCoa === 0) is.values[r.coa_code] = amountVal;
      else if (gCoaGrp === 0) is.group_totals[r.coa_group_name] = amountVal;
      else {
        is.total = amountVal;
        is.total_submitted = subVal;
        is.cut_total = cutVal;
        is.total_net = netVal;
      }
    } else if (gComp === 0 && gInst === 0 && gUnit === 0) {
      unitTotalsMap.set(r.unit_id, {
        total_submitted: subVal,
        cut_total: cutVal,
        total_net: netVal,
        depreciation_total: unitDeprMap.get(r.unit_id) || 0,
      });
    }
  }

  // Susun Hierarki Matriks Baris (Perusahaan -> Instalasi -> Unit)
  const companiesMap = new Map();

  const ensureUnitNode = (row) => {
    if (!companiesMap.has(row.company_id)) {
      companiesMap.set(row.company_id, {
        code: row.company_code,
        name: row.company_name,
        instalasi: [],
        subtotal: compSubtotalsMap.get(row.company_id) || {
          values: {},
          group_totals: {},
          total: 0,
          total_submitted: 0,
          cut_total: 0,
          total_net: 0,
          depreciation_total: compDeprMap.get(row.company_id) || 0,
        },
      });
    }

    const comp = companiesMap.get(row.company_id);
    let instObj = comp.instalasi.find((i) => i.group_id === row.group_id);
    if (!instObj) {
      const instKey = `${row.company_id}_${row.group_id ?? 'NULL'}`;
      instObj = {
        name: row.group_name,
        group_id: row.group_id,
        units: [],
        subtotal: instSubtotalsMap.get(instKey) || {
          values: {},
          group_totals: {},
          total: 0,
          total_submitted: 0,
          cut_total: 0,
          total_net: 0,
          depreciation_total: instDeprMap.get(instKey) || 0,
        },
      };
      comp.instalasi.push(instObj);
    }

    let unitObj = instObj.units.find((u) => u.unit_id === row.unit_id);
    if (!unitObj) {
      const uTotals = unitTotalsMap.get(row.unit_id) || {};
      unitObj = {
        unit_id: row.unit_id,
        code: row.unit_code,
        name: row.unit_name,
        classification: row.classification || '—',
        values: {},
        group_totals: {},
        total: 0,
        total_submitted: uTotals.total_submitted !== undefined ? uTotals.total_submitted : 0,
        cut_total: uTotals.cut_total !== undefined ? uTotals.cut_total : 0,
        total_net: uTotals.total_net !== undefined ? uTotals.total_net : 0,
        depreciation_total: unitDeprMap.get(row.unit_id) || 0,
      };
      instObj.units.push(unitObj);
    }
    return unitObj;
  };

  // Saat hideEmpty = false, tampilkan seluruh unit aktif sesuai hak akses (yang kosong bernilai 0)
  for (const unitRow of allUnitsRes.rows) {
    ensureUnitNode(unitRow);
  }

  for (const row of cellsRes.rows) {
    const unitObj = ensureUnitNode(row);
    unitObj.values[row.coa_code] = Number(row.amount);
    unitObj.group_totals[row.coa_group_name] =
      (unitObj.group_totals[row.coa_group_name] || 0) + Number(row.amount);
    unitObj.total += Number(row.amount);
  }

  return {
    period_year: periodYear,
    basis,
    columns,
    companies: Array.from(companiesMap.values()),
    grand_total: grandTotal,
  };
};

/**
 * 5. Cek item/baris anggaran yang belum ditentukan COA-nya pada cakupan periode & filter laporan.
 * Mencakup:
 *  - new_item_requests yang assigned_coa_id IS NULL dan status IN ('DRAFT', 'MENUNGGU_COA')
 *  - expense_lines yang items.coa_id IS NULL
 *  - investment_lines yang COALESCE(il.coa_id, ic.depreciation_coa_id) IS NULL
 */
const getPendingCoaSummary = async (filters = {}, accessibleUnitIds = null, client = db) => {
  if (accessibleUnitIds !== null && accessibleUnitIds.length === 0) {
    return {
      has_unassigned_coa: false,
      total_count: 0,
      new_item_requests_count: 0,
      expense_lines_count: 0,
      investment_lines_count: 0,
      items: [],
    };
  }

  const {
    period_id = null,
    period_year = null,
    company_id = null,
    company_ids = null,
    company_code = null,
    unit_id = null,
  } = filters;

  const normCompanyCode =
    company_code && String(company_code).trim().toUpperCase() !== 'ALL'
      ? String(company_code).trim().toUpperCase()
      : null;

  const normCompanyIds = Array.isArray(company_ids) && company_ids.length > 0 ? company_ids : null;

  const sql = `
    WITH pending_all AS (
      -- 1. Permintaan barang baru yang belum ditentukan COA
      SELECT
        'NEW_ITEM_REQUEST'::varchar AS source,
        nir.id AS record_id,
        cmp.code AS company_code,
        u.code AS unit_code,
        u.name AS unit_name,
        nir.name AS item_name,
        nir.status AS status,
        nir.amount::bigint AS amount
      FROM new_item_requests nir
      JOIN budget_docs bd ON nir.doc_id = bd.id
      JOIN periods p ON bd.period_id = p.id
      JOIN units u ON nir.unit_id = u.id
      JOIN companies cmp ON u.company_id = cmp.id
      WHERE nir.assigned_coa_id IS NULL
        AND nir.status IN ('DRAFT', 'MENUNGGU_COA')
        AND ($1::int IS NULL OR bd.period_id = $1)
        AND ($2::int IS NULL OR p.year = $2)
        AND ($3::int IS NULL OR cmp.id = $3)
        AND ($4::int[] IS NULL OR cmp.id = ANY($4::int[]))
        AND ($5::varchar IS NULL OR UPPER(cmp.code) = $5)
        AND ($6::int[] IS NULL OR u.id = ANY($6::int[]))
        AND ($7::int IS NULL OR u.id = $7)

      UNION ALL

      -- 2. Baris Anggaran Biaya yang master barangnya belum memiliki COA
      SELECT
        'EXPENSE_LINE'::varchar AS source,
        el.id AS record_id,
        cmp.code AS company_code,
        u.code AS unit_code,
        u.name AS unit_name,
        it.name AS item_name,
        bd.status AS status,
        COALESCE(el.approved_amount, el.amount)::bigint AS amount
      FROM expense_lines el
      JOIN budget_docs bd ON el.doc_id = bd.id
      JOIN periods p ON bd.period_id = p.id
      JOIN units u ON bd.unit_id = u.id
      JOIN companies cmp ON u.company_id = cmp.id
      JOIN items it ON el.item_id = it.id
      WHERE bd.type = 'BIAYA'
        AND it.coa_id IS NULL
        AND ($1::int IS NULL OR bd.period_id = $1)
        AND ($2::int IS NULL OR p.year = $2)
        AND ($3::int IS NULL OR cmp.id = $3)
        AND ($4::int[] IS NULL OR cmp.id = ANY($4::int[]))
        AND ($5::varchar IS NULL OR UPPER(cmp.code) = $5)
        AND ($6::int[] IS NULL OR u.id = ANY($6::int[]))
        AND ($7::int IS NULL OR u.id = $7)

      UNION ALL

      -- 3. Baris Anggaran Investasi yang belum memiliki COA penyusutan
      SELECT
        'INVESTMENT_LINE'::varchar AS source,
        il.id AS record_id,
        cmp.code AS company_code,
        u.code AS unit_code,
        u.name AS unit_name,
        il.name AS item_name,
        bd.status AS status,
        COALESCE(il.approved_amount, il.amount)::bigint AS amount
      FROM investment_lines il
      JOIN budget_docs bd ON il.doc_id = bd.id
      JOIN periods p ON bd.period_id = p.id
      JOIN units u ON bd.unit_id = u.id
      JOIN companies cmp ON u.company_id = cmp.id
      LEFT JOIN investment_categories ic ON il.category_id = ic.id
      WHERE bd.type = 'INVESTASI'
        AND COALESCE(il.coa_id, ic.depreciation_coa_id) IS NULL
        AND ($1::int IS NULL OR bd.period_id = $1)
        AND ($2::int IS NULL OR p.year = $2)
        AND ($3::int IS NULL OR cmp.id = $3)
        AND ($4::int[] IS NULL OR cmp.id = ANY($4::int[]))
        AND ($5::varchar IS NULL OR UPPER(cmp.code) = $5)
        AND ($6::int[] IS NULL OR u.id = ANY($6::int[]))
        AND ($7::int IS NULL OR u.id = $7)
    )
    SELECT
      COUNT(*)::int AS total_count,
      COUNT(*) FILTER (WHERE source = 'NEW_ITEM_REQUEST')::int AS new_item_requests_count,
      COUNT(*) FILTER (WHERE source = 'EXPENSE_LINE')::int AS expense_lines_count,
      COUNT(*) FILTER (WHERE source = 'INVESTMENT_LINE')::int AS investment_lines_count,
      COALESCE(
        (
          SELECT JSON_AGG(sub)
          FROM (
            SELECT source, record_id AS id, company_code, unit_code, unit_name, item_name, status, amount
            FROM pending_all
            ORDER BY company_code ASC, unit_code ASC NULLS LAST, record_id ASC
            LIMIT 10
          ) sub
        ),
        '[]'::json
      ) AS items
    FROM pending_all;
  `;

  const params = [
    period_id ? parseInt(period_id, 10) : null,
    period_year ? parseInt(period_year, 10) : null,
    company_id ? parseInt(company_id, 10) : null,
    normCompanyIds,
    normCompanyCode,
    accessibleUnitIds,
    unit_id ? parseInt(unit_id, 10) : null,
  ];

  const res = await client.query(sql, params);
  const row = res.rows[0] || {
    total_count: 0,
    new_item_requests_count: 0,
    expense_lines_count: 0,
    investment_lines_count: 0,
    items: [],
  };

  const totalCount = Number(row.total_count) || 0;
  return {
    has_unassigned_coa: totalCount > 0,
    total_count: totalCount,
    new_item_requests_count: Number(row.new_item_requests_count) || 0,
    expense_lines_count: Number(row.expense_lines_count) || 0,
    investment_lines_count: Number(row.investment_lines_count) || 0,
    items: Array.isArray(row.items)
      ? row.items.map((it) => ({ ...it, amount: Number(it.amount) || 0 }))
      : [],
  };
};

module.exports = {
  getExpenseByCoa,
  findCoaSummaryById,
  getExpenseByCoaDetails,
  getInvestmentSummary,
  getConsolidatedReport,
  getMatrixReport,
  getPendingCoaSummary,
};
