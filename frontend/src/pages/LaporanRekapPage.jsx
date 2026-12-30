import { useState, useMemo } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import reportApi from '../api/report.api';
import budgetApi from '../api/budget.api';
import masterApi from '../api/master.api';
import PageHeader from '../components/common/PageHeader';
import Chip from '../components/common/Chip';
import PendingCoaAlertBanner from '../components/laporan/PendingCoaAlertBanner';
import SearchableSelect from '../components/common/SearchableSelect';

function formatRupiah(val) {
  if (val === null || val === undefined || isNaN(val)) return '—';
  return new Intl.NumberFormat('id-ID').format(val);
}

export default function LaporanRekapPage() {
  // Filters
  const [selectedYear, setSelectedYear] = useState('');
  const [companyFilter, setCompanyFilter] = useState('ALL'); // 'ALL' | 'CN' | 'CNH'
  const [typeFilter, setTypeFilter] = useState('ALL'); // 'ALL' | 'BIAYA' | 'INVESTASI'
  const [unitFilter, setUnitFilter] = useState('');
  const [basis, setBasis] = useState('net'); // 'net' | 'submitted'
  const [isExporting, setIsExporting] = useState(false);

  // 1. Load Periods
  const periodsQuery = useQuery({
    queryKey: ['periods'],
    queryFn: async () => {
      const data = await budgetApi.getPeriods();
      return Array.isArray(data) ? data : data?.data || [];
    },
  });

  const periods = useMemo(() => {
    const raw = periodsQuery.data;
    return Array.isArray(raw) ? raw : raw?.data || [];
  }, [periodsQuery.data]);

  const activeYear = selectedYear || (periods.length > 0 ? String(periods[0].year) : '2027');

  // 2. Load Units untuk filter dropdown
  const unitsQuery = useQuery({
    queryKey: ['units', companyFilter],
    queryFn: async () => {
      const params = {};
      if (companyFilter !== 'ALL') params.company_code = companyFilter;
      const res = await masterApi.getUnits(params);
      if (Array.isArray(res)) return res;
      if (Array.isArray(res?.data)) return res.data;
      return [];
    },
  });

  const units = useMemo(() => {
    const raw = unitsQuery.data;
    if (Array.isArray(raw)) return raw;
    if (Array.isArray(raw?.data)) return raw.data;
    return [];
  }, [unitsQuery.data]);

  // 3. Load Consolidated Report Data
  const consolidatedQuery = useQuery({
    queryKey: ['report-consolidated', activeYear, companyFilter, typeFilter, unitFilter, basis],
    queryFn: async () => {
      if (!activeYear) return null;
      const params = {
        period_year: activeYear,
        type: typeFilter,
        basis,
      };
      if (companyFilter === 'CN') params.company_code = 'CN';
      if (companyFilter === 'CNH') params.company_code = 'CNH';
      if (unitFilter) params.unit_id = unitFilter;

      const data = await reportApi.getConsolidated(params);
      return data || null;
    },
    enabled: Boolean(activeYear),
  });

  const reportData = consolidatedQuery.data;

  // 4. Cek item/baris yang belum ditentukan COA-nya (memblokir ekspor)
  const pendingCoaQuery = useQuery({
    queryKey: ['report-pending-coa', 'consolidated', activeYear, companyFilter, unitFilter],
    queryFn: async () => {
      const params = { period_year: activeYear };
      if (companyFilter === 'CN' || companyFilter === 'CNH') params.company_code = companyFilter;
      if (unitFilter) params.unit_id = unitFilter;
      return await reportApi.getPendingCoa(params);
    },
    enabled: Boolean(activeYear),
  });
  const pendingCoa = pendingCoaQuery.data;
  const hasUnassignedCoa = Boolean(pendingCoa?.has_unassigned_coa);

  // Handler Export Excel
  const handleExportExcel = async () => {
    if (hasUnassignedCoa) {
      alert(
        `Ekspor diblokir: masih ada ${pendingCoa.total_count} item/baris yang belum ditentukan COA-nya.`
      );
      return;
    }
    try {
      setIsExporting(true);
      const params = {
        period_year: activeYear,
        type: typeFilter,
        basis,
      };
      if (companyFilter === 'CN') params.company_code = 'CN';
      if (companyFilter === 'CNH') params.company_code = 'CNH';
      if (unitFilter) params.unit_id = unitFilter;

      const res = await reportApi.exportExcel('consolidated', params);
      const blob = new Blob([res.data], {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      });
      const url = window.URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.setAttribute('download', `Rekap_Konsolidasi_RKAP_${activeYear}_${Date.now()}.xlsx`);
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.URL.revokeObjectURL(url);
    } catch (err) {
      const msg = await reportApi.extractBlobErrorMessage(err, 'Gagal mengekspor laporan ke Excel');
      alert(msg);
    } finally {
      setIsExporting(false);
    }
  };

  const companies = useMemo(() => reportData?.companies || [], [reportData?.companies]);
  const grandTotal = reportData?.grand_total || { rkap: null, realisasi: null };

  return (
    <>
      <style>{`
        .rk-wrap { max-height: calc(100vh - 250px); overflow: auto; }
        .rk { border-collapse: separate; border-spacing: 0; width: 100%; }
        .rk thead th { position: sticky; top: 0; z-index: 6; background: #FAF9F6; color: #4B5C55; box-shadow: inset 0 -2px 0 #DFE5E1; }
        .rk tr.c td { background: #006A4E; color: #fff; font-weight: 600; border-top: 0; padding: 10px 8px; }
        .rk tr.u td { border-top: 2px solid #006A4E; background: #F4F7F5; color: #093624; font-weight: 600; padding: 9px 8px; }
        .rk tr.s td { font-weight: 600; background: #FFF3B0; color: #1F2233; border-bottom: 1px solid #EBD46A; padding: 8px; }
        .rk tr.s-comp td { font-weight: 700; background: #FFE98A; color: #093624; border-top: 1px solid #E1AD01; border-bottom: 2px solid #D4AF37; padding: 9px 8px; }
        .rk tr.t td { background: #093624; color: #fff; font-weight: 700; padding: 10px 8px; }
        .rk td.k { color: #5E6070; font-size: 13px; }
      `}</style>

      <PageHeader
        title="Laporan · Rekap Anggaran Gabungan CN dan CNH"
        chips={<Chip variant="nt">RKAP {activeYear}</Chip>}
      />

      {/* Sub-navigasi Tab Antara Rekap dan Matriks */}
      <div className="row" style={{ marginBottom: 12 }}>
        <Link
          to="/laporan/rekap"
          className="chip ok"
          style={{ padding: '10px 16px', textDecoration: 'none', fontWeight: 600 }}
        >
          Rekap per unit
        </Link>
        <Link
          to="/laporan/matriks"
          className="chip nt"
          style={{ padding: '10px 16px', textDecoration: 'none' }}
        >
          Matriks unit × COA (format ERP)
        </Link>
        <Link
          to="/laporan/per-coa"
          className="chip nt"
          style={{ padding: '10px 16px', textDecoration: 'none' }}
        >
          Laporan per COA
        </Link>
      </div>

      {/* Baris Filter Mockup */}
      <div className="card" style={{ padding: '12px 16px', marginBottom: 16 }}>
        <div className="row filter-row">
          <label htmlFor="fy" style={{ minWidth: 120 }}>
            Periode
            <SearchableSelect
              id="fy"
              value={activeYear}
              onChange={(e) => setSelectedYear(e.target.value)}
            >
              {periods.map((p) => (
                <option key={p.id} value={String(p.year)}>
                  TH {p.year}
                </option>
              ))}
            </SearchableSelect>
          </label>

          <label htmlFor="fp" style={{ minWidth: 150 }}>
            Perusahaan
            <SearchableSelect
              id="fp"
              value={companyFilter}
              onChange={(e) => {
                setCompanyFilter(e.target.value);
                setUnitFilter('');
              }}
            >
              <option value="ALL">CN dan CNH</option>
              <option value="CN">CN</option>
              <option value="CNH">CNH</option>
            </SearchableSelect>
          </label>

          <label htmlFor="fj" style={{ minWidth: 170 }}>
            Jenis
            <SearchableSelect
              id="fj"
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value)}
            >
              <option value="ALL">Biaya dan Investasi</option>
              <option value="BIAYA">Biaya</option>
              <option value="INVESTASI">Investasi</option>
            </SearchableSelect>
          </label>

          <label htmlFor="fu" style={{ flex: 1, minWidth: 200 }}>
            Unit
            <SearchableSelect
              id="fu"
              value={unitFilter}
              onChange={(e) => setUnitFilter(e.target.value)}
            >
              <option value="">Semua unit</option>
              {(Array.isArray(units) ? units : []).map((u) => (
                <option key={u.id} value={String(u.id)}>
                  [{u.code}] {u.name}
                </option>
              ))}
            </SearchableSelect>
          </label>

          <label htmlFor="fd" style={{ minWidth: 190 }}>
            Dasar angka
            <SearchableSelect id="fd" value={basis} onChange={(e) => setBasis(e.target.value)}>
              <option value="net">Setelah pemangkasan (net)</option>
              <option value="submitted">Sebelum pemangkasan (diajukan)</option>
            </SearchableSelect>
          </label>

          <button
            type="button"
            className="btn b2"
            onClick={handleExportExcel}
            disabled={isExporting || hasUnassignedCoa}
            title={
              hasUnassignedCoa
                ? 'Tidak dapat mengekspor karena masih ada COA yang belum ditentukan'
                : undefined
            }
          >
            {isExporting ? 'Mengekspor...' : 'Export Excel'}
          </button>
        </div>
      </div>

      <PendingCoaAlertBanner pendingCoa={pendingCoa} />

      {/* Tabel Rekapitulasi Hierarkis (.rk) */}
      <div className="card sc rk-wrap" style={{ padding: 0 }}>
        {consolidatedQuery.isLoading ? (
          <div style={{ padding: 48, textAlign: 'center', color: '#5E6070', fontSize: 13 }}>
            Memuat laporan rekapitulasi anggaran gabungan...
          </div>
        ) : consolidatedQuery.isError ? (
          <div style={{ padding: 48, textAlign: 'center', color: '#8A1F1B', fontSize: 13 }}>
            Gagal memuat laporan:{' '}
            {consolidatedQuery.error?.response?.data?.message || consolidatedQuery.error?.message}
          </div>
        ) : companies.length === 0 ? (
          <div style={{ padding: 48, textAlign: 'center', color: '#5E6070', fontSize: 13 }}>
            Belum ada data anggaran yang tersedia untuk periode RKAP {activeYear}.
          </div>
        ) : (
          <table className="rk">
            <thead>
              <tr>
                <th>Uraian</th>
                <th style={{ width: 120 }}>Kode</th>
                <th className="r" style={{ width: 160 }}>
                  RKAP {activeYear}
                </th>
                <th className="r" style={{ width: 160 }}>
                  Realisasi {Number(activeYear) - 1}
                </th>
                <th style={{ width: 110, textAlign: 'center' }}>Pemakaian</th>
              </tr>
            </thead>
            <tbody>
              {companies.map((comp) => (
                <CompanyRows key={comp.company_id || comp.company_code} comp={comp} />
              ))}

              {/* Baris Grand Total Gabungan CN + CNH */}
              <tr className="t">
                <td colSpan={2}>TOTAL CN + CNH</td>
                <td className="r">
                  <div>Rp {formatRupiah(grandTotal.rkap)}</div>
                  {(grandTotal.cut_total || 0) > 0 && (
                    <div style={{ fontSize: 11, color: '#F8D9D6', fontWeight: 600 }}>
                      Potongan: −Rp {formatRupiah(grandTotal.cut_total)}
                    </div>
                  )}
                  {(grandTotal.depreciation_total || 0) > 0 && (
                    <div style={{ fontSize: 11, color: '#FFF3B0', fontWeight: 500 }}>
                      Susut Inv: Rp {formatRupiah(grandTotal.depreciation_total)}
                    </div>
                  )}
                </td>
                <td className="r">
                  {grandTotal.realisasi !== null ? `Rp ${formatRupiah(grandTotal.realisasi)}` : '—'}
                </td>
                <td style={{ textAlign: 'center' }}>
                  {grandTotal.rkap && grandTotal.realisasi !== null ? (
                    <Chip
                      variant={
                        Math.round((grandTotal.realisasi / grandTotal.rkap) * 100) > 100
                          ? 'bd'
                          : Math.round((grandTotal.realisasi / grandTotal.rkap) * 100) > 80
                            ? 'wn'
                            : 'ok'
                      }
                    >
                      {Math.round((grandTotal.realisasi / grandTotal.rkap) * 100)}%
                    </Chip>
                  ) : null}
                </td>
              </tr>
            </tbody>
          </table>
        )}
      </div>
    </>
  );
}

function CompanyRows({ comp }) {
  return (
    <>
      {/* Header Perusahaan */}
      <tr className="c">
        <td colSpan={5}>
          {comp.company_name} ({comp.company_code})
        </td>
      </tr>

      {/* Daftar Unit di Perusahaan Ini */}
      {(Array.isArray(comp?.units) ? comp.units : []).map((unit) => (
        <UnitRows key={unit.unit_id || unit.code} unit={unit} />
      ))}

      {/* Subtotal Perusahaan */}
      <tr className="s-comp">
        <td colSpan={2}>SUBTOTAL {comp.company_code}</td>
        <td className="r">
          <div>Rp {formatRupiah(comp.subtotal?.rkap)}</div>
          {(comp.subtotal?.cut_total || 0) > 0 && (
            <div style={{ fontSize: 11, color: '#8A1F1B' }}>
              Potongan: −Rp {formatRupiah(comp.subtotal.cut_total)}
            </div>
          )}
          {(comp.subtotal?.depreciation_total || 0) > 0 && (
            <div style={{ fontSize: 11, color: '#093624' }}>
              Susut Inv: Rp {formatRupiah(comp.subtotal.depreciation_total)}
            </div>
          )}
        </td>
        <td className="r">
          {comp.subtotal?.realisasi !== null ? `Rp ${formatRupiah(comp.subtotal?.realisasi)}` : '—'}
        </td>
        <td style={{ textAlign: 'center' }}>
          {comp.subtotal?.rkap && comp.subtotal?.realisasi !== null ? (
            <Chip
              variant={
                Math.round((comp.subtotal.realisasi / comp.subtotal.rkap) * 100) > 100
                  ? 'bd'
                  : Math.round((comp.subtotal.realisasi / comp.subtotal.rkap) * 100) > 80
                    ? 'wn'
                    : 'ok'
              }
            >
              {Math.round((comp.subtotal.realisasi / comp.subtotal.rkap) * 100)}%
            </Chip>
          ) : null}
        </td>
      </tr>
    </>
  );
}

function UnitRows({ unit }) {
  return (
    <>
      {/* Header Unit */}
      <tr className="u">
        <td colSpan={5}>
          [{unit.code}] {unit.name}
        </td>
      </tr>

      {/* Baris-Baris Anggaran Unit */}
      {(Array.isArray(unit?.lines) ? unit.lines : []).map((line, idx) => (
        <tr key={`${unit.unit_id}_${line.kind}_${line.coa_code}_${idx}`}>
          <td style={{ paddingLeft: 24 }}>
            {line.kind === 'INVESTASI' ? `Investasi: ${line.name}` : line.name}
          </td>
          <td className="k">{line.coa_code || (line.kind === 'INVESTASI' ? 'Capex' : '—')}</td>
          <td className="r">{line.rkap !== null ? formatRupiah(line.rkap) : '—'}</td>
          <td className="r">{line.realisasi !== null ? formatRupiah(line.realisasi) : '—'}</td>
          <td style={{ textAlign: 'center' }}>
            {line.usage_percent !== null ? (
              <Chip
                variant={line.usage_percent > 100 ? 'bd' : line.usage_percent > 80 ? 'wn' : 'ok'}
              >
                {line.usage_percent}%
              </Chip>
            ) : (
              <span style={{ color: '#9A97A8', fontSize: 12 }}>—</span>
            )}
          </td>
        </tr>
      ))}

      {/* Subtotal Unit */}
      <tr className="s">
        <td colSpan={2} style={{ paddingLeft: 24 }}>
          Subtotal unit
        </td>
        <td className="r">
          <div>{unit.subtotal?.rkap !== null ? formatRupiah(unit.subtotal?.rkap) : '—'}</div>
          {(unit.subtotal?.cut_total || 0) > 0 && (
            <div style={{ fontSize: 11, color: '#8A1F1B' }}>
              Potongan: −Rp {formatRupiah(unit.subtotal.cut_total)}
            </div>
          )}
          {(unit.subtotal?.depreciation_total || 0) > 0 && (
            <div style={{ fontSize: 11, color: '#4B5C55' }}>
              Susut Inv: Rp {formatRupiah(unit.subtotal.depreciation_total)}
            </div>
          )}
        </td>
        <td className="r">
          {unit.subtotal?.realisasi !== null ? formatRupiah(unit.subtotal?.realisasi) : '—'}
        </td>
        <td style={{ textAlign: 'center' }}>
          {unit.subtotal?.rkap && unit.subtotal?.realisasi !== null ? (
            <Chip
              variant={
                Math.round((unit.subtotal.realisasi / unit.subtotal.rkap) * 100) > 100
                  ? 'bd'
                  : Math.round((unit.subtotal.realisasi / unit.subtotal.rkap) * 100) > 80
                    ? 'wn'
                    : 'ok'
              }
            >
              {Math.round((unit.subtotal.realisasi / unit.subtotal.rkap) * 100)}%
            </Chip>
          ) : null}
        </td>
      </tr>
    </>
  );
}
