import { useState } from 'react';
import PropTypes from 'prop-types';
import { useMutation } from '@tanstack/react-query';
import masterApi from '../../api/master.api';
import SearchableSelect from '../common/SearchableSelect';

export default function InvestmentCategoryModal({
  isOpen,
  onClose,
  category,
  coaList = [],
  onSuccess,
  onDelete,
}) {
  const [name, setName] = useState(category?.name || '');
  const [usefulLifeMonths, setUsefulLifeMonths] = useState(category?.useful_life_months || 60);
  const [depreciationCoaId, setDepreciationCoaId] = useState(category?.depreciation_coa_id || '');
  const [errorMsg, setErrorMsg] = useState(null);

  const mutation = useMutation({
    mutationFn: (payload) =>
      category?.id
        ? masterApi.updateInvestmentCategory(category.id, payload)
        : masterApi.createInvestmentCategory(payload),
    onSuccess: () => {
      if (onSuccess) onSuccess();
      onClose();
    },
    onError: (err) => {
      setErrorMsg(err.response?.data?.message || 'Gagal menyimpan kategori investasi');
    },
  });

  if (!isOpen) return null;

  const handleSubmit = (e) => {
    e.preventDefault();
    setErrorMsg(null);
    mutation.mutate({
      name: name.trim(),
      useful_life_months: Math.max(1, parseInt(usefulLifeMonths, 10) || 60),
      depreciation_coa_id: depreciationCoaId ? Number(depreciationCoaId) : null,
    });
  };

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        backgroundColor: 'rgba(35, 43, 74, 0.45)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        zIndex: 1000,
        padding: '16px',
        overflowY: 'auto',
      }}
    >
      <div
        className="card"
        style={{
          maxWidth: '480px',
          width: '100%',
          maxHeight: '90vh',
          overflowY: 'auto',
          boxShadow: '0 8px 30px rgba(0, 0, 0, 0.15)',
        }}
      >
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            marginBottom: '16px',
          }}
        >
          <div>
            <h2 style={{ margin: 0, fontSize: '18px' }}>
              {category?.id ? 'Ubah Kategori Investasi' : 'Tambah Kategori Investasi Baru'}
            </h2>
            <div style={{ fontSize: '12px', color: '#5E6070', marginTop: '2px' }}>
              Atur nama kategori, masa manfaat, dan pemetaan akun beban penyusutan
            </div>
          </div>
          <button
            type="button"
            className="btn b2"
            onClick={onClose}
            style={{ minHeight: '36px', padding: '0 12px' }}
          >
            ✕ Tutup
          </button>
        </div>

        {errorMsg && (
          <div
            className="card"
            style={{
              background: '#F8D9D6',
              borderColor: '#E59B96',
              color: '#8A1F1B',
              marginBottom: '14px',
            }}
          >
            {errorMsg}
          </div>
        )}

        <form onSubmit={handleSubmit}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
            <label>
              Nama Kategori Investasi
              <input
                type="text"
                required
                maxLength={100}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="cth. PERALATAN MEDIS"
              />
            </label>

            <label>
              Masa Manfaat (Bulan)
              <input
                type="number"
                min="1"
                required
                value={usefulLifeMonths}
                onChange={(e) => setUsefulLifeMonths(e.target.value)}
              />
              <span style={{ fontSize: '11px', color: '#5E6070', marginTop: '3px' }}>
                Contoh: 120 bulan (10 tahun), 60 bulan (5 tahun), 48 bulan (4 tahun).
              </span>
            </label>

            <label>
              Akun COA Biaya Penyusutan
              <SearchableSelect
                value={depreciationCoaId}
                onChange={(e) => setDepreciationCoaId(e.target.value)}
              >
                <option value="">-- Pilih Akun COA Penyusutan --</option>
                {coaList.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.code} - {c.name}
                  </option>
                ))}
              </SearchableSelect>
              <span style={{ fontSize: '11px', color: '#5E6070', marginTop: '3px' }}>
                Akun beban penyusutan yang akan otomatis dipilih saat pengajuan anggaran investasi.
              </span>
            </label>

            <div style={{ display: 'flex', gap: '8px', marginTop: '8px', alignItems: 'center' }}>
              {category?.id && onDelete && (
                <button
                  type="button"
                  className="btn b3"
                  style={{ marginRight: 'auto' }}
                  onClick={() => {
                    onClose();
                    onDelete(category);
                  }}
                  disabled={mutation.isPending}
                >
                  Hapus
                </button>
              )}
              <button type="submit" className="btn" disabled={mutation.isPending}>
                {mutation.isPending
                  ? 'Menyimpan...'
                  : category?.id
                    ? 'Simpan Perubahan'
                    : 'Tambahkan'}
              </button>
              <button
                type="button"
                className="btn b2"
                onClick={onClose}
                disabled={mutation.isPending}
              >
                Batal
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}

InvestmentCategoryModal.propTypes = {
  isOpen: PropTypes.bool.isRequired,
  onClose: PropTypes.func.isRequired,
  category: PropTypes.object,
  coaList: PropTypes.array,
  onSuccess: PropTypes.func,
  onDelete: PropTypes.func,
};
