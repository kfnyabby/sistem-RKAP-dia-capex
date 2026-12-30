import { useState, useMemo, useRef, useCallback } from 'react';
import { Link } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '../auth/AuthContext';
import budgetApi from '../api/budget.api';
import { masterApi } from '../api/master.api';
import { realizationApi } from '../api/realization.api';
import { submissionAccessApi } from '../api/submissionAccess.api';
import { workflowApi } from '../api/workflow.api';
import PageHeader from '../components/common/PageHeader';
import Chip from '../components/common/Chip';
import Banner from '../components/common/Banner';
import SearchableSelect from '../components/common/SearchableSelect';
import AddMasterItemDialog from '../components/entry/AddMasterItemDialog';
import NewItemRequestPicCard from '../components/entry/NewItemRequestPicCard';

function formatRupiah(value) {
  if (value === null || value === undefined || isNaN(value)) return '0';
  return new Intl.NumberFormat('id-ID').format(value);
}

const MONTHS = [
  { value: '01', label: 'Januari' },
  { value: '02', label: 'Februari' },
  { value: '03', label: 'Maret' },
  { value: '04', label: 'April' },
  { value: '05', label: 'Mei' },
  { value: '06', label: 'Juni' },
  { value: '07', label: 'Juli' },
  { value: '08', label: 'Agustus' },
  { value: '09', label: 'September' },
  { value: '10', label: 'Oktober' },
  { value: '11', label: 'November' },
  { value: '12', label: 'Desember' },
];

export default function EntryBiayaPage() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const canAccessLaptopPc = user?.role === 'akuntansi' || user?.role === 'manager';

  // State Filter & Konteks
  const [selectedCompanyCode, setSelectedCompanyCode] = useState(() => {
    return localStorage.getItem('rkap_selected_company') || 'CN';
  });
  const [selectedUnitId, setSelectedUnitId] = useState('');
  const [selectedPeriodYear, setSelectedPeriodYear] = useState(() => {
    return localStorage.getItem('rkap_selected_period') || '2027';
  });
  const [search, setSearch] = useState('');
  const [selectedGroupId, setSelectedGroupId] = useState('');
  const [selectedCoaId, setSelectedCoaId] = useState('');
  const [startMonth, setStartMonth] = useState('01');
  const [endMonth, setEndMonth] = useState('12');

  // State Modal
  const [isAddMasterOpen, setIsAddMasterOpen] = useState(false);

  // State Auto-Save & Debounce
  const [lineQtys, setLineQtys] = useState({});
  const [saveStatus, setSaveStatus] = useState('saved'); // 'saved' | 'saving' | 'error'
  const [savedTime, setSavedTime] = useState(() => {
    const d = new Date();
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  });
  const [conflictError, setConflictError] = useState(null);
  const debounceTimers = useRef({});

  // 1. Ambil Data Unit Pengguna sesuai Role & Perusahaan Aktif
  const effectiveCompanyCode = useMemo(() => {
    const companies = user?.companies || [];
    if (companies.length === 0) return selectedCompanyCode;
    const matched = companies.find(
      (c) => String(c.code || '').toUpperCase() === String(selectedCompanyCode).toUpperCase()
    );
    return matched ? matched.code : companies[0].code;
  }, [user, selectedCompanyCode]);

  const currentUserId = user?.user_id || user?.id;
  const userRole = (user?.role || '').toLowerCase();

  const { data: unitsData = [], isLoading: isLoadingUnits } = useQuery({
    queryKey: ['units', currentUserId, userRole, effectiveCompanyCode],
    queryFn: async () => {
      const res = await masterApi.getUnits({
        is_active: true,
        company_code: effectiveCompanyCode,
      });
      return Array.isArray(res) ? res : res?.data || [];
    },
    enabled: !!user,
  });

  const effectiveUnitId = useMemo(() => {
    if (unitsData.length === 0) return '';
    const exists = unitsData.some((u) => String(u.unit_id || u.id) === String(selectedUnitId));
    if (exists) return String(selectedUnitId);
    return String(unitsData[0].unit_id || unitsData[0].id);
  }, [unitsData, selectedUnitId]);

  // 2. Ambil Daftar Periode
  const { data: periodsData = [] } = useQuery({
    queryKey: ['periods'],
    queryFn: async () => {
      const res = await budgetApi.getPeriods();
      return Array.isArray(res) ? res : res?.data || [];
    },
  });

  const selectedPeriod = useMemo(() => {
    if (!periodsData || periodsData.length === 0) return null;
    return (
      periodsData.find(
        (p) =>
          String(p.company_code || '').toUpperCase() ===
            String(effectiveCompanyCode).toUpperCase() &&
          String(p.year) === String(selectedPeriodYear)
      ) ||
      periodsData.find((p) => String(p.year) === String(selectedPeriodYear)) ||
      periodsData[0]
    );
  }, [periodsData, effectiveCompanyCode, selectedPeriodYear]);

  // 3. Ambil Master Kelompok COA
  const { data: coaGroups = [] } = useQuery({
    queryKey: ['coaGroups'],
    queryFn: async () => {
      const res = await masterApi.getCoaGroups();
      return Array.isArray(res) ? res : res?.data || [];
    },
  });

  // 4. Ambil Daftar COA sesuai Kelompok terpilih
  const { data: coasList = [] } = useQuery({
    queryKey: ['coas', selectedGroupId],
    queryFn: async () => {
      const params = {};
      if (selectedGroupId) params.group_id = selectedGroupId;
      const res = await masterApi.getCoas(params);
      return Array.isArray(res) ? res : res?.data || [];
    },
  });

  // 5. Ambil Dokumen Anggaran Aktif (BIAYA)
  const {
    data: docsData,
    isLoading: isLoadingDoc,
    refetch: refetchDoc,
  } = useQuery({
    queryKey: ['budgetDocActive', selectedPeriod?.id, effectiveUnitId],
    queryFn: async () => {
      if (!selectedPeriod?.id || !effectiveUnitId) return null;
      const res = await budgetApi.getBudgetDocs({
        period_id: selectedPeriod.id,
        unit_id: effectiveUnitId,
        type: 'BIAYA',
      });
      const list = Array.isArray(res) ? res : res?.data || [];
      return list.length > 0 ? list[0] : null;
    },
    enabled: !!selectedPeriod?.id && !!effectiveUnitId,
  });

  const currentDoc = docsData;
  const docId = currentDoc?.id;

  // 6. Ambil Status Akses & Batas Waktu Efektif (BR-10, BR-12, BR-14)
  const { data: docAccess } = useQuery({
    queryKey: ['docAccess', docId],
    queryFn: async () => {
      if (!docId) return null;
      return await submissionAccessApi.getDocAccess(docId);
    },
    enabled: !!docId,
  });

  // 7. Ambil Riwayat Dokumen untuk Catatan Pengembalian
  const { data: docHistoryData } = useQuery({
    queryKey: ['docHistory', docId],
    queryFn: async () => {
      if (!docId) return null;
      return await workflowApi.getDocHistory(docId);
    },
    enabled: !!docId,
  });

  // Catatan pengembalian terakhir bila ada
  const returnNote = useMemo(() => {
    if (!docHistoryData?.history) return null;
    const rev = [...docHistoryData.history].reverse();
    const returnEntry = rev.find((h) => h.to_status === 'DIKEMBALIKAN');
    return returnEntry ? returnEntry : null;
  }, [docHistoryData]);

  // Cek apakah mode baca-saja (read-only)
  const isSubmissionOpen = docAccess?.is_open ?? true;
  const isDocEditable =
    currentDoc &&
    (currentDoc.status === 'DRAFT' || currentDoc.status === 'DIKEMBALIKAN') &&
    isSubmissionOpen;
  const isReadOnly = !isDocEditable;

  // 8. Ambil Baris Anggaran Biaya (Expense Lines)
  const {
    data: expenseLinesData,
    isLoading: isLoadingLines,
    refetch: refetchLines,
  } = useQuery({
    queryKey: ['expenseLines', docId, search, selectedGroupId, selectedCoaId],
    queryFn: async () => {
      if (!docId) return { data: [], meta: {} };
      const params = { per_page: 1000 };
      if (search.trim()) params.search = search.trim();
      if (selectedGroupId) params.group_id = selectedGroupId;
      if (selectedCoaId) params.coa_id = selectedCoaId;
      return await budgetApi.getExpenseLines(docId, params);
    },
    enabled: !!docId,
  });

  const savedLines = useMemo(() => {
    return expenseLinesData?.data || [];
  }, [expenseLinesData]);

  const comparisonYear = useMemo(() => {
    const baseYear = Number(selectedPeriod?.year || selectedPeriodYear || 2027);
    return isNaN(baseYear) ? 2026 : baseYear - 1;
  }, [selectedPeriod?.year, selectedPeriodYear]);

  // 9. Ambil Data Realisasi Pemakaian Logistik Tahun Kemarin per Barang (GET /api/realizations)
  const { data: realizationsData, isLoading: isLoadingRealizations } = useQuery({
    queryKey: ['realizationsItem', effectiveUnitId, comparisonYear, startMonth, endMonth],
    queryFn: async () => {
      if (!effectiveUnitId || !comparisonYear) return [];
      const res = await realizationApi.getRealizations({
        group_by: 'item',
        unit_id: effectiveUnitId,
        start_month: `${comparisonYear}-${startMonth}`,
        end_month: `${comparisonYear}-${endMonth}`,
      });
      return res?.data || [];
    },
    enabled: !!effectiveUnitId && !!comparisonYear,
  });

  // Map Realisasi per item_id (menyimpan qty & nominal rupiah)
  const realizationMap = useMemo(() => {
    const map = new Map();
    if (Array.isArray(realizationsData)) {
      realizationsData.forEach((r) => {
        if (r.item_id) {
          map.set(Number(r.item_id), {
            qty: Number(r.total_qty ?? 0),
            amount: Number(r.total_realization ?? 0),
            lineCount: Number(r.line_count ?? 0),
          });
        }
      });
    }
    return map;
  }, [realizationsData]);

  // Gabungkan baris tersimpan (expense_lines) dengan barang realisasi tahun lalu (otomatis muncul saat DRAFT/DIKEMBALIKAN)
  const lines = useMemo(() => {
    if (isReadOnly || !Array.isArray(realizationsData) || realizationsData.length === 0) {
      return savedLines;
    }

    const savedItemIds = new Set(savedLines.map((l) => Number(l.item_id)));
    const q = search.trim().toLowerCase();

    const virtualRealizationLines = [];
    for (const r of realizationsData) {
      const itemId = Number(r.item_id);
      if (!itemId || savedItemIds.has(itemId)) continue;
      if (r.is_active === false || !r.coa_id) continue;

      if (q) {
        const nameMatch = String(r.item_name || '')
          .toLowerCase()
          .includes(q);
        const codeMatch = String(r.item_code || '')
          .toLowerCase()
          .includes(q);
        if (!nameMatch && !codeMatch) continue;
      }
      if (selectedGroupId && String(r.group_id || '') !== String(selectedGroupId)) {
        continue;
      }
      if (selectedCoaId && String(r.coa_id || '') !== String(selectedCoaId)) {
        continue;
      }

      virtualRealizationLines.push({
        id: null,
        item_id: itemId,
        item_code: r.item_code || '',
        item_name: r.item_name || '',
        uom: r.uom || '',
        coa_id: Number(r.coa_id),
        coa_code: r.coa_code || '',
        coa_name: r.coa_name || '',
        group_id: r.group_id ? Number(r.group_id) : null,
        group_name: r.group_name || 'Biaya Operasional',
        price: Number(r.master_price || 0),
        qty: 0,
        amount: 0,
        approved_amount: null,
        version: undefined,
        isVirtualRealization: true,
      });
    }

    if (virtualRealizationLines.length === 0) {
      return savedLines;
    }

    return [...savedLines, ...virtualRealizationLines].sort((a, b) => {
      const coaCmp = String(a.coa_code || '').localeCompare(String(b.coa_code || ''), 'id', {
        numeric: true,
      });
      if (coaCmp !== 0) return coaCmp;
      return String(a.item_name || '').localeCompare(String(b.item_name || ''), 'id');
    });
  }, [savedLines, realizationsData, isReadOnly, search, selectedGroupId, selectedCoaId]);

  // 10. Mutasi Simpan Baris Biaya (Simpan Otomatis & Optimistic Locking)
  const saveLinesMutation = useMutation({
    mutationFn: async ({ lineId, itemId, qty, version }) => {
      const linePayload = {
        item_id: itemId,
        qty: parseInt(qty, 10) || 0,
      };
      if (lineId) {
        linePayload.id = lineId;
        linePayload.version = version;
      }
      return await budgetApi.saveExpenseLines(docId, [linePayload]);
    },
    onSuccess: (_, variables) => {
      setSaveStatus('saved');
      setConflictError(null);
      const d = new Date();
      setSavedTime(
        `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
      );
      if (variables?.rowKey) {
        setLineQtys((prev) => {
          if (prev[variables.rowKey] !== variables.rawQty) return prev;
          const next = { ...prev };
          delete next[variables.rowKey];
          return next;
        });
      }
      queryClient.invalidateQueries({ queryKey: ['expenseLines', docId] });
      queryClient.invalidateQueries({ queryKey: ['budgetDocActive'] });
    },
    onError: (err, variables) => {
      setSaveStatus('error');
      if (err.response?.status === 409) {
        setConflictError({
          lineId: variables.lineId,
          message:
            err.response?.data?.message ||
            'Terjadi bentrok versi: data baris ini telah diubah oleh sesi lain.',
        });
      } else {
        alert(err.response?.data?.message || err.message || 'Gagal menyimpan perubahan kuantitas.');
      }
    },
  });

  // Debounced Auto-Save Handler (mendukung baris tersimpan maupun baris realisasi otomatis)
  const handleQtyChange = useCallback(
    (line, newQtyVal) => {
      const rowKey = `${docId}:${line.item_id}`;
      const parsedQty = Math.max(0, parseInt(newQtyVal, 10) || 0);
      setLineQtys((prev) => ({ ...prev, [rowKey]: newQtyVal }));

      if (debounceTimers.current[rowKey]) {
        clearTimeout(debounceTimers.current[rowKey]);
      }

      // Baris realisasi virtual yang tetap 0 tidak perlu disimpan ke expense_lines
      if (!line.id && parsedQty <= 0) {
        setSaveStatus('saved');
        return;
      }

      setSaveStatus('saving');
      debounceTimers.current[rowKey] = setTimeout(() => {
        saveLinesMutation.mutate({
          rowKey,
          rawQty: newQtyVal,
          lineId: line.id || undefined,
          itemId: line.item_id,
          qty: parsedQty,
          version: line.id ? line.version : undefined,
        });
      }, 600);
    },
    [docId, saveLinesMutation]
  );

  // 11. Mutasi Hapus Baris Biaya
  const deleteLineMutation = useMutation({
    mutationFn: async ({ lineId }) => {
      return await budgetApi.deleteExpenseLine(lineId);
    },
    onSuccess: (_, variables) => {
      if (variables?.itemId) {
        const rowKey = `${docId}:${variables.itemId}`;
        setLineQtys((prev) => {
          const next = { ...prev };
          delete next[rowKey];
          return next;
        });
      }
      queryClient.invalidateQueries({ queryKey: ['expenseLines', docId] });
      queryClient.invalidateQueries({ queryKey: ['budgetDocActive'] });
    },
    onError: (err) => {
      alert(err.response?.data?.message || 'Gagal menghapus baris anggaran.');
    },
  });

  // 12. Mutasi Inisialisasi Draft Dokumen Baru
  const createDocMutation = useMutation({
    mutationFn: async () => {
      return await budgetApi.createBudgetDoc({
        period_id: selectedPeriod.id,
        unit_id: parseInt(effectiveUnitId, 10),
        type: 'BIAYA',
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['budgetDocActive'] });
    },
    onError: (err) => {
      alert(err.response?.data?.message || 'Gagal membuat draft dokumen anggaran.');
    },
  });

  // 14. Mutasi Ajukan ke Manager (POST /api/budget-docs/:id/submit)
  const submitToManagerMutation = useMutation({
    mutationFn: async () => {
      return await workflowApi.submitDoc(docId);
    },
    onSuccess: () => {
      alert('Dokumen anggaran biaya berhasil diajukan ke Manager.');
      queryClient.invalidateQueries({ queryKey: ['budgetDocActive'] });
      queryClient.invalidateQueries({ queryKey: ['docAccess', docId] });
      queryClient.invalidateQueries({ queryKey: ['review-queue'] });
    },
    onError: (err) => {
      alert(err.response?.data?.message || 'Gagal mengajukan dokumen ke Manager.');
    },
  });

  const handleSubmitToManager = () => {
    if (savedLines.length === 0) {
      alert('Belum ada barang yang diisi Qty-nya pada dokumen anggaran biaya ini.');
      return;
    }
    if (
      !window.confirm(
        'Apakah Anda yakin ingin mengajukan usulan anggaran biaya ini ke Manager? Setelah diajukan, data akan terkunci dari pengeditan.'
      )
    ) {
      return;
    }
    submitToManagerMutation.mutate();
  };

  // Label Rentang Bulan Realisasi untuk Header Kolom Tabel
  const startMonthLabel =
    MONTHS.find((m) => m.value === startMonth)?.label?.substring(0, 3) || 'Jan';
  const endMonthLabel = MONTHS.find((m) => m.value === endMonth)?.label?.substring(0, 3) || 'Des';

  // Kalkulasi Total per Unit & per COA
  const totalDocAmount = useMemo(() => {
    return lines.reduce((sum, l) => {
      const rowKey = `${docId}:${l.item_id}`;
      const q = lineQtys[rowKey] !== undefined ? parseInt(lineQtys[rowKey], 10) || 0 : l.qty;
      return sum + (l.price || 0) * q;
    }, 0);
  }, [lines, lineQtys, docId]);

  const totalCutAmount = useMemo(() => {
    return lines.reduce((sum, l) => {
      if (l.approved_amount !== null && l.approved_amount !== undefined) {
        const rowKey = `${docId}:${l.item_id}`;
        const q = lineQtys[rowKey] !== undefined ? parseInt(lineQtys[rowKey], 10) || 0 : l.qty;
        const sub = (l.price || 0) * q;
        return sum + Math.max(0, sub - Number(l.approved_amount));
      }
      return sum;
    }, 0);
  }, [lines, lineQtys, docId]);

  const totalEffectiveAmount = totalDocAmount - totalCutAmount;

  const activeUnitObj = unitsData.find(
    (u) => String(u.unit_id || u.id) === String(effectiveUnitId)
  );

  return (
    <>
      {/* 1. Header Halaman F0 */}
      <PageHeader
        title="Entry · Anggaran Biaya"
        onCompanyChange={(code) => {
          setSelectedCompanyCode(code);
          setSelectedUnitId('');
        }}
        onPeriodChange={(yr) => setSelectedPeriodYear(String(yr))}
        chips={
          <>
            {activeUnitObj && (
              <Chip variant="nt">
                [{activeUnitObj.code || activeUnitObj.unit_code}]{' '}
                {activeUnitObj.name || activeUnitObj.unit_name}
              </Chip>
            )}
            {currentDoc && (
              <Chip
                variant={
                  currentDoc.status === 'FINAL'
                    ? 'ok'
                    : currentDoc.status === 'DISETUJUI'
                      ? 'ok'
                      : currentDoc.status === 'DIAJUKAN'
                        ? 'wn'
                        : currentDoc.status === 'DIKEMBALIKAN'
                          ? 'bd'
                          : 'nt'
                }
              >
                Status: {currentDoc.status}
              </Chip>
            )}
          </>
        }
      />

      {/* 2. Banner Akses dan Deadline (BR-10, BR-12, BR-14) */}
      {docAccess &&
        (docAccess.is_open ? (
          <div
            className="card"
            style={{
              background: '#DDF1E4',
              borderColor: '#9ACDAA',
              color: '#14532D',
              fontWeight: 500,
            }}
          >
            Pengajuan dibuka. Deadline pengisian:{' '}
            <b>
              {docAccess.effective_deadline
                ? new Date(docAccess.effective_deadline).toLocaleDateString('id-ID', {
                    day: 'numeric',
                    month: 'short',
                    year: 'numeric',
                  })
                : 'Belum ditentukan'}
            </b>
            . Semua perubahan tersimpan otomatis.
          </div>
        ) : (
          <Banner variant="bd">
            <b>Pengajuan Ditutup:</b> Akses pengisian usulan anggaran untuk unit ini sedang ditutup.
            {docAccess.reason ? ` (${docAccess.reason})` : ''} Hubungi{' '}
            {docAccess.contact_accounting || 'Akuntansi'}.
          </Banner>
        ))}

      {/* 3. Catatan Pengembalian oleh Manager/Akuntansi bila ada */}
      {currentDoc?.status === 'DIKEMBALIKAN' && returnNote && (
        <Banner variant="wn">
          <b>Dokumen Dikembalikan untuk Revisi:</b> Catatan dari{' '}
          {returnNote.actor_name || returnNote.actor_role || 'Pemeriksa'}: &ldquo;
          {returnNote.note}&rdquo;. Silakan sesuaikan kuantitas anggaran lalu ajukan kembali.
        </Banner>
      )}

      {/* 4. Sub Navigasi: Anggaran Biaya vs Anggaran Investasi vs Laptop & PC */}
      <div className="row" style={{ marginTop: '4px', gap: '8px' }}>
        <Link
          to="/entry/biaya"
          className="chip ok"
          style={{ padding: '10px 16px', textDecoration: 'none', fontWeight: 600 }}
        >
          Anggaran Biaya
        </Link>
        <Link
          to="/entry/investasi"
          className="chip nt"
          style={{ padding: '10px 16px', textDecoration: 'none' }}
        >
          Anggaran Investasi
        </Link>
        {canAccessLaptopPc && (
          <Link
            to="/entry/laptop-pc"
            className="chip nt"
            style={{ padding: '10px 16px', textDecoration: 'none' }}
          >
            Investasi: Laptop &amp; PC
          </Link>
        )}
      </div>

      {/* 5. Filter Berurutan */}
      <div className="row filter-row" style={{ alignItems: 'flex-end', gap: '10px' }}>
        {/* Pemilih Unit sesuai cakupan penugasan pengguna */}
        {unitsData.length > 0 && (
          <label htmlFor="unit">
            Unit Kerja
            <SearchableSelect
              id="unit"
              value={effectiveUnitId}
              onChange={(e) => setSelectedUnitId(e.target.value)}
            >
              {unitsData.map((u) => {
                const uid = String(u.unit_id || u.id);
                return (
                  <option key={uid} value={uid}>
                    [{u.code || u.unit_code}] {u.name || u.unit_name}
                  </option>
                );
              })}
            </SearchableSelect>
          </label>
        )}

        {/* 1. Cari Barang */}
        <label htmlFor="cari">
          Cari barang
          <input
            id="cari"
            placeholder="Nama atau kode"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </label>

        {/* 2. Jenis COA */}
        <label htmlFor="jns">
          Jenis COA
          <SearchableSelect
            id="jns"
            value={selectedGroupId}
            onChange={(e) => {
              setSelectedGroupId(e.target.value);
              setSelectedCoaId('');
            }}
          >
            <option value="">Semua jenis</option>
            {coaGroups.map((g) => (
              <option key={g.id} value={g.id}>
                {g.name}
              </option>
            ))}
          </SearchableSelect>
        </label>

        {/* 3. COA */}
        <label htmlFor="coa">
          COA
          <SearchableSelect
            id="coa"
            value={selectedCoaId}
            onChange={(e) => setSelectedCoaId(e.target.value)}
          >
            <option value="">Semua COA</option>
            {coasList.map((c) => (
              <option key={c.id} value={c.id}>
                {c.code} {c.name}
              </option>
            ))}
          </SearchableSelect>
        </label>

        {/* 4. Periode */}
        <label htmlFor="per">
          Periode
          <SearchableSelect
            id="per"
            value={selectedPeriodYear}
            onChange={(e) => setSelectedPeriodYear(e.target.value)}
          >
            {periodsData.map((p) => (
              <option key={p.id} value={String(p.year)}>
                {p.name || `RKAP ${p.year}`}
              </option>
            ))}
          </SearchableSelect>
        </label>

        {/* 5. Realisasi dari bulan */}
        <label htmlFor="b1">
          Realisasi {comparisonYear} dari bulan
          <SearchableSelect
            id="b1"
            value={startMonth}
            onChange={(e) => setStartMonth(e.target.value)}
          >
            {MONTHS.map((m) => (
              <option key={m.value} value={m.value}>
                {m.label}
              </option>
            ))}
          </SearchableSelect>
        </label>

        {/* s.d. bulan */}
        <label htmlFor="b2">
          s.d. bulan
          <SearchableSelect id="b2" value={endMonth} onChange={(e) => setEndMonth(e.target.value)}>
            {MONTHS.map((m) => (
              <option key={m.value} value={m.value}>
                {m.label}
              </option>
            ))}
          </SearchableSelect>
        </label>

        {/* Tombol Aksi Tambahan */}
        <div style={{ marginLeft: 'auto', display: 'flex', gap: '8px' }}>
          {!isReadOnly && docId && (
            <button type="button" className="btn" onClick={() => setIsAddMasterOpen(true)}>
              + Tambah Barang
            </button>
          )}
        </div>
      </div>

      {/* 6. Pesan Bentrok Versi (Optimistic Locking / HTTP 409) */}
      {conflictError && (
        <Banner
          variant="bd"
          action={
            <button
              type="button"
              className="btn b2"
              onClick={() => {
                setConflictError(null);
                refetchLines();
                refetchDoc();
              }}
            >
              Muat Ulang Baris
            </button>
          }
        >
          <b>Bentrok Versi:</b> {conflictError.message}
        </Banner>
      )}

      {/* 7. Keadaan Belum Ada Penugasan Unit / Belum Ada Dokumen */}
      {!isLoadingUnits && unitsData.length === 0 && (
        <div className="card" style={{ textAlign: 'center', padding: '36px 20px' }}>
          <h2 style={{ fontSize: '17px', color: '#1F2233', margin: '0 0 8px' }}>
            Belum Ada Penugasan Unit Kerja
          </h2>
          <p style={{ color: '#5E6070', fontSize: '13px', margin: 0 }}>
            Akun Anda belum ditugaskan ke unit kerja aktif pada perusahaan ini. Hubungi bagian
            Akuntansi.
          </p>
        </div>
      )}

      {!isLoadingDoc && Boolean(effectiveUnitId) && !currentDoc && (
        <div className="card" style={{ textAlign: 'center', padding: '36px 20px' }}>
          <h2 style={{ fontSize: '17px', color: '#1F2233', margin: '0 0 8px' }}>
            Belum Ada Dokumen Anggaran Biaya
          </h2>
          <p style={{ color: '#5E6070', fontSize: '13px', margin: '0 0 16px' }}>
            Dokumen anggaran biaya untuk unit ini pada periode {selectedPeriodYear} belum dibuat.
            {Array.isArray(realizationsData) && realizationsData.length > 0 && (
              <>
                <br />
                Tersedia <b>{realizationsData.length} barang</b> dari realisasi pemakaian{' '}
                {comparisonYear} untuk unit ini yang akan otomatis muncul setelah draft dibuat.
              </>
            )}
          </p>
          {isSubmissionOpen && (
            <button
              type="button"
              className="btn"
              onClick={() => createDocMutation.mutate()}
              disabled={createDocMutation.isPending}
            >
              {createDocMutation.isPending ? 'Membuat...' : '+ Buat Draft Anggaran Biaya'}
            </button>
          )}
        </div>
      )}

      {/* 8. Tabel Anggaran Biaya */}
      {currentDoc && (
        <div className="card sc">
          <table>
            <thead>
              <tr>
                <th style={{ width: '40px' }}>No.</th>
                <th>Barang</th>
                <th>Satuan</th>
                <th className="r">Harga</th>
                <th className="r">
                  Real Qty {comparisonYear} ({startMonthLabel} s.d. {endMonthLabel})
                </th>
                <th style={{ width: '110px' }}>Qty RKAP {selectedPeriodYear}</th>
                <th className="r">Jumlah</th>
                <th>COA</th>
                {!isReadOnly && <th style={{ textAlign: 'center', width: '50px' }}>Aksi</th>}
              </tr>
            </thead>
            <tbody>
              {isLoadingLines ||
              (!isReadOnly && isLoadingRealizations && savedLines.length === 0) ? (
                <tr>
                  <td
                    colSpan={isReadOnly ? 8 : 9}
                    style={{ textAlign: 'center', padding: '32px', color: '#5E6070' }}
                  >
                    Memuat rincian anggaran biaya...
                  </td>
                </tr>
              ) : lines.length === 0 ? (
                <tr>
                  <td
                    colSpan={isReadOnly ? 8 : 9}
                    style={{ textAlign: 'center', padding: '32px', color: '#5E6070' }}
                  >
                    Belum ada baris anggaran biaya pada dokumen ini. Klik tombol{' '}
                    <b>&ldquo;+ Tambah Barang&rdquo;</b> untuk menambahkan barang.
                  </td>
                </tr>
              ) : (
                lines.map((line, idx) => {
                  const rowKey = `${docId}:${line.item_id}`;
                  const qtyVal = lineQtys[rowKey] !== undefined ? lineQtys[rowKey] : line.qty;
                  const parsedQty = parseInt(qtyVal, 10) || 0;
                  const subtotal = (line.price || 0) * parsedQty;
                  const hasMasterPrice = (line.price || 0) > 0;

                  // Realisasi pemakaian tahun lalu per item (Qty + Rupiah)
                  const realEntry = realizationMap.get(Number(line.item_id));

                  return (
                    <tr key={line.item_id}>
                      <td>{idx + 1}</td>
                      <td>
                        <b>{line.item_name}</b>
                        {line.item_code && <div className="lb">{line.item_code}</div>}
                        {line.isVirtualRealization && (
                          <div style={{ marginTop: '4px' }}>
                            <Chip variant="nt">Realisasi {comparisonYear}</Chip>
                          </div>
                        )}
                        {line.approved_amount !== null && line.approved_amount !== undefined && (
                          <div style={{ marginTop: '4px' }}>
                            <Chip variant="wn">Dipangkas</Chip>
                          </div>
                        )}
                      </td>
                      <td>{line.uom}</td>
                      <td className="r">
                        {formatRupiah(line.price)}
                        {!hasMasterPrice && (
                          <div style={{ fontSize: '11px', color: '#8A1F1B' }}>
                            Harga master Rp 0
                          </div>
                        )}
                      </td>
                      <td className="r">
                        {realEntry ? (
                          <div style={{ fontWeight: 600 }}>{formatRupiah(realEntry.qty)}</div>
                        ) : (
                          '—'
                        )}
                      </td>
                      <td>
                        <input
                          aria-label={`Qty ${line.item_name}`}
                          type="number"
                          min="0"
                          value={qtyVal}
                          onChange={(e) => handleQtyChange(line, e.target.value)}
                          disabled={isReadOnly || (!line.id && !hasMasterPrice)}
                          title={
                            !line.id && !hasMasterPrice
                              ? 'Harga master barang belum diisi (Rp 0)'
                              : undefined
                          }
                          style={{
                            width: '72px',
                            minHeight: '36px',
                            height: '36px',
                            padding: '6px',
                            textAlign: 'right',
                          }}
                        />
                      </td>
                      <td className="r">
                        {line.approved_amount !== null && line.approved_amount !== undefined ? (
                          <div>
                            <div
                              style={{
                                textDecoration: 'line-through',
                                color: '#8A1F1B',
                                fontSize: 11,
                              }}
                            >
                              Rp {formatRupiah(subtotal)}
                            </div>
                            <div style={{ fontWeight: 700, color: '#14532D', fontSize: 13 }}>
                              Rp {formatRupiah(line.approved_amount)}
                            </div>
                            <div style={{ fontSize: 11, color: '#8A1F1B', fontWeight: 500 }}>
                              Potongan: −Rp{' '}
                              {formatRupiah(Math.max(0, subtotal - Number(line.approved_amount)))}
                            </div>
                            {line.cut_reason && (
                              <div
                                style={{
                                  fontSize: 10,
                                  color: '#5E6070',
                                  fontStyle: 'italic',
                                  marginTop: '2px',
                                  maxWidth: '180px',
                                  marginLeft: 'auto',
                                }}
                              >
                                &ldquo;{line.cut_reason}&rdquo;{' '}
                                {line.cut_by_name ? `(${line.cut_by_name})` : ''}
                              </div>
                            )}
                          </div>
                        ) : (
                          <div className="font-bold">{formatRupiah(subtotal)}</div>
                        )}
                      </td>
                      <td>
                        <b>{line.coa_code}</b> {line.coa_name}
                        <div className="lb">Jenis: {line.group_name || 'Biaya Operasional'}</div>
                      </td>
                      {!isReadOnly && (
                        <td style={{ textAlign: 'center' }}>
                          {line.id ? (
                            <button
                              type="button"
                              className="btn b3"
                              style={{
                                minHeight: '30px',
                                height: '30px',
                                padding: '0 8px',
                                fontSize: '11px',
                              }}
                              title="Hapus baris"
                              onClick={() => {
                                if (
                                  window.confirm(`Hapus barang '${line.item_name}' dari anggaran?`)
                                ) {
                                  deleteLineMutation.mutate({
                                    lineId: line.id,
                                    itemId: line.item_id,
                                  });
                                }
                              }}
                            >
                              Hapus
                            </button>
                          ) : (
                            <span style={{ color: '#9A97A8', fontSize: '12px' }}>—</span>
                          )}
                        </td>
                      )}
                    </tr>
                  );
                })
              )}
            </tbody>
            {lines.length > 0 && (
              <tfoot>
                <tr style={{ backgroundColor: '#FFF3B0', fontWeight: 'bold' }}>
                  <td colSpan="6" style={{ textAlign: 'right', padding: '12px 8px' }}>
                    <div>TOTAL USULAN DIAJUKAN:</div>
                    {totalCutAmount > 0 && (
                      <div style={{ color: '#8A1F1B' }}>TOTAL PEMANGKASAN:</div>
                    )}
                    <div style={{ color: '#14532D' }}>TOTAL DISETUJUI (EFEKTIF):</div>
                  </td>
                  <td className="r" style={{ padding: '12px 8px' }}>
                    <div style={{ fontSize: '13px' }}>Rp {formatRupiah(totalDocAmount)}</div>
                    {totalCutAmount > 0 && (
                      <div style={{ color: '#8A1F1B', fontSize: '13px' }}>
                        −Rp {formatRupiah(totalCutAmount)}
                      </div>
                    )}
                    <div style={{ fontSize: '15px', color: '#14532D' }}>
                      Rp {formatRupiah(totalEffectiveAmount)}
                    </div>
                  </td>
                  <td colSpan={isReadOnly ? 1 : 2}></td>
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      )}

      {/* 9. Permintaan Barang Baru (Khusus PIC) */}
      {currentDoc && (
        <NewItemRequestPicCard
          docId={currentDoc.id}
          isReadOnly={isReadOnly}
          onSubmitted={() => {
            refetchDoc();
            refetchLines();
          }}
        />
      )}

      {/* 10. Footer Aksi: Indikator Tersimpan Otomatis & Tombol Ajukan ke Manager */}
      {currentDoc && (
        <div
          className="hd"
          style={{
            marginTop: '8px',
            paddingTop: '12px',
            borderTop: '1px solid #E6E0D6',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
          }}
        >
          <div style={{ display: 'flex', gap: '12px', alignItems: 'center', flexWrap: 'wrap' }}>
            <span
              className={`chip ${
                saveStatus === 'saving' ? 'wn' : saveStatus === 'error' ? 'bd' : 'ok'
              }`}
              role="status"
            >
              {saveStatus === 'saving'
                ? 'Menyimpan...'
                : saveStatus === 'error'
                  ? 'Gagal menyimpan otomatis'
                  : `Tersimpan otomatis · ${savedTime}`}
            </span>

            {!isReadOnly && (
              <button
                type="button"
                className="btn"
                onClick={handleSubmitToManager}
                disabled={submitToManagerMutation.isPending}
              >
                {submitToManagerMutation.isPending ? 'Mengajukan...' : 'Ajukan ke Manager'}
              </button>
            )}
          </div>
        </div>
      )}

      {/* Modal Dialogs */}
      {isAddMasterOpen && (
        <AddMasterItemDialog
          isOpen={isAddMasterOpen}
          onClose={() => setIsAddMasterOpen(false)}
          docId={docId}
          onItemAdded={() => {
            refetchLines();
            refetchDoc();
          }}
        />
      )}
    </>
  );
}
