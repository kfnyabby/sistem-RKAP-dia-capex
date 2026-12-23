const db = require('../../db');
const budgetDocRepository = require('../repositories/budgetDoc.repository');
const expenseLineRepository = require('../repositories/expenseLine.repository');
const investmentLineRepository = require('../repositories/investmentLine.repository');
const notificationRepository = require('../repositories/notification.repository');
const AuditService = require('./audit.service');

function formatRupiah(num) {
  return new Intl.NumberFormat('id-ID').format(num || 0);
}

/**
 * 1. Pemangkasan Nilai Baris Anggaran (Expense / Investment)
 */
const cutLine = async (docId, lineType, lineId, payload, user) => {
  const parsedDocId = parseInt(docId, 10);
  const parsedLineId = parseInt(lineId, 10);
  const approvedAmount = parseInt(payload.approved_amount, 10);
  const reason = (payload.reason || '').trim();

  if (isNaN(parsedDocId) || isNaN(parsedLineId)) {
    const err = new Error('ID dokumen atau ID baris tidak valid');
    err.status = 400;
    throw err;
  }

  if (isNaN(approvedAmount) || approvedAmount < 0) {
    const err = new Error('Nilai yang disetujui (approved_amount) minimal bernilai 0');
    err.status = 422;
    throw err;
  }

  if (!reason) {
    const err = new Error('Alasan pemangkasan wajib diisi');
    err.status = 400;
    throw err;
  }

  const client = await db.pool.connect();
  try {
    await client.query('BEGIN');

    // 1. Validasi Dokumen
    const doc = await budgetDocRepository.findRawById(parsedDocId, client);
    if (!doc) {
      const err = new Error('Dokumen anggaran tidak ditemukan');
      err.status = 404;
      throw err;
    }

    // 2. Validasi Otorisasi Role & Cakupan Unit
    if (user.role !== 'manager' && user.role !== 'akuntansi') {
      const err = new Error(
        'Akses ditolak: Hanya Manager unit atau Akuntansi yang dapat melakukan pemangkasan anggaran'
      );
      err.status = 403;
      throw err;
    }

    if (user.role === 'manager') {
      const accessibleUnits = await budgetDocRepository.getAccessibleUnitIds(user);
      if (!accessibleUnits || !accessibleUnits.includes(doc.unit_id)) {
        const err = new Error('Akses ditolak: Anda tidak memiliki akses ke unit kerja dokumen ini');
        err.status = 403;
        throw err;
      }

      // Maker-checker (BR-07): Manager yang mengajukan/membuat dokumen tidak boleh memangkas dokumennya sendiri
      if (doc.created_by && doc.created_by === user.id) {
        const err = new Error(
          'Akses ditolak: Pengaju dokumen tidak boleh memangkas anggaran dokumennya sendiri (maker-checker)'
        );
        err.status = 403;
        throw err;
      }
    }

    // 3. Validasi Status Dokumen (Hanya DIAJUKAN atau DISETUJUI)
    if (doc.status !== 'DIAJUKAN' && doc.status !== 'DISETUJUI') {
      const err = new Error(
        `Dokumen berstatus '${doc.status}' tidak dapat dipangkas. Pemangkasan hanya diizinkan pada dokumen berstatus DIAJUKAN atau DISETUJUI.`
      );
      err.status = 422;
      throw err;
    }

    // 4. Ambil dan Kunci Baris yang Dipangkas
    let line;
    let lineTable;
    if (lineType === 'expense') {
      lineTable = 'expense_lines';
      const lineRes = await client.query(
        'SELECT * FROM expense_lines WHERE id = $1 AND doc_id = $2 FOR UPDATE',
        [parsedLineId, parsedDocId]
      );
      line = lineRes.rows[0];
    } else {
      lineTable = 'investment_lines';
      const lineRes = await client.query(
        'SELECT * FROM investment_lines WHERE id = $1 AND doc_id = $2 FOR UPDATE',
        [parsedLineId, parsedDocId]
      );
      line = lineRes.rows[0];
    }

    if (!line) {
      const err = new Error(
        `Baris anggaran ${lineType === 'expense' ? 'biaya' : 'investasi'} tidak ditemukan pada dokumen ini`
      );
      err.status = 404;
      throw err;
    }

    // 5. Validasi Batas Nilai: 0 <= approved_amount <= amount
    const originalAmount = parseInt(line.amount, 10);
    if (approvedAmount > originalAmount) {
      const err = new Error(
        `Nilai yang disetujui (Rp ${formatRupiah(approvedAmount)}) tidak boleh melebihi nilai usulan awal (Rp ${formatRupiah(originalAmount)})`
      );
      err.status = 422;
      throw err;
    }

    // 6. Eksekusi Pemangkasan
    let updatedLine;
    if (lineType === 'expense') {
      updatedLine = await expenseLineRepository.cutLine(
        parsedLineId,
        {
          approved_amount: approvedAmount,
          reason,
          userId: user.id,
        },
        client
      );
    } else {
      // Hitung ulang penyusutan investasi berbasis nilai efektif (approved_amount)
      const usefulLifeMonths = parseInt(line.useful_life_months || 0, 10);
      const planMonth = parseInt(line.plan_month || 1, 10);
      let newDepreciation = 0;
      if (usefulLifeMonths > 0 && planMonth >= 1 && planMonth <= 12) {
        const remainingMonths = Math.max(0, 12 - planMonth);
        newDepreciation = Math.round((Number(approvedAmount) / usefulLifeMonths) * remainingMonths);
      }

      updatedLine = await investmentLineRepository.cutLine(
        parsedLineId,
        {
          approved_amount: approvedAmount,
          reason,
          userId: user.id,
          depreciation_amount: newDepreciation,
        },
        client
      );
    }

    // 7. Rekalkulasi Total Dokumen
    const updatedDoc = await budgetDocRepository.recalculateTotal(parsedDocId, client);

    // 8. Notifikasi In-App ke Pembuat/Pengaju Dokumen
    if (doc.created_by) {
      await notificationRepository.createNotification(
        {
          user_id: doc.created_by,
          title: 'Pemangkasan Baris Anggaran',
          body: `Baris anggaran pada dokumen ${doc.type} unit kerja Anda telah dipangkas menjadi Rp ${formatRupiah(approvedAmount)} oleh ${user.name || 'Validator'}. Alasan: ${reason}`,
          link: `/budget-docs/${parsedDocId}`,
        },
        client
      );
    }

    // 9. Jejak Audit
    await AuditService.log(
      {
        userId: user.id,
        action: 'CUT_LINE',
        entity: lineTable,
        entityId: parsedLineId,
        oldData: {
          amount: originalAmount,
          approved_amount:
            line.approved_amount !== null ? parseInt(line.approved_amount, 10) : null,
          cut_reason: line.cut_reason,
        },
        newData: {
          amount: originalAmount,
          approved_amount: approvedAmount,
          cut_reason: reason,
          cut_by: user.id,
        },
      },
      client
    );

    await client.query('COMMIT');

    return {
      success: true,
      message: 'Pemangkasan baris anggaran berhasil disimpan',
      data: {
        ...updatedLine,
        line_type: lineType,
        original_amount: originalAmount,
        approved_amount: approvedAmount,
        cut_amount: originalAmount - approvedAmount,
        effective_amount: approvedAmount,
      },
      doc_total: updatedDoc.total_amount,
    };
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
};

/**
 * 2. Pembatalan Pemangkasan Baris Anggaran
 */
const cancelCut = async (docId, lineType, lineId, user) => {
  const parsedDocId = parseInt(docId, 10);
  const parsedLineId = parseInt(lineId, 10);

  if (isNaN(parsedDocId) || isNaN(parsedLineId)) {
    const err = new Error('ID dokumen atau ID baris tidak valid');
    err.status = 400;
    throw err;
  }

  const client = await db.pool.connect();
  try {
    await client.query('BEGIN');

    // 1. Validasi Dokumen
    const doc = await budgetDocRepository.findRawById(parsedDocId, client);
    if (!doc) {
      const err = new Error('Dokumen anggaran tidak ditemukan');
      err.status = 404;
      throw err;
    }

    // 2. Validasi Otorisasi Role & Cakupan Unit
    if (user.role !== 'manager' && user.role !== 'akuntansi') {
      const err = new Error(
        'Akses ditolak: Hanya Manager unit atau Akuntansi yang dapat membatalkan pemangkasan'
      );
      err.status = 403;
      throw err;
    }

    if (user.role === 'manager') {
      const accessibleUnits = await budgetDocRepository.getAccessibleUnitIds(user);
      if (!accessibleUnits || !accessibleUnits.includes(doc.unit_id)) {
        const err = new Error('Akses ditolak: Anda tidak memiliki akses ke unit kerja dokumen ini');
        err.status = 403;
        throw err;
      }

      // Maker-checker (BR-07)
      if (doc.created_by && doc.created_by === user.id) {
        const err = new Error(
          'Akses ditolak: Pengaju dokumen tidak boleh membatalkan pemangkasan dokumennya sendiri (maker-checker)'
        );
        err.status = 403;
        throw err;
      }
    }

    // 3. Validasi Status Dokumen (Hanya DIAJUKAN atau DISETUJUI)
    if (doc.status !== 'DIAJUKAN' && doc.status !== 'DISETUJUI') {
      const err = new Error(
        `Dokumen berstatus '${doc.status}' tidak dapat diubah. Pembatalan pemangkasan hanya diizinkan pada dokumen berstatus DIAJUKAN atau DISETUJUI.`
      );
      err.status = 422;
      throw err;
    }

    // 4. Ambil Baris yang Akan Dibatalkan
    let line;
    let lineTable;
    if (lineType === 'expense') {
      lineTable = 'expense_lines';
      const lineRes = await client.query(
        'SELECT * FROM expense_lines WHERE id = $1 AND doc_id = $2 FOR UPDATE',
        [parsedLineId, parsedDocId]
      );
      line = lineRes.rows[0];
    } else {
      lineTable = 'investment_lines';
      const lineRes = await client.query(
        'SELECT * FROM investment_lines WHERE id = $1 AND doc_id = $2 FOR UPDATE',
        [parsedLineId, parsedDocId]
      );
      line = lineRes.rows[0];
    }

    if (!line) {
      const err = new Error(
        `Baris anggaran ${lineType === 'expense' ? 'biaya' : 'investasi'} tidak ditemukan pada dokumen ini`
      );
      err.status = 404;
      throw err;
    }

    if (line.approved_amount === null) {
      const err = new Error('Baris ini belum dipangkas sehingga tidak dapat dibatalkan');
      err.status = 400;
      throw err;
    }

    // 5. Eksekusi Pembatalan
    let updatedLine;
    const originalAmount = parseInt(line.amount, 10);
    const oldApproved = parseInt(line.approved_amount, 10);
    const oldReason = line.cut_reason;

    if (lineType === 'expense') {
      updatedLine = await expenseLineRepository.cancelCut(parsedLineId, client);
    } else {
      // Hitung kembali penyusutan investasi dari nilai usulan awal (amount)
      const usefulLifeMonths = parseInt(line.useful_life_months || 0, 10);
      const planMonth = parseInt(line.plan_month || 1, 10);
      let originalDepreciation = 0;
      if (usefulLifeMonths > 0 && planMonth >= 1 && planMonth <= 12) {
        const remainingMonths = Math.max(0, 12 - planMonth);
        originalDepreciation = Math.round(
          (Number(originalAmount) / usefulLifeMonths) * remainingMonths
        );
      }

      updatedLine = await investmentLineRepository.cancelCut(
        parsedLineId,
        { depreciation_amount: originalDepreciation },
        client
      );
    }

    // 6. Rekalkulasi Total Dokumen
    const updatedDoc = await budgetDocRepository.recalculateTotal(parsedDocId, client);

    // 7. Notifikasi In-App ke Pembuat/Pengaju Dokumen
    if (doc.created_by) {
      await notificationRepository.createNotification(
        {
          user_id: doc.created_by,
          title: 'Pembatalan Pemangkasan Anggaran',
          body: `Pemangkasan baris anggaran pada dokumen ${doc.type} unit kerja Anda telah dibatalkan oleh ${user.name || 'Validator'}. Nilai dikembalikan ke nominal awal (Rp ${formatRupiah(originalAmount)}).`,
          link: `/budget-docs/${parsedDocId}`,
        },
        client
      );
    }

    // 8. Jejak Audit
    await AuditService.log(
      {
        userId: user.id,
        action: 'CANCEL_CUT_LINE',
        entity: lineTable,
        entityId: parsedLineId,
        oldData: {
          approved_amount: oldApproved,
          cut_reason: oldReason,
        },
        newData: {
          approved_amount: null,
          cut_reason: null,
          effective_amount: originalAmount,
        },
      },
      client
    );

    await client.query('COMMIT');

    return {
      success: true,
      message: 'Pemangkasan baris anggaran berhasil dibatalkan',
      data: {
        ...updatedLine,
        line_type: lineType,
        original_amount: originalAmount,
        approved_amount: null,
        cut_amount: 0,
        effective_amount: originalAmount,
      },
      doc_total: updatedDoc.total_amount,
    };
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
};

/**
 * 3. Daftar Seluruh Pemangkasan pada Dokumen
 */
const getCuts = async (docId, user) => {
  const parsedDocId = parseInt(docId, 10);
  if (isNaN(parsedDocId)) {
    const err = new Error('ID dokumen tidak valid');
    err.status = 400;
    throw err;
  }

  const doc = await budgetDocRepository.findById(parsedDocId, user);
  if (!doc) {
    const err = new Error('Dokumen anggaran tidak ditemukan atau Anda tidak memiliki akses');
    err.status = 404;
    throw err;
  }

  const result = await budgetDocRepository.getCutsByDocId(parsedDocId);

  return {
    success: true,
    doc_id: parsedDocId,
    doc_type: doc.type,
    doc_status: doc.status,
    unit: {
      id: doc.unit_id,
      code: doc.unit_code,
      name: doc.unit_name,
    },
    ...result,
  };
};

module.exports = {
  cutLine,
  cancelCut,
  getCuts,
};
