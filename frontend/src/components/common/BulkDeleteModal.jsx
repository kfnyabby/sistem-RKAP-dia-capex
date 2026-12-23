import { useState } from 'react';
import PropTypes from 'prop-types';
import { useMutation } from '@tanstack/react-query';
import masterApi from '../../api/master.api';

export default function BulkDeleteModal({
  isOpen,
  onClose,
  entity,
  entityLabel = 'Data',
  mode = 'selected', // 'selected' | 'all'
  selectedIds = [],
  totalCount = 0,
  onSuccess,
}) {
  const [confirmText, setConfirmText] = useState('');
  const [result, setResult] = useState(null);
  const [errorMsg, setErrorMsg] = useState(null);

  const mutation = useMutation({
    mutationFn: () =>
      masterApi.bulkDelete(
        entity,
        mode === 'all'
          ? { mode: 'all', confirm_text: confirmText.trim() }
          : { mode: 'selected', ids: selectedIds }
      ),
    onSuccess: (data) => {
      setResult(data);
      setErrorMsg(null);
      if (onSuccess) onSuccess(data);
    },
    onError: (err) => {
      setErrorMsg(err.response?.data?.message || 'Gagal menjalankan penghapusan massal.');
    },
  });

  if (!isOpen) return null;

  const isAll = mode === 'all';
  const canConfirm = isAll
    ? confirmText.trim() === 'HAPUS SEMUA' && !mutation.isPending
    : selectedIds.length > 0 && !mutation.isPending;

  const handleSubmit = (e) => {
    e.preventDefault();
    if (!canConfirm) return;
    setErrorMsg(null);
    mutation.mutate();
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
        zIndex: 9999,
        padding: '16px',
        overflowY: 'auto',
      }}
    >
      <div
        className="card"
        style={{
          width: '100%',
          maxWidth: '540px',
          maxHeight: '90vh',
          overflowY: 'auto',
          backgroundColor: '#fff',
          borderRadius: '8px',
          boxShadow: '0 8px 30px rgba(0, 0, 0, 0.15)',
          padding: '24px',
          boxSizing: 'border-box',
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '10px',
            marginBottom: '14px',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <div
              style={{
                width: '36px',
                height: '36px',
                borderRadius: '50%',
                backgroundColor: result ? '#DDF1E4' : '#F8D9D6',
                color: result ? '#14532D' : '#8A1F1B',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontWeight: 700,
                fontSize: '18px',
                flexShrink: 0,
              }}
            >
              {result ? '✓' : '!'}
            </div>
            <h2 style={{ margin: 0, fontSize: '18px', color: '#1F2233' }}>
              {result
                ? `Hasil Hapus Massal ${entityLabel}`
                : isAll
                  ? `Hapus Semua Data ${entityLabel}`
                  : `Hapus ${selectedIds.length} ${entityLabel} Terpilih`}
            </h2>
          </div>
          <button
            type="button"
            className="btn b2"
            onClick={onClose}
            disabled={mutation.isPending}
            style={{ minHeight: '34px', padding: '0 10px', fontSize: '13px' }}
          >
            ✕
          </button>
        </div>

        {errorMsg && (
          <div
            style={{
              backgroundColor: '#F8D9D6',
              border: '1px solid #E59B96',
              color: '#8A1F1B',
              padding: '10px 12px',
              borderRadius: '6px',
              fontSize: '13px',
              marginBottom: '14px',
            }}
          >
            {errorMsg}
          </div>
        )}

        {!result ? (
          <form onSubmit={handleSubmit}>
            {isAll ? (
              <p
                style={{ margin: '0 0 12px', fontSize: '14px', color: '#1F2233', lineHeight: 1.5 }}
              >
                Anda akan menghapus permanen{' '}
                <strong>seluruh data {entityLabel.toLowerCase()}</strong> pada tab ini (mencakup
                seluruh halaman, total saat ini{' '}
                <strong>{new Intl.NumberFormat('id-ID').format(totalCount)}</strong> data).
              </p>
            ) : (
              <p
                style={{ margin: '0 0 12px', fontSize: '14px', color: '#1F2233', lineHeight: 1.5 }}
              >
                Apakah Anda yakin ingin menghapus permanen{' '}
                <strong>
                  {selectedIds.length} {entityLabel.toLowerCase()}
                </strong>{' '}
                yang dipilih?
              </p>
            )}

            <div
              style={{
                margin: '0 0 16px',
                fontSize: '12px',
                color: '#8A1F1B',
                backgroundColor: '#FDF2F1',
                border: '1px solid #F2C9C5',
                padding: '10px 12px',
                borderRadius: '6px',
                lineHeight: 1.5,
              }}
            >
              Data yang belum dipakai transaksi akan <b>dihapus permanen</b> dan tidak dapat
              dikembalikan. Data yang masih digunakan oleh anggaran, COA, jurnal, atau relasi aktif
              lainnya akan <b>dilewati otomatis</b> dan dilaporkan pada ringkasan hasil.
            </div>

            {isAll && (
              <label style={{ marginBottom: '16px' }}>
                <span>
                  Ketik <strong style={{ color: '#8A1F1B' }}>HAPUS SEMUA</strong> untuk
                  mengonfirmasi:
                </span>
                <input
                  type="text"
                  value={confirmText}
                  onChange={(e) => setConfirmText(e.target.value)}
                  placeholder="HAPUS SEMUA"
                  disabled={mutation.isPending}
                  autoComplete="off"
                />
              </label>
            )}

            <div
              style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', marginTop: '8px' }}
            >
              <button
                type="button"
                className="btn b2"
                onClick={onClose}
                disabled={mutation.isPending}
              >
                Batal
              </button>
              <button
                type="submit"
                className="btn b3"
                disabled={!canConfirm}
                style={{
                  backgroundColor: canConfirm ? '#8A1F1B' : '#F8D9D6',
                  color: canConfirm ? '#fff' : '#8A1F1B',
                  borderColor: '#8A1F1B',
                }}
              >
                {mutation.isPending
                  ? 'Menghapus...'
                  : isAll
                    ? `Hapus Semua ${entityLabel}`
                    : `Ya, Hapus ${selectedIds.length} Data`}
              </button>
            </div>
          </form>
        ) : (
          <div>
            <div
              className="card"
              style={{
                background: result.skipped_count > 0 ? '#FBE8C8' : '#DDF1E4',
                borderColor: result.skipped_count > 0 ? '#E3C58A' : '#A2D9B7',
                color: result.skipped_count > 0 ? '#7A3E00' : '#14532D',
                marginBottom: '14px',
                fontSize: '13px',
              }}
            >
              <b>{result.message}</b>
            </div>

            <div className="card" style={{ background: '#FAF7F2', marginBottom: '14px' }}>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
                <div>
                  <div className="lb">Berhasil Dihapus</div>
                  <div className="vl" style={{ color: '#14532D' }}>
                    {new Intl.NumberFormat('id-ID').format(result.deleted_count ?? 0)}
                  </div>
                </div>
                <div>
                  <div className="lb">Dilewati (Masih Dipakai)</div>
                  <div
                    className="vl"
                    style={{ color: result.skipped_count > 0 ? '#7A3E00' : '#5E6070' }}
                  >
                    {new Intl.NumberFormat('id-ID').format(result.skipped_count ?? 0)}
                  </div>
                </div>
              </div>
            </div>

            {Array.isArray(result.skipped) && result.skipped.length > 0 && (
              <div style={{ marginBottom: '14px' }}>
                <div
                  style={{
                    fontSize: '12px',
                    fontWeight: 600,
                    color: '#5E6070',
                    marginBottom: '6px',
                  }}
                >
                  Daftar data yang dilewati:
                </div>
                <div
                  style={{
                    maxHeight: '180px',
                    overflowY: 'auto',
                    border: '1px solid #E6E0D6',
                    borderRadius: '6px',
                    padding: '8px 12px',
                    fontSize: '12px',
                    background: '#fff',
                  }}
                >
                  <ul
                    style={{
                      margin: 0,
                      paddingLeft: '18px',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '4px',
                    }}
                  >
                    {result.skipped.map((item) => (
                      <li key={item.id}>
                        <b>
                          {item.code ? `[${item.code}] ` : ''}
                          {item.name}
                        </b>{' '}
                        — <span style={{ color: '#7A3E00' }}>{item.reason}</span>
                      </li>
                    ))}
                  </ul>
                  {result.skipped_count > result.skipped.length && (
                    <div style={{ marginTop: '6px', fontStyle: 'italic', color: '#5E6070' }}>
                      ... dan {result.skipped_count - result.skipped.length} data lainnya.
                    </div>
                  )}
                </div>
              </div>
            )}

            <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
              <button type="button" className="btn" onClick={onClose}>
                Selesai
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

BulkDeleteModal.propTypes = {
  isOpen: PropTypes.bool.isRequired,
  onClose: PropTypes.func.isRequired,
  entity: PropTypes.string.isRequired,
  entityLabel: PropTypes.string,
  mode: PropTypes.oneOf(['selected', 'all']),
  selectedIds: PropTypes.arrayOf(PropTypes.number),
  totalCount: PropTypes.number,
  onSuccess: PropTypes.func,
};
