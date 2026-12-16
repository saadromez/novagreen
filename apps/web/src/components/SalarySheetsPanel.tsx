'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ROLE_LABELS,
  canPerform,
  formatLKR,
  type UserProfile,
} from '@novagreen/shared';
import { useApp } from '@/components/AppProvider';
import { getSupabaseBrowser } from '@/lib/supabase';
import {
  exportBrandedPdf,
  exportEmployeePayslipPdf,
  exportMultiSheetExcel,
} from '@/lib/exports';
import {
  Calculator,
  Calendar,
  CheckCircle2,
  Copy,
  Download,
  FileText,
  History,
  Landmark,
  Pencil,
  Plus,
  Printer,
  RefreshCw,
  Save,
  Sliders,
  Trash2,
  AlertTriangle,
  X,
} from 'lucide-react';

export interface PayrollCustomColumn {
  id: string;
  label: string;
  kind: 'earning' | 'deduction';
}

export interface PayrollExtraItem {
  id: string;
  label: string;
  kind: 'earning' | 'deduction';
  amount: number;
}

export interface StaffSalaryEntry {
  staffId: string;
  epfNumber?: string;
  basicSalary: number;
  commission25th: number;
  columnAmounts: Record<string, number>;
  extraItems: PayrollExtraItem[];
  notes?: string;
}

export interface StoredSalarySheet {
  month: string;
  status: 'draft' | 'approved' | 'paid';
  columns: PayrollCustomColumn[];
  entries: Record<string, StaffSalaryEntry>;
  updatedAt?: string;
  updatedBy?: string;
  postedExpenseAt?: string;
}

const DEFAULT_PAYROLL_COLUMNS: PayrollCustomColumn[] = [
  { id: 'col_vehicle', label: 'Vehicle Allowance', kind: 'earning' },
  { id: 'col_fuel', label: 'Fuel Allowance', kind: 'earning' },
  { id: 'col_target', label: 'Target Allowance', kind: 'earning' },
  { id: 'col_entertainment', label: 'Entertainment Allowance', kind: 'earning' },
  { id: 'col_incentive', label: 'Incentive', kind: 'earning' },
  { id: 'col_epf', label: 'EPF (8%)', kind: 'deduction' },
  { id: 'col_welfare', label: 'Welfare', kind: 'deduction' },
  { id: 'col_paye', label: 'PAYE', kind: 'deduction' },
  { id: 'col_wht', label: 'WHT', kind: 'deduction' },
];

function prevMonthStr(ym: string): string {
  const [y, m] = ym.split('-').map(Number);
  const d = new Date(y, (m || 1) - 2, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

function formatPayrollMonth(ym: string): string {
  const [y, m] = ym.split('-').map(Number);
  const d = new Date(y, Math.max(0, (m || 1) - 1), 1);
  if (Number.isNaN(d.getTime())) return ym;
  return d.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
}

export function SalarySheetsPanel() {
  const {
    currentUser,
    permissions,
    users,
    zones,
    regions,
    branches,
    commissions,
    proposals,
    expenses,
    refreshAll,
    apiFetch,
  } = useApp();

  const canManagePayroll =
    currentUser?.role === 'super_admin' ||
    canPerform(permissions, 'salary_sheets', 'edit') ||
    canPerform(permissions, 'salary_sheets', 'approve');

  const [month, setMonth] = useState<string>(new Date().toISOString().slice(0, 7));
  const [status, setStatus] = useState<'draft' | 'approved' | 'paid'>('draft');
  const [columns, setColumns] = useState<PayrollCustomColumn[]>(DEFAULT_PAYROLL_COLUMNS);
  const [entries, setEntries] = useState<Record<string, StaffSalaryEntry>>({});
  const [postedExpenseAt, setPostedExpenseAt] = useState<string | undefined>(undefined);
  const [savedArchive, setSavedArchive] = useState<StoredSalarySheet[]>([]);
  const [roleFilter, setRoleFilter] = useState<string>('all');
  const [search, setSearch] = useState('');

  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  // Add or rename custom allowance/bonus/deduction column modal
  const [newColModal, setNewColModal] = useState<{
    open: boolean;
    editId?: string;
    kind: 'earning' | 'deduction';
    label: string;
  }>({
    open: false,
    kind: 'earning',
    label: '',
  });

  // Per-staff custom item modal
  const [extraTarget, setExtraTarget] = useState<UserProfile | null>(null);
  const [extraDraft, setExtraDraft] = useState<{ label: string; kind: 'earning' | 'deduction'; amount: string }>({
    label: '',
    kind: 'earning',
    amount: '',
  });

  const activeStaff = useMemo(
    () => users.filter((u) => u.is_active),
    [users]
  );

  const monthCommissionByStaff = useMemo(() => {
    const map: Record<string, number> = {};
    const propMonthMap: Record<string, string> = {};
    proposals.forEach((p) => {
      if (p.start_date) propMonthMap[p.id] = p.start_date.slice(0, 7);
    });
    for (const c of commissions) {
      const m =
        (c.paid_at ? c.paid_at.slice(0, 7) : undefined) ||
        propMonthMap[c.proposal_id] ||
        (c.created_at ? c.created_at.slice(0, 7) : '');
      if (m === month) {
        map[c.staff_id] = (map[c.staff_id] || 0) + Number(c.commission_amount || 0);
      }
    }
    return map;
  }, [commissions, proposals, month]);

  const loadMonthSheet = useCallback(async () => {
    setLoading(true);
    setNotice(null);
    try {
      const sb = getSupabaseBrowser();
      const { data } = await sb
        .from('system_settings')
        .select('value')
        .eq('key', `salary_sheet_${month}`)
        .maybeSingle();

      if (data?.value) {
        const stored = data.value as Partial<StoredSalarySheet>;
        setStatus(stored.status || 'draft');
        setColumns(
          Array.isArray(stored.columns) && stored.columns.length > 0
            ? stored.columns
            : DEFAULT_PAYROLL_COLUMNS
        );
        setEntries(stored.entries || {});
        setPostedExpenseAt(stored.postedExpenseAt);
      } else {
        setStatus('draft');
        setColumns(DEFAULT_PAYROLL_COLUMNS);
        const initial: Record<string, StaffSalaryEntry> = {};
        for (const u of activeStaff) {
          initial[u.id] = {
            staffId: u.id,
            basicSalary: 0,
            commission25th: Math.round((monthCommissionByStaff[u.id] || 0) * 100) / 100,
            columnAmounts: {},
            extraItems: [],
          };
        }
        setEntries(initial);
        setPostedExpenseAt(undefined);
      }
    } catch (err) {
      setNotice({ kind: 'err', text: err instanceof Error ? err.message : 'Unable to load salary sheet' });
    } finally {
      setLoading(false);
    }
  }, [month, activeStaff, monthCommissionByStaff]);

  const loadSavedArchive = useCallback(async () => {
    try {
      const sb = getSupabaseBrowser();
      const { data } = await sb
        .from('system_settings')
        .select('key, value, updated_at')
        .like('key', 'salary_sheet_%')
        .order('key', { ascending: false });

      const list: StoredSalarySheet[] = [];
      for (const row of data || []) {
        const val = row.value as Partial<StoredSalarySheet> | null;
        const ym = val?.month || String(row.key).replace(/^salary_sheet_/, '');
        if (!ym) continue;
        list.push({
          month: ym,
          status: val?.status || 'draft',
          columns: Array.isArray(val?.columns) && val.columns.length > 0 ? val.columns : DEFAULT_PAYROLL_COLUMNS,
          entries: val?.entries || {},
          updatedAt: val?.updatedAt || row.updated_at || undefined,
          updatedBy: val?.updatedBy || 'Admin',
          postedExpenseAt: val?.postedExpenseAt,
        });
      }
      setSavedArchive(list);
    } catch {
      // Non-blocking
    }
  }, []);

  useEffect(() => {
    void loadMonthSheet();
  }, [loadMonthSheet]);

  useEffect(() => {
    void loadSavedArchive();
  }, [loadSavedArchive]);

  const getEntry = (staffId: string): StaffSalaryEntry =>
    entries[staffId] || {
      staffId,
      basicSalary: 0,
      commission25th: monthCommissionByStaff[staffId] || 0,
      columnAmounts: {},
      extraItems: [],
    };

  const updateEntry = (staffId: string, updater: (cur: StaffSalaryEntry) => StaffSalaryEntry) => {
    setEntries((prev) => ({
      ...prev,
      [staffId]: updater(getEntry(staffId)),
    }));
  };

  const territoryLabelFor = (u: UserProfile) => {
    const br = branches.find((b) => b.id === u.branch_id);
    const rg = regions.find((r) => r.id === (u.region_id || br?.region_id));
    const zn = zones.find((z) => z.id === (u.zone_id || rg?.zone_id));
    return [zn?.name, rg?.name, br?.name].filter(Boolean).join(' · ') || 'Head Office';
  };

  const computeStaffRowTotals = (u: UserProfile) => {
    const ent = getEntry(u.id);
    const basic = Number(ent.basicSalary || 0);
    const comm = Number(ent.commission25th || 0);
    let customEarnings = 0;
    let customDeductions = 0;

    for (const col of columns) {
      const val = Number(ent.columnAmounts[col.id] || 0);
      if (col.kind === 'earning') customEarnings += val;
      else customDeductions += val;
    }

    for (const item of ent.extraItems || []) {
      const val = Number(item.amount || 0);
      if (item.kind === 'earning') customEarnings += val;
      else customDeductions += val;
    }

    const gross = basic + comm + customEarnings;
    const net = gross - customDeductions;
    return {
      entry: ent,
      basic,
      comm,
      customEarnings,
      customDeductions,
      gross,
      net,
    };
  };

  const visibleStaff = useMemo(() => {
    return activeStaff.filter((u) => {
      if (roleFilter !== 'all' && u.role !== roleFilter) return false;
      if (search.trim()) {
        const q = search.toLowerCase();
        const hay = `${u.full_name} ${u.employee_code || ''} ${u.phone || ''} ${territoryLabelFor(u)}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [activeStaff, roleFilter, search]);

  const sheetTotals = useMemo(() => {
    let basic = 0;
    let comm = 0;
    let allowances = 0;
    let deductions = 0;
    let gross = 0;
    let net = 0;
    for (const u of activeStaff) {
      const t = computeStaffRowTotals(u);
      basic += t.basic;
      comm += t.comm;
      allowances += t.customEarnings;
      deductions += t.customDeductions;
      gross += t.gross;
      net += t.net;
    }
    return { basic, comm, allowances, deductions, gross, net };
  }, [activeStaff, entries, columns]);

  const earningCols = columns.filter((c) => c.kind === 'earning');
  const deductionCols = columns.filter((c) => c.kind === 'deduction');

  const handleAddColumn = (e: React.FormEvent) => {
    e.preventDefault();
    const lbl = newColModal.label.trim();
    if (!lbl) return;
    if (newColModal.editId) {
      setColumns((prev) =>
        prev.map((c) => (c.id === newColModal.editId ? { ...c, label: lbl } : c))
      );
    } else {
      const id = `col_${Date.now().toString(36)}`;
      setColumns((prev) => [...prev, { id, label: lbl, kind: newColModal.kind }]);
    }
    setNewColModal({ open: false, kind: 'earning', label: '' });
  };

  const handleRemoveColumn = (colId: string) => {
    setColumns((prev) => prev.filter((c) => c.id !== colId));
  };

  const handleSyncCommissions = () => {
    setEntries((prev) => {
      const next = { ...prev };
      for (const u of activeStaff) {
        const cur = prev[u.id] || getEntry(u.id);
        next[u.id] = {
          ...cur,
          commission25th: Math.round((monthCommissionByStaff[u.id] || 0) * 100) / 100,
        };
      }
      return next;
    });
    setNotice({ kind: 'ok', text: `Synced 25th Commissions & Incentives for ${formatPayrollMonth(month)}.` });
  };

  const handleAutoEpf = () => {
    const epfCol = columns.find((c) => c.kind === 'deduction' && /epf/i.test(c.label));
    if (!epfCol) {
      setNotice({ kind: 'err', text: 'Add or keep an EPF deduction column first to auto-calculate 8%.' });
      return;
    }
    setEntries((prev) => {
      const next = { ...prev };
      for (const u of activeStaff) {
        const cur = prev[u.id] || getEntry(u.id);
        const basic = Number(cur.basicSalary || 0);
        next[u.id] = {
          ...cur,
          columnAmounts: {
            ...cur.columnAmounts,
            [epfCol.id]: Math.round(basic * 0.08 * 100) / 100,
          },
        };
      }
      return next;
    });
    setNotice({ kind: 'ok', text: `Calculated 8% ${epfCol.label} based on Basic Salaries.` });
  };

  const handleCopyPrevMonth = async () => {
    const pm = prevMonthStr(month);
    const { data } = await getSupabaseBrowser()
      .from('system_settings')
      .select('value')
      .eq('key', `salary_sheet_${pm}`)
      .maybeSingle();

    if (!data?.value) {
      setNotice({ kind: 'err', text: `No saved salary sheet found for ${formatPayrollMonth(pm)}.` });
      return;
    }
    const prevSheet = data.value as StoredSalarySheet;
    if (Array.isArray(prevSheet.columns) && prevSheet.columns.length > 0) {
      setColumns(prevSheet.columns);
    }
    const copied: Record<string, StaffSalaryEntry> = {};
    for (const u of activeStaff) {
      const old = prevSheet.entries?.[u.id];
      copied[u.id] = {
        staffId: u.id,
        basicSalary: Number(old?.basicSalary || 0),
        commission25th: Math.round((monthCommissionByStaff[u.id] || 0) * 100) / 100,
        columnAmounts: { ...(old?.columnAmounts || {}) },
        extraItems: [...(old?.extraItems || [])],
        notes: old?.notes,
      };
    }
    setEntries(copied);
    setNotice({ kind: 'ok', text: `Carried forward Basic Salaries & custom columns from ${formatPayrollMonth(pm)}.` });
  };

  const persistSheet = async (overrideStatus?: 'draft' | 'approved' | 'paid', extraPostedAt?: string) => {
    if (!canManagePayroll) {
      setNotice({ kind: 'err', text: 'Only Administrators / Finance Officers can save salary sheets.' });
      return false;
    }
    setSaving(true);
    setNotice(null);
    try {
      const finalStatus = overrideStatus || status;
      const payload: StoredSalarySheet = {
        month,
        status: finalStatus,
        columns,
        entries,
        updatedAt: new Date().toISOString(),
        updatedBy: currentUser?.full_name || 'Admin',
        postedExpenseAt: extraPostedAt || postedExpenseAt,
      };

      const res = await apiFetch('/api/payroll/salary-sheet', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          month,
          payload,
          finalStatus,
          staffCount: activeStaff.length,
          netPayrollLkr: sheetTotals.net,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || 'Unable to save salary sheet');

      setStatus(finalStatus);
      if (extraPostedAt) setPostedExpenseAt(extraPostedAt);
      await loadSavedArchive();
      setNotice({ kind: 'ok', text: `Salary sheet for ${formatPayrollMonth(month)} saved (${finalStatus.toUpperCase()}).` });
      return true;
    } catch (err) {
      setNotice({ kind: 'err', text: err instanceof Error ? err.message : 'Unable to save salary sheet' });
      return false;
    } finally {
      setSaving(false);
    }
  };

  const summarizeStoredSheet = (sheet: StoredSalarySheet) => {
    let basic = 0;
    let comm = 0;
    let extraEarn = 0;
    let ded = 0;
    let staffCount = 0;
    for (const ent of Object.values(sheet.entries || {})) {
      const b = Number(ent.basicSalary || 0);
      const c = Number(ent.commission25th || 0);
      if (b > 0 || c > 0 || Object.values(ent.columnAmounts || {}).some((v) => Number(v) > 0) || (ent.extraItems || []).length > 0) {
        staffCount += 1;
      }
      basic += b;
      comm += c;
      for (const col of sheet.columns || []) {
        const val = Number(ent.columnAmounts?.[col.id] || 0);
        if (col.kind === 'earning') extraEarn += val;
        else ded += val;
      }
      for (const item of ent.extraItems || []) {
        if (item.kind === 'earning') extraEarn += Number(item.amount || 0);
        else ded += Number(item.amount || 0);
      }
    }
    const gross = basic + comm + extraEarn;
    const net = gross - ded;
    return { staffCount, basic, comm, extraEarn, ded, gross, net };
  };

  const handleDeleteSavedSheet = async (targetMonth: string) => {
    if (!canManagePayroll) return;
    if (
      typeof window !== 'undefined' &&
      !window.confirm(
        `Delete saved Salary Sheet for ${formatPayrollMonth(targetMonth)}?\n\nThis will also remove any auto-posted [SALARY_SHEET_${targetMonth}] entries from Expenses.`
      )
    ) {
      return;
    }
    setSaving(true);
    setNotice(null);
    try {
      const res = await apiFetch('/api/payroll/salary-sheet', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ month: targetMonth }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || 'Unable to delete salary sheet');

      // Remove linked posted payroll expenses if present
      const tag = `[SALARY_SHEET_${targetMonth}]`;
      const linkedExps = expenses.filter((e) => `${e.title} ${e.description || ''}`.includes(tag));
      for (const ex of linkedExps) {
        await apiFetch('/api/admin/delete', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ entityType: 'expense', id: ex.id }),
        }).catch(() => {});
      }

      await loadSavedArchive();
      if (linkedExps.length > 0) await refreshAll();
      if (targetMonth === month) {
        await loadMonthSheet();
      }
      setNotice({
        kind: 'ok',
        text: `Deleted Salary Sheet for ${formatPayrollMonth(targetMonth)}${
          linkedExps.length > 0 ? ` and ${linkedExps.length} linked expense row(s)` : ''
        }.`,
      });
    } catch (err) {
      setNotice({ kind: 'err', text: err instanceof Error ? err.message : 'Unable to delete salary sheet' });
    } finally {
      setSaving(false);
    }
  };

  const handlePostPayrollToExpenses = async () => {
    if (!canManagePayroll || !currentUser) return;
    const tag = `[SALARY_SHEET_${month}]`;
    const already = expenses.some(
      (e) => `${e.title} ${e.description || ''}`.includes(tag) && e.status !== 'rejected'
    );
    if (already) {
      setNotice({ kind: 'err', text: `Payroll for ${formatPayrollMonth(month)} is already posted to Expenses.` });
      return;
    }
    if (sheetTotals.net <= 0) {
      setNotice({ kind: 'err', text: 'Net payable salary total is 0. Enter salaries/allowances first.' });
      return;
    }

    setSaving(true);
    try {
      const sb = getSupabaseBrowser();
      const inserts: Array<Record<string, unknown>> = [];
      let idx = 1;
      for (const u of activeStaff) {
        const t = computeStaffRowTotals(u);
        if (t.net <= 0 && t.basic <= 0) continue;
        // Post Basic + Custom Allowances (excluding commissions already tracked in commissions ledger) as Staff Salaries
        const salaryPortion = Math.max(0, t.gross - t.comm - t.customDeductions);
        if (salaryPortion <= 0) continue;
        inserts.push({
          expense_code: `SAL-${month.replace('-', '')}-${String(idx++).padStart(3, '0')}`,
          scope: u.branch_id ? 'branch' : 'general',
          branch_id: u.branch_id || null,
          category: 'Staff Salaries & Allowances',
          title: `${u.full_name} (${u.employee_code || u.role}) — ${formatPayrollMonth(month)} Salary`,
          description: `${tag} Basic: ${formatLKR(t.basic)}, Allow/Bonus: ${formatLKR(t.customEarnings)}, Ded: ${formatLKR(t.customDeductions)}`,
          amount: Math.round(salaryPortion * 100) / 100,
          expense_date: `${month}-10`,
          vendor_name: u.full_name,
          status: 'approved',
          submitted_by: currentUser.id,
          approved_by: currentUser.id,
          approved_at: new Date().toISOString(),
        });
      }

      if (inserts.length === 0) {
        setNotice({ kind: 'err', text: 'No positive Basic/Allowance salary entries found to post (commissions are tracked separately).' });
        return;
      }

      const { error } = await sb.from('expenses').insert(inserts);
      if (error) throw new Error(error.message);

      const nowIso = new Date().toISOString();
      await persistSheet('paid', nowIso);
      await refreshAll();
      setNotice({
        kind: 'ok',
        text: `Posted ${inserts.length} staff salary entries to Expenses & Accounting Ledger (${formatPayrollMonth(month)})!`,
      });
    } catch (err) {
      setNotice({ kind: 'err', text: err instanceof Error ? err.message : 'Failed to post salaries to Expenses' });
    } finally {
      setSaving(false);
    }
  };

  const handleAddExtraItem = (e: React.FormEvent) => {
    e.preventDefault();
    if (!extraTarget || !extraDraft.label.trim() || Number(extraDraft.amount) <= 0) return;
    const item: PayrollExtraItem = {
      id: `ext_${Date.now().toString(36)}`,
      label: extraDraft.label.trim(),
      kind: extraDraft.kind,
      amount: Number(extraDraft.amount),
    };
    updateEntry(extraTarget.id, (cur) => ({
      ...cur,
      extraItems: [...(cur.extraItems || []), item],
    }));
    setExtraDraft({ label: '', kind: 'earning', amount: '' });
  };

  const handleExportSalaryExcel = () => {
    const colLetter = (idxZeroBased: number) => {
      let n = idxZeroBased + 1;
      let res = '';
      while (n > 0) {
        const rem = (n - 1) % 26;
        res = String.fromCharCode(65 + rem) + res;
        n = Math.floor((n - 1) / 26);
      }
      return res;
    };

    const rows = activeStaff.map((u) => {
      const t = computeStaffRowTotals(u);
      const extraEarn = (t.entry.extraItems || [])
        .filter((x) => x.kind === 'earning')
        .reduce((s, x) => s + Number(x.amount || 0), 0);
      const extraDed = (t.entry.extraItems || [])
        .filter((x) => x.kind === 'deduction')
        .reduce((s, x) => s + Number(x.amount || 0), 0);

      const rowObj: Record<string, string | number> = {
        'Employee Code': u.employee_code || u.role.toUpperCase(),
        'Employee Name': u.full_name,
        Designation: ROLE_LABELS[u.role],
        Territory: territoryLabelFor(u),
        'Basic Salary (10th)': t.basic,
        '25th Comm & Incentives': t.comm,
      };
      for (const c of earningCols) {
        rowObj[`(+) ${c.label}`] = Number(t.entry.columnAmounts[c.id] || 0);
      }
      rowObj['(+) Extra Bonuses/Allowances'] = extraEarn;
      rowObj['Gross Salary'] = t.gross;
      for (const c of deductionCols) {
        rowObj[`(-) ${c.label}`] = Number(t.entry.columnAmounts[c.id] || 0);
      }
      rowObj['(-) Extra Deductions'] = extraDed;
      rowObj['Total Deductions'] = t.customDeductions;
      rowObj['Net Payable Salary'] = t.net;
      return rowObj;
    });

    const firstEarnIdx = 4; // E (Basic Salary)
    const grossColIdx = 7 + earningCols.length;
    const firstDedIdx = grossColIdx + 1;
    const totalDedColIdx = firstDedIdx + deductionCols.length + 1;
    const netColIdx = totalDedColIdx + 1;

    const formulas = rows.flatMap((r, i) => {
      const rowNum = i + 2;
      const gCol = colLetter(grossColIdx);
      const tdCol = colLetter(totalDedColIdx);
      const netCol = colLetter(netColIdx);
      return [
        {
          cell: `${gCol}${rowNum}`,
          formula: `SUM(${colLetter(firstEarnIdx)}${rowNum}:${colLetter(grossColIdx - 1)}${rowNum})`,
          value: Number(r['Gross Salary'] || 0),
        },
        {
          cell: `${tdCol}${rowNum}`,
          formula: `SUM(${colLetter(firstDedIdx)}${rowNum}:${colLetter(totalDedColIdx - 1)}${rowNum})`,
          value: Number(r['Total Deductions'] || 0),
        },
        {
          cell: `${netCol}${rowNum}`,
          formula: `${gCol}${rowNum}-${tdCol}${rowNum}`,
          value: Number(r['Net Payable Salary'] || 0),
        },
      ];
    });

    const extraRows: Array<Record<string, string | number>> = [];
    for (const u of activeStaff) {
      const ent = getEntry(u.id);
      for (const item of ent.extraItems || []) {
        extraRows.push({
          Employee: u.full_name,
          Code: u.employee_code || u.role,
          Type: item.kind === 'earning' ? 'Allowance / Bonus' : 'Deduction',
          Description: item.label,
          'Amount (LKR)': item.amount,
        });
      }
    }

    exportMultiSheetExcel(
      [
        {
          sheetName: `Salary Sheet ${month}`,
          rows,
          formulaCells: formulas,
        },
        {
          sheetName: 'Custom Items Breakdown',
          rows: extraRows,
        },
      ],
      `NGZ-Salary-Sheet-${month}.xlsx`
    );
  };

  const handleExportSalaryPdf = () => {
    void exportBrandedPdf({
      title: `Monthly Payroll & Salary Sheet — ${formatPayrollMonth(month)}`,
      subtitle: `Nova Green Zest (Pvt) Ltd. • Status: ${status.toUpperCase()} • Custom Allowances, Bonuses & Deductions Included`,
      orientation: 'landscape',
      summaryCards: [
        { label: 'Basic Salaries Total', value: formatLKR(sheetTotals.basic) },
        { label: '25th Comm & Incentives', value: formatLKR(sheetTotals.comm) },
        { label: 'Custom Allowances / Bonus', value: formatLKR(sheetTotals.allowances) },
        { label: 'Net Payable Payroll', value: formatLKR(sheetTotals.net) },
      ],
      columns: [
        'Employee',
        'Designation',
        'Basic (10th)',
        '25th Comm.',
        ...earningCols.map((c) => `+ ${c.label}`),
        '+ Extra',
        'Gross Pay',
        ...deductionCols.map((c) => `- ${c.label}`),
        '- Extra',
        'Net Salary',
      ],
      rows: activeStaff.map((u) => {
        const t = computeStaffRowTotals(u);
        const extraEarn = (t.entry.extraItems || [])
          .filter((x) => x.kind === 'earning')
          .reduce((s, x) => s + Number(x.amount || 0), 0);
        const extraDed = (t.entry.extraItems || [])
          .filter((x) => x.kind === 'deduction')
          .reduce((s, x) => s + Number(x.amount || 0), 0);
        return [
          `${u.full_name} (${u.employee_code || ''})`,
          ROLE_LABELS[u.role],
          formatLKR(t.basic),
          formatLKR(t.comm),
          ...earningCols.map((c) => formatLKR(t.entry.columnAmounts[c.id] || 0)),
          formatLKR(extraEarn),
          formatLKR(t.gross),
          ...deductionCols.map((c) => formatLKR(t.entry.columnAmounts[c.id] || 0)),
          formatLKR(extraDed),
          formatLKR(t.net),
        ];
      }),
      filename: `NGZ-Salary-Sheet-${month}.pdf`,
    });
  };

  const handlePrintPayslip = (u: UserProfile) => {
    const t = computeStaffRowTotals(u);

    // Order Earnings to match Imanthi_Aug.pdf exact template:
    // Basic Pay -> Allowances (Vehicle, Fuel, Target, Entertainment, etc.) -> Commission -> Incentive -> extra items
    const nonIncentiveEarnings = earningCols.filter((c) => !/incentive/i.test(c.label));
    const incentiveEarnings = earningCols.filter((c) => /incentive/i.test(c.label));

    const earningsList: Array<{ label: string; amount: number }> = [
      { label: 'Basic Pay', amount: t.basic },
      ...nonIncentiveEarnings.map((c) => ({
        label: c.label,
        amount: Number(t.entry.columnAmounts[c.id] || 0),
      })),
      { label: 'Commission', amount: t.comm },
      ...incentiveEarnings.map((c) => ({
        label: c.label,
        amount: Number(t.entry.columnAmounts[c.id] || 0),
      })),
    ];
    for (const item of t.entry.extraItems || []) {
      if (item.kind === 'earning' && item.amount > 0) {
        earningsList.push({ label: item.label, amount: Number(item.amount) });
      }
    }

    const deductionsList: Array<{ label: string; amount: number }> = deductionCols.map((c) => ({
      label: c.label,
      amount: Number(t.entry.columnAmounts[c.id] || 0),
    }));
    for (const item of t.entry.extraItems || []) {
      if (item.kind === 'deduction' && item.amount > 0) {
        deductionsList.push({ label: item.label, amount: Number(item.amount) });
      }
    }

    const employerEpf12 = Math.round(t.basic * 0.12 * 100) / 100;
    const employerEtf3 = Math.round(t.basic * 0.03 * 100) / 100;

    void exportEmployeePayslipPdf({
      payrollMonth: month,
      monthLabel: formatPayrollMonth(month),
      status,
      employeeName: u.full_name,
      employeeCode: u.employee_code || u.role.toUpperCase(),
      epfNumber: t.entry.epfNumber || u.employee_code || '—',
      designation: ROLE_LABELS[u.role],
      branchOrTerritory: territoryLabelFor(u),
      mobile: u.phone,
      earnings: earningsList,
      deductions: deductionsList,
      grossEarnings: t.gross,
      totalDeductions: t.customDeductions,
      netSalary: t.net,
      employerEpf12,
      employerEtf3,
      signatoryTitle: 'Human Resources Assistant',
      notes: t.entry.notes,
    });
  };

  return (
    <div className="space-y-5">
      {notice && (
        <div
          className={`px-4 py-3 rounded-2xl text-xs font-semibold flex items-center justify-between gap-3 border ${
            notice.kind === 'ok'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-rose-50 border-rose-200 text-rose-900'
          }`}
        >
          <span className="flex items-center gap-2">
            {notice.kind === 'ok' ? (
              <CheckCircle2 className="w-4 h-4 text-[#16A34A] shrink-0" />
            ) : (
              <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
            )}
            {notice.text}
          </span>
          <button type="button" onClick={() => setNotice(null)} className="cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Top Payroll Controls */}
      <div className="bg-white rounded-2xl border border-slate-200/90 p-5 shadow-xs space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-extrabold text-slate-900 flex items-center gap-2">
              Customizable Monthly Salary Sheet — {formatPayrollMonth(month)}
              <span
                className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                  status === 'paid'
                    ? 'bg-emerald-100 text-emerald-800'
                    : status === 'approved'
                    ? 'bg-sky-100 text-sky-800'
                    : 'bg-amber-100 text-amber-800'
                }`}
              >
                {status}
              </span>
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Customize unlimited Allowance, Bonus &amp; Deduction columns, add individual staff adjustments, and print Salary Sheets or Payslips.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs">
              <Calendar className="w-3.5 h-3.5 text-[#0D4A1F]" />
              <input
                type="month"
                value={month}
                onChange={(e) => setMonth(e.target.value)}
                className="bg-transparent font-bold text-slate-800 outline-none cursor-pointer"
              />
            </div>

            <select
              value={status}
              disabled={!canManagePayroll}
              onChange={(e) => setStatus(e.target.value as 'draft' | 'approved' | 'paid')}
              className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-bold text-slate-700"
            >
              <option value="draft">Draft</option>
              <option value="approved">Approved</option>
              <option value="paid">Paid</option>
            </select>

            <button
              type="button"
              onClick={handleExportSalaryExcel}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-bold cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" /> Salary Sheet Excel
            </button>
            <button
              type="button"
              onClick={handleExportSalaryPdf}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#0D4A1F] text-[#C4E344] text-xs font-bold cursor-pointer"
            >
              <FileText className="w-3.5 h-3.5" /> Salary Sheet PDF
            </button>
          </div>
        </div>

        {/* Summary KPI Strip */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
          <div className="rounded-xl bg-slate-50 border border-slate-200/80 p-3">
            <div className="text-[10px] font-bold uppercase text-slate-400">Basic Salaries (10th)</div>
            <div className="text-sm font-extrabold text-slate-900 mt-1">{formatLKR(sheetTotals.basic)}</div>
          </div>
          <div className="rounded-xl bg-amber-50/70 border border-amber-200/70 p-3">
            <div className="text-[10px] font-bold uppercase text-amber-700">25th Comm. &amp; Inc.</div>
            <div className="text-sm font-extrabold text-amber-900 mt-1">{formatLKR(sheetTotals.comm)}</div>
          </div>
          <div className="rounded-xl bg-emerald-50/70 border border-emerald-200/70 p-3">
            <div className="text-[10px] font-bold uppercase text-emerald-700">Allowances &amp; Bonuses</div>
            <div className="text-sm font-extrabold text-emerald-900 mt-1">{formatLKR(sheetTotals.allowances)}</div>
          </div>
          <div className="rounded-xl bg-slate-50 border border-slate-200/80 p-3">
            <div className="text-[10px] font-bold uppercase text-slate-500">Gross Payroll</div>
            <div className="text-sm font-extrabold text-slate-900 mt-1">{formatLKR(sheetTotals.gross)}</div>
          </div>
          <div className="rounded-xl bg-rose-50/70 border border-rose-200/70 p-3">
            <div className="text-[10px] font-bold uppercase text-rose-700">Total Deductions</div>
            <div className="text-sm font-extrabold text-rose-800 mt-1">{formatLKR(sheetTotals.deductions)}</div>
          </div>
          <div className="rounded-xl bg-[#0D4A1F] text-white p-3">
            <div className="text-[10px] font-bold uppercase text-[#C4E344]">Net Payable Payroll</div>
            <div className="text-sm font-extrabold mt-1">{formatLKR(sheetTotals.net)}</div>
          </div>
        </div>

        {/* Custom Columns & Action Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100">
          <div className="flex flex-wrap items-center gap-2">
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filter staff name, code, branch..."
              className="rounded-xl border border-slate-200 px-3 py-1.5 text-xs outline-none focus:border-emerald-500"
            />
            <select
              value={roleFilter}
              onChange={(e) => setRoleFilter(e.target.value)}
              className="rounded-xl border border-slate-200 px-2.5 py-1.5 text-xs"
            >
              <option value="all">All Designations</option>
              <option value="management">Management</option>
              <option value="finance">Finance</option>
              <option value="hr">HR</option>
              <option value="zonal_manager">ZM</option>
              <option value="regional_manager">RM</option>
              <option value="branch_manager">BDM / Branch Mgr</option>
              <option value="bdo">BDO</option>
              <option value="super_admin">Admin / HO</option>
            </select>
            {canManagePayroll && (
              <>
                <button
                  type="button"
                  onClick={() => setNewColModal({ open: true, kind: 'earning', label: '' })}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-[#0D4A1F] border border-emerald-200 text-xs font-bold cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" /> Add Allowance / Bonus Column
                </button>
                <button
                  type="button"
                  onClick={() => setNewColModal({ open: true, kind: 'deduction', label: '' })}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-xs font-bold cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" /> Add Deduction Column
                </button>
              </>
            )}
          </div>

          {canManagePayroll && (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleSyncCommissions}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" /> Sync Commissions
              </button>
              <button
                type="button"
                onClick={handleAutoEpf}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold cursor-pointer"
              >
                <Calculator className="w-3.5 h-3.5" /> Auto EPF 8%
              </button>
              <button
                type="button"
                onClick={() => void handleCopyPrevMonth()}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold cursor-pointer"
              >
                <Copy className="w-3.5 h-3.5" /> Copy Prev Month
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => void handlePostPayrollToExpenses()}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-[#0D4A1F] text-[#C4E344] text-xs font-bold cursor-pointer disabled:opacity-50"
                title="Post 10th Salaries & Allowances into Expenses Ledger (also feeds NAC Report)"
              >
                <Landmark className="w-3.5 h-3.5" /> Post to Expenses
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => void persistSheet()}
                className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-xl bg-[#16A34A] hover:bg-[#15803D] text-white text-xs font-bold cursor-pointer disabled:opacity-50"
              >
                <Save className="w-3.5 h-3.5" /> {saving ? 'Saving...' : 'Save Salary Sheet'}
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Customizable Salary Sheet Grid */}
      <div className="bg-white rounded-2xl border border-slate-200/90 shadow-xs overflow-x-auto">
        {loading ? (
          <div className="p-10 text-center text-xs text-slate-400">Loading payroll sheet for {formatPayrollMonth(month)}...</div>
        ) : (
          <table className="w-full text-xs text-left">
            <thead className="bg-slate-50 text-[10px] uppercase text-slate-500 border-b border-slate-200">
              <tr>
                <th className="py-3 px-3 sticky left-0 bg-slate-50 z-10 min-w-[180px]">Staff Member</th>
                <th className="py-3 px-2.5 text-right min-w-[115px]">Basic Salary (10th)</th>
                <th className="py-3 px-2.5 text-right min-w-[115px]">25th Comm. &amp; Inc.</th>
                {earningCols.map((c) => (
                  <th key={c.id} className="py-3 px-2.5 text-right min-w-[135px] text-emerald-800 bg-emerald-50/40">
                    <div className="inline-flex items-center justify-end gap-1">
                      <span>+ {c.label}</span>
                      {canManagePayroll && (
                        <>
                          <button
                            type="button"
                            onClick={() => setNewColModal({ open: true, editId: c.id, kind: c.kind, label: c.label })}
                            title={`Rename ${c.label}`}
                            className="text-emerald-600 hover:text-emerald-800 cursor-pointer"
                          >
                            <Pencil className="w-3 h-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleRemoveColumn(c.id)}
                            title={`Remove ${c.label}`}
                            className="text-rose-400 hover:text-rose-600 cursor-pointer"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </>
                      )}
                    </div>
                  </th>
                ))}
                <th className="py-3 px-2.5 text-right min-w-[95px]">Gross Pay</th>
                {deductionCols.map((c) => (
                  <th key={c.id} className="py-3 px-2.5 text-right min-w-[135px] text-rose-800 bg-rose-50/40">
                    <div className="inline-flex items-center justify-end gap-1">
                      <span>- {c.label}</span>
                      {canManagePayroll && (
                        <>
                          <button
                            type="button"
                            onClick={() => setNewColModal({ open: true, editId: c.id, kind: c.kind, label: c.label })}
                            title={`Rename ${c.label}`}
                            className="text-rose-500 hover:text-rose-700 cursor-pointer"
                          >
                            <Pencil className="w-3 h-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleRemoveColumn(c.id)}
                            title={`Remove ${c.label}`}
                            className="text-rose-400 hover:text-rose-600 cursor-pointer"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </>
                      )}
                    </div>
                  </th>
                ))}
                <th className="py-3 px-2.5 text-center min-w-[110px]">Extra Items</th>
                <th className="py-3 px-3 text-right min-w-[115px] text-[#0D4A1F]">Net Payable</th>
                <th className="py-3 px-3 text-right min-w-[95px]">Payslip</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {visibleStaff.map((u) => {
                const t = computeStaffRowTotals(u);
                const extraCount = (t.entry.extraItems || []).length;
                return (
                  <tr key={u.id} className="hover:bg-slate-50/70">
                    <td className="py-2.5 px-3 sticky left-0 bg-white z-10 border-r border-slate-100">
                      <div className="font-bold text-slate-900">{u.full_name}</div>
                      <div className="text-[10px] text-slate-400">
                        {u.employee_code || u.role} · {ROLE_LABELS[u.role]}
                      </div>
                    </td>
                    <td className="py-2 px-2.5">
                      <input
                        type="number"
                        min={0}
                        disabled={!canManagePayroll}
                        value={t.entry.basicSalary || 0}
                        onChange={(e) =>
                          updateEntry(u.id, (cur) => ({ ...cur, basicSalary: Number(e.target.value) || 0 }))
                        }
                        className="w-full text-right rounded-lg border border-slate-200 px-2 py-1 font-mono"
                      />
                    </td>
                    <td className="py-2 px-2.5">
                      <input
                        type="number"
                        min={0}
                        disabled={!canManagePayroll}
                        value={t.entry.commission25th || 0}
                        onChange={(e) =>
                          updateEntry(u.id, (cur) => ({ ...cur, commission25th: Number(e.target.value) || 0 }))
                        }
                        className="w-full text-right rounded-lg border border-amber-200 bg-amber-50/40 px-2 py-1 font-mono"
                      />
                    </td>
                    {earningCols.map((c) => (
                      <td key={c.id} className="py-2 px-2.5 bg-emerald-50/20">
                        <input
                          type="number"
                          min={0}
                          disabled={!canManagePayroll}
                          value={t.entry.columnAmounts[c.id] || 0}
                          onChange={(e) =>
                            updateEntry(u.id, (cur) => ({
                              ...cur,
                              columnAmounts: {
                                ...cur.columnAmounts,
                                [c.id]: Number(e.target.value) || 0,
                              },
                            }))
                          }
                          className="w-full text-right rounded-lg border border-emerald-200 bg-white px-2 py-1 font-mono"
                        />
                      </td>
                    ))}
                    <td className="py-2 px-2.5 text-right font-bold text-slate-800 whitespace-nowrap">
                      {formatLKR(t.gross)}
                    </td>
                    {deductionCols.map((c) => (
                      <td key={c.id} className="py-2 px-2.5 bg-rose-50/20">
                        <input
                          type="number"
                          min={0}
                          disabled={!canManagePayroll}
                          value={t.entry.columnAmounts[c.id] || 0}
                          onChange={(e) =>
                            updateEntry(u.id, (cur) => ({
                              ...cur,
                              columnAmounts: {
                                ...cur.columnAmounts,
                                [c.id]: Number(e.target.value) || 0,
                              },
                            }))
                          }
                          className="w-full text-right rounded-lg border border-rose-200 bg-white px-2 py-1 font-mono"
                        />
                      </td>
                    ))}
                    <td className="py-2 px-2.5 text-center">
                      <button
                        type="button"
                        onClick={() => setExtraTarget(u)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-semibold cursor-pointer"
                      >
                        <Sliders className="w-3 h-3" /> {extraCount > 0 ? `${extraCount} Item(s)` : '+ Custom'}
                      </button>
                    </td>
                    <td className="py-2 px-3 text-right font-extrabold text-[#0D4A1F] whitespace-nowrap">
                      {formatLKR(t.net)}
                    </td>
                    <td className="py-2 px-3 text-right">
                      <button
                        type="button"
                        onClick={() => handlePrintPayslip(u)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#0D4A1F] text-[#C4E344] text-[11px] font-bold cursor-pointer"
                      >
                        <Printer className="w-3 h-3" /> Payslip
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>

      {/* SAVED SALARY SHEETS HISTORY (OLD RECORDS) */}
      <div className="bg-white rounded-2xl border border-slate-200/90 shadow-xs overflow-hidden">
        <div className="p-4 border-b border-slate-200/80 flex flex-wrap items-center justify-between gap-2 bg-slate-50/70">
          <div>
            <h3 className="text-sm font-extrabold text-slate-900 flex items-center gap-1.5">
              <History className="w-4 h-4 text-[#0D4A1F]" /> Saved Salary Sheets History (Old Records)
            </h3>
            <p className="text-[11px] text-slate-500 mt-0.5">
              View previous months&apos; payroll records, open any sheet to edit values, or delete obsolete records.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void loadSavedArchive()}
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-white border border-slate-200 hover:bg-slate-100 text-xs font-bold text-slate-700 cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" /> Refresh Archive ({savedArchive.length})
          </button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="bg-slate-50 text-[10px] uppercase text-slate-500 border-b border-slate-200">
              <tr>
                <th className="py-2.5 px-4">Payroll Month</th>
                <th className="py-2.5 px-3">Status</th>
                <th className="py-2.5 px-3 text-right">Staff Paid</th>
                <th className="py-2.5 px-3 text-right">Basic + Comm.</th>
                <th className="py-2.5 px-3 text-right">Allowances / Bonus</th>
                <th className="py-2.5 px-3 text-right">Deductions</th>
                <th className="py-2.5 px-3 text-right">Net Payable Total</th>
                <th className="py-2.5 px-3">Saved By / Updated</th>
                <th className="py-2.5 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {savedArchive.map((sheet) => {
                const sum = summarizeStoredSheet(sheet);
                const isActive = sheet.month === month;
                return (
                  <tr key={sheet.month} className={isActive ? 'bg-emerald-50/40' : 'hover:bg-slate-50/70'}>
                    <td className="py-2.5 px-4 font-bold text-slate-900">
                      {formatPayrollMonth(sheet.month)}{' '}
                      <span className="text-[10px] font-mono text-slate-400">({sheet.month})</span>
                    </td>
                    <td className="py-2.5 px-3">
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                          sheet.status === 'paid'
                            ? 'bg-emerald-100 text-emerald-800'
                            : sheet.status === 'approved'
                            ? 'bg-sky-100 text-sky-800'
                            : 'bg-amber-100 text-amber-800'
                        }`}
                      >
                        {sheet.status}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 text-right font-semibold">{sum.staffCount}</td>
                    <td className="py-2.5 px-3 text-right text-slate-600">{formatLKR(sum.basic + sum.comm)}</td>
                    <td className="py-2.5 px-3 text-right text-emerald-700">{formatLKR(sum.extraEarn)}</td>
                    <td className="py-2.5 px-3 text-right text-rose-600">{formatLKR(sum.ded)}</td>
                    <td className="py-2.5 px-3 text-right font-extrabold text-[#0D4A1F]">{formatLKR(sum.net)}</td>
                    <td className="py-2.5 px-3 text-[11px] text-slate-500">
                      {sheet.updatedBy || 'Admin'}
                      {sheet.updatedAt ? ` · ${new Date(sheet.updatedAt).toLocaleDateString()}` : ''}
                    </td>
                    <td className="py-2.5 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setMonth(sheet.month)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#0D4A1F] text-[#C4E344] text-[11px] font-bold cursor-pointer"
                        >
                          <Pencil className="w-3 h-3" /> {isActive ? 'Editing' : 'Open / Edit'}
                        </button>
                        {canManagePayroll && (
                          <button
                            type="button"
                            disabled={saving}
                            onClick={() => void handleDeleteSavedSheet(sheet.month)}
                            title={`Delete ${sheet.month} Salary Sheet`}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-rose-50 hover:bg-rose-600 hover:text-white text-rose-600 text-[11px] font-bold cursor-pointer"
                          >
                            <Trash2 className="w-3 h-3" /> Delete
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
              {savedArchive.length === 0 && (
                <tr>
                  <td colSpan={9} className="py-8 text-center text-slate-400">
                    No saved monthly salary sheets yet. Fill out salaries above and click <strong>Save Salary Sheet</strong>.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* ADD / RENAME CUSTOM ALLOWANCE / BONUS / DEDUCTION COLUMN MODAL */}
      {newColModal.open && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full shadow-2xl overflow-hidden">
            <div className="px-5 py-4 bg-[#0D4A1F] text-white flex justify-between items-center">
              <h3 className="font-bold text-sm">
                {newColModal.editId ? 'Rename' : 'Add Custom'}{' '}
                {newColModal.kind === 'earning' ? 'Allowance / Bonus' : 'Deduction'} Column
              </h3>
              <button onClick={() => setNewColModal({ ...newColModal, open: false, editId: undefined })} className="cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleAddColumn} className="p-5 space-y-3 text-xs">
              <div>
                <label className="block font-bold text-slate-600 mb-1">Column Name *</label>
                <input
                  required
                  value={newColModal.label}
                  onChange={(e) => setNewColModal({ ...newColModal, label: e.target.value })}
                  placeholder={
                    newColModal.kind === 'earning'
                      ? 'e.g. Phone Allowance, Target Bonus, Overtime'
                      : 'e.g. APIT Tax, Loan Recovery, Uniform Fee'
                  }
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setNewColModal({ ...newColModal, open: false, editId: undefined })}
                  className="px-4 py-2 rounded-xl border border-slate-200 font-semibold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-xl bg-[#16A34A] text-white font-bold cursor-pointer"
                >
                  {newColModal.editId ? 'Rename Column' : 'Add Column'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* PER-STAFF CUSTOM ALLOWANCE / BONUS / DEDUCTION ITEMS MODAL */}
      {extraTarget && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-lg w-full shadow-2xl overflow-hidden">
            <div className="px-5 py-4 bg-[#0D4A1F] text-white flex justify-between items-center">
              <div>
                <h3 className="font-bold text-sm">Custom Payroll Adjustments — {extraTarget.full_name}</h3>
                <p className="text-[11px] text-[#C4E344]">{formatPayrollMonth(month)}</p>
              </div>
              <button onClick={() => setExtraTarget(null)} className="cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4 text-xs">
              <div className="p-3 rounded-xl bg-emerald-50/70 border border-emerald-200 space-y-1">
                <label className="block text-[11px] font-bold text-[#0D4A1F]">
                  EPF Number (printed on Employee Pay Sheet)
                </label>
                <input
                  disabled={!canManagePayroll}
                  placeholder="e.g. 17553/T/5"
                  value={getEntry(extraTarget.id).epfNumber || ''}
                  onChange={(e) =>
                    updateEntry(extraTarget.id, (cur) => ({
                      ...cur,
                      epfNumber: e.target.value,
                    }))
                  }
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-mono disabled:bg-slate-100"
                />
              </div>

              <div className="space-y-2 max-h-56 overflow-y-auto">
                {(getEntry(extraTarget.id).extraItems || []).map((item) => (
                  <div
                    key={item.id}
                    className="flex items-center justify-between gap-2 p-2.5 rounded-xl border border-slate-200 bg-slate-50"
                  >
                    <div>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase mr-2 ${
                          item.kind === 'earning' ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-700'
                        }`}
                      >
                        {item.kind === 'earning' ? '+ Allowance / Bonus' : '- Deduction'}
                      </span>
                      <span className="font-bold text-slate-900">{item.label}</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="font-mono font-bold text-slate-800">{formatLKR(item.amount)}</span>
                      {canManagePayroll && (
                        <button
                          type="button"
                          onClick={() =>
                            updateEntry(extraTarget.id, (cur) => ({
                              ...cur,
                              extraItems: (cur.extraItems || []).filter((x) => x.id !== item.id),
                            }))
                          }
                          className="text-rose-500 hover:text-rose-700 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                ))}
                {(getEntry(extraTarget.id).extraItems || []).length === 0 && (
                  <div className="text-center py-4 text-slate-400">
                    No one-off bonuses, allowances, or deductions added for {extraTarget.full_name} yet.
                  </div>
                )}
              </div>

              {canManagePayroll && (
                <form onSubmit={handleAddExtraItem} className="space-y-2.5 pt-3 border-t border-slate-100">
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    <select
                      value={extraDraft.kind}
                      onChange={(e) => setExtraDraft({ ...extraDraft, kind: e.target.value as 'earning' | 'deduction' })}
                      className="rounded-xl border border-slate-200 px-2.5 py-2"
                    >
                      <option value="earning">+ Allowance / Bonus</option>
                      <option value="deduction">- Deduction</option>
                    </select>
                    <input
                      required
                      placeholder="Label (e.g. Special Bonus)"
                      value={extraDraft.label}
                      onChange={(e) => setExtraDraft({ ...extraDraft, label: e.target.value })}
                      className="rounded-xl border border-slate-200 px-2.5 py-2"
                    />
                    <input
                      required
                      type="number"
                      min={1}
                      placeholder="Amount (LKR)"
                      value={extraDraft.amount}
                      onChange={(e) => setExtraDraft({ ...extraDraft, amount: e.target.value })}
                      className="rounded-xl border border-slate-200 px-2.5 py-2 font-mono"
                    />
                  </div>
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setExtraTarget(null)}
                      className="px-4 py-2 rounded-xl border border-slate-200 font-semibold cursor-pointer"
                    >
                      Done
                    </button>
                    <button
                      type="submit"
                      className="px-4 py-2 rounded-xl bg-[#16A34A] text-white font-bold cursor-pointer"
                    >
                      Add Item
                    </button>
                  </div>
                </form>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
