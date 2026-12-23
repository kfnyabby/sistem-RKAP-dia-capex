import { useState } from 'react';
import PropTypes from 'prop-types';
import { useMutation } from '@tanstack/react-query';
import masterApi from '../../api/master.api';

export default function CoaGroupFormModal({ isOpen, onClose, group, onSuccess, onDelete }) {
  const [code, setCode] = useState(group?.code || '');
  const [name, setName] = useState(group?.name || '');
  const [errorMsg, setErrorMsg] = useState(null);

  const mutation = useMutation({
    mutationFn: (payload) =>
      group?.id ? masterApi.updateCoaGroup(group.id, payload) : masterApi.createCoaGroup(payload),
    onSuccess: () => {
      if (onSuccess) onSuccess();
      onClose();
    },
    onError: (err) => {
      setErrorMsg(err.response?.data?.message || 'Gagal menyimpan data kategori biaya');
    },
  });

  if (!isOpen) return null;

  const handleSubmit = (e) => {
    e.preventDefault();
    setErrorMsg(null);
    mutation.mutate({
      code: code.trim(),
      name: name.trim(),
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
              {group?.id ? 'Ubah Kategori Biaya' : 'Tambah Kategori Biaya Baru'}
            </h2>
            <div style={{ fontSize: '12px', color: '#5E6070', marginTop: '2px' }}>
              Kelompok biaya (Jenis COA) untuk pengelompokan akun pada laporan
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
              Kode Kelompok Biaya
              <input
                type="text"
                required
                maxLength={50}
                value={code}
                onChange={(e) => setCode(e.target.value)}
                placeholder="cth. 4.1 atau 5.8"
              />
            </label>

            <label>
              Nama Kelompok Biaya
              <input
                type="text"
                required
                maxLength={255}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="cth. Biaya Bahan Medis"
              />
            </label>

            <div style={{ display: 'flex', gap: '8px', marginTop: '8px', alignItems: 'center' }}>
              {group?.id && onDelete && (
                <button
                  type="button"
                  className="btn b3"
                  style={{ marginRight: 'auto' }}
                  onClick={() => {
                    onClose();
                    onDelete(group);
                  }}
                  disabled={mutation.isPending}
                >
                  Hapus
                </button>
              )}
              <button type="submit" className="btn" disabled={mutation.isPending}>
                {mutation.isPending ? 'Menyimpan...' : group?.id ? 'Simpan Perubahan' : 'Tambahkan'}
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

CoaGroupFormModal.propTypes = {
  isOpen: PropTypes.bool.isRequired,
  onClose: PropTypes.func.isRequired,
  group: PropTypes.object,
  onSuccess: PropTypes.func,
  onDelete: PropTypes.func,
};
