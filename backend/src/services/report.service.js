const reportRepository = require('../repositories/report.repository');
const userRepository = require('../repositories/user.repository');

/**
 * Service Laporan Anggaran & Konsolidasi (Fase 7)
 */

async function resolveAccessibleUnitIds(user) {
  if (!user) return [];
  if (user.role === 'akuntansi') return null; // Akses penuh
  if (Array.isArray(user.unit_ids)) return user.unit_ids;
  if (Array.isArray(user.units)) return user.units.map((u) => u.id || u.unit_id);
  if (user.id) {
    const userUnits = await userRepository.getUserUnits(user.id);
    return userUnits.map((u) => u.unit_id);
  }
  return [];
}

function parseIdsArray(val) {
  if (!val) return null;
  if (Array.isArray(val)) return val.map((v) => parseInt(v, 10)).filter(Boolean);
  if (typeof val === 'string') {
    return val
      .split(',')
      .map((v) => parseInt(v.trim(), 10))
      .filter(Boolean);
  }
  return [parseInt(val, 10)].filter(Boolean);
}

function parseBasis(val) {
  if (!val) return 'net';
  const normalized = String(val).trim().toLowerCase();
  if (normalized !== 'net' && normalized !== 'submitted') {
    const error = new Error('Parameter basis harus bernilai "net" atau "submitted"');
    error.status = 400;
    error.statusCode = 400;
    throw error;
  }
  return normalized;
}

function parseOptionalPositiveInt(val, label) {
  if (val === undefined || val === null || String(val).trim() === '') return null;
  const str = String(val).trim();
  if (!/^\d+$/.test(str)) {
    const error = new Error(`Parameter ${label} harus berupa bilangan bulat positif.`);
    error.status = 400;
    error.statusCode = 400;
    throw error;
  }
  const num = parseInt(str, 10);
  if (num <= 0) {
    const error = new Error(`Parameter ${label} harus lebih besar dari 0.`);
    error.status = 400;
    error.statusCode = 400;
    throw error;
  }
  return num;
}

/**
 * 1. GET /api/reports/expense-by-coa
 */
const getExpenseByCoa = async (query = {}, user = null) => {
  const accessibleUnitIds = await resolveAccessibleUnitIds(user);
  const rows = await reportRepository.getExpenseByCoa(query, accessibleUnitIds);

  return rows.map((r) => ({
    coa_id: r.coa_id,
    coa_code: r.coa_code,
    coa_name: r.coa_name,
    group_id: r.group_id,
    group_code: r.group_code || null,
    group_name: r.group_name || null,
    submitted_amount: Number(r.submitted_amount) || 0,
    cut_amount: Number(r.cut_amount) || 0,
    amount: r.amount !== null ? Number(r.amount) : 0,
    realisasi: r.realisasi !== null && r.realisasi !== undefined ? Number(r.realisasi) : null,
    usage_percent:
      r.usage_percent !== null && r.usage_percent !== undefined ? Number(r.usage_percent) : null,
    line_count: Number(r.line_count) || 0,
  }));
};

/**
 * 1b. GET /api/reports/expense-by-coa/:coaId/details
 */
const getExpenseByCoaDetails = async (coaIdParam, query = {}, user = null) => {
  const coaId = parseOptionalPositiveInt(coaIdParam, 'coa_id');
  if (!coaId) {
    const error = new Error('ID COA wajib berupa bilangan bulat positif.');
    error.status = 400;
    error.statusCode = 400;
    throw error;
  }

  const normalizedFilters = {
    period_id: parseOptionalPositiveInt(query.period_id, 'period_id'),
    period_year: parseOptionalPositiveInt(query.period_year, 'period_year'),
    unit_id: parseOptionalPositiveInt(query.unit_id, 'unit_id'),
    company_id: parseOptionalPositiveInt(query.company_id, 'company_id'),
    company_code: query.company_code,
  };

  const coa = await reportRepository.findCoaSummaryById(coaId);
  if (!coa) {
    const error = new Error('Akun COA tidak ditemukan.');
    error.status = 404;
    error.statusCode = 404;
    throw error;
  }

  const accessibleUnitIds = await resolveAccessibleUnitIds(user);
  const rows = await reportRepository.getExpenseByCoaDetails(
    coaId,
    normalizedFilters,
    accessibleUnitIds
  );

  let totalSubmitted = 0;
  let totalCut = 0;
  let totalEffective = 0;

  const lines = rows.map((r) => {
    const submitted = Number(r.submitted_amount) || 0;
    const cut = Number(r.cut_amount) || 0;
    const effective = Number(r.amount) || 0;
    totalSubmitted += submitted;
    totalCut += cut;
    totalEffective += effective;

    return {
      line_id: r.line_id,
      doc_id: r.doc_id,
      doc_status: r.doc_status,
      company_code: r.company_code,
      company_name: r.company_name,
      unit_id: r.unit_id,
      unit_code: r.unit_code || null,
      unit_name: r.unit_name,
      item_id: r.item_id,
      item_code: r.item_code || null,
      item_name: r.item_name,
      uom: r.uom || null,
      qty: Number(r.qty) || 0,
      price: Number(r.price) || 0,
      note: r.note || null,
      submitted_amount: submitted,
      cut_amount: cut,
      amount: effective,
      cut_reason: r.cut_reason || null,
    };
  });

  return {
    coa: {
      coa_id: coa.coa_id,
      coa_code: coa.coa_code,
      coa_name: coa.coa_name,
      group_id: coa.group_id || null,
      group_code: coa.group_code || null,
      group_name: coa.group_name || null,
    },
    lines,
    totals: {
      line_count: lines.length,
      submitted_amount: totalSubmitted,
      cut_amount: totalCut,
      amount: totalEffective,
    },
  };
};

/**
 * 2. GET /api/reports/investment-summary
 */
const getInvestmentSummary = async (query = {}, user = null) => {
  const accessibleUnitIds = await resolveAccessibleUnitIds(user);
  const rows = await reportRepository.getInvestmentSummary(query, accessibleUnitIds);

  return rows.map((r) => ({
    ...r,
    count: Number(r.count) || 0,
    amount: r.amount !== null ? Number(r.amount) : null,
    depreciation_amount: r.depreciation_amount !== null ? Number(r.depreciation_amount) : null,
  }));
};

/**
 * 3. GET /api/reports/consolidated
 */
const getConsolidated = async (query = {}, user = null) => {
  const accessibleUnitIds = await resolveAccessibleUnitIds(user);
  const periodYear = query.period_year ? parseInt(query.period_year, 10) : 2027;
  const companyIds = parseIdsArray(query.company_ids);
  const type = query.type ? String(query.type).toUpperCase() : 'ALL';
  const targetUnitId = query.unit_id ? parseInt(query.unit_id, 10) : null;
  const basis = parseBasis(query.basis);

  const result = await reportRepository.getConsolidatedReport(
    periodYear,
    companyIds,
    type,
    targetUnitId,
    accessibleUnitIds,
    basis
  );

  return result;
};

/**
 * 4. GET /api/reports/matrix
 */
const getMatrix = async (query = {}, user = null) => {
  const accessibleUnitIds = await resolveAccessibleUnitIds(user);
  const periodYear = query.period_year ? parseInt(query.period_year, 10) : 2027;
  const companyIds = parseIdsArray(query.company_ids);
  const groupIds = parseIdsArray(query.group_ids);
  const basis = parseBasis(query.basis);

  // Default hide_empty = false agar seluruh unit aktif dan COA biaya tampil (sel kosong = 0)
  const hideEmpty = query.hide_empty === 'true' || query.hide_empty === true;

  const result = await reportRepository.getMatrixReport(
    periodYear,
    companyIds,
    groupIds,
    hideEmpty,
    accessibleUnitIds,
    basis
  );

  return result;
};

/**
 * 5. GET /api/reports/pending-coa
 * Mengecek apakah masih ada item/baris anggaran tanpa COA yang memblokir ekspor laporan.
 */
const getPendingCoa = async (query = {}, user = null) => {
  const accessibleUnitIds = await resolveAccessibleUnitIds(user);

  const filters = {
    period_id: parseOptionalPositiveInt(query.period_id, 'period_id'),
    period_year: parseOptionalPositiveInt(query.period_year, 'period_year'),
    company_id: parseOptionalPositiveInt(query.company_id, 'company_id'),
    company_ids: parseIdsArray(query.company_ids),
    company_code: query.company_code,
    unit_id: parseOptionalPositiveInt(query.unit_id, 'unit_id'),
  };

  return await reportRepository.getPendingCoaSummary(filters, accessibleUnitIds);
};

module.exports = {
  getExpenseByCoa,
  getExpenseByCoaDetails,
  getInvestmentSummary,
  getConsolidated,
  getMatrix,
  getPendingCoa,
};
