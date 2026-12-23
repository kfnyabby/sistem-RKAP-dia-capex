import { Link } from 'react-router-dom';
import { useAuth } from '../../auth/AuthContext';

function formatStatusLabel(item) {
  if (item.source === 'NEW_ITEM_REQUEST') {
    if (item.status === 'MENUNGGU_COA') return 'Menunggu penentuan COA';
    if (item.status === 'DRAFT') return 'Permintaan barang baru (Draft)';
    return item.status || 'Belum ada COA';
  }
  if (item.source === 'EXPENSE_LINE') return 'Master barang belum punya COA';
  if (item.source === 'INVESTMENT_LINE') return 'Investasi belum punya COA penyusutan';
  return 'COA belum ditentukan';
}

export default function PendingCoaAlertBanner({ pendingCoa }) {
  const { user } = useAuth();
  if (!pendingCoa?.has_unassigned_coa) return null;

  const isAkuntansi = (user?.role || '').toLowerCase() === 'akuntansi';
  const items = Array.isArray(pendingCoa.items) ? pendingCoa.items : [];
  const previewItems = items.slice(0, 5);
  const remaining = Math.max(0, (pendingCoa.total_count || items.length) - previewItems.length);

  return (
    <div
      role="alert"
      className="card"
      style={{
        background: '#F8D9D6',
        borderColor: '#E5A8A3',
        color: '#8A1F1B',
        marginBottom: 16,
        padding: '12px 16px',
      }}
    >
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'flex-start',
          gap: 12,
          flexWrap: 'wrap',
        }}
      >
        <div style={{ flex: 1, minWidth: 260 }}>
          <div style={{ fontWeight: 700, fontSize: 14, marginBottom: 4 }}>
            ⚠ Ekspor laporan tidak dapat dilakukan — masih ada {pendingCoa.total_count} item/baris
            yang belum ditentukan COA-nya
          </div>
          <div style={{ fontSize: 13, lineHeight: 1.45 }}>
            {isAkuntansi
              ? 'Selesaikan penentuan COA terlebih dahulu agar seluruh usulan masuk ke laporan dan tombol Export Excel aktif kembali.'
              : 'Hubungi bagian Akuntansi untuk menyelesaikan penentuan COA (atau pastikan permintaan barang baru yang masih Draft telah diajukan).'}
          </div>

          {previewItems.length > 0 && (
            <ul style={{ margin: '8px 0 0', paddingLeft: 18, fontSize: 12.5, lineHeight: 1.5 }}>
              {previewItems.map((it) => (
                <li key={`${it.source}-${it.id}`}>
                  <b>
                    {it.unit_code ? `[${it.unit_code}] ` : ''}
                    {it.unit_name}
                  </b>{' '}
                  — {it.item_name} <span style={{ opacity: 0.85 }}>({formatStatusLabel(it)})</span>
                </li>
              ))}
              {remaining > 0 && (
                <li style={{ fontStyle: 'italic' }}>
                  …dan {remaining} item lainnya belum memiliki COA.
                </li>
              )}
            </ul>
          )}
        </div>

        {isAkuntansi && (
          <Link
            to="/proses/penentuan-coa"
            className="btn"
            style={{
              background: '#8A1F1B',
              borderColor: '#8A1F1B',
              color: '#fff',
              textDecoration: 'none',
              whiteSpace: 'nowrap',
              minHeight: '38px',
              display: 'inline-flex',
              alignItems: 'center',
            }}
          >
            Buka Penentuan COA →
          </Link>
        )}
      </div>
    </div>
  );
}
