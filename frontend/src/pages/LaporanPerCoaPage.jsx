import { useState, useMemo, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import reportApi from '../api/report.api';
import budgetApi from '../api/budget.api';
import masterApi from '../api/master.api';
import PageHeader from '../components/common/PageHeader';
import Chip from '../components/common/Chip';
import CoaDetailModal from '../components/laporan/CoaDetailModal';
import PendingCoaAlertBanner from '../components/laporan/PendingCoaAlertBanner';
import SearchableSelect from '../components/common/SearchableSelect';

function formatRupiah(val) {
  if (val === null || val === undefined || isNaN(val)) return '—';
  return new Intl.NumberFormat('id-ID').format(val);
}

export default function LaporanPerCoaPage() {
  const [selectedYear, setSelectedYear] = useState('');
  const [companyFilter, setCompanyFilter] = useState('ALL'); // 'ALL' | 'CN' | 'CNH'
  const [groupFilter, setGroupFilter] = useState('');
  const [unitFilter, setUnitFilter] = useState('');
  const [searchInput, setSearchInput] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [isExporting, setIsExporting] = useState(false);
  const [selectedCoa, setSelectedCoa] = useState(null);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchInput.trim());
    }, 300);
    return () => clearTimeout(timer);
  }, [searchInput]);

  // 1. Load Periods (deduplikasi tahun unik)
  const periodsQuery = useQuery({
    queryKey: ['periods'],
    queryFn: async () => {
      const data = await budgetApi.getPeriods();
      return Array.isArray(data) ? data : (data?.data || []);
    },
  });

  const uniqueYears = useMemo(() => {
    const raw = Array.isArray(periodsQuery.data) ? periodsQuery.data : [];
    const seen = new Set();
    const list = [];
    for (const p of raw) {
      const y = String(p.year);
      if (!seen.has(y)) {
        seen.add(y);
        list.push(y);
      }
    }
    return list;
  }, [periodsQuery.data]);

  const activeYear = selectedYear || (uniqueYears.length > 0 ? uniqueYears[0] : '2027');

  // 2. Load Kelompok COA
  const coaGroupsQuery = useQuery({
    queryKey: ['coa-groups'],
    queryFn: async () => {
      const res = await masterApi.getCoaGroups();
      return Array.isArray(res) ? res : (res?.data || []);
    },
  });

  const coaGroups = useMemo(() => {
    const raw = coaGroupsQuery.data;
    return Array.isArray(raw) ? raw : (raw?.data || []);
  }, [coaGroupsQuery.data]);

  // 3. Load Units sesuai perusahaan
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

  const selectedUnitLabel = useMemo(() => {
    if (!unitFilter) return '';
    const found = units.find((u) => String(u.id) === String(unitFilter));
    return found ? `[${found.code || '—'}] ${found.name}` : '';
  }, [units, unitFilter]);

  // 4. Load Data Laporan Biaya per COA
  const coaReportQuery = useQuery({
    queryKey: ['report-expense-by-coa', activeYear, companyFilter, groupFilter, unitFilter, debouncedSearch],
    queryFn: async () => {
      if (!activeYear) return [];
      const params = { period_year: activeYear };
      if (companyFilter === 'CN' || companyFilter === 'CNH') params.company_code = companyFilter;
      if (groupFilter) params.group_id = groupFilter;
      if (unitFilter) params.unit_id = unitFilter;
      if (debouncedSearch) params.q = debouncedSearch;

      const data = await reportApi.getExpenseByCoa(params);
      return Array.isArray(data) ? data : [];
    },
    enabled: Boolean(activeYear),
  });

  const rows = useMemo(
    () => (Array.isArray(coaReportQuery.data) ? coaReportQuery.data : []),
    [coaReportQuery.data]
  );

  // Pengelompokan per Kelompok COA beserta subtotal dan grand total
  const { groupedSections, grandTotals } = useMemo(() => {
    const map = new Map();
    let totalLines = 0;
    let totalSubmitted = 0;
    let totalCut = 0;
    let totalEffective = 0;
    let totalReal = 0;
    let hasAnyReal = false;

    for (const r of rows) {
      const key = r.group_id ? String(r.group_id) : 'UNGROUPED';
      if (!map.has(key)) {
        map.set(key, {
          key,
          group_code: r.group_code,
          group_name: r.group_name || 'Tanpa Kelompok',
          rows: [],
          line_count: 0,
          submitted_amount: 0,
          cut_amount: 0,
          amount: 0,
          realisasi_sum: 0,
          has_realisasi: false,
        });
      }

      const sec = map.get(key);
      const sub = Number(r.submitted_amount) || 0;
      const cut = Number(r.cut_amount) || 0;
      const net = Number(r.amount) || 0;
      const lines = Number(r.line_count) || 0;
      const hasReal = r.realisasi !== null && r.realisasi !== undefined;
      const realVal = hasReal ? Number(r.realisasi) : 0;

      sec.rows.push(r);
      sec.line_count += lines;
      sec.submitted_amount += sub;
      sec.cut_amount += cut;
      sec.amount += net;
      if (hasReal) {
        sec.realisasi_sum += realVal;
        sec.has_realisasi = true;
      }

      totalLines += lines;
      totalSubmitted += sub;
      totalCut += cut;
      totalEffective += net;
      if (hasReal) {
        totalReal += realVal;
        hasAnyReal = true;
      }
    }

    const sections = Array.from(map.values()).map((sec) => ({
      ...sec,
      realisasi: sec.has_realisasi ? sec.realisasi_sum : null,
      usage_percent:
        sec.has_realisasi && sec.amount > 0
          ? Math.round((sec.realisasi_sum / sec.amount) * 100)
          : null,
    }));

    return {
      groupedSections: sections,
      grandTotals: {
        line_count: totalLines,
        submitted_amount: totalSubmitted,
        cut_amount: totalCut,
        amount: totalEffective,
        realisasi: hasAnyReal ? totalReal : null,
        usage_percent:
          hasAnyReal && totalEffective > 0
            ? Math.round((totalReal / totalEffective) * 100)
            : null,
      },
    };
  }, [rows]);

  // 5. Cek item/baris yang belum ditentukan COA-nya (memblokir ekspor)
  const pendingCoaQuery = useQuery({
    queryKey: ['report-pending-coa', 'expense-by-coa', activeYear, companyFilter, unitFilter],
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

  const handleExportExcel = async () => {
    if (hasUnassignedCoa) {
      alert(
        `Ekspor diblokir: masih ada ${pendingCoa.total_count} item/baris yang belum ditentukan COA-nya.`
      );
      return;
    }
    try {
      setIsExporting(true);
      const params = { period_year: activeYear };
      if (companyFilter === 'CN' || companyFilter === 'CNH') params.company_code = companyFilter;
      if (groupFilter) params.group_id = groupFilter;
      if (unitFilter) params.unit_id = unitFilter;
      if (debouncedSearch) params.q = debouncedSearch;

      const res = await reportApi.exportExcel('expense-by-coa', params);
      const blob = new Blob([res.data], {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      });
      const url = window.URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.setAttribute('download', `Laporan_Biaya_per_COA_${activeYear}_${Date.now()}.xlsx`);
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.URL.revokeObjectURL(url);
    } catch (err) {
      const msg = await reportApi.extractBlobErrorMessage(
        err,
        'Gagal mengekspor laporan per COA ke Excel'
      );
      alert(msg);
    } finally {
      setIsExporting(false);
    }
  };

  return (
    <>
      <style>{`
        .rk-wrap { max-height: calc(100vh - 280px); overflow: auto; }
        .rk { border-collapse: separate; border-spacing: 0; width: 100%; }
        .rk thead th { position: sticky; top: 0; z-index: 6; background: #F3F1EA; box-shadow: inset 0 -2px 0 #D8D1C5; }
        .rk tr.c td { background: #232B4A; color: #fff; font-weight: 600; border-top: 0; padding: 10px 8px; }
        .rk tr.s td { font-weight: 600; background: #F3F1EA; border-bottom: 2px solid #E6E0D6; padding: 8px; }
        .rk tr.t td { background: #3D4E9C; color: #fff; font-weight: 700; padding: 10px 8px; }
        .rk td.k { color: #5E6070; font-size: 13px; }
        .coa-link-btn {
          background: none;
          border: 0;
          padding: 0;
          margin: 0;
          font: inherit;
          color: #1F2233;
          text-align: left;
          cursor: pointer;
        }
        .coa-link-btn:hover {
          color: #3D4E9C;
          text-decoration: underline;
        }
      `}</style>

      <PageHeader
        title="Laporan · Anggaran Biaya per COA"
        chips={<Chip variant="nt">RKAP {activeYear}</Chip>}
      />

      {/* Sub-navigasi Tab Laporan */}
      <div className="row" style={{ marginBottom: 12 }}>
        <Link
          to="/laporan/rekap"
          className="chip nt"
          style={{ padding: '10px 16px', textDecoration: 'none' }}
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
          className="chip ok"
          style={{ padding: '10px 16px', textDecoration: 'none', fontWeight: 600 }}
        >
          Laporan per COA
        </Link>
      </div>

      {/* Baris Filter */}
      <div className="card" style={{ padding: '12px 16px', marginBottom: 16 }}>
        <div className="row filter-row">
          <label htmlFor="fy" style={{ minWidth: 110 }}>
            Periode
            <SearchableSelect
              id="fy"
              value={activeYear}
              onChange={(e) => setSelectedYear(e.target.value)}
            >
              {uniqueYears.map((y) => (
                <option key={y} value={y}>
                  TH {y}
                </option>
              ))}
            </SearchableSelect>
          </label>

          <label htmlFor="fp" style={{ minWidth: 140 }}>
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

          <label htmlFor="fg" style={{ minWidth: 180 }}>
            Kelompok COA
            <SearchableSelect
              id="fg"
              value={groupFilter}
              onChange={(e) => setGroupFilter(e.target.value)}
            >
              <option value="">Semua kelompok</option>
              {coaGroups.map((g) => (
                <option key={g.id} value={String(g.id)}>
                  {g.code} {g.name}
                </option>
              ))}
            </SearchableSelect>
          </label>

          <label htmlFor="fu" style={{ minWidth: 180, flex: 1 }}>
            Unit
            <SearchableSelect
              id="fu"
              value={unitFilter}
              onChange={(e) => setUnitFilter(e.target.value)}
            >
              <option value="">Semua unit</option>
              {units.map((u) => (
                <option key={u.id} value={String(u.id)}>
                  [{u.code || '—'}] {u.name}
                </option>
              ))}
            </SearchableSelect>
          </label>

          <label htmlFor="fq" style={{ minWidth: 170 }}>
            Cari COA
            <input
              id="fq"
              type="text"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Kode atau nama COA..."
            />
          </label>

          <button
            type="button"
            className="btn b2"
            onClick={handleExportExcel}
            disabled={isExporting || coaReportQuery.isLoading || hasUnassignedCoa}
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

      {/* Kartu Ringkasan KPI (.g4) */}
      <div className="g4" style={{ marginBottom: 16 }}>
        <div className="card">
          <div className="lb">Total Diajukan (Biaya)</div>
          <div className="vl">
            {coaReportQuery.isLoading ? '…' : `Rp ${formatRupiah(grandTotals.submitted_amount)}`}
          </div>
        </div>
        <div className="card">
          <div className="lb">Total Pemangkasan</div>
          <div
            className="vl"
            style={{ color: grandTotals.cut_amount > 0 ? '#8A1F1B' : '#5E6070' }}
          >
            {coaReportQuery.isLoading
              ? '…'
              : grandTotals.cut_amount > 0
                ? `−Rp ${formatRupiah(grandTotals.cut_amount)}`
                : 'Rp 0'}
          </div>
        </div>
        <div className="card">
          <div className="lb">Total Disetujui (Efektif)</div>
          <div className="vl" style={{ color: '#14532D' }}>
            {coaReportQuery.isLoading ? '…' : `Rp ${formatRupiah(grandTotals.amount)}`}
          </div>
        </div>
        <div className="card">
          <div className="lb">Realisasi {Number(activeYear) - 1}</div>
          <div className="vl">
            {coaReportQuery.isLoading
              ? '…'
              : grandTotals.realisasi !== null
                ? `Rp ${formatRupiah(grandTotals.realisasi)}`
                : '—'}
          </div>
        </div>
      </div>

      {/* Tabel Laporan per COA Dikelompokkan per Kelompok COA */}
      <div className="card sc rk-wrap" style={{ padding: 0 }}>
        {coaReportQuery.isLoading ? (
          <div style={{ padding: 48, textAlign: 'center', color: '#5E6070', fontSize: 13 }}>
            Memuat laporan anggaran biaya per COA...
          </div>
        ) : coaReportQuery.isError ? (
          <div style={{ padding: 48, textAlign: 'center', color: '#8A1F1B', fontSize: 13 }}>
            Gagal memuat laporan:{' '}
            {coaReportQuery.error?.response?.data?.message || coaReportQuery.error?.message}
          </div>
        ) : groupedSections.length === 0 ? (
          <div style={{ padding: 48, textAlign: 'center', color: '#5E6070', fontSize: 13 }}>
            Belum ada data anggaran biaya per COA untuk periode RKAP {activeYear}.
          </div>
        ) : (
          <table className="rk">
            <thead>
              <tr>
                <th style={{ width: 48 }}>No.</th>
                <th style={{ width: 110 }}>Kode COA</th>
                <th>Nama Akun COA</th>
                <th className="r" style={{ width: 72 }}>Jumlah</th>
                <th className="r" style={{ width: 145 }}>Diajukan (Rp)</th>
                <th className="r" style={{ width: 140 }}>Pemangkasan (Rp)</th>
                <th className="r" style={{ width: 145 }}>Disetujui (Rp)</th>
                <th className="r" style={{ width: 145 }}>Realisasi {Number(activeYear) - 1} (Rp)</th>
                <th style={{ width: 105, textAlign: 'center' }}>Pemakaian</th>
                <th style={{ width: 88, textAlign: 'center' }}>Detail</th>
              </tr>
            </thead>
            <tbody>
              {groupedSections.map((sec) => (
                <CoaGroupSection key={sec.key} sec={sec} onOpenDetail={setSelectedCoa} />
              ))}

              {/* Baris Grand Total */}
              <tr className="t">
                <td colSpan={3}>TOTAL KESELURUHAN BIAYA</td>
                <td className="r">{formatRupiah(grandTotals.line_count)}</td>
                <td className="r">Rp {formatRupiah(grandTotals.submitted_amount)}</td>
                <td className="r" style={{ color: grandTotals.cut_amount > 0 ? '#F8D9D6' : '#fff' }}>
                  {grandTotals.cut_amount > 0 ? `−Rp ${formatRupiah(grandTotals.cut_amount)}` : '0'}
                </td>
                <td className="r">Rp {formatRupiah(grandTotals.amount)}</td>
                <td className="r">
                  {grandTotals.realisasi !== null ? `Rp ${formatRupiah(grandTotals.realisasi)}` : '—'}
                </td>
                <td style={{ textAlign: 'center' }}>
                  {grandTotals.usage_percent !== null ? (
                    <Chip
                      variant={
                        grandTotals.usage_percent > 100
                          ? 'bd'
                          : grandTotals.usage_percent > 80
                            ? 'wn'
                            : 'ok'
                      }
                    >
                      {grandTotals.usage_percent}%
                    </Chip>
                  ) : (
                    '—'
                  )}
                </td>
                <td />
              </tr>
            </tbody>
          </table>
        )}
      </div>

      <p style={{ margin: '12px 0 0', fontSize: 13, color: '#5E6070' }}>
        Menampilkan rekapitulasi Anggaran Biaya dikelompokkan berdasarkan Kelompok COA (Jenis COA). Kolom Disetujui menggunakan nilai efektif pasca pemangkasan; Realisasi Buku Besar dihitung dari jurnal terkonfirmasi (DEBET − KREDIT). Klik nama COA atau tombol Detail untuk melihat rincian per unit.
      </p>

      <CoaDetailModal
        coa={selectedCoa}
        periodYear={activeYear}
        companyFilter={companyFilter}
        unitFilter={unitFilter}
        selectedUnitLabel={selectedUnitLabel}
        onClose={() => setSelectedCoa(null)}
      />
    </>
  );
}

function CoaGroupSection({ sec, onOpenDetail }) {
  return (
    <>
      <tr className="c">
        <td colSpan={10}>
          {sec.group_code ? `${sec.group_code} — ${sec.group_name}` : sec.group_name}
        </td>
      </tr>

      {sec.rows.map((row, idx) => (
        <tr key={row.coa_id}>
          <td className="k">{idx + 1}</td>
          <td style={{ fontWeight: 600 }}>{row.coa_code}</td>
          <td>
            <button
              type="button"
              className="coa-link-btn"
              onClick={() => onOpenDetail(row)}
              title={`Lihat detail ${row.coa_name}`}
            >
              {row.coa_name}
            </button>
          </td>
          <td className="r k">{formatRupiah(row.line_count)}</td>
          <td className="r">{formatRupiah(row.submitted_amount)}</td>
          <td
            className="r"
            style={{
              color: (row.cut_amount || 0) > 0 ? '#8A1F1B' : '#9A97A8',
              fontWeight: (row.cut_amount || 0) > 0 ? 600 : 400,
            }}
          >
            {(row.cut_amount || 0) > 0 ? `−${formatRupiah(row.cut_amount)}` : '0'}
          </td>
          <td className="r" style={{ fontWeight: 600 }}>
            {formatRupiah(row.amount)}
          </td>
          <td className="r">
            {row.realisasi !== null ? formatRupiah(row.realisasi) : '—'}
          </td>
          <td style={{ textAlign: 'center' }}>
            {row.usage_percent !== null ? (
              <Chip
                variant={
                  row.usage_percent > 100
                    ? 'bd'
                    : row.usage_percent > 80
                      ? 'wn'
                      : 'ok'
                }
              >
                {row.usage_percent}%
              </Chip>
            ) : (
              '—'
            )}
          </td>
          <td style={{ textAlign: 'center' }}>
            <button
              type="button"
              className="btn b2"
              onClick={() => onOpenDetail(row)}
              style={{ minHeight: 30, padding: '4px 10px', fontSize: 12 }}
            >
              Detail
            </button>
          </td>
        </tr>
      ))}

      <tr className="s">
        <td colSpan={3}>Subtotal {sec.group_name}</td>
        <td className="r">{formatRupiah(sec.line_count)}</td>
        <td className="r">{formatRupiah(sec.submitted_amount)}</td>
        <td className="r" style={{ color: sec.cut_amount > 0 ? '#8A1F1B' : '#9A97A8' }}>
          {sec.cut_amount > 0 ? `−${formatRupiah(sec.cut_amount)}` : '0'}
        </td>
        <td className="r">{formatRupiah(sec.amount)}</td>
        <td className="r">
          {sec.realisasi !== null ? formatRupiah(sec.realisasi) : '—'}
        </td>
        <td style={{ textAlign: 'center' }}>
          {sec.usage_percent !== null ? (
            <Chip
              variant={
                sec.usage_percent > 100
                  ? 'bd'
                  : sec.usage_percent > 80
                    ? 'wn'
                    : 'ok'
              }
            >
              {sec.usage_percent}%
            </Chip>
          ) : (
            '—'
          )}
        </td>
        <td />
      </tr>
    </>
  );
}
