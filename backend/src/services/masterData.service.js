const db = require('../../db');
const itemRepository = require('../repositories/item.repository');
const coaRepository = require('../repositories/coa.repository');
const investmentCategoryRepository = require('../repositories/investmentCategory.repository');
const unitRepository = require('../repositories/unit.repository');
const userRepository = require('../repositories/user.repository');
const referenceRepository = require('../repositories/reference.repository');
const auditService = require('./audit.service');
const expenseBudgetService = require('./expenseBudget.service');

// --- ITEMS ---
const listItems = async (params) => {
  return await itemRepository.findAll(params);
};

const getItemDetail = async (id) => {
  const item = await itemRepository.findById(id);
  if (!item) {
    const error = new Error('Barang tidak ditemukan');
    error.status = 404;
    throw error;
  }
  return item;
};

const createItem = async (data, actorId) => {
  const existing = await itemRepository.findByCode(data.code);
  if (existing) {
    const error = new Error(`Kode barang '${data.code}' sudah digunakan`);
    error.status = 422;
    throw error;
  }

  let createdId;
  const client = await db.pool.connect();
  try {
    await client.query('BEGIN');

    const newItem = await itemRepository.upsertItem(data, client);
    createdId = newItem.id;

    if (Array.isArray(data.prices) && data.prices.length > 0) {
      for (const p of data.prices) {
        const compRes = await client.query(
          'SELECT id, code FROM companies WHERE UPPER(code) = UPPER($1)',
          [String(p.company_code).trim()]
        );
        if (compRes.rows.length === 0) {
          const error = new Error(`Perusahaan '${p.company_code}' tidak terdaftar`);
          error.status = 422;
          throw error;
        }
        const company = compRes.rows[0];
        const newPrice = Math.round(Number(p.price) || 0);

        await itemRepository.upsertPrice(newItem.id, company.id, newPrice, actorId, client);
        await itemRepository.recordPriceHistory(
          newItem.id,
          company.id,
          0,
          newPrice,
          'manual',
          actorId,
          client
        );
      }
    }

    await auditService.log(actorId, 'items', newItem.id, 'create_item', null, data, client);
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }

  return await itemRepository.findById(createdId);
};

const updateItem = async (id, data, actorId) => {
  const existing = await itemRepository.findById(id);
  if (!existing) {
    const error = new Error('Barang tidak ditemukan');
    error.status = 404;
    throw error;
  }

  const client = await db.pool.connect();
  try {
    await client.query('BEGIN');

    const updated = await itemRepository.upsertItem(
      {
        ...existing,
        ...data,
        code: existing.code, // Kode tidak diubah
      },
      client
    );

    if (Array.isArray(data.prices) && data.prices.length > 0) {
      const changedCompanyIds = new Set();
      for (const p of data.prices) {
        const compRes = await client.query(
          'SELECT id, code FROM companies WHERE UPPER(code) = UPPER($1)',
          [String(p.company_code).trim()]
        );
        if (compRes.rows.length === 0) {
          const error = new Error(`Perusahaan '${p.company_code}' tidak terdaftar`);
          error.status = 422;
          throw error;
        }
        const company = compRes.rows[0];
        const newPrice = Math.round(Number(p.price) || 0);

        const oldPriceRes = await client.query(
          'SELECT price FROM item_prices WHERE item_id = $1 AND company_id = $2',
          [id, company.id]
        );
        const oldPrice = oldPriceRes.rows.length > 0 ? Number(oldPriceRes.rows[0].price) : 0;

        if (oldPrice !== newPrice) {
          await itemRepository.upsertPrice(id, company.id, newPrice, actorId, client);
          await itemRepository.recordPriceHistory(
            id,
            company.id,
            oldPrice,
            newPrice,
            'manual',
            actorId,
            client
          );
          if (newPrice > 0) {
            changedCompanyIds.add(company.id);
          }
        }
      }

      for (const companyId of changedCompanyIds) {
        await expenseBudgetService.syncDraftDocsForItems(companyId, [id], actorId, client);
      }
    }

    await auditService.log(actorId, 'items', id, 'update_item', existing, updated, client);
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }

  return await itemRepository.findById(id);
};

const updateItemPrices = async (id, pricesData, actorId) => {
  const existing = await itemRepository.findById(id);
  if (!existing) {
    const error = new Error('Barang tidak ditemukan');
    error.status = 404;
    throw error;
  }

  if (!Array.isArray(pricesData) || pricesData.length === 0) {
    const error = new Error('Data harga (prices) harus berupa array yang tidak kosong');
    error.status = 400;
    throw error;
  }

  const client = await db.pool.connect();
  try {
    await client.query('BEGIN');

    const changedCompanyIds = new Set();
    for (const p of pricesData) {
      const compCode = String(p.company_code || '').trim();
      const compRes = await client.query(
        'SELECT id, code FROM companies WHERE UPPER(code) = UPPER($1)',
        [compCode]
      );
      if (compRes.rows.length === 0) {
        const error = new Error(`Perusahaan '${compCode}' tidak terdaftar`);
        error.status = 422;
        throw error;
      }
      const company = compRes.rows[0];

      const oldPriceRes = await client.query(
        'SELECT price FROM item_prices WHERE item_id = $1 AND company_id = $2',
        [id, company.id]
      );
      const oldPrice = oldPriceRes.rows.length > 0 ? Number(oldPriceRes.rows[0].price) : 0;
      const newPrice = Math.round(Number(p.price) || 0);

      if (oldPrice !== newPrice) {
        await itemRepository.upsertPrice(id, company.id, newPrice, actorId, client);
        await itemRepository.recordPriceHistory(
          id,
          company.id,
          oldPrice,
          newPrice,
          'manual',
          actorId,
          client
        );
        if (newPrice > 0) {
          changedCompanyIds.add(company.id);
        }
      }
    }

    for (const companyId of changedCompanyIds) {
      await expenseBudgetService.syncDraftDocsForItems(companyId, [id], actorId, client);
    }

    await auditService.log(actorId, 'items', id, 'update_item_prices', null, pricesData, client);
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }

  return await itemRepository.findById(id);
};

const updateItemStatus = async (id, isActive, actorId) => {
  const existing = await itemRepository.findById(id);
  if (!existing) {
    const error = new Error('Barang tidak ditemukan');
    error.status = 404;
    throw error;
  }

  const updated = await itemRepository.updateStatus(id, isActive);
  await auditService.log(
    actorId,
    'items',
    id,
    isActive ? 'activate_item' : 'deactivate_item',
    { is_active: existing.is_active },
    { is_active: updated.is_active }
  );
  return updated;
};

// --- COAS ---
const listCoas = async (params) => {
  return await coaRepository.findAll(params);
};

const getCoaDetail = async (id) => {
  const coa = await coaRepository.findById(id);
  if (!coa) {
    const error = new Error('COA tidak ditemukan');
    error.status = 404;
    throw error;
  }
  return coa;
};

const createCoa = async (data, actorId) => {
  const existing = await coaRepository.findByCode(data.code);
  if (existing) {
    const error = new Error(`Kode COA '${data.code}' sudah terdaftar`);
    error.status = 422;
    throw error;
  }

  const newCoa = await coaRepository.upsertCoa(data);
  await auditService.log(actorId, 'coas', newCoa.id, 'create_coa', null, data);
  return newCoa;
};

const updateCoa = async (id, data, actorId) => {
  const existing = await coaRepository.findById(id);
  if (!existing) {
    const error = new Error('COA tidak ditemukan');
    error.status = 404;
    throw error;
  }

  const updated = await coaRepository.upsertCoa({
    ...existing,
    ...data,
    code: existing.code,
  });
  await auditService.log(actorId, 'coas', id, 'update_coa', existing, updated);
  return updated;
};

const listCoaGroups = async () => {
  return await coaRepository.findGroupsWithCounts();
};

const createCoaGroup = async (data, actorId) => {
  const code = String(data?.code || '').trim();
  const name = String(data?.name || '').trim();

  if (!code) {
    const error = new Error('Kode kategori biaya wajib diisi');
    error.status = 422;
    throw error;
  }
  if (code.length > 50) {
    const error = new Error('Kode kategori biaya maksimal 50 karakter');
    error.status = 422;
    throw error;
  }
  if (!name) {
    const error = new Error('Nama kategori biaya wajib diisi');
    error.status = 422;
    throw error;
  }
  if (name.length > 255) {
    const error = new Error('Nama kategori biaya maksimal 255 karakter');
    error.status = 422;
    throw error;
  }

  const client = await db.pool.connect();
  try {
    await client.query('BEGIN');

    const dup = await coaRepository.findGroupByCode(code, client);
    if (dup) {
      const error = new Error(`Kode kategori biaya "${code}" sudah terdaftar`);
      error.status = 409;
      throw error;
    }

    const created = await coaRepository.createGroup({ code, name, created_by: actorId }, client);
    await auditService.log(
      actorId,
      'coa_groups',
      created.id,
      'create_coa_group',
      null,
      created,
      client
    );

    await client.query('COMMIT');
    return created;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
};

const updateCoaGroup = async (id, data, actorId) => {
  const existing = await coaRepository.findGroupById(id);
  if (!existing) {
    const error = new Error('Kategori biaya tidak ditemukan');
    error.status = 404;
    throw error;
  }

  const nextCode = data?.code !== undefined ? String(data.code).trim() : existing.code;
  const nextName = data?.name !== undefined ? String(data.name).trim() : existing.name;

  if (!nextCode) {
    const error = new Error('Kode kategori biaya wajib diisi');
    error.status = 422;
    throw error;
  }
  if (nextCode.length > 50) {
    const error = new Error('Kode kategori biaya maksimal 50 karakter');
    error.status = 422;
    throw error;
  }
  if (!nextName) {
    const error = new Error('Nama kategori biaya wajib diisi');
    error.status = 422;
    throw error;
  }
  if (nextName.length > 255) {
    const error = new Error('Nama kategori biaya maksimal 255 karakter');
    error.status = 422;
    throw error;
  }

  const client = await db.pool.connect();
  try {
    await client.query('BEGIN');

    if (nextCode !== existing.code) {
      const dup = await coaRepository.findGroupByCode(nextCode, client);
      if (dup && dup.id !== existing.id) {
        const error = new Error(`Kode kategori biaya "${nextCode}" sudah digunakan kelompok lain`);
        error.status = 409;
        throw error;
      }
    }

    const updated = await coaRepository.updateGroup(
      existing.id,
      { code: nextCode, name: nextName },
      client
    );
    await auditService.log(
      actorId,
      'coa_groups',
      existing.id,
      'update_coa_group',
      existing,
      updated,
      client
    );

    await client.query('COMMIT');
    return updated;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
};

const deleteCoaGroup = async (id, actorId) => {
  const existing = await coaRepository.findGroupById(id);
  if (!existing) {
    const error = new Error('Kategori biaya tidak ditemukan');
    error.status = 404;
    throw error;
  }

  const client = await db.pool.connect();
  try {
    await client.query('BEGIN');

    const ref = await coaRepository.countGroupReferences(existing.id, client);
    if (ref.total > 0) {
      const error = new Error(
        `Kategori biaya "${existing.code} - ${existing.name}" tidak dapat dihapus permanen karena masih digunakan oleh ${ref.coas} akun COA. Pindahkan atau lepaskan akun COA terkait terlebih dahulu.`
      );
      error.status = 409;
      throw error;
    }

    await coaRepository.deleteGroup(existing.id, client);
    await auditService.log(
      actorId,
      'coa_groups',
      existing.id,
      'delete_coa_group',
      existing,
      null,
      client
    );

    await client.query('COMMIT');
    return {
      success: true,
      message: `Kategori biaya "${existing.code} - ${existing.name}" berhasil dihapus permanen.`,
    };
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
};

// --- INVESTMENT CATEGORIES ---
const listInvestmentCategories = async () => {
  return await investmentCategoryRepository.findAll();
};

const createInvestmentCategory = async (data, actorId) => {
  const name = String(data?.name || '').trim();
  const usefulLife = Number(data?.useful_life_months);
  const depCoaId =
    data?.depreciation_coa_id !== undefined &&
    data?.depreciation_coa_id !== null &&
    data?.depreciation_coa_id !== ''
      ? parseInt(data.depreciation_coa_id, 10)
      : null;

  if (!name) {
    const error = new Error('Nama kategori investasi wajib diisi');
    error.status = 422;
    throw error;
  }
  if (name.length > 100) {
    const error = new Error('Nama kategori investasi maksimal 100 karakter');
    error.status = 422;
    throw error;
  }
  if (!Number.isInteger(usefulLife) || usefulLife < 1) {
    const error = new Error('Masa manfaat harus berupa bilangan bulat minimal 1 bulan');
    error.status = 422;
    throw error;
  }
  if (depCoaId !== null) {
    if (isNaN(depCoaId)) {
      const error = new Error('Akun COA penyusutan tidak valid');
      error.status = 422;
      throw error;
    }
    const coa = await coaRepository.findById(depCoaId);
    if (!coa) {
      const error = new Error('Akun COA penyusutan tidak ditemukan');
      error.status = 422;
      throw error;
    }
  }

  const client = await db.pool.connect();
  try {
    await client.query('BEGIN');

    const dup = await investmentCategoryRepository.findByName(name, client);
    if (dup) {
      const error = new Error(`Kategori investasi "${name}" sudah terdaftar`);
      error.status = 409;
      throw error;
    }

    const created = await investmentCategoryRepository.create(
      {
        name,
        useful_life_months: usefulLife,
        depreciation_coa_id: depCoaId,
        created_by: actorId,
      },
      client
    );
    await auditService.log(
      actorId,
      'investment_categories',
      created.id,
      'create_investment_category',
      null,
      created,
      client
    );

    await client.query('COMMIT');
    return created;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
};

const updateInvestmentCategory = async (id, data, actorId) => {
  const existing = await investmentCategoryRepository.findById(id);
  if (!existing) {
    const error = new Error('Kategori investasi tidak ditemukan');
    error.status = 404;
    throw error;
  }

  const nextName = data?.name !== undefined ? String(data.name).trim() : existing.name;
  const nextUsefulLife =
    data?.useful_life_months !== undefined
      ? Number(data.useful_life_months)
      : existing.useful_life_months;
  const nextDepCoaId =
    data?.depreciation_coa_id === undefined
      ? existing.depreciation_coa_id
      : data.depreciation_coa_id === null || data.depreciation_coa_id === ''
        ? null
        : parseInt(data.depreciation_coa_id, 10);

  if (!nextName) {
    const error = new Error('Nama kategori investasi wajib diisi');
    error.status = 422;
    throw error;
  }
  if (nextName.length > 100) {
    const error = new Error('Nama kategori investasi maksimal 100 karakter');
    error.status = 422;
    throw error;
  }
  if (!Number.isInteger(nextUsefulLife) || nextUsefulLife < 1) {
    const error = new Error('Masa manfaat harus berupa bilangan bulat minimal 1 bulan');
    error.status = 422;
    throw error;
  }
  if (nextDepCoaId !== null) {
    if (isNaN(nextDepCoaId)) {
      const error = new Error('Akun COA penyusutan tidak valid');
      error.status = 422;
      throw error;
    }
    const coa = await coaRepository.findById(nextDepCoaId);
    if (!coa) {
      const error = new Error('Akun COA penyusutan tidak ditemukan');
      error.status = 422;
      throw error;
    }
  }

  const client = await db.pool.connect();
  try {
    await client.query('BEGIN');

    if (nextName.toUpperCase() !== existing.name.toUpperCase()) {
      const dup = await investmentCategoryRepository.findByName(nextName, client);
      if (dup && dup.id !== existing.id) {
        const error = new Error(`Kategori investasi "${nextName}" sudah terdaftar`);
        error.status = 409;
        throw error;
      }
    }

    const updated = await investmentCategoryRepository.update(
      existing.id,
      {
        name: nextName,
        useful_life_months: nextUsefulLife,
        depreciation_coa_id: nextDepCoaId,
      },
      client
    );
    await auditService.log(
      actorId,
      'investment_categories',
      existing.id,
      'update_investment_category',
      existing,
      updated,
      client
    );

    await client.query('COMMIT');
    return updated;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
};

const deleteInvestmentCategory = async (id, actorId) => {
  const existing = await investmentCategoryRepository.findById(id);
  if (!existing) {
    const error = new Error('Kategori investasi tidak ditemukan');
    error.status = 404;
    throw error;
  }

  const client = await db.pool.connect();
  try {
    await client.query('BEGIN');

    const ref = await investmentCategoryRepository.countReferences(existing.id, client);
    if (ref.total > 0) {
      const error = new Error(
        `Kategori investasi "${existing.name}" tidak dapat dihapus permanen karena masih digunakan pada ${ref.investment_lines} baris anggaran investasi.`
      );
      error.status = 409;
      throw error;
    }

    await investmentCategoryRepository.deleteCategory(existing.id, client);
    await auditService.log(
      actorId,
      'investment_categories',
      existing.id,
      'delete_investment_category',
      existing,
      null,
      client
    );

    await client.query('COMMIT');
    return {
      success: true,
      message: `Kategori investasi "${existing.name}" berhasil dihapus permanen.`,
    };
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
};

// --- UNITS ---
const listUnits = async (params = {}, user = null) => {
  const queryParams = { ...params };
  if (user && String(user.role || '').toLowerCase() !== 'akuntansi') {
    const userUnits = await userRepository.getUserUnits(user.id);
    queryParams.allowed_unit_ids = userUnits.map((u) => Number(u.unit_id));
  }
  return await unitRepository.findAll(queryParams);
};

const createUnit = async (data, actorId) => {
  const newUnit = await unitRepository.create(data);
  await auditService.log(actorId, 'units', newUnit.id, 'create_unit', null, data);
  return newUnit;
};

const updateUnit = async (id, data, actorId) => {
  const existing = await unitRepository.findById(id);
  if (!existing) {
    const error = new Error('Unit tidak ditemukan');
    error.status = 404;
    throw error;
  }

  const updated = await unitRepository.update(id, data);
  await auditService.log(actorId, 'units', id, 'update_unit', existing, updated);
  return updated;
};

// --- REFERENCE DATA ---
const getReferenceData = async () => {
  return await referenceRepository.getAllReferenceData();
};

// --- PRICE HISTORY ---
const getItemPriceHistory = async (itemId, companyId = null) => {
  const item = await itemRepository.findById(itemId);
  if (!item) {
    const error = new Error('Barang tidak ditemukan');
    error.status = 404;
    throw error;
  }
  return await itemRepository.getPriceHistory(itemId, companyId);
};

// --- DELETE OPERATIONS (SAFE DELETION WITH DEPENDENCY CHECK & AUDIT) ---
const deleteItem = async (id, actorId) => {
  const existing = await itemRepository.findById(id);
  if (!existing) {
    const error = new Error('Barang tidak ditemukan');
    error.status = 404;
    throw error;
  }

  const client = await db.pool.connect();
  try {
    await client.query('BEGIN');

    const ref = await itemRepository.countReferences(id, client);
    if (ref.total > 0) {
      const details = [];
      if (ref.expense_lines > 0) details.push(`${ref.expense_lines} baris anggaran biaya`);
      if (ref.journal_lines > 0) details.push(`${ref.journal_lines} baris jurnal realisasi`);
      if (ref.new_item_requests > 0) details.push(`${ref.new_item_requests} usulan barang baru`);

      const error = new Error(
        `Barang "${existing.name}" tidak dapat dihapus permanen karena sudah memiliki riwayat (${details.join(', ')}). Silakan nonaktifkan status barang agar tidak dapat dipilih lagi.`
      );
      error.status = 409;
      error.can_deactivate = true;
      throw error;
    }

    await itemRepository.deleteItem(id, client);
    await auditService.log(actorId, 'items', id, 'delete_item', existing, null, client);

    await client.query('COMMIT');
    return { success: true, message: `Barang "${existing.name}" berhasil dihapus permanen.` };
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
};

const deleteCoa = async (id, actorId) => {
  const existing = await coaRepository.findById(id);
  if (!existing) {
    const error = new Error('COA tidak ditemukan');
    error.status = 404;
    throw error;
  }

  const client = await db.pool.connect();
  try {
    await client.query('BEGIN');

    const ref = await coaRepository.countReferences(id, client);
    if (ref.total > 0) {
      const details = [];
      if (ref.items > 0) details.push(`${ref.items} master barang`);
      if (ref.investment_lines > 0)
        details.push(`${ref.investment_lines} baris anggaran investasi`);
      if (ref.categories > 0) details.push(`${ref.categories} kategori investasi`);
      if (ref.journal_lines > 0) details.push(`${ref.journal_lines} baris jurnal realisasi`);
      if (ref.new_item_requests > 0) details.push(`${ref.new_item_requests} usulan barang`);

      const error = new Error(
        `Akun COA "${existing.code} - ${existing.name}" tidak dapat dihapus permanen karena masih digunakan (${details.join(', ')}). Silakan nonaktifkan akun agar tidak dapat dipilih lagi.`
      );
      error.status = 409;
      error.can_deactivate = true;
      throw error;
    }

    await coaRepository.deleteCoa(id, client);
    await auditService.log(actorId, 'coas', id, 'delete_coa', existing, null, client);

    await client.query('COMMIT');
    return {
      success: true,
      message: `Akun COA "${existing.code} - ${existing.name}" berhasil dihapus permanen.`,
    };
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
};

const deleteUnit = async (id, actorId) => {
  const existing = await unitRepository.findById(id);
  if (!existing) {
    const error = new Error('Unit tidak ditemukan');
    error.status = 404;
    throw error;
  }

  const client = await db.pool.connect();
  try {
    await client.query('BEGIN');

    const ref = await unitRepository.countReferences(id, client);
    if (ref.total > 0) {
      const details = [];
      if (ref.budget_docs > 0) details.push(`${ref.budget_docs} dokumen anggaran`);
      if (ref.journal_lines > 0) details.push(`${ref.journal_lines} baris jurnal realisasi`);
      if (ref.user_units > 0) details.push(`${ref.user_units} penugasan pengguna`);
      if (ref.new_item_requests > 0) details.push(`${ref.new_item_requests} usulan barang`);

      const error = new Error(
        `Unit "${existing.code} - ${existing.name}" tidak dapat dihapus permanen karena masih digunakan (${details.join(', ')}). Silakan nonaktifkan unit agar tidak dapat dipilih lagi.`
      );
      error.status = 409;
      error.can_deactivate = true;
      throw error;
    }

    await unitRepository.deleteUnit(id, client);
    await auditService.log(actorId, 'units', id, 'delete_unit', existing, null, client);

    await client.query('COMMIT');
    return {
      success: true,
      message: `Unit "${existing.code} - ${existing.name}" berhasil dihapus permanen.`,
    };
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
};

// --- BULK DELETE MASTER DATA (SET-BASED, SKIP REFERENCED, TRANSACTIONAL + AUDIT) ---
const BULK_DELETE_CONFIG = {
  items: {
    table: 'items',
    auditEntity: 'items',
    auditAction: 'bulk_delete_items',
    label: 'barang',
    selectSql: (whereClause) => `
      SELECT
        i.id,
        i.code,
        i.name,
        COALESCE(el.cnt, 0)::int AS expense_lines,
        COALESCE(jl.cnt, 0)::int AS journal_lines,
        COALESCE(nir.cnt, 0)::int AS new_item_requests
      FROM items i
      LEFT JOIN (SELECT item_id, COUNT(*)::int AS cnt FROM expense_lines GROUP BY item_id) el ON el.item_id = i.id
      LEFT JOIN (SELECT item_id, COUNT(*)::int AS cnt FROM journal_lines WHERE item_id IS NOT NULL GROUP BY item_id) jl ON jl.item_id = i.id
      LEFT JOIN (SELECT item_id, COUNT(*)::int AS cnt FROM new_item_requests WHERE item_id IS NOT NULL GROUP BY item_id) nir ON nir.item_id = i.id
      ${whereClause ? `WHERE i.id = ANY($1::int[])` : ''}
      ORDER BY i.id ASC
    `,
    buildReason: (row) => {
      const details = [];
      if (row.expense_lines > 0) details.push(`${row.expense_lines} baris anggaran biaya`);
      if (row.journal_lines > 0) details.push(`${row.journal_lines} baris jurnal realisasi`);
      if (row.new_item_requests > 0) details.push(`${row.new_item_requests} usulan barang baru`);
      return details.length > 0 ? `masih digunakan (${details.join(', ')})` : null;
    },
  },
  coas: {
    table: 'coas',
    auditEntity: 'coas',
    auditAction: 'bulk_delete_coas',
    label: 'akun COA',
    selectSql: (whereClause) => `
      SELECT
        c.id,
        c.code,
        c.name,
        COALESCE(it.cnt, 0)::int AS items,
        COALESCE(il.cnt, 0)::int AS investment_lines,
        COALESCE(ic.cnt, 0)::int AS categories,
        COALESCE(jl.cnt, 0)::int AS journal_lines,
        COALESCE(nir.cnt, 0)::int AS new_item_requests
      FROM coas c
      LEFT JOIN (
        SELECT cid, COUNT(*)::int AS cnt FROM (
          SELECT id, coa_id AS cid FROM items WHERE coa_id IS NOT NULL
          UNION
          SELECT id, inventory_coa_id AS cid FROM items WHERE inventory_coa_id IS NOT NULL
        ) u GROUP BY cid
      ) it ON it.cid = c.id
      LEFT JOIN (SELECT coa_id, COUNT(*)::int AS cnt FROM investment_lines WHERE coa_id IS NOT NULL GROUP BY coa_id) il ON il.coa_id = c.id
      LEFT JOIN (SELECT depreciation_coa_id, COUNT(*)::int AS cnt FROM investment_categories WHERE depreciation_coa_id IS NOT NULL GROUP BY depreciation_coa_id) ic ON ic.depreciation_coa_id = c.id
      LEFT JOIN (SELECT coa_id, COUNT(*)::int AS cnt FROM journal_lines WHERE coa_id IS NOT NULL GROUP BY coa_id) jl ON jl.coa_id = c.id
      LEFT JOIN (SELECT assigned_coa_id, COUNT(*)::int AS cnt FROM new_item_requests WHERE assigned_coa_id IS NOT NULL GROUP BY assigned_coa_id) nir ON nir.assigned_coa_id = c.id
      ${whereClause ? `WHERE c.id = ANY($1::int[])` : ''}
      ORDER BY c.id ASC
    `,
    buildReason: (row) => {
      const details = [];
      if (row.items > 0) details.push(`${row.items} master barang`);
      if (row.investment_lines > 0)
        details.push(`${row.investment_lines} baris anggaran investasi`);
      if (row.categories > 0) details.push(`${row.categories} kategori investasi`);
      if (row.journal_lines > 0) details.push(`${row.journal_lines} baris jurnal realisasi`);
      if (row.new_item_requests > 0) details.push(`${row.new_item_requests} usulan barang`);
      return details.length > 0 ? `masih digunakan (${details.join(', ')})` : null;
    },
  },
  'coa-groups': {
    table: 'coa_groups',
    auditEntity: 'coa_groups',
    auditAction: 'bulk_delete_coa_groups',
    label: 'kategori biaya',
    selectSql: (whereClause) => `
      SELECT
        cg.id,
        cg.code,
        cg.name,
        COALESCE(c.cnt, 0)::int AS coas
      FROM coa_groups cg
      LEFT JOIN (SELECT group_id, COUNT(*)::int AS cnt FROM coas WHERE group_id IS NOT NULL GROUP BY group_id) c ON c.group_id = cg.id
      ${whereClause ? `WHERE cg.id = ANY($1::int[])` : ''}
      ORDER BY cg.id ASC
    `,
    buildReason: (row) => (row.coas > 0 ? `masih digunakan oleh ${row.coas} akun COA` : null),
  },
  'investment-categories': {
    table: 'investment_categories',
    auditEntity: 'investment_categories',
    auditAction: 'bulk_delete_investment_categories',
    label: 'kategori investasi',
    selectSql: (whereClause) => `
      SELECT
        ic.id,
        NULL::text AS code,
        ic.name,
        COALESCE(il.cnt, 0)::int AS investment_lines
      FROM investment_categories ic
      LEFT JOIN (SELECT category_id, COUNT(*)::int AS cnt FROM investment_lines WHERE category_id IS NOT NULL GROUP BY category_id) il ON il.category_id = ic.id
      ${whereClause ? `WHERE ic.id = ANY($1::int[])` : ''}
      ORDER BY ic.id ASC
    `,
    buildReason: (row) =>
      row.investment_lines > 0
        ? `masih digunakan pada ${row.investment_lines} baris anggaran investasi`
        : null,
  },
  units: {
    table: 'units',
    auditEntity: 'units',
    auditAction: 'bulk_delete_units',
    label: 'unit kerja',
    selectSql: (whereClause) => `
      SELECT
        u.id,
        u.code,
        u.name,
        COALESCE(bd.cnt, 0)::int AS budget_docs,
        COALESCE(jl.cnt, 0)::int AS journal_lines,
        COALESCE(uua.cnt, 0)::int AS user_units,
        COALESCE(nir.cnt, 0)::int AS new_item_requests
      FROM units u
      LEFT JOIN (SELECT unit_id, COUNT(*)::int AS cnt FROM budget_docs GROUP BY unit_id) bd ON bd.unit_id = u.id
      LEFT JOIN (SELECT unit_id, COUNT(*)::int AS cnt FROM journal_lines WHERE unit_id IS NOT NULL GROUP BY unit_id) jl ON jl.unit_id = u.id
      LEFT JOIN (SELECT unit_id, COUNT(*)::int AS cnt FROM user_unit_access GROUP BY unit_id) uua ON uua.unit_id = u.id
      LEFT JOIN (SELECT unit_id, COUNT(*)::int AS cnt FROM new_item_requests GROUP BY unit_id) nir ON nir.unit_id = u.id
      ${whereClause ? `WHERE u.id = ANY($1::int[])` : ''}
      ORDER BY u.id ASC
    `,
    buildReason: (row) => {
      const details = [];
      if (row.budget_docs > 0) details.push(`${row.budget_docs} dokumen anggaran`);
      if (row.journal_lines > 0) details.push(`${row.journal_lines} baris jurnal realisasi`);
      if (row.user_units > 0) details.push(`${row.user_units} penugasan pengguna`);
      if (row.new_item_requests > 0) details.push(`${row.new_item_requests} usulan barang`);
      return details.length > 0 ? `masih digunakan (${details.join(', ')})` : null;
    },
  },
};

const bulkDeleteMaster = async (entity, payload = {}, actorId) => {
  const normEntity = String(entity || '')
    .trim()
    .toLowerCase();
  const cfg = BULK_DELETE_CONFIG[normEntity];
  if (!cfg) {
    const error = new Error(
      `Jenis master data '${entity}' tidak valid. Pilihan: items, coas, coa-groups, investment-categories, units.`
    );
    error.status = 400;
    throw error;
  }

  const mode = String(payload?.mode || 'selected')
    .trim()
    .toLowerCase();
  if (mode !== 'selected' && mode !== 'all') {
    const error = new Error("Mode hapus harus bernilai 'selected' atau 'all'");
    error.status = 422;
    throw error;
  }

  let normalizedIds = [];
  if (mode === 'selected') {
    if (!Array.isArray(payload?.ids) || payload.ids.length === 0) {
      const error = new Error(`Pilih minimal 1 ${cfg.label} yang akan dihapus`);
      error.status = 422;
      throw error;
    }
    normalizedIds = [
      ...new Set(
        payload.ids.map((v) => parseInt(v, 10)).filter((n) => Number.isInteger(n) && n > 0)
      ),
    ];
    if (normalizedIds.length === 0) {
      const error = new Error('Daftar ID yang dipilih tidak valid');
      error.status = 422;
      throw error;
    }
  } else {
    const confirmText = String(payload?.confirm_text || '').trim();
    if (confirmText !== 'HAPUS SEMUA') {
      const error = new Error(
        'Untuk menghapus semua data, ketik persis "HAPUS SEMUA" pada kolom konfirmasi'
      );
      error.status = 422;
      throw error;
    }
  }

  const client = await db.pool.connect();
  try {
    await client.query('BEGIN');

    const rowsRes =
      mode === 'selected'
        ? await client.query(cfg.selectSql(true), [normalizedIds])
        : await client.query(cfg.selectSql(false));

    const rows = rowsRes.rows || [];
    const deletableIds = [];
    const skipped = [];

    for (const row of rows) {
      const reason = cfg.buildReason(row);
      if (reason) {
        skipped.push({
          id: row.id,
          code: row.code || null,
          name: row.name,
          reason,
        });
      } else {
        deletableIds.push(row.id);
      }
    }

    let deletedCount = 0;
    if (deletableIds.length > 0) {
      const delRes = await client.query(`DELETE FROM ${cfg.table} WHERE id = ANY($1::int[])`, [
        deletableIds,
      ]);
      deletedCount = delRes.rowCount ?? deletableIds.length;

      await auditService.log(
        actorId,
        cfg.auditEntity,
        null,
        cfg.auditAction,
        null,
        {
          mode,
          requested_count: rows.length,
          deleted_count: deletedCount,
          skipped_count: skipped.length,
          deleted_ids_sample: deletableIds.slice(0, 200),
        },
        client
      );
    }

    await client.query('COMMIT');

    let message;
    if (rows.length === 0) {
      message = `Tidak ada data ${cfg.label} untuk dihapus.`;
    } else if (deletedCount > 0 && skipped.length > 0) {
      message = `${deletedCount} ${cfg.label} berhasil dihapus permanen, ${skipped.length} dilewati karena masih digunakan.`;
    } else if (deletedCount > 0) {
      message = `${deletedCount} ${cfg.label} berhasil dihapus permanen.`;
    } else {
      message = `Tidak ada ${cfg.label} yang dapat dihapus karena seluruh ${skipped.length} data masih digunakan.`;
    }

    return {
      success: true,
      message,
      deleted_count: deletedCount,
      skipped_count: skipped.length,
      skipped: skipped.slice(0, 100),
    };
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
};

module.exports = {
  listItems,
  getItemDetail,
  createItem,
  updateItem,
  updateItemPrices,
  updateItemStatus,
  deleteItem,
  getItemPriceHistory,
  listCoas,
  getCoaDetail,
  createCoa,
  updateCoa,
  deleteCoa,
  listCoaGroups,
  createCoaGroup,
  updateCoaGroup,
  deleteCoaGroup,
  listInvestmentCategories,
  createInvestmentCategory,
  updateInvestmentCategory,
  deleteInvestmentCategory,
  listUnits,
  createUnit,
  updateUnit,
  deleteUnit,
  bulkDeleteMaster,
  getReferenceData,
};
