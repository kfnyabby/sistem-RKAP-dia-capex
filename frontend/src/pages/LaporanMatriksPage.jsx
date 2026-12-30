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
  if (val === null || val === undefined || isNaN(val)) return '0';
  return new Intl.NumberFormat('id-ID').format(val);
}

export default function LaporanMatriksPage() {
  // Filters
  const [selectedYear, setSelectedYear] = useState('');
  const [companyFilter, setCompanyFilter] = useState('ALL'); // 'ALL' | 'CN' | 'CNH'
  const [selectedGroupId, setSelectedGroupId] = useState('');
  const [basis, setBasis] = useState('net'); // 'net' | 'submitted'
  const [hideEmpty, setHideEmpty] = useState(false);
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

  // 2. Load Reference Data (untuk ID Companies dinamis)
  const refQuery = useQuery({
    queryKey: ['reference-data'],
    queryFn: async () => {
      const data = await masterApi.getReferenceData();
      return data || {};
    },
  });
  const refCompanies = useMemo(() => refQuery.data?.companies || [], [refQuery.data]);

  // 3. Load Kelompok COA (coa_groups)
  const coaGroupsQuery = useQuery({
    queryKey: ['coa-groups'],
    queryFn: async () => {
      const res = await masterApi.getCoaGroups();
      return Array.isArray(res) ? res : res?.data || [];
    },
  });

  const coaGroups = useMemo(() => {
    const raw = coaGroupsQuery.data;
    return Array.isArray(raw) ? raw : raw?.data || [];
  }, [coaGroupsQuery.data]);

  // 4. Load Matrix Report Data
  const matrixQuery = useQuery({
    queryKey: ['report-matrix', activeYear, companyFilter, hideEmpty, basis, refCompanies],
    queryFn: async () => {
      if (!activeYear) return null;
      const params = {
        period_year: activeYear,
        hide_empty: hideEmpty,
        basis,
      };
      if (companyFilter !== 'ALL') {
        const found = refCompanies.find((c) => c.code === companyFilter);
        if (found) params.company_ids = String(found.id);
      }

      const data = await reportApi.getMatrix(params);
      return data || null;
    },
    enabled: Boolean(activeYear),
  });

  const matrixData = matrixQuery.data;

  // Filter kelompok kolom jika pengguna memilih filter kelompok COA lokal
  const columns = useMemo(() => {
    const rawCols = matrixData?.columns || [];
    if (!selectedGroupId) return rawCols;
    return rawCols.filter((col) => String(col.group_id) === String(selectedGroupId));
  }, [matrixData?.columns, selectedGroupId]);

  const companies = useMemo(() => matrixData?.companies || [], [matrixData?.companies]);
  const grandTotal = matrixData?.grand_total || { values: {}, group_totals: {}, total: 0 };

  // 5. Cek item/baris yang belum ditentukan COA-nya (memblokir ekspor)
  const pendingCoaQuery = useQuery({
    queryKey: ['report-pending-coa', 'matrix', activeYear, companyFilter, refCompanies],
    queryFn: async () => {
      const params = { period_year: activeYear };
      if (companyFilter !== 'ALL') {
        const found = refCompanies.find((c) => c.code === companyFilter);
        if (found) params.company_ids = String(found.id);
        else params.company_code = companyFilter;
      }
      return await reportApi.getPendingCoa(params);
    },
    enabled: Boolean(activeYear),
  });
  const pendingCoa = pendingCoaQuery.data;
  const hasUnassignedCoa = Boolean(pendingCoa?.has_unassigned_coa);

  // Handler Export Excel Template ERP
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
        hide_empty: hideEmpty,
        basis,
      };
      if (companyFilter !== 'ALL') {
        const found = refCompanies.find((c) => c.code === companyFilter);
        if (found) params.company_ids = String(found.id);
      }

      const res = await reportApi.exportExcel('matrix', params);
      const blob = new Blob([res.data], {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      });
      const url = window.URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.setAttribute('download', `Matriks_Unit_x_COA_${activeYear}_${Date.now()}.xlsx`);
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.URL.revokeObjectURL(url);
    } catch (err) {
      const msg = await reportApi.extractBlobErrorMessage(
        err,
        'Gagal mengekspor laporan matriks ke Excel'
      );
      alert(msg);
    } finally {
      setIsExporting(false);
    }
  };

  return (
    <>
      <style>{`
        .mx-wrap { max-height: calc(100vh - 260px); overflow: auto; position: relative; }
        .mx { border-collapse: separate; border-spacing: 0; }
        .mx th, .mx td { white-space: nowrap; border-right: 1px solid #DFE5E1; border-bottom: 1px solid #DFE5E1; padding: 8px 10px; box-sizing: border-box; }
        .mx thead tr:first-child th { border-top: 1px solid #DFE5E1; }
        .mx th:first-child, .mx td:first-child { border-left: 1px solid #DFE5E1; }
        .mx thead tr:nth-child(1) th { position: sticky; top: 0; z-index: 10; height: 38px; }
        .mx thead tr:nth-child(2) th { position: sticky; top: 38px; z-index: 10; height: 56px; padding: 6px 8px; vertical-align: middle; }
        .mx thead tr:nth-child(3) th { position: sticky; top: 94px; z-index: 10; height: 32px; padding: 6px 8px; box-shadow: inset 0 -2px 0 #C3CFC9; }
        .mx thead tr:nth-child(1) th[rowspan="3"] { box-shadow: inset 0 -2px 0 #C3CFC9; }
        .mx thead tr:nth-child(2) th[rowspan="2"] { box-shadow: inset 0 -2px 0 #C3CFC9; }
        .mx .h1 { background: #FAF9F6; color: #093624; text-align: left; }
        .mx .cat { background: #FFF3B0; color: #5C4300; text-align: center; font-weight: 700; }
        .mx .cn { background: #EAF4F0; color: #093624; text-align: center; font-weight: 500; font-size: 12px; white-space: normal; min-width: 112px; max-width: 148px; }
        .mx .cn-text { display: -webkit-box; -webkit-line-clamp: 3; -webkit-box-orient: vertical; overflow: hidden; max-height: 42px; line-height: 14px; }
        .mx .cd { background: #DCE8E2; color: #093624; text-align: center; font-size: 12px; }
        .mx .tt2 { background: #093624; color: #fff; text-align: center; }
        .mx td.n { text-align: right; }
        .mx td.z { color: #9AA6A0; }
        .mx td.tot { background: #F4F7F5; text-align: right; font-weight: 600; }
        .mx td.tt { background: #093624; color: #fff; text-align: right; font-weight: 700; }
        .mx tr.g td.gl { background: #006A4E; color: #fff; font-weight: 700; }
        .mx tr.g td.gb { background: #FFF9DB; text-align: right; font-weight: 700; }
        .mx tr.g td.gt { background: #FFF3B0; color: #093624; }
        .mx tr.st td { background: #FFF3B0; color: #093624; font-weight: 700; }
        .mx tr.st td.tt, .mx tr.gr td.tt { background: #093624; }
        .mx tr.gr td { background: #093624; color: #fff; font-weight: 700; }
        .mx tr.gr td.tot { background: #093624; color: #fff; }
        .mx tr.gr td.z, .mx tr.gr td.tot.z { color: rgba(255, 255, 255, 0.55); font-weight: 400; }
        .mx tr.st td.tot { background: #FFE98A; color: #093624; }
        .mx .s1 { position: sticky; left: 0; z-index: 5; background: #fff; width: 90px; min-width: 90px; max-width: 90px; }
        .mx .s2 { position: sticky; left: 90px; z-index: 5; background: #fff; min-width: 260px; box-shadow: 2px 0 6px -2px rgba(9, 54, 36, 0.16); }
        .mx tr.g td.s1, .mx tr.g td.s2 { background: #006A4E; z-index: 5; }
        .mx tr.st td.s1, .mx tr.st td.s2 { background: #FFF3B0; z-index: 5; }
        .mx tr.gr td.s1, .mx tr.gr td.s2 { background: #093624; z-index: 5; }
        .mx thead tr:nth-child(1) th.s1 { position: sticky; top: 0; left: 0; z-index: 20; background: #FAF9F6; }
        .mx thead tr:nth-child(1) th.s2 { position: sticky; top: 0; left: 90px; z-index: 20; background: #FAF9F6; box-shadow: inset 0 -2px 0 #C3CFC9, 2px 0 6px -2px rgba(9, 54, 36, 0.16); }
      `}</style>

      <PageHeader
        title="Laporan · Matriks Unit × COA"
        chips={<Chip variant="nt">RKAP {activeYear}</Chip>}
      />

      {/* Sub-navigasi Tab Antara Rekap dan Matriks */}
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
          className="chip ok"
          style={{ padding: '10px 16px', textDecoration: 'none', fontWeight: 600 }}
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
          <label htmlFor="fp" style={{ minWidth: 150 }}>
            Perusahaan
            <SearchableSelect
              id="fp"
              value={companyFilter}
              onChange={(e) => setCompanyFilter(e.target.value)}
            >
              <option value="ALL">CN dan CNH</option>
              <option value="CN">CN</option>
              <option value="CNH">CNH</option>
            </SearchableSelect>
          </label>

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

          <label htmlFor="fk" style={{ flex: 1, minWidth: 200 }}>
            Kelompok COA
            <SearchableSelect
              id="fk"
              value={selectedGroupId}
              onChange={(e) => setSelectedGroupId(e.target.value)}
            >
              <option value="">Semua kelompok</option>
              {coaGroups.map((g) => (
                <option key={g.id} value={String(g.id)}>
                  {g.name}
                </option>
              ))}
            </SearchableSelect>
          </label>

          <label htmlFor="fd" style={{ minWidth: 200 }}>
            Dasar angka kolom COA
            <SearchableSelect id="fd" value={basis} onChange={(e) => setBasis(e.target.value)}>
              <option value="net">Setelah pemangkasan</option>
              <option value="submitted">Sebelum pemangkasan (diajukan)</option>
            </SearchableSelect>
          </label>

          <label
            style={{
              display: 'flex',
              flexDirection: 'row',
              alignItems: 'center',
              gap: 6,
              cursor: 'pointer',
              height: '34px',
            }}
          >
            <input
              type="checkbox"
              checked={hideEmpty}
              onChange={(e) => setHideEmpty(e.target.checked)}
              style={{ width: 16, height: 16, minHeight: 'auto' }}
            />
            <span style={{ fontSize: 13, color: '#1F2233' }}>
              Sembunyikan unit &amp; COA kosong
            </span>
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
            {isExporting ? 'Mengekspor...' : 'Export Excel (format template ERP)'}
          </button>
        </div>
      </div>

      <PendingCoaAlertBanner pendingCoa={pendingCoa} />

      {/* Tabel Matriks Unit x COA (.mx) */}
      <div className="card sc mx-wrap" style={{ padding: 0 }}>
        {matrixQuery.isLoading ? (
          <div style={{ padding: 48, textAlign: 'center', color: '#5E6070', fontSize: 13 }}>
            Memuat matriks anggaran unit × COA format ERP...
          </div>
        ) : matrixQuery.isError ? (
          <div style={{ padding: 48, textAlign: 'center', color: '#8A1F1B', fontSize: 13 }}>
            Gagal memuat matriks:{' '}
            {matrixQuery.error?.response?.data?.message || matrixQuery.error?.message}
          </div>
        ) : columns.length === 0 || companies.length === 0 ? (
          <div style={{ padding: 48, textAlign: 'center', color: '#5E6070', fontSize: 13 }}>
            Belum ada data anggaran biaya untuk parameter filter yang dipilih pada periode TH{' '}
            {activeYear}.
          </div>
        ) : (
          <table className="mx" style={{ width: 'max-content', minWidth: '100%' }}>
            <thead>
              {/* Header Baris 1: Company, Unit, Klasifikasi, Kelompok COA (.cat), TOTAL BIAYA */}
              <tr>
                <th className="h1 s1" rowSpan={3}>
                  Company
                </th>
                <th className="h1 s2" rowSpan={3}>
                  Unit (analytic group)
                </th>
                <th className="h1" rowSpan={3}>
                  Klasifikasi
                </th>
                {columns.map((grp) => (
                  <th key={grp.group_id || grp.group} className="cat" colSpan={grp.coas.length + 1}>
                    {grp.group}
                  </th>
                ))}
                <th className="tt2" rowSpan={3}>
                  TOTAL BIAYA
                </th>
                <th className="tt2" rowSpan={3}>
                  PEMANGKASAN
                </th>
                <th className="tt2" rowSpan={3}>
                  SETELAH PEMANGKASAN
                </th>
              </tr>

              {/* Header Baris 2: Nama COA (.cn), Subtotal Kelompok (.tt2) */}
              <tr>
                {columns.map((grp) => (
                  <GroupSubHeaders key={`sub_${grp.group_id || grp.group}`} grp={grp} />
                ))}
              </tr>

              {/* Header Baris 3: Kode COA (.cd) */}
              <tr>
                {columns.map((grp) => (
                  <GroupCodeHeaders key={`cd_${grp.group_id || grp.group}`} grp={grp} />
                ))}
              </tr>
            </thead>

            <tbody>
              {companies.map((comp) => (
                <CompanyMatrixRows key={comp.code} comp={comp} columns={columns} />
              ))}

              {/* Baris Grand Total Gabungan CN + CNH (.gr) */}
              <tr className="gr">
                <td className="s1" colSpan={1}></td>
                <td className="s2">TOTAL CN + CNH</td>
                <td></td>
                {columns.map((grp) => (
                  <GroupGrandTotalCells
                    key={`gt_${grp.group_id || grp.group}`}
                    grp={grp}
                    grandTotal={grandTotal}
                  />
                ))}
                <td className="tt">
                  Rp {formatRupiah(grandTotal.total_submitted ?? grandTotal.total ?? 0)}
                </td>
                <td
                  className="tot"
                  style={{ color: (grandTotal.cut_total || 0) > 0 ? '#F8D9D6' : '#fff' }}
                >
                  {(grandTotal.cut_total || 0) > 0 ? `−${formatRupiah(grandTotal.cut_total)}` : '0'}
                </td>
                <td className="tt">
                  Rp {formatRupiah(grandTotal.total_net ?? grandTotal.total ?? 0)}
                </td>
              </tr>
            </tbody>
          </table>
        )}
      </div>

      <p style={{ margin: '12px 0 0', fontSize: 13, color: '#5E6070' }}>
        Matriks menampilkan kategori biaya saja (kode COA 4.x s.d. 5.99.4). Beban penyusutan
        investasi tahun {activeYear} ditempatkan langsung pada kolom COA Penyusutan (5.4,
        5.4.1–5.4.4) sehingga sudah tercakup dalam TOTAL BIAYA. PEMANGKASAN = selisih nilai diajukan
        dan nilai disetujui (ditampilkan negatif).
      </p>
    </>
  );
}

function GroupSubHeaders({ grp }) {
  return (
    <>
      {(Array.isArray(grp?.coas) ? grp.coas : []).map((coa) => (
        <th key={coa.code} className="cn" title={`${coa.code} — ${coa.name}`}>
          <div className="cn-text">{coa.name}</div>
        </th>
      ))}
      <th className="tt2" rowSpan={2}>
        TOTAL
      </th>
    </>
  );
}

function GroupCodeHeaders({ grp }) {
  return (
    <>
      {(Array.isArray(grp?.coas) ? grp.coas : []).map((coa) => (
        <th key={coa.code} className="cd">
          {coa.code}
        </th>
      ))}
    </>
  );
}

function CompanyMatrixRows({ comp, columns }) {
  return (
    <>
      {/* Setiap Instalasi di Perusahaan */}
      {(Array.isArray(comp?.instalasi) ? comp.instalasi : []).map((inst, iIdx) => (
        <InstalasiMatrixRows
          key={`${comp.code}_inst_${iIdx}`}
          comp={comp}
          inst={inst}
          columns={columns}
        />
      ))}

      {/* Baris Subtotal Perusahaan (.st) */}
      <tr className="st">
        <td className="s1" colSpan={1}></td>
        <td className="s2">TOTAL {comp.code}</td>
        <td></td>
        {columns.map((grp) => {
          const groupTotalVal = comp.subtotal?.group_totals?.[grp.group] || 0;
          return (
            <GroupCells
              key={`st_${comp.code}_${grp.group}`}
              grp={grp}
              values={comp.subtotal?.values || {}}
              groupTotalVal={groupTotalVal}
              totClass="tot"
            />
          );
        })}
        <td className="tt">
          Rp {formatRupiah(comp.subtotal?.total_submitted ?? comp.subtotal?.total ?? 0)}
        </td>
        <td
          className="tot"
          style={{ color: (comp.subtotal?.cut_total || 0) > 0 ? '#8A1F1B' : undefined }}
        >
          {(comp.subtotal?.cut_total || 0) > 0 ? `−${formatRupiah(comp.subtotal.cut_total)}` : '0'}
        </td>
        <td className="tt">
          Rp {formatRupiah(comp.subtotal?.total_net ?? comp.subtotal?.total ?? 0)}
        </td>
      </tr>
    </>
  );
}

function InstalasiMatrixRows({ comp, inst, columns }) {
  return (
    <>
      {/* Unit-Unit di Bawah Instalasi */}
      {(Array.isArray(inst?.units) ? inst.units : []).map((unit) => (
        <tr key={unit.unit_id || unit.code}>
          <td className="s1">
            <Chip variant="nt">{comp.code}</Chip>
          </td>
          <td className="s2">
            {unit.code ? `[${unit.code}] ` : ''}
            {unit.name}
          </td>
          <td>{unit.classification || '—'}</td>

          {columns.map((grp) => {
            const groupTotalVal = unit.group_totals?.[grp.group] || 0;
            return (
              <GroupCells
                key={`u_${unit.unit_id}_${grp.group}`}
                grp={grp}
                values={unit.values || {}}
                groupTotalVal={groupTotalVal}
                totClass="tot"
              />
            );
          })}

          <td className="tt">Rp {formatRupiah(unit.total_submitted ?? unit.total ?? 0)}</td>
          <td
            className={(unit.cut_total || 0) > 0 ? 'n' : 'n z'}
            style={{ color: (unit.cut_total || 0) > 0 ? '#8A1F1B' : undefined }}
          >
            {(unit.cut_total || 0) > 0 ? `−${formatRupiah(unit.cut_total)}` : '0'}
          </td>
          <td className="tt">Rp {formatRupiah(unit.total_net ?? unit.total ?? 0)}</td>
        </tr>
      ))}

      {/* Baris Subtotal Instalasi (.g) */}
      <tr className="g">
        <td className="s1 gl"></td>
        <td className="s2 gl">{inst.name}</td>
        <td className="gl"></td>

        {columns.map((grp) => {
          const groupTotalVal = inst.subtotal?.group_totals?.[grp.group] || 0;
          return (
            <GroupCells
              key={`inst_${inst.group_id}_${grp.group}`}
              grp={grp}
              values={inst.subtotal?.values || {}}
              groupTotalVal={groupTotalVal}
              cellClass="gb"
              totClass="gb gt"
            />
          );
        })}

        <td className="gb gt">
          Rp {formatRupiah(inst.subtotal?.total_submitted ?? inst.subtotal?.total ?? 0)}
        </td>
        <td
          className="gb"
          style={{ color: (inst.subtotal?.cut_total || 0) > 0 ? '#8A1F1B' : undefined }}
        >
          {(inst.subtotal?.cut_total || 0) > 0 ? `−${formatRupiah(inst.subtotal.cut_total)}` : '0'}
        </td>
        <td className="gb gt">
          Rp {formatRupiah(inst.subtotal?.total_net ?? inst.subtotal?.total ?? 0)}
        </td>
      </tr>
    </>
  );
}

function GroupCells({ grp, values, groupTotalVal, cellClass, totClass = 'tot' }) {
  return (
    <>
      {(Array.isArray(grp?.coas) ? grp.coas : []).map((coa) => {
        const val = values[coa.code] || 0;
        const cls = cellClass
          ? val === 0
            ? `${cellClass} z`
            : cellClass
          : val === 0
            ? 'n z'
            : 'n';
        return (
          <td key={coa.code} className={cls}>
            {formatRupiah(val)}
          </td>
        );
      })}
      <td className={groupTotalVal === 0 ? `${totClass} z` : totClass}>
        {formatRupiah(groupTotalVal)}
      </td>
    </>
  );
}

function GroupGrandTotalCells({ grp, grandTotal }) {
  const groupTotalVal = grandTotal.group_totals?.[grp.group] || 0;
  return (
    <>
      {(Array.isArray(grp?.coas) ? grp.coas : []).map((coa) => {
        const val = grandTotal.values?.[coa.code] || 0;
        return (
          <td key={coa.code} className={val === 0 ? 'n z' : 'n'}>
            {formatRupiah(val)}
          </td>
        );
      })}
      <td className={groupTotalVal === 0 ? 'tot z' : 'tot'}>{formatRupiah(groupTotalVal)}</td>
    </>
  );
}
