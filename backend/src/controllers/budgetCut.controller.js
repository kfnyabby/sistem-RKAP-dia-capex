const budgetCutService = require('../services/budgetCut.service');
const { cutLineSchema, validateLineType } = require('../validators/budgetCut.validator');

const cutLine = async (req, res, next) => {
  try {
    const docId = parseInt(req.params.id, 10);
    const lineType = validateLineType(req.params.lineType);
    const lineId = parseInt(req.params.lineId, 10);

    const { approved_amount, reason } = req.body;
    if (approved_amount === undefined || approved_amount === null || isNaN(Number(approved_amount))) {
      const err = new Error('Nilai yang disetujui (approved_amount) wajib diisi');
      err.status = 400;
      throw err;
    }
    const numApproved = Number(approved_amount);
    if (!Number.isInteger(numApproved)) {
      const err = new Error('Nilai yang disetujui harus berupa bilangan bulat');
      err.status = 400;
      throw err;
    }
    if (numApproved < 0) {
      const err = new Error('Nilai yang disetujui (approved_amount) minimal bernilai 0');
      err.status = 422;
      throw err;
    }
    if (!reason || typeof reason !== 'string' || !reason.trim()) {
      const err = new Error('Alasan pemangkasan wajib diisi');
      err.status = 400;
      throw err;
    }

    const result = await budgetCutService.cutLine(
      docId,
      lineType,
      lineId,
      { approved_amount: numApproved, reason: reason.trim() },
      req.user
    );
    res.json(result);
  } catch (err) {
    next(err);
  }
};

const cancelCut = async (req, res, next) => {
  try {
    const docId = parseInt(req.params.id, 10);
    const lineType = validateLineType(req.params.lineType);
    const lineId = parseInt(req.params.lineId, 10);

    const result = await budgetCutService.cancelCut(
      docId,
      lineType,
      lineId,
      req.user
    );
    res.json(result);
  } catch (err) {
    next(err);
  }
};

const getCuts = async (req, res, next) => {
  try {
    const docId = parseInt(req.params.id, 10);
    const result = await budgetCutService.getCuts(docId, req.user);
    res.json(result);
  } catch (err) {
    next(err);
  }
};

module.exports = {
  cutLine,
  cancelCut,
  getCuts,
};
