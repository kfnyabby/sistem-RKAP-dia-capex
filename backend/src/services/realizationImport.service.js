const fs = require('fs');
const ExcelJS = require('exceljs');
const db = require('../../db');

// Guard untuk bug internal ExcelJS WorkbookReader: pastikan this.model terinisialisasi
// sebelum _parseWorksheet mengakses this.model.sheets
const origParseWorksheet = ExcelJS.stream.xlsx.WorkbookReader.prototype._parseWorksheet;
if (origParseWorksheet) {
  ExcelJS.stream.xlsx.WorkbookReader.prototype._parseWorksheet = function* (iterator, sheetNo) {
    if (!this.model) {
      this.model = { sheets: [] };
    }
    yield* origParseWorksheet.call(this, iterator, sheetNo);
  };
}

const realizationBatchRepository = require('../repositories/realizationBatch.repository');
const journalLineRepository = require('../repositories/journalLine.repository');
const unitAliasRepository = require('../repositories/unitAlias.repository');
const realizationErrorRepository = require('../repositories/realizationError.repository');
const AuditService = require('./audit.service');

// Daftar 6 kolom header wajib untuk file Pemakaian Logistik (dinormalisasi: trim, uppercase, spasi tunggal)
const REQUIRED_HEADERS = [
  'TANGGAL PEMAKAIAN',
  'NAMA UNIT',
  'ID BARANG',
  'NAMA BARANG',
  'INPUT PEMAKAIAN',
  'HARGA BELI',
];

/**
 * Normalisasi nama header agar toleran terhadap spasi di akhir/ganda dan underscore.
 */
function normalizeHeaderName(val) {
  if (val === null || val === undefined) return '';
  return String(val).trim().toUpperCase().replace(/_/g, ' ').replace(/\s+/g, ' ');
}

/**
 * Ekstraksi nilai sel Excel secara aman (menangani formula, text object, rich text, date).
 */
function getCellValue(cell) {
  if (cell === null || cell === undefined) return '';
  if (typeof cell === 'object') {
    if (cell.text !== undefined) return cell.text;
    if (cell.result !== undefined) return cell.result;
    if (cell.richText && Array.isArray(cell.richText)) {
      return cell.richText.map((t) => t.text).join('');
    }
    if (cell instanceof Date) return cell;
  }
  return cell;
}

/**
 * Parser tanggal dari berbagai format (Date object, Excel serial number, string YYYY-MM-DD HH:MM:SS, DD/MM/YYYY).
 * Mengembalikan string 'YYYY-MM-DD' atau null jika gagal.
 */
function parseDate(val) {
  if (!val) return null;
  if (val instanceof Date) {
    if (isNaN(val.getTime())) return null;
    return val.toISOString().slice(0, 10);
  }
  if (typeof val === 'number') {
    const excelEpoch = new Date(Date.UTC(1899, 11, 30));
    const jsDate = new Date(excelEpoch.getTime() + val * 86400000);
    if (isNaN(jsDate.getTime())) return null;
    return jsDate.toISOString().slice(0, 10);
  }
  if (typeof val === 'string') {
    const s = val.trim();
    if (!s) return null;
    if (/^\d{4}-\d{2}-\d{2}/.test(s)) {
      return s.slice(0, 10);
    }
    const datePart = s.split(' ')[0];
    const parts = datePart.split(/[/-]/);
    if (parts.length === 3) {
      if (parts[2].length === 4) {
        const d = parts[0].padStart(2, '0');
        const m = parts[1].padStart(2, '0');
        const y = parts[2];
        return `${y}-${m}-${d}`;
      }
      if (parts[0].length === 4) {
        const y = parts[0];
        const m = parts[1].padStart(2, '0');
        const d = parts[2].padStart(2, '0');
        return `${y}-${m}-${d}`;
      }
    }
    const parsed = new Date(s);
    if (!isNaN(parsed.getTime())) {
      return parsed.toISOString().slice(0, 10);
    }
  }
  return null;
}

/**
 * Parsing nilai kuantitas pemakaian (mendukung bilangan bulat maupun desimal).
 */
function parseQty(val) {
  if (val === null || val === undefined || val === '') return 0;
  if (typeof val === 'number') {
    return isNaN(val) ? 0 : val;
  }
  if (typeof val === 'string') {
    const trimmed = val.trim();
    if (!trimmed) return 0;
    // Jika format Indonesia dengan koma desimal (mis. "1.250,5"), normalisasi ke titik desimal
    let normalized = trimmed;
    if (normalized.includes(',') && normalized.includes('.')) {
      normalized = normalized.replace(/\./g, '').replace(',', '.');
    } else if (normalized.includes(',') && !normalized.includes('.')) {
      normalized = normalized.replace(',', '.');
    }
    const cleaned = normalized.replace(/[^0-9.-]/g, '');
    const num = parseFloat(cleaned);
    return isNaN(num) ? 0 : num;
  }
  return 0;
}

/**
 * Parsing nilai uang ke integer rupiah (BIGINT di PostgreSQL).
 */
function parseAmount(val) {
  if (val === null || val === undefined || val === '') return 0;
  if (typeof val === 'number') {
    return isNaN(val) ? 0 : Math.round(val);
  }
  if (typeof val === 'string') {
    const trimmed = val.trim();
    if (!trimmed) return 0;
    let normalized = trimmed;
    if (normalized.includes(',') && normalized.includes('.')) {
      // Deteksi apakah koma adalah desimal (mis. 1.000.000,50) atau ribuan (1,000,000.50)
      if (normalized.lastIndexOf(',') > normalized.lastIndexOf('.')) {
        normalized = normalized.replace(/\./g, '').replace(',', '.');
      } else {
        normalized = normalized.replace(/,/g, '');
      }
    } else if (normalized.includes(',') && !normalized.includes('.')) {
      const parts = normalized.split(',');
      if (parts.length === 2 && parts[1].length <= 2) {
        normalized = normalized.replace(',', '.');
      } else {
        normalized = normalized.replace(/,/g, '');
      }
    }
    const cleaned = normalized.replace(/[^0-9.-]/g, '');
    const num = parseFloat(cleaned);
    return isNaN(num) ? 0 : Math.round(num);
  }
  return 0;
}

/**
 * Ekstrak map header dari array row.values ExcelJS (1-based).
 */
function buildHeaderMap(values) {
  const map = new Map();
  if (Array.isArray(values)) {
    for (let colIdx = 1; colIdx < values.length; colIdx++) {
      const rawHeader = getCellValue(values[colIdx]);
      const normalized = normalizeHeaderName(rawHeader);
      if (normalized && !map.has(normalized)) {
        map.set(normalized, colIdx);
      }
    }
  }
  return map;
}

const STREAMING_THRESHOLD_BYTES = 20 * 1024 * 1024; // 20 MB

/**
 * Helper: membaca baris worksheet dari file .xlsx.
 * Untuk file <= 20MB memakai ExcelJS.Workbook (kebal terhadap urutan ZIP sharedStrings.xml),
 * sedangkan file > 20MB memakai WorkbookReader streaming agar hemat memori.
 */
async function* iterateWorksheets(filePath) {
  let fileSize = 0;
  try {
    fileSize = fs.statSync(filePath).size;
  } catch {
    // fallback ke 0 jika gagal membaca ukuran file
  }

  if (fileSize <= STREAMING_THRESHOLD_BYTES) {
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.readFile(filePath);
    for (const worksheet of workbook.worksheets) {
      async function* rowGenerator() {
        const rowCount = worksheet.rowCount || 0;
        for (let r = 1; r <= rowCount; r++) {
          yield worksheet.getRow(r);
        }
      }
      yield rowGenerator();
    }
    return;
  }

  const workbookReader = new ExcelJS.stream.xlsx.WorkbookReader(filePath, {
    sharedStrings: 'cache',
    hyperlinks: 'ignore',
    styles: 'ignore',
  });

  for await (const worksheetReader of workbookReader) {
    yield worksheetReader;
  }
}

/**
 * Membaca header baris pertama worksheet pertama yang berisi data untuk validasi kolom wajib.
 */
async function validateWorkbookHeader(filePath) {
  let headerMap = null;

  try {
    for await (const worksheetRows of iterateWorksheets(filePath)) {
      for await (const row of worksheetRows) {
        const values = row.values;
        if (Array.isArray(values) && values.length > 1) {
          const candidate = buildHeaderMap(values);
          if (candidate.size > 0) {
            headerMap = candidate;
            break;
          }
        }
      }
      if (headerMap) break;
    }
  } catch {
    const err = new Error('Berkas Excel rusak atau tidak dapat dibaca.');
    err.status = 400;
    throw err;
  }

  if (!headerMap || headerMap.size === 0) {
    const err = new Error('File Excel kosong atau tidak memiliki baris header.');
    err.status = 400;
    throw err;
  }

  const missingHeaders = REQUIRED_HEADERS.filter((h) => !headerMap.has(h));
  if (missingHeaders.length > 0) {
    const err = new Error(
      `Kolom header wajib tidak ditemukan: ${missingHeaders.join(', ')}. ` +
        `Pastikan file pemakaian logistik memuat kolom: ${REQUIRED_HEADERS.join(', ')}.`
    );
    err.status = 400;
    throw err;
  }

  return headerMap;
}

/**
 * Inisialisasi batch import realisasi (memvalidasi file & header terlebih dahulu).
 */
async function createImportBatch({ companyId, fileName, filePath, mode, userId }) {
  await validateWorkbookHeader(filePath);

  const batch = await realizationBatchRepository.createBatch({
    company_id: companyId,
    file_name: fileName,
    file_path: filePath,
    mode: mode || 'replace_month',
    uploaded_by: userId,
    status: 'PROCESSING',
    created_by: userId,
  });

  return batch;
}

/**
 * Resolusi Unit ID dari teks Nama Unit / fallback Nama Gudang.
 */
function resolveUnitId(rawText, unitsByCode, unitsByName, aliasMap) {
  if (!rawText) return null;
  const trimmed = rawText.trim();
  if (!trimmed) return null;

  // 1. Cari pola [kode] di dalam kurung siku, misal [9130] FARMASI RAWAT INAP atau [4] Poli Spesialis
  const bracketMatch = trimmed.match(/\[([^\]]+)\]/);
  if (bracketMatch && bracketMatch[1]) {
    const unitCode = bracketMatch[1].trim().toUpperCase();
    if (unitsByCode.has(unitCode)) {
      return unitsByCode.get(unitCode);
    }
  }

  // 2. Cocokkan langsung kode unit (exact)
  if (unitsByCode.has(trimmed.toUpperCase())) {
    return unitsByCode.get(trimmed.toUpperCase());
  }

  // 3. Cocokkan langsung nama unit di master (case-insensitive)
  const lower = trimmed.toLowerCase();
  if (unitsByName.has(lower)) {
    return unitsByName.get(lower);
  }

  // 4. Bila teks berbentuk "[kode] Nama Unit", coba cocokkan bagian namanya
  if (bracketMatch) {
    const nameOnly = trimmed
      .replace(/\[[^\]]+\]/, '')
      .trim()
      .toLowerCase();
    if (nameOnly && unitsByName.has(nameOnly)) {
      return unitsByName.get(nameOnly);
    }
  }

  // 5. Cari di tabel unit_aliases
  if (aliasMap.has(lower)) {
    return aliasMap.get(lower);
  }

  return null;
}

/**
 * Resolusi Master Barang dari ID Barang dan/atau Nama Barang.
 */
function resolveMasterItem(
  rawItemCode,
  rawItemName,
  itemsByCode,
  itemsByProductCode,
  itemsById,
  itemsByName
) {
  const codeTrim = String(rawItemCode || '').trim();
  const codeLower = codeTrim.toLowerCase();

  if (codeTrim) {
    if (itemsByCode.has(codeLower)) return itemsByCode.get(codeLower);
    if (itemsByProductCode.has(codeLower)) return itemsByProductCode.get(codeLower);
    if (/^\d+$/.test(codeTrim)) {
      const numericId = parseInt(codeTrim, 10);
      if (itemsById.has(numericId)) return itemsById.get(numericId);
    }
  }

  const nameTrim = String(rawItemName || '').trim();
  if (nameTrim) {
    const nameLower = nameTrim.toLowerCase();
    if (itemsByName.has(nameLower)) return itemsByName.get(nameLower);

    // Format export sering berbentuk "6-TISSUE TOWEL 24'S LIVI" atau "79908-REFILL TINTA..."
    const prefixMatch = nameTrim.match(/^([0-9A-Za-z._-]+)\s*-\s*(.+)$/);
    if (prefixMatch) {
      const prefixCode = prefixMatch[1].trim().toLowerCase();
      const strippedName = prefixMatch[2].trim().toLowerCase();
      if (itemsByCode.has(prefixCode)) return itemsByCode.get(prefixCode);
      if (itemsByProductCode.has(prefixCode)) return itemsByProductCode.get(prefixCode);
      if (itemsByName.has(strippedName)) return itemsByName.get(strippedName);
    }
  }

  return null;
}

/**
 * Menjalankan streaming parser penuh untuk file Pemakaian Logistik.
 */
async function processRealizationFile(batchId, filePath, _userId) {
  const startTime = Date.now();
  try {
    const batch = await realizationBatchRepository.findById(batchId);
    if (!batch) {
      throw new Error(`Batch ID ${batchId} tidak ditemukan.`);
    }

    const companyId = batch.company_id;

    // 1. Preload data master ke Memory Map untuk O(1) lookup
    const [unitsRes, aliasMap, coasRes, itemsRes] = await Promise.all([
      db.query('SELECT id, code, name FROM units WHERE company_id = $1', [companyId]),
      unitAliasRepository.getAliasMap(companyId),
      db.query('SELECT id, code, name FROM coas'),
      db.query(
        `SELECT i.id, i.code, i.product_code, i.name, i.coa_id, COALESCE(ip.price, 0)::bigint AS master_price
         FROM items i
         LEFT JOIN item_prices ip ON ip.item_id = i.id AND ip.company_id = $1`,
        [companyId]
      ),
    ]);

    const unitsByCode = new Map();
    const unitsByName = new Map();
    for (const u of unitsRes.rows) {
      if (u.code) unitsByCode.set(String(u.code).trim().toUpperCase(), u.id);
      if (u.name) unitsByName.set(String(u.name).trim().toLowerCase(), u.id);
    }

    const coasById = new Map();
    for (const c of coasRes.rows) {
      coasById.set(c.id, { id: c.id, code: c.code, name: c.name });
    }

    const itemsById = new Map();
    const itemsByCode = new Map();
    const itemsByProductCode = new Map();
    const itemsByName = new Map();
    for (const it of itemsRes.rows) {
      const normalizedItem = {
        id: it.id,
        code: it.code,
        name: it.name,
        coa_id: it.coa_id,
        master_price: Number(it.master_price || 0),
      };
      itemsById.set(Number(it.id), normalizedItem);
      if (it.code) itemsByCode.set(String(it.code).trim().toLowerCase(), normalizedItem);
      if (it.product_code)
        itemsByProductCode.set(String(it.product_code).trim().toLowerCase(), normalizedItem);
      if (it.name) itemsByName.set(String(it.name).trim().toLowerCase(), normalizedItem);
    }

    // 2. Iterasi baris worksheet (otomatis memilih Workbook atau Streaming Reader)
    let processedValidSheet = false;
    let rowNumber = 0;
    let rowsRead = 0;
    let rowsUsed = 0;
    let rowsSkipped = 0;
    let rowsWithoutUnit = 0;
    let unmatchedItemsCount = 0;
    let itemsWithoutCoaCount = 0;
    let totalQtySum = 0;
    let totalAmountSum = 0;

    const detectedMonths = new Map();
    const seenKeyCounts = new Map();
    const lineChunk = [];
    const errorChunk = [];
    const CHUNK_SIZE = 500;
    const isAppendMode = batch.mode === 'append';

    for await (const worksheetReader of iterateWorksheets(filePath)) {
      if (processedValidSheet) {
        // Lewati worksheet tambahan (mis. Sheet1 kosong) setelah sheet utama diproses
        for await (const ignoredRow of worksheetReader) {
          void ignoredRow;
        }
        continue;
      }

      let headerMap = null;
      let colUsageId = null;
      let colDate = null;
      let colWarehouse = null;
      let colUnit = null;
      let colItemCode = null;
      let colItemName = null;
      let colQty = null;
      let colUnitPrice = null;
      let colTotalPrice = null;
      let colStatus = null;

      for await (const row of worksheetReader) {
        const values = row.values;
        if (!values || !Array.isArray(values) || values.length <= 1) {
          continue;
        }

        if (!headerMap) {
          const candidate = buildHeaderMap(values);
          if (candidate.size === 0) continue;

          const hasAllRequired = REQUIRED_HEADERS.every((h) => candidate.has(h));
          if (!hasAllRequired) {
            // Sheet bukan format pemakaian logistik; lewati sheet ini
            break;
          }

          headerMap = candidate;
          processedValidSheet = true;
          rowNumber = 1;

          colDate = headerMap.get('TANGGAL PEMAKAIAN');
          colUnit = headerMap.get('NAMA UNIT');
          colItemCode = headerMap.get('ID BARANG');
          colItemName = headerMap.get('NAMA BARANG');
          colQty = headerMap.get('INPUT PEMAKAIAN');
          colUnitPrice = headerMap.get('HARGA BELI');

          // Kolom opsional
          colUsageId = headerMap.get('ID PEMAKAIAN') || null;
          colWarehouse = headerMap.get('NAMA GUDANG') || null;
          colTotalPrice = headerMap.get('TOTAL HARGA') || null;
          colStatus = headerMap.get('STATUS TRANSAKSI') || null;
          continue;
        }

        rowNumber++;

        const rawDate = getCellValue(values[colDate]);
        const rawUnit = String(getCellValue(values[colUnit]) || '').trim();
        const rawItemCode = String(getCellValue(values[colItemCode]) || '').trim();
        const rawItemName = String(getCellValue(values[colItemName]) || '').trim();
        const rawQty = getCellValue(values[colQty]);

        const usageId = colUsageId ? String(getCellValue(values[colUsageId]) || '').trim() : '';
        const rawWarehouse = colWarehouse
          ? String(getCellValue(values[colWarehouse]) || '').trim()
          : '';
        const rawUnitPrice = colUnitPrice ? getCellValue(values[colUnitPrice]) : '';
        const rawTotalPrice = colTotalPrice ? getCellValue(values[colTotalPrice]) : '';
        const rawStatus = colStatus ? String(getCellValue(values[colStatus]) || '').trim() : '';

        // Lewati baris kosong sepenuhnya
        if (
          !rawDate &&
          !rawUnit &&
          !rawItemCode &&
          !rawItemName &&
          (rawQty === '' || rawQty === null)
        ) {
          continue;
        }

        rowsRead++;

        // 3. Filter Status Transaksi (jika kolom tersedia di file, hanya hitung 'Terproses')
        if (colStatus) {
          if (rawStatus.toLowerCase() !== 'terproses') {
            rowsSkipped++;
            continue;
          }
        }

        // 4. Lewati baris tanpa barang atau qty <= 0
        const qty = parseQty(rawQty);
        if ((!rawItemCode && !rawItemName) || qty <= 0) {
          rowsSkipped++;
          continue;
        }

        // 5. Resolusi Tanggal
        const trxDate = parseDate(rawDate);
        if (!trxDate) {
          rowsSkipped++;
          errorChunk.push({
            batch_id: batchId,
            sub_journal_id: usageId || `ROW-${rowNumber}`,
            row_number: rowNumber,
            error_type: 'INVALID_DATE',
            raw_data: { raw_date: rawDate, usage_id: usageId, item_code: rawItemCode },
            reason: `Tanggal pemakaian tidak valid pada baris ${rowNumber}: '${rawDate}'`,
          });
          continue;
        }

        const monthKey = trxDate.slice(0, 7);
        detectedMonths.set(monthKey, (detectedMonths.get(monthKey) || 0) + 1);

        // 6. Resolusi Unit (fallback ke Nama Gudang jika Nama Unit kosong)
        const effectiveRawUnit = rawUnit || rawWarehouse;
        const unitId = resolveUnitId(effectiveRawUnit, unitsByCode, unitsByName, aliasMap);

        // 7. Resolusi Master Barang & COA otomatis
        const matchedItem = resolveMasterItem(
          rawItemCode,
          rawItemName,
          itemsByCode,
          itemsByProductCode,
          itemsById,
          itemsByName
        );

        let itemId = null;
        let coaId = null;
        let rawCoaCode = null;
        let rawCoaName = null;

        if (matchedItem) {
          itemId = matchedItem.id;
          coaId = matchedItem.coa_id || null;
          if (coaId && coasById.has(coaId)) {
            const coa = coasById.get(coaId);
            rawCoaCode = coa.code;
            rawCoaName = coa.name;
          } else {
            itemsWithoutCoaCount++;
            errorChunk.push({
              batch_id: batchId,
              sub_journal_id: usageId || `ROW-${rowNumber}`,
              row_number: rowNumber,
              error_type: 'UNKNOWN_COA',
              raw_data: { item_id: itemId, item_code: rawItemCode, item_name: rawItemName },
              reason: `Barang '${matchedItem.name}' (${matchedItem.code}) belum memiliki COA di Master Barang`,
            });
          }
        } else {
          unmatchedItemsCount++;
          errorChunk.push({
            batch_id: batchId,
            sub_journal_id: usageId || `ROW-${rowNumber}`,
            row_number: rowNumber,
            error_type: 'UNMATCHED_ITEM',
            raw_data: { item_code: rawItemCode, item_name: rawItemName },
            reason: `ID Barang '${rawItemCode || '—'}' (${rawItemName || 'tanpa nama'}) tidak ditemukan di Master Barang`,
          });
        }

        // 8. Hitung Nilai Rupiah (prioritas Total Harga di file bila kolom ada & terisi; fallback Qty × Harga Master)
        const hasFileTotal =
          colTotalPrice !== null &&
          rawTotalPrice !== '' &&
          rawTotalPrice !== null &&
          rawTotalPrice !== undefined;
        const hasFileUnitPrice =
          colUnitPrice !== null &&
          rawUnitPrice !== '' &&
          rawUnitPrice !== null &&
          rawUnitPrice !== undefined;

        let unitPrice = 0;
        let amount = 0;

        if (hasFileTotal) {
          amount = parseAmount(rawTotalPrice);
          unitPrice = hasFileUnitPrice
            ? parseAmount(rawUnitPrice)
            : qty > 0
              ? Math.round(amount / qty)
              : 0;
        } else if (hasFileUnitPrice) {
          unitPrice = parseAmount(rawUnitPrice);
          amount = Math.round(qty * unitPrice);
        } else {
          unitPrice = matchedItem ? Number(matchedItem.master_price || 0) : 0;
          amount = Math.round(qty * unitPrice);
        }

        // 9. Bangun kunci unik baris untuk deduplikasi mode append
        const keyBaseRaw = usageId
          ? `USG-${usageId}-${rawItemCode || rawItemName.slice(0, 30)}`
          : `USG-${trxDate}-${(effectiveRawUnit || 'NOUNIT').slice(0, 20)}-${rawItemCode || rawItemName.slice(0, 20)}`;
        const keyBase = keyBaseRaw.replace(/\s+/g, '_').slice(0, 88);
        const occ = (seenKeyCounts.get(keyBase) || 0) + 1;
        seenKeyCounts.set(keyBase, occ);
        const subJournalId = occ === 1 ? keyBase : `${keyBase}#${occ}`;

        // Catat error unit bila belum terpetakan
        if (!effectiveRawUnit) {
          rowsWithoutUnit++;
          errorChunk.push({
            batch_id: batchId,
            sub_journal_id: subJournalId,
            row_number: rowNumber,
            error_type: 'NO_UNIT',
            raw_data: { usage_id: usageId, item_code: rawItemCode, item_name: rawItemName },
            reason: `Baris ${rowNumber} tidak memiliki Nama Unit maupun Nama Gudang`,
          });
        } else if (!unitId) {
          rowsWithoutUnit++;
          errorChunk.push({
            batch_id: batchId,
            sub_journal_id: subJournalId,
            row_number: rowNumber,
            error_type: 'UNMAPPED_UNIT',
            raw_data: {
              raw_unit: effectiveRawUnit,
              raw_warehouse: rawWarehouse,
              usage_id: usageId,
            },
            reason: `Unit belum dikenali: ${effectiveRawUnit}`,
          });
        }

        rowsUsed++;
        totalQtySum += qty;
        totalAmountSum += amount;

        lineChunk.push({
          batch_id: batchId,
          sub_journal_id: subJournalId,
          journal_no: usageId || null,
          trx_date: trxDate,
          unit_id: unitId,
          raw_unit: effectiveRawUnit || null,
          coa_id: coaId,
          raw_coa_code: rawCoaCode,
          raw_coa_name: rawCoaName,
          debit: amount,
          credit: 0,
          qty,
          unit_price: unitPrice,
          raw_warehouse: rawWarehouse || null,
          raw_item_code: rawItemCode || null,
          raw_item_name: rawItemName || null,
          description: rawItemName || rawItemCode || null,
          item_id: itemId,
          status: 'PREVIEW',
        });

        if (lineChunk.length >= CHUNK_SIZE) {
          if (isAppendMode) {
            const subIds = lineChunk.map((l) => l.sub_journal_id);
            const existingSet = await journalLineRepository.findExistingSubJournalIds(subIds);
            const nonDuplicates = lineChunk.filter((l) => !existingSet.has(l.sub_journal_id));
            await journalLineRepository.bulkInsertChunk(nonDuplicates);
          } else {
            await journalLineRepository.bulkInsertChunk(lineChunk);
          }
          lineChunk.length = 0;
        }

        if (errorChunk.length >= CHUNK_SIZE) {
          await realizationErrorRepository.bulkInsertErrors(errorChunk);
          errorChunk.length = 0;
        }

        if (rowsRead % 2000 === 0) {
          await realizationBatchRepository.updateBatchProgress(batchId, {
            rows_read: rowsRead,
            rows_expense: rowsUsed,
            rows_investment: 0,
            rows_skipped: rowsSkipped,
            rows_without_unit: rowsWithoutUnit,
          });
        }
      }
    }

    // Flush sisa chunk
    if (lineChunk.length > 0) {
      if (isAppendMode) {
        const subIds = lineChunk.map((l) => l.sub_journal_id);
        const existingSet = await journalLineRepository.findExistingSubJournalIds(subIds);
        const nonDuplicates = lineChunk.filter((l) => !existingSet.has(l.sub_journal_id));
        await journalLineRepository.bulkInsertChunk(nonDuplicates);
      } else {
        await journalLineRepository.bulkInsertChunk(lineChunk);
      }
      lineChunk.length = 0;
    }

    if (errorChunk.length > 0) {
      await realizationErrorRepository.bulkInsertErrors(errorChunk);
      errorChunk.length = 0;
    }

    const sortedMonths = Array.from(detectedMonths.keys()).sort();
    let determinedPeriod = null;
    if (sortedMonths.length === 1) {
      determinedPeriod = sortedMonths[0];
    } else if (sortedMonths.length > 1) {
      determinedPeriod = `${sortedMonths[0]} s.d. ${sortedMonths[sortedMonths.length - 1]}`;
    }

    const elapsedSeconds = Number(((Date.now() - startTime) / 1000).toFixed(2));

    await realizationBatchRepository.updateBatchProgress(batchId, {
      status: 'PREVIEW',
      period: determinedPeriod || batch.period,
      progress_percent: 100,
      rows_total: rowsRead,
      rows_read: rowsRead,
      rows_used: rowsUsed,
      rows_expense: rowsUsed,
      rows_investment: 0,
      rows_skipped: rowsSkipped,
      rows_without_unit: rowsWithoutUnit,
      rows_error: rowsWithoutUnit,
      read_seconds: elapsedSeconds,
      raw_summary: {
        format: 'pemakaian_logistik',
        months: sortedMonths,
        total_qty: Number(totalQtySum.toFixed(3)),
        total_amount: totalAmountSum,
        unmatched_items: unmatchedItemsCount,
        items_without_coa: itemsWithoutCoaCount,
      },
    });

    if (filePath && filePath.includes('uploads') && fs.existsSync(filePath)) {
      try {
        fs.unlinkSync(filePath);
      } catch (e) {
        console.warn(`Gagal menghapus file sementara ${filePath}:`, e.message);
      }
    }

    return await realizationBatchRepository.findById(batchId);
  } catch (err) {
    console.error(`Gagal memproses batch import ${batchId}:`, err);
    await realizationBatchRepository.updateBatchProgress(batchId, {
      status: 'FAILED',
      error_message: err.message,
    });

    if (filePath && filePath.includes('uploads') && fs.existsSync(filePath)) {
      try {
        fs.unlinkSync(filePath);
      } catch {
        // ignore
      }
    }
    throw err;
  }
}

/**
 * Mengambil detail batch import beserta rangkuman unmapped units.
 */
async function getImportBatch(batchId) {
  const batch = await realizationBatchRepository.findById(batchId);
  if (!batch) {
    const err = new Error(`Batch ID ${batchId} tidak ditemukan.`);
    err.status = 404;
    throw err;
  }

  const unmapped = await realizationBatchRepository.getUnmappedUnits(batchId);
  return {
    ...batch,
    unmapped_units_count: unmapped.length,
    unmapped_units_summary: unmapped,
  };
}

/**
 * Daftar riwayat batch import.
 */
async function listImportBatches(params) {
  return await realizationBatchRepository.findAll(params);
}

/**
 * Daftar unit yang belum terpetakan untuk batch tertentu.
 */
async function getUnmappedUnits(batchId) {
  const batch = await realizationBatchRepository.findById(batchId);
  if (!batch) {
    const err = new Error(`Batch ID ${batchId} tidak ditemukan.`);
    err.status = 404;
    throw err;
  }
  return await realizationBatchRepository.getUnmappedUnits(batchId);
}

/**
 * Daftar galat pada batch tertentu.
 */
async function getBatchErrors(batchId, params) {
  const batch = await realizationBatchRepository.findById(batchId);
  if (!batch) {
    const err = new Error(`Batch ID ${batchId} tidak ditemukan.`);
    err.status = 404;
    throw err;
  }
  return await realizationErrorRepository.findByBatchId(batchId, params);
}

/**
 * Menambah / memperbarui alias unit dan memetakan otomatis baris PREVIEW yang ada.
 */
async function updateUnitAlias({ companyId, aliasName, unitId, userId }) {
  if (!companyId || !aliasName || !unitId) {
    const err = new Error('Parameter company_id, alias_name, dan unit_id wajib diisi.');
    err.status = 400;
    throw err;
  }

  const alias = await unitAliasRepository.upsertAlias(companyId, aliasName, unitId, userId);

  const remappedRowsCount = await journalLineRepository.remapLinesByAlias(
    companyId,
    aliasName,
    unitId
  );

  const previewBatches = await realizationBatchRepository.findAll({
    company_id: companyId,
    status: 'PREVIEW',
  });

  for (const b of previewBatches.data) {
    const nullUnitRes = await db.query(
      'SELECT COUNT(*)::int AS total FROM journal_lines WHERE batch_id = $1 AND unit_id IS NULL',
      [b.id]
    );
    const unmappedRows = parseInt(nullUnitRes.rows[0]?.total || 0, 10);
    await realizationBatchRepository.updateBatchProgress(b.id, {
      rows_without_unit: unmappedRows,
      rows_error: unmappedRows,
    });
  }

  await AuditService.log(userId, 'unit_aliases', alias.id, 'UPSERT_UNIT_ALIAS', null, {
    company_id: companyId,
    alias_name: aliasName,
    unit_id: unitId,
    remappedRowsCount,
  });

  return {
    alias,
    remapped_rows: remappedRowsCount,
  };
}

/**
 * Konfirmasi batch import (PREVIEW -> CONFIRMED).
 * Menolak dengan 409 Conflict bila masih ada unit yang belum terpetakan.
 */
async function confirmImport(batchId, userId) {
  const batch = await realizationBatchRepository.findById(batchId);
  if (!batch) {
    const err = new Error(`Batch ID ${batchId} tidak ditemukan.`);
    err.status = 404;
    throw err;
  }

  if (batch.status !== 'PREVIEW') {
    const err = new Error(
      `Batch dengan status '${batch.status}' tidak dapat dikonfirmasi (hanya batch PREVIEW yang dapat dikonfirmasi).`
    );
    err.status = 400;
    throw err;
  }

  const unmapped = await realizationBatchRepository.getUnmappedUnits(batchId);
  if (unmapped.length > 0 || batch.rows_without_unit > 0) {
    const err = new Error(
      `Konfirmasi gagal: masih ada ${unmapped.length} unit (${batch.rows_without_unit} baris) yang belum terpetakan. Silakan petakan unit terlebih dahulu.`
    );
    err.status = 409;
    err.details = { unmapped_units: unmapped };
    throw err;
  }

  const client = await db.pool.connect();
  try {
    await client.query('BEGIN');

    if (batch.mode === 'replace_month') {
      const months =
        Array.isArray(batch.raw_summary?.months) && batch.raw_summary.months.length > 0
          ? batch.raw_summary.months
          : await journalLineRepository.getDistinctMonthsByBatchId(batchId, client);

      if (months.length > 0) {
        await journalLineRepository.deleteExistingConfirmedLinesByMonths(
          batch.company_id,
          months,
          batch.id,
          client
        );
      } else if (batch.period) {
        await journalLineRepository.deleteExistingConfirmedLines(
          batch.company_id,
          batch.period,
          batch.id,
          client
        );
      }
    }

    await journalLineRepository.updateBatchLinesStatus(batchId, 'CONFIRMED', client);

    const updatedBatch = await realizationBatchRepository.updateBatchProgress(
      batchId,
      { status: 'CONFIRMED' },
      client
    );

    await AuditService.log(
      userId,
      'import_batches',
      batchId,
      'CONFIRM_REALIZATION',
      { status: 'PREVIEW' },
      { status: 'CONFIRMED', mode: batch.mode, period: batch.period },
      client
    );

    await client.query('COMMIT');
    return updatedBatch;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

/**
 * Pembatalan / Rollback batch import.
 */
async function rollbackImport(batchId, userId) {
  const batch = await realizationBatchRepository.findById(batchId);
  if (!batch) {
    const err = new Error(`Batch ID ${batchId} tidak ditemukan.`);
    err.status = 404;
    throw err;
  }

  const client = await db.pool.connect();
  try {
    await client.query('BEGIN');

    await journalLineRepository.deleteByBatchId(batchId, client);
    await realizationErrorRepository.deleteByBatchId(batchId, client);

    const updatedBatch = await realizationBatchRepository.updateBatchProgress(
      batchId,
      { status: 'ROLLED_BACK' },
      client
    );

    await AuditService.log(
      userId,
      'import_batches',
      batchId,
      'ROLLBACK_REALIZATION',
      { status: batch.status },
      { status: 'ROLLED_BACK' },
      client
    );

    await client.query('COMMIT');
    return updatedBatch;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

module.exports = {
  REQUIRED_HEADERS,
  validateWorkbookHeader,
  createImportBatch,
  processRealizationFile,
  getImportBatch,
  listImportBatches,
  getUnmappedUnits,
  getBatchErrors,
  updateUnitAlias,
  confirmImport,
  rollbackImport,
};
