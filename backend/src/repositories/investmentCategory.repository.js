const db = require('../../db');

const findAll = async (client = db) => {
  const sql = `
    SELECT
      ic.id,
      ic.name,
      ic.useful_life_months,
      ic.depreciation_coa_id,
      c.code AS coa_code,
      c.name AS coa_name
    FROM investment_categories ic
    LEFT JOIN coas c ON ic.depreciation_coa_id = c.id
    ORDER BY ic.id ASC
  `;
  const res = await client.query(sql);
  return res.rows;
};

const findById = async (id, client = db) => {
  const catId = parseInt(id, 10);
  if (isNaN(catId)) return null;

  const sql = `
    SELECT
      ic.id,
      ic.name,
      ic.useful_life_months,
      ic.depreciation_coa_id,
      c.code AS coa_code,
      c.name AS coa_name
    FROM investment_categories ic
    LEFT JOIN coas c ON ic.depreciation_coa_id = c.id
    WHERE ic.id = $1
  `;
  const res = await client.query(sql, [catId]);
  return res.rows[0] || null;
};

const findByName = async (name, client = db) => {
  if (!name) return null;
  const res = await client.query(
    'SELECT * FROM investment_categories WHERE UPPER(name) = UPPER($1)',
    [name.trim()]
  );
  return res.rows[0] || null;
};

const create = async (
  { name, useful_life_months, depreciation_coa_id = null, created_by = null },
  client = db
) => {
  const sql = `
    INSERT INTO investment_categories (name, useful_life_months, depreciation_coa_id, created_by)
    VALUES ($1, $2, $3, $4)
    RETURNING id
  `;
  const res = await client.query(sql, [
    name.trim(),
    useful_life_months,
    depreciation_coa_id || null,
    created_by,
  ]);
  return findById(res.rows[0].id, client);
};

const update = async (
  id,
  { name, useful_life_months, depreciation_coa_id },
  client = db
) => {
  const catId = parseInt(id, 10);
  const sql = `
    UPDATE investment_categories
    SET
      name = COALESCE($2, name),
      useful_life_months = COALESCE($3, useful_life_months),
      depreciation_coa_id = $4,
      updated_at = NOW()
    WHERE id = $1
    RETURNING id
  `;
  const res = await client.query(sql, [
    catId,
    name !== undefined ? name.trim() : null,
    useful_life_months,
    depreciation_coa_id || null,
  ]);
  if (!res.rows[0]) return null;
  return findById(catId, client);
};

const countReferences = async (id, client = db) => {
  const res = await client.query(
    'SELECT COUNT(*)::int AS investment_lines FROM investment_lines WHERE category_id = $1',
    [parseInt(id, 10)]
  );
  const investment_lines = res.rows[0]?.investment_lines || 0;
  return { investment_lines, total: investment_lines };
};

const deleteCategory = async (id, client = db) => {
  const res = await client.query(
    'DELETE FROM investment_categories WHERE id = $1 RETURNING *',
    [parseInt(id, 10)]
  );
  return res.rows[0] || null;
};

const upsert = async ({ name, useful_life_months, depreciation_coa_id = null }, client = db) => {
  const existing = await findByName(name, client);
  if (existing) {
    const sql = `
      UPDATE investment_categories
      SET
        useful_life_months = $2,
        depreciation_coa_id = COALESCE($3, depreciation_coa_id),
        updated_at = NOW()
      WHERE id = $1
      RETURNING *
    `;
    const res = await client.query(sql, [existing.id, useful_life_months, depreciation_coa_id]);
    return res.rows[0];
  }

  const sql = `
    INSERT INTO investment_categories (name, useful_life_months, depreciation_coa_id)
    VALUES ($1, $2, $3)
    ON CONFLICT (name) DO UPDATE SET
      useful_life_months = EXCLUDED.useful_life_months,
      depreciation_coa_id = COALESCE(EXCLUDED.depreciation_coa_id, investment_categories.depreciation_coa_id),
      updated_at = NOW()
    RETURNING *
  `;
  const res = await client.query(sql, [name.trim(), useful_life_months, depreciation_coa_id]);
  return res.rows[0];
};

module.exports = {
  findAll,
  findById,
  findByName,
  create,
  update,
  countReferences,
  deleteCategory,
  upsert,
};

