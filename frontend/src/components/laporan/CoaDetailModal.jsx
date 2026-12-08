import { useEffect } from 'react';
import { useQuery } from '@tanstack/react-query';
import reportApi from '../../api/report.api';
import Chip from '../common/Chip';

function formatRupiah(val) {
  if (val === null || val === undefined || isNaN(val)) return '—';
  return new Intl.NumberFormat('id-ID').format(val);
}

export default function CoaDetailModal({
  coa,
  periodYear,
  companyFilter,
  unitFilter,
  selectedUnitLabel,
  onClose,
}) {
  useEffect(() => {
    if (!coa) return undefined;
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [coa, onClose]);

  const detailsQuery = useQuery({
    queryKey: ['report-expense-by-coa-details', coa?.coa_id, periodYear, companyFilter, unitFilter],
    queryFn: async () => {
      const params = { period_year: periodYear };
      if (companyFilter === 'CN' || companyFilter === 'CNH') params.company_code = companyFilter;
      if (unitFilter) params.unit_id = unitFilter;
      return reportApi.getExpenseByCoaDetails(coa.coa_id, params);
    },
    enabled: Boolean(coa?.coa_id && periodYear),
  });

  if (!coa) return null;

  const lines = Array.isArray(detailsQuery.data?.lines) ? detailsQuery.data.lines : [];
  const totals = detailsQuery.data?.totals || {
    line_count: 0,
    submitted_amount: 0,
    cut_amount: 0,
    amount: 0,
  };
  const showCompanyBadge = companyFilter === 'ALL';
  const companyLabel =
    companyFilter === 'CN' || companyFilter === 'CNH' ? companyFilter : 'CN dan CNH';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="coa-detail-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      style={{
        position: 'fixed',
        inset: 0,
        background: 'rgba(15, 23, 42, 0.58)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        zIndex: 1000,
        padding: 16,
      }}
    >
      <div
        style={{
          background: '#FAF7F2',
          borderRadius: 8,
          border: '1px solid #E6E0D6',
          width: '100%',
          maxWidth: 880,
          maxHeight: '88vh',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
          boxShadow: '0 20px 25px -5px rgba(0, 0, 0, 0.14), 0 8px 10px -6px rgba(0, 0, 0, 0.08)',
        }}
      >
        {/* Header Modal */}
        <div
          style={{
            padding: '16px 20px',
            background: '#fff',
            borderBottom: '1px solid #E6E0D6',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'flex-start',
            gap: 12,
          }}
        >
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <h2
                id="coa-detail-modal-title"
                style={{ margin: 0, fontSize: 18, color: '#1F2233' }}
              >
                Detail COA · {coa.coa_code} — {coa.coa_name}
              </h2>
              <Chip variant="nt">RKAP {periodYear}</Chip>
              <Chip variant="nt">{companyLabel}</Chip>
            </div>
            <div style={{ fontSize: 12, color: '#5E6070', marginTop: 4 }}>
              {coa.group_name
                ? `Kelompok: ${coa.group_code ? `${coa.group_code} — ` : ''}${coa.group_name}`
                : 'Rincian pengajuan per unit'}
              {selectedUnitLabel ? ` · Unit: ${selectedUnitLabel}` : ''}
            </div>
          </div>

          <button
            type="button"
            className="btn b2"
            onClick={onClose}
            style={{ minHeight: 36, padding: '0 12px', fontSize: 13, flexShrink: 0 }}
          >
            ✕ Tutup
          </button>
        </div>

        {/* Isi Modal */}
        <div style={{ padding: 16, overflowY: 'auto', flex: 1 }}>
          {/* Ringkasan Singkat */}
          {!detailsQuery.isLoading && !detailsQuery.isError && (
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))',
                gap: 10,
                marginBottom: 14,
              }}
            >
              <div className="card" style={{ padding: '10px 14px', margin: 0 }}>
                <div className="lb">Total Pengajuan</div>
                <div style={{ fontSize: 15, fontWeight: 700, color: '#1F2233', marginTop: 2 }}>
                  Rp {formatRupiah(totals.submitted_amount)}
                </div>
              </div>
              <div className="card" style={{ padding: '10px 14px', margin: 0 }}>
                <div className="lb">Total Pemangkasan</div>
                <div
                  style={{
                    fontSize: 15,
                    fontWeight: 700,
                    color: totals.cut_amount > 0 ? '#8A1F1B' : '#5E6070',
                    marginTop: 2,
                  }}
                >
                  {totals.cut_amount > 0 ? `−Rp ${formatRupiah(totals.cut_amount)}` : 'Rp 0'}
                </div>
              </div>
              <div className="card" style={{ padding: '10px 14px', margin: 0 }}>
                <div className="lb">Disetujui (Efektif)</div>
                <div style={{ fontSize: 15, fontWeight: 700, color: '#14532D', marginTop: 2 }}>
                  Rp {formatRupiah(totals.amount)}
                </div>
              </div>
            </div>
          )}

          {/* Tabel Rincian */}
          <div className="card sc" style={{ padding: 0, margin: 0 }}>
            {detailsQuery.isLoading ? (
              <div style={{ padding: 36, textAlign: 'center', color: '#5E6070', fontSize: 13 }}>
                Memuat detail pengajuan COA...
              </div>
            ) : detailsQuery.isError ? (
              <div style={{ padding: 36, textAlign: 'center', color: '#8A1F1B', fontSize: 13 }}>
                Gagal memuat detail COA:{' '}
                {detailsQuery.error?.response?.data?.message || detailsQuery.error?.message}
              </div>
            ) : lines.length === 0 ? (
              <div style={{ padding: 36, textAlign: 'center', color: '#5E6070', fontSize: 13 }}>
                Tidak ada rincian pengajuan untuk akun COA ini pada filter yang dipilih.
              </div>
            ) : (
              <table className="rk">
                <thead>
                  <tr>
                    <th style={{ width: 44 }}>No.</th>
                    <th style={{ width: '28%' }}>Nama Unit</th>
                    <th>Keterangan</th>
                    <th className="r" style={{ width: 155 }}>
                      Pengajuan (Rp)
                    </th>
                    <th className="r" style={{ width: 165 }}>
                      Pemangkasan (Rp)
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {lines.map((line, idx) => {
                    const hasNote =
                      Boolean(line.note && line.note.trim()) &&
                      line.note.trim().toLowerCase() !==
                        String(line.item_name || '').trim().toLowerCase();
                    const hasCut = (line.cut_amount || 0) > 0;

                    return (
                      <tr key={line.line_id}>
                        <td className="k">{idx + 1}</td>
                        <td>
                          <div style={{ fontWeight: 600, color: '#1F2233' }}>
                            {line.unit_name}
                          </div>
                          <div style={{ fontSize: 11, color: '#5E6070', marginTop: 2 }}>
                            {showCompanyBadge && line.company_code ? `${line.company_code} · ` : ''}
                            {line.unit_code ? `[${line.unit_code}]` : '—'}
                          </div>
                        </td>
                        <td>
                          <div style={{ color: '#1F2233' }}>{line.item_name || '—'}</div>
                          {hasNote && (
                            <div style={{ fontSize: 12, color: '#5E6070', marginTop: 2 }}>
                              {line.note}
                            </div>
                          )}
                        </td>
                        <td className="r" style={{ whiteSpace: 'nowrap' }}>
                          {formatRupiah(line.submitted_amount)}
                        </td>
                        <td
                          className="r"
                          style={{
                            color: hasCut ? '#8A1F1B' : '#9A97A8',
                            fontWeight: hasCut ? 600 : 400,
                          }}
                        >
                          <div style={{ whiteSpace: 'nowrap' }}>
                            {hasCut ? `−${formatRupiah(line.cut_amount)}` : '0'}
                          </div>
                          {hasCut && line.cut_reason && (
                            <div
                              style={{
                                fontSize: 11,
                                color: '#5E6070',
                                fontWeight: 400,
                                fontStyle: 'italic',
                                marginTop: 2,
                              }}
                            >
                              &ldquo;{line.cut_reason}&rdquo;
                            </div>
                          )}
                        </td>
                      </tr>
                    );
                  })}

                  <tr className="t">
                    <td colSpan={3}>TOTAL ({formatRupiah(totals.line_count)} baris)</td>
                    <td className="r" style={{ whiteSpace: 'nowrap' }}>
                      Rp {formatRupiah(totals.submitted_amount)}
                    </td>
                    <td
                      className="r"
                      style={{
                        whiteSpace: 'nowrap',
                        color: totals.cut_amount > 0 ? '#F8D9D6' : '#fff',
                      }}
                    >
                      {totals.cut_amount > 0 ? `−Rp ${formatRupiah(totals.cut_amount)}` : '0'}
                    </td>
                  </tr>
                </tbody>
              </table>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
