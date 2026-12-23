const { z } = require('zod');

const cutLineSchema = z.object({
  approved_amount: z.coerce
    .number({
      required_error: 'Nilai yang disetujui (approved_amount) wajib diisi',
      invalid_type_error: 'Nilai yang disetujui harus berupa angka',
    })
    .int('Nilai yang disetujui harus berupa bilangan bulat')
    .min(0, 'Nilai yang disetujui (approved_amount) minimal bernilai 0'),
  reason: z
    .string({
      required_error: 'Alasan pemangkasan (reason) wajib diisi',
      invalid_type_error: 'Alasan pemangkasan harus berupa teks',
    })
    .trim()
    .min(1, 'Alasan pemangkasan wajib diisi')
    .max(1000, 'Alasan pemangkasan maksimal 1000 karakter'),
});

const validateLineType = (lineType) => {
  if (lineType !== 'expense' && lineType !== 'investment') {
    const err = new Error(
      "Tipe baris tidak valid. Pilihan yang diperbolehkan: 'expense' atau 'investment'"
    );
    err.status = 400;
    err.statusCode = 400;
    err.code = 'INVALID_LINE_TYPE';
    throw err;
  }
  return lineType;
};

module.exports = {
  cutLineSchema,
  validateLineType,
};
