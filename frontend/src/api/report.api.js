import api from './axios';

export const reportApi = {
  // 1. Rekapitulasi Anggaran Biaya per COA
  getExpenseByCoa: async (params = {}) => {
    const res = await api.get('/reports/expense-by-coa', { params });
    return res.data;
  },

  // 1b. Rincian baris Anggaran Biaya untuk satu COA (pop-up Detail)
  getExpenseByCoaDetails: async (coaId, params = {}) => {
    const res = await api.get(`/reports/expense-by-coa/${coaId}/details`, { params });
    return res.data;
  },

  // 2. Ringkasan Anggaran Investasi (group_by: 'category' | 'month')
  getInvestmentSummary: async (params = {}) => {
    const res = await api.get('/reports/investment-summary', { params });
    return res.data;
  },

  // 3. Laporan Rekap Gabungan CN & CNH (Hierarkis Perusahaan -> Unit -> Lines)
  getConsolidated: async (params = {}) => {
    const res = await api.get('/reports/consolidated', { params });
    return res.data;
  },

  // 4. Laporan Matriks Unit x COA (Format ERP)
  getMatrix: async (params = {}) => {
    const res = await api.get('/reports/matrix', { params });
    return res.data;
  },

  // 4b. Cek item/baris yang belum ditentukan COA-nya pada cakupan laporan
  getPendingCoa: async (params = {}) => {
    const res = await api.get('/reports/pending-coa', { params });
    return res.data;
  },

  // 5. Ekspor Excel (.xlsx)
  exportExcel: async (reportType, params = {}) => {
    const res = await api.get('/reports/export', {
      params: {
        report: reportType,
        format: 'xlsx',
        ...params,
      },
      responseType: 'blob',
    });
    return res;
  },

  // Helper membaca pesan error JSON saat endpoint export (responseType: blob) mengembalikan 4xx/5xx
  extractBlobErrorMessage: async (err, fallbackMessage) => {
    try {
      const data = err?.response?.data;
      if (data instanceof Blob) {
        const text = await data.text();
        const parsed = JSON.parse(text);
        if (parsed?.message) return parsed.message;
      } else if (data?.message) {
        return data.message;
      }
    } catch {
      // gunakan fallbackMessage
    }
    return fallbackMessage;
  },
};

export default reportApi;
