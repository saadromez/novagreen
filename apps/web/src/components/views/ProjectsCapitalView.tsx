'use client';

import React, { useMemo, useState } from 'react';
import {
  Sprout,
  Plus,
  ArrowRight,
  ArrowLeft,
  DollarSign,
  TrendingUp,
  Download,
  FileText,
  X,
  Receipt,
  MapPin,
  ChevronRight,
  Trash2,
} from 'lucide-react';
import { calculateCapitalPoolAndPnL, canPerform, formatLKR, type Project } from '@novagreen/shared';
import { useApp } from '@/components/AppProvider';
import { getSupabaseBrowser } from '@/lib/supabase';
import { exportBrandedPdf, exportMultiSheetExcel } from '@/lib/exports';
import { executeAdminDelete } from '@/lib/adminDelete';

export function ProjectsCapitalView() {
  const {
    currentUser,
    permissions,
    proposals,
    commissions,
    projects,
    allocations,
    revenues,
    expenses,
    payouts,
    refreshAll,
    apiFetch,
  } = useApp();

  const canDeleteProjects =
    currentUser?.role === 'super_admin' ||
    (canPerform(permissions, 'proposals', 'approve_admin') &&
      canPerform(permissions, 'projects', 'create'));

  const handleDeleteProject = async (proj: Project) => {
    const res = await executeAdminDelete(apiFetch, {
      entityType: 'project',
      id: proj.id,
      label: `Project "${proj.name}" (${proj.project_code})`,
      warning:
        'Capital allocations and harvest revenues logged to this venture will be removed. General expenses will be preserved cleanly.',
    });
    if (res.error) {
      window.alert(res.error);
      return;
    }
    if (res.deleted) {
      if (selectedProjectId === proj.id) setSelectedProjectId(null);
      await refreshAll();
    }
  };

  const summary = useMemo(
    () =>
      calculateCapitalPoolAndPnL({
        proposals,
        commissions,
        projects,
        allocations,
        revenues,
        expenses,
        payouts,
      }),
    [proposals, commissions, projects, allocations, revenues, expenses, payouts]
  );

  const [selectedProjectId, setSelectedProjectId] = useState<string | null>(null);
  const [detailTab, setDetailTab] = useState<'allocations' | 'revenues' | 'expenses'>('allocations');

  const [showNewProj, setShowNewProj] = useState(false);
  const [allocProject, setAllocProject] = useState<Project | null>(null);
  const [revProject, setRevProject] = useState<Project | null>(null);
  const [expProject, setExpProject] = useState<Project | null>(null);

  const [projForm, setProjForm] = useState({
    name: '',
    category: 'plantation' as Project['category'],
    location: '',
    target_capital: 3000000,
    expected_roi_pct: 28,
    description: '',
  });
  const [allocAmount, setAllocAmount] = useState(500000);
  const [allocNotes, setAllocNotes] = useState('');
  const [revForm, setRevForm] = useState({
    title: '',
    revenue_type: 'harvest' as 'harvest' | 'sale' | 'dividend' | 'capital_return' | 'other',
    amount: 500000,
    reference_no: '',
    received_date: new Date().toISOString().slice(0, 10),
  });
  const [projExpForm, setProjExpForm] = useState({
    title: '',
    category: 'Fertilizer & Plantation Inputs',
    vendor_name: '',
    amount: 50000,
    expense_date: new Date().toISOString().slice(0, 10),
    description: '',
  });

  const selectedProject = useMemo(
    () => projects.find((p) => p.id === selectedProjectId) || null,
    [projects, selectedProjectId]
  );

  const handleCreateProject = async (e: React.FormEvent) => {
    e.preventDefault();
    const code = `PRJ-${projForm.category.slice(0, 4).toUpperCase()}-${Math.floor(10 + Math.random() * 89)}`;
    const sb = getSupabaseBrowser();
    const { data, error } = await sb
      .from('projects')
      .insert({
        project_code: code,
        name: projForm.name,
        category: projForm.category,
        location: projForm.location || null,
        target_capital: Number(projForm.target_capital),
        expected_roi_pct: Number(projForm.expected_roi_pct),
        description: projForm.description || null,
        created_by: currentUser?.id || null,
      })
      .select('id')
      .single();
    if (error) {
      alert(error.message);
      return;
    }
    await refreshAll();
    setShowNewProj(false);
    if (data?.id) setSelectedProjectId(data.id);
  };

  const handleUpdateProjectStatus = async (projectId: string, nextStatus: Project['status']) => {
    const sb = getSupabaseBrowser();
    const { error } = await sb.from('projects').update({ status: nextStatus }).eq('id', projectId);
    if (error) {
      alert(error.message);
      return;
    }
    await refreshAll();
  };

  const handleAllocateCapital = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!allocProject) return;
    const sb = getSupabaseBrowser();
    const { error } = await sb.from('project_allocations').insert({
      project_id: allocProject.id,
      amount: Number(allocAmount),
      notes: allocNotes || null,
      allocated_by: currentUser?.id || null,
    });
    if (error) {
      alert(error.message);
      return;
    }
    await refreshAll();
    setAllocProject(null);
    setAllocNotes('');
  };

  const handleRecordRevenue = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!revProject) return;
    const sb = getSupabaseBrowser();
    const { error } = await sb.from('project_revenues').insert({
      project_id: revProject.id,
      title: revForm.title,
      revenue_type: revForm.revenue_type,
      amount: Number(revForm.amount),
      received_date: revForm.received_date,
      reference_no: revForm.reference_no || null,
      recorded_by: currentUser?.id || null,
    });
    if (error) {
      alert(error.message);
      return;
    }
    await refreshAll();
    setRevProject(null);
  };

  const handleRecordProjectExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!expProject) return;
    const sb = getSupabaseBrowser();
    const { error } = await sb.from('expenses').insert({
      scope: 'project',
      project_id: expProject.id,
      branch_id: currentUser?.branch_id || null,
      title: projExpForm.title,
      category: projExpForm.category,
      vendor_name: projExpForm.vendor_name || null,
      amount: Number(projExpForm.amount),
      expense_date: projExpForm.expense_date,
      description: projExpForm.description || null,
      status: canPerform(permissions, 'expenses', 'approve') ? 'approved' : 'pending',
      submitted_by: currentUser?.id || null,
      approved_by: canPerform(permissions, 'expenses', 'approve') ? currentUser?.id || null : null,
      approved_at: canPerform(permissions, 'expenses', 'approve') ? new Date().toISOString() : null,
    });
    if (error) {
      alert(error.message);
      return;
    }
    await refreshAll();
    setExpProject(null);
    setProjExpForm({
      title: '',
      category: 'Fertilizer & Plantation Inputs',
      vendor_name: '',
      amount: 50000,
      expense_date: new Date().toISOString().slice(0, 10),
      description: '',
    });
  };

  const handleExportProjectPnL = (mode: 'excel' | 'pdf') => {
    const rows = summary.projectWisePnL.map((r) => ({
      Code: r.projectCode,
      ProjectName: r.projectName,
      Category: r.category,
      Status: r.status,
      CapitalAllocatedLKR: r.allocatedCapital,
      TotalReturnsLKR: r.totalRevenue,
      ProjectExpensesLKR: r.totalExpenses,
      NetProjectProfitLKR: r.netProjectProfit,
      ROIPct: `${r.roiPct.toFixed(1)}%`,
    }));
    if (mode === 'excel') {
      exportMultiSheetExcel([{ sheetName: 'Project_PnL', rows }], 'NovaGreen_Project_Portfolio_PnL.xlsx');
    } else {
      exportBrandedPdf({
        title: 'Project Capital Deployment & P&L Report',
        summaryCards: [
          { label: 'Net Investable Pool', value: formatLKR(summary.netInvestableCapitalPool, true) },
          { label: 'Capital Deployed', value: formatLKR(summary.capitalDeployedToProjects, true) },
          { label: 'Total Project Returns', value: formatLKR(summary.totalProjectReturns, true) },
          { label: 'Project Expenses', value: formatLKR(summary.projectExpenses, true) },
        ],
        columns: ['Code', 'Project', 'Category', 'Allocated', 'Returns', 'Expenses', 'Net Profit', 'ROI'],
        rows: rows.map((r) => [
          r.Code,
          r.ProjectName,
          r.Category,
          formatLKR(r.CapitalAllocatedLKR),
          formatLKR(r.TotalReturnsLKR),
          formatLKR(r.ProjectExpensesLKR),
          formatLKR(r.NetProjectProfitLKR),
          r.ROIPct,
        ]),
        filename: 'NovaGreen_Project_Portfolio_PnL.pdf',
      });
    }
  };

  return (
    <div className="space-y-6">
      {/* DETAIL WORKSPACE WHEN A PROJECT IS SELECTED */}
      {selectedProject ? (
        (() => {
          const row = summary.projectWisePnL.find((r) => r.projectId === selectedProject.id);
          const allocPct =
            selectedProject.target_capital > 0
              ? ((row?.allocatedCapital || 0) / selectedProject.target_capital) * 100
              : 0;
          const projAllocs = allocations.filter((a) => a.project_id === selectedProject.id);
          const projRevs = revenues.filter((r) => r.project_id === selectedProject.id);
          const projExps = expenses.filter((e) => e.project_id === selectedProject.id);

          return (
            <div className="space-y-5">
              {/* Back & Action Bar */}
              <div className="flex flex-wrap items-center justify-between gap-3">
                <button
                  onClick={() => setSelectedProjectId(null)}
                  className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-white border border-slate-200 hover:border-emerald-400 text-xs font-bold text-slate-700 cursor-pointer transition"
                >
                  <ArrowLeft className="w-4 h-4" /> Back to All Projects
                </button>

                <div className="flex flex-wrap items-center gap-2">
                  {canPerform(permissions, 'projects', 'allocate_capital') && (
                    <button
                      onClick={() => setAllocProject(selectedProject)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#0D4A1F] text-[#C4E344] text-xs font-bold cursor-pointer"
                    >
                      <ArrowRight className="w-3.5 h-3.5" /> Allocate Pool Capital
                    </button>
                  )}
                  {canPerform(permissions, 'projects', 'record_income') && (
                    <button
                      onClick={() => setRevProject(selectedProject)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#16A34A] hover:bg-[#15803D] text-white text-xs font-bold cursor-pointer"
                    >
                      <DollarSign className="w-3.5 h-3.5" /> Record Harvest / Revenue
                    </button>
                  )}
                  {canPerform(permissions, 'expenses', 'create_project') && (
                    <button
                      onClick={() => setExpProject(selectedProject)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white border border-rose-200 hover:bg-rose-50 text-rose-700 text-xs font-bold cursor-pointer"
                    >
                      <Receipt className="w-3.5 h-3.5" /> Record Project Expense
                    </button>
                  )}
                  {canDeleteProjects && (
                    <button
                      type="button"
                      onClick={() => void handleDeleteProject(selectedProject)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" /> Delete Project
                    </button>
                  )}
                </div>
              </div>

              {/* Hero Project Header Banner */}
              <div className="rounded-3xl bg-gradient-to-r from-[#0D4A1F] via-[#115C28] to-[#0D4A1F] text-white p-6 border border-emerald-900/50 shadow-sm space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="px-2.5 py-0.5 rounded-full bg-white/10 text-[#C4E344] font-mono text-[11px] font-bold uppercase">
                        {selectedProject.project_code} • {selectedProject.category}
                      </span>
                      <span className="inline-flex items-center gap-1 text-xs text-emerald-100/80">
                        <MapPin className="w-3.5 h-3.5 text-[#C4E344]" /> {selectedProject.location || 'Sri Lanka'}
                      </span>
                    </div>
                    <h1 className="text-2xl font-extrabold tracking-tight">{selectedProject.name}</h1>
                    {selectedProject.description && (
                      <p className="text-xs text-emerald-100/80 max-w-3xl">{selectedProject.description}</p>
                    )}
                  </div>

                  <div className="flex items-center gap-2 bg-white/10 rounded-xl px-3 py-2 border border-white/10">
                    <span className="text-[11px] text-emerald-200 font-semibold">Project Status:</span>
                    <select
                      value={selectedProject.status}
                      disabled={!canPerform(permissions, 'projects', 'create')}
                      onChange={(e) =>
                        void handleUpdateProjectStatus(selectedProject.id, e.target.value as Project['status'])
                      }
                      className="bg-transparent text-xs font-bold text-[#C4E344] outline-none uppercase cursor-pointer"
                    >
                      {(['planning', 'active', 'harvesting', 'completed', 'paused'] as const).map((st) => (
                        <option key={st} value={st} className="bg-[#0D4A1F] text-white">
                          {st}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {/* Target Capital Progress Bar */}
                <div>
                  <div className="flex justify-between text-xs mb-1.5">
                    <span className="text-emerald-100/80">Capital Deployed vs. Target</span>
                    <span className="font-bold text-[#C4E344]">
                      {formatLKR(row?.allocatedCapital || 0)} / {formatLKR(selectedProject.target_capital)} ({allocPct.toFixed(1)}%)
                    </span>
                  </div>
                  <div className="h-2.5 rounded-full bg-white/10 overflow-hidden">
                    <div
                      className="h-full rounded-full bg-[#22C55E] transition-all"
                      style={{ width: `${Math.min(100, allocPct)}%` }}
                    />
                  </div>
                </div>
              </div>

              {/* 5 Detailed KPI Cards */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3.5">
                <div className="bg-white rounded-2xl border border-slate-200 p-4">
                  <div className="text-[11px] font-bold uppercase text-slate-400">Capital Funded</div>
                  <div className="text-lg font-extrabold text-slate-900 mt-1">
                    {formatLKR(row?.allocatedCapital || 0, true)}
                  </div>
                  <div className="text-[11px] text-slate-500">{projAllocs.length} transfer(s)</div>
                </div>
                <div className="bg-white rounded-2xl border border-slate-200 p-4">
                  <div className="text-[11px] font-bold uppercase text-slate-400">Harvest / Returns</div>
                  <div className="text-lg font-extrabold text-[#15803D] mt-1">
                    {formatLKR(row?.totalRevenue || 0, true)}
                  </div>
                  <div className="text-[11px] text-slate-500">{projRevs.length} entry(ies)</div>
                </div>
                <div className="bg-white rounded-2xl border border-slate-200 p-4">
                  <div className="text-[11px] font-bold uppercase text-slate-400">Project Expenses</div>
                  <div className="text-lg font-extrabold text-rose-600 mt-1">
                    {formatLKR(row?.totalExpenses || 0, true)}
                  </div>
                  <div className="text-[11px] text-slate-500">{projExps.length} voucher(s)</div>
                </div>
                <div className="bg-white rounded-2xl border border-slate-200 p-4">
                  <div className="text-[11px] font-bold uppercase text-slate-400">Net Project P&amp;L</div>
                  <div
                    className={`text-lg font-extrabold mt-1 ${
                      (row?.netProjectProfit || 0) >= 0 ? 'text-slate-900' : 'text-rose-600'
                    }`}
                  >
                    {formatLKR(row?.netProjectProfit || 0, true)}
                  </div>
                  <div className="text-[11px] text-slate-500">Returns minus expenses</div>
                </div>
                <div className="bg-[#0D4A1F] text-white rounded-2xl border border-emerald-900 p-4">
                  <div className="text-[11px] font-bold uppercase text-emerald-200">Realized ROI</div>
                  <div className="text-lg font-extrabold text-[#C4E344] mt-1">
                    {(row?.roiPct || 0).toFixed(1)}%
                  </div>
                  <div className="text-[11px] text-emerald-100/75">
                    Expected: {selectedProject.expected_roi_pct}%
                  </div>
                </div>
              </div>

              {/* Project Activity Ledgers Tabs */}
              <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs overflow-hidden">
                <div className="px-5 py-3 border-b border-slate-200 bg-slate-50/70 flex flex-wrap items-center justify-between gap-2">
                  <div className="inline-flex rounded-xl bg-slate-200/70 p-1">
                    {[
                      { id: 'allocations' as const, label: `Capital Allocations (${projAllocs.length})` },
                      { id: 'revenues' as const, label: `Harvest & Revenues (${projRevs.length})` },
                      { id: 'expenses' as const, label: `Project Expenses (${projExps.length})` },
                    ].map((t) => (
                      <button
                        key={t.id}
                        onClick={() => setDetailTab(t.id)}
                        className={`px-3.5 py-1.5 rounded-lg text-xs font-bold cursor-pointer transition ${
                          detailTab === t.id
                            ? 'bg-[#0D4A1F] text-[#C4E344]'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        {t.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="overflow-x-auto">
                  {detailTab === 'allocations' && (
                    <table className="w-full text-xs text-left">
                      <thead className="bg-slate-50 text-[10px] uppercase text-slate-500 border-b border-slate-200">
                        <tr>
                          <th className="py-2.5 px-4">Allocation Date</th>
                          <th className="py-2.5 px-4">Notes</th>
                          <th className="py-2.5 px-4 text-right">Amount Deployed (LKR)</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {projAllocs.map((a) => (
                          <tr key={a.id} className="hover:bg-slate-50">
                            <td className="py-2.5 px-4 font-mono text-slate-600">{a.allocation_date}</td>
                            <td className="py-2.5 px-4 text-slate-800">{a.notes || 'Pool capital deployment'}</td>
                            <td className="py-2.5 px-4 text-right font-bold text-slate-900">{formatLKR(a.amount)}</td>
                          </tr>
                        ))}
                        {projAllocs.length === 0 && (
                          <tr>
                            <td colSpan={3} className="py-8 text-center text-slate-400">
                              No capital allocated yet. Click &ldquo;Allocate Pool Capital&rdquo; above to deploy investor funds.
                            </td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  )}

                  {detailTab === 'revenues' && (
                    <table className="w-full text-xs text-left">
                      <thead className="bg-slate-50 text-[10px] uppercase text-slate-500 border-b border-slate-200">
                        <tr>
                          <th className="py-2.5 px-4">Received Date</th>
                          <th className="py-2.5 px-4">Title</th>
                          <th className="py-2.5 px-4">Type</th>
                          <th className="py-2.5 px-4">Reference</th>
                          <th className="py-2.5 px-4 text-right">Return Amount (LKR)</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {projRevs.map((r) => (
                          <tr key={r.id} className="hover:bg-slate-50">
                            <td className="py-2.5 px-4 font-mono text-slate-600">{r.received_date}</td>
                            <td className="py-2.5 px-4 font-bold text-slate-900">{r.title}</td>
                            <td className="py-2.5 px-4 capitalize text-slate-600">{r.revenue_type.replace('_', ' ')}</td>
                            <td className="py-2.5 px-4 font-mono text-slate-500">{r.reference_no || '—'}</td>
                            <td className="py-2.5 px-4 text-right font-bold text-[#15803D]">{formatLKR(r.amount)}</td>
                          </tr>
                        ))}
                        {projRevs.length === 0 && (
                          <tr>
                            <td colSpan={5} className="py-8 text-center text-slate-400">
                              No harvest or sales revenue recorded yet. Click &ldquo;Record Harvest / Revenue&rdquo; above.
                            </td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  )}

                  {detailTab === 'expenses' && (
                    <table className="w-full text-xs text-left">
                      <thead className="bg-slate-50 text-[10px] uppercase text-slate-500 border-b border-slate-200">
                        <tr>
                          <th className="py-2.5 px-4">Expense Date</th>
                          <th className="py-2.5 px-4">Title / Category</th>
                          <th className="py-2.5 px-4">Vendor</th>
                          <th className="py-2.5 px-4">Status</th>
                          <th className="py-2.5 px-4 text-right">Amount (LKR)</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {projExps.map((ex) => (
                          <tr key={ex.id} className="hover:bg-slate-50">
                            <td className="py-2.5 px-4 font-mono text-slate-600">{ex.expense_date}</td>
                            <td className="py-2.5 px-4">
                              <div className="font-bold text-slate-900">{ex.title}</div>
                              <div className="text-[11px] text-slate-400">{ex.category}</div>
                            </td>
                            <td className="py-2.5 px-4 text-slate-600">{ex.vendor_name || '—'}</td>
                            <td className="py-2.5 px-4">
                              <span
                                className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                                  ex.status === 'approved'
                                    ? 'bg-emerald-100 text-emerald-800'
                                    : ex.status === 'rejected'
                                    ? 'bg-rose-100 text-rose-700'
                                    : 'bg-amber-100 text-amber-800'
                                }`}
                              >
                                {ex.status}
                              </span>
                            </td>
                            <td className="py-2.5 px-4 text-right font-bold text-rose-700">{formatLKR(ex.amount)}</td>
                          </tr>
                        ))}
                        {projExps.length === 0 && (
                          <tr>
                            <td colSpan={5} className="py-8 text-center text-slate-400">
                              No expenses logged to this project yet. Click &ldquo;Record Project Expense&rdquo; above.
                            </td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  )}
                </div>
              </div>
            </div>
          );
        })()
      ) : (
        /* OVERVIEW LIST FIRST — CLEAN SCANNABLE PROJECT DIRECTORY */
        <>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h1 className="text-2xl font-bold text-slate-900">Capital Pool &amp; Real-World Projects</h1>
              <p className="text-sm text-slate-500">
                Select any plantation or venture to view its financials, allocate capital, and record harvest returns or expenses
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                onClick={() => handleExportProjectPnL('excel')}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-700 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" /> Excel
              </button>
              <button
                onClick={() => handleExportProjectPnL('pdf')}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-700 cursor-pointer"
              >
                <FileText className="w-3.5 h-3.5" /> PDF
              </button>
              {canPerform(permissions, 'projects', 'create') && (
                <button
                  onClick={() => setShowNewProj(true)}
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#16A34A] hover:bg-[#15803D] text-white font-semibold text-sm cursor-pointer"
                >
                  <Plus className="w-4 h-4" /> New Project Venture
                </button>
              )}
            </div>
          </div>

          {/* Capital Pool Reconciliation Waterfall */}
          <div className="rounded-2xl bg-[#0D4A1F] text-white p-5 shadow-md">
            <div className="text-xs font-semibold uppercase tracking-wider text-[#C4E344] mb-3">
              Live Capital Pool Waterfall
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 items-center">
              <div className="p-3.5 rounded-xl bg-white/5 border border-white/10">
                <div className="text-[11px] text-slate-400">1. Gross Investor Capital</div>
                <div className="text-lg font-bold mt-1">{formatLKR(summary.grossCapitalCollected, true)}</div>
                <div className="text-[11px] text-slate-400">{formatLKR(summary.grossCapitalCollected)}</div>
              </div>
              <div className="p-3.5 rounded-xl bg-white/5 border border-white/10">
                <div className="text-[11px] text-rose-300">2. Less: Total Commissions</div>
                <div className="text-lg font-bold text-rose-300 mt-1">− {formatLKR(summary.totalCommissionsAllocated, true)}</div>
                <div className="text-[11px] text-slate-400">BDO, BM, RM &amp; ZM shares</div>
              </div>
              <div className="p-3.5 rounded-xl bg-[#22C55E]/15 border border-[#C4E344]/40">
                <div className="text-[11px] text-[#C4E344]">3. Net Investable Pool</div>
                <div className="text-lg font-bold text-[#C4E344] mt-1">{formatLKR(summary.netInvestableCapitalPool, true)}</div>
                <div className="text-[11px] text-slate-300">Available for deployment</div>
              </div>
              <div className="p-3.5 rounded-xl bg-white/5 border border-white/10">
                <div className="text-[11px] text-blue-300">4. Deployed to Projects</div>
                <div className="text-lg font-bold text-blue-300 mt-1">− {formatLKR(summary.capitalDeployedToProjects, true)}</div>
                <div className="text-[11px] text-slate-400">Across {projects.length} ventures</div>
              </div>
              <div className="p-3.5 rounded-xl bg-emerald-500/15 border border-emerald-400/30">
                <div className="text-[11px] text-emerald-300">5. Unallocated Liquid Pool</div>
                <div className="text-lg font-bold text-emerald-300 mt-1">{formatLKR(summary.unallocatedLiquidCapital, true)}</div>
                <div className="text-[11px] text-slate-300">Ready to deploy</div>
              </div>
            </div>
          </div>

          {/* Clean Clickable Summary Project Cards (Click into Project for Details & Recording) */}
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {projects.map((proj) => {
              const row = summary.projectWisePnL.find((r) => r.projectId === proj.id);
              const allocPct =
                proj.target_capital > 0 ? ((row?.allocatedCapital || 0) / proj.target_capital) * 100 : 0;

              return (
                <div
                  key={proj.id}
                  role="button"
                  tabIndex={0}
                  onClick={() => {
                    setSelectedProjectId(proj.id);
                    setDetailTab('allocations');
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      setSelectedProjectId(proj.id);
                      setDetailTab('allocations');
                    }
                  }}
                  className="text-left group bg-white rounded-2xl border border-slate-200/90 hover:border-emerald-500 p-5 shadow-xs hover:shadow-md transition flex flex-col justify-between gap-4 cursor-pointer"
                >
                  <div className="space-y-2.5">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 text-[10px] font-bold uppercase">
                          {proj.project_code} • {proj.category}
                        </span>
                        <span className="px-2 py-0.5 rounded-md bg-emerald-100 text-emerald-800 text-[10px] font-bold uppercase">
                          {proj.status}
                        </span>
                      </div>
                      <span className="w-9 h-9 rounded-xl bg-emerald-50 group-hover:bg-[#16A34A] text-emerald-700 group-hover:text-white flex items-center justify-center shrink-0 transition">
                        <Sprout className="w-4 h-4" />
                      </span>
                    </div>

                    <div>
                      <h3 className="text-base font-extrabold text-slate-900 group-hover:text-emerald-800 transition">
                        {proj.name}
                      </h3>
                      <p className="text-xs text-slate-500 flex items-center gap-1 mt-0.5">
                        <MapPin className="w-3 h-3 text-slate-400" /> {proj.location || 'Sri Lanka'}
                      </p>
                    </div>

                    {proj.description && (
                      <p className="text-xs text-slate-500 line-clamp-2">{proj.description}</p>
                    )}
                  </div>

                  <div className="space-y-2.5 pt-2 border-t border-slate-100 w-full">
                    <div>
                      <div className="flex justify-between text-[11px] mb-1">
                        <span className="text-slate-500 font-medium">Target Capital</span>
                        <span className="font-bold text-slate-800">
                          {formatLKR(row?.allocatedCapital || 0, true)} / {formatLKR(proj.target_capital, true)} ({allocPct.toFixed(0)}%)
                        </span>
                      </div>
                      <div className="h-1.5 bg-slate-100 rounded-full overflow-hidden">
                        <div className="h-full bg-[#16A34A] rounded-full" style={{ width: `${Math.min(100, allocPct)}%` }} />
                      </div>
                    </div>

                    <div className="flex items-center justify-between text-xs pt-1">
                      <span className="inline-flex items-center gap-1 font-semibold text-emerald-700">
                        <TrendingUp className="w-3.5 h-3.5" /> ROI {(row?.roiPct || 0).toFixed(1)}%
                      </span>
                      <div className="flex items-center gap-2">
                        {canDeleteProjects && (
                          <button
                            type="button"
                            title={`Delete ${proj.name}`}
                            onClick={(e) => {
                              e.stopPropagation();
                              void handleDeleteProject(proj);
                            }}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700 text-[11px] font-bold cursor-pointer"
                          >
                            <Trash2 className="w-3 h-3" /> Delete
                          </button>
                        )}
                        <span className="inline-flex items-center gap-1 font-bold text-slate-700 group-hover:text-emerald-700">
                          Open Details <ChevronRight className="w-3.5 h-3.5" />
                        </span>
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
            {projects.length === 0 && (
              <div className="col-span-full bg-white rounded-2xl border border-slate-200 p-10 text-center text-sm text-slate-400">
                No plantation or investment ventures created yet. Click &ldquo;New Project Venture&rdquo; above to add one.
              </div>
            )}
          </div>
        </>
      )}

      {/* NEW PROJECT MODAL */}
      {showNewProj && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-lg w-full shadow-2xl overflow-hidden">
            <div className="px-5 py-4 bg-[#0D4A1F] text-white flex justify-between items-center">
              <h3 className="font-bold">Create Real-World Investment Project</h3>
              <button onClick={() => setShowNewProj(false)}><X className="w-5 h-5" /></button>
            </div>
            <form onSubmit={handleCreateProject} className="p-5 space-y-3 text-sm">
              <input required placeholder="Project Name (e.g. Matale Cinnamon Estate) *" value={projForm.name} onChange={(e) => setProjForm({ ...projForm, name: e.target.value })} className="w-full rounded-xl border border-slate-200 px-3 py-2" />
              <div className="grid grid-cols-2 gap-3">
                <select value={projForm.category} onChange={(e) => setProjForm({ ...projForm, category: e.target.value as Project['category'] })} className="rounded-xl border border-slate-200 px-3 py-2">
                  <option value="plantation">Plantation</option>
                  <option value="farm">Farm</option>
                  <option value="agribusiness">Agribusiness</option>
                  <option value="commercial">Commercial</option>
                  <option value="other">Other</option>
                </select>
                <input placeholder="Location / District" value={projForm.location} onChange={(e) => setProjForm({ ...projForm, location: e.target.value })} className="rounded-xl border border-slate-200 px-3 py-2" />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <label className="text-xs">
                  <span className="text-slate-500 block mb-1">Target Capital (Rs.)</span>
                  <input type="number" required value={projForm.target_capital} onChange={(e) => setProjForm({ ...projForm, target_capital: Number(e.target.value) })} className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm" />
                </label>
                <label className="text-xs">
                  <span className="text-slate-500 block mb-1">Expected ROI %</span>
                  <input type="number" step="0.5" value={projForm.expected_roi_pct} onChange={(e) => setProjForm({ ...projForm, expected_roi_pct: Number(e.target.value) })} className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm" />
                </label>
              </div>
              <textarea rows={2} placeholder="Project scope & description..." value={projForm.description} onChange={(e) => setProjForm({ ...projForm, description: e.target.value })} className="w-full rounded-xl border border-slate-200 px-3 py-2" />
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setShowNewProj(false)} className="px-4 py-2 rounded-xl border border-slate-200 font-semibold">Cancel</button>
                <button type="submit" className="px-4 py-2 rounded-xl bg-[#16A34A] hover:bg-[#15803D] font-bold text-white cursor-pointer">Create Project</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ALLOCATE CAPITAL MODAL */}
      {allocProject && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full shadow-2xl overflow-hidden">
            <div className="px-5 py-4 bg-[#0D4A1F] text-white flex justify-between items-center">
              <h3 className="font-bold">Allocate Capital to {allocProject.name}</h3>
              <button onClick={() => setAllocProject(null)}><X className="w-5 h-5" /></button>
            </div>
            <form onSubmit={handleAllocateCapital} className="p-5 space-y-3 text-sm">
              <div className="p-3 rounded-xl bg-slate-50 text-xs text-slate-600">
                Available Unallocated Pool: <strong>{formatLKR(summary.unallocatedLiquidCapital)}</strong>
              </div>
              <input type="number" min={1000} required value={allocAmount} onChange={(e) => setAllocAmount(Number(e.target.value))} className="w-full rounded-xl border border-slate-200 px-3 py-2 font-bold" />
              <input placeholder="Allocation notes (e.g. Phase 2 irrigation)" value={allocNotes} onChange={(e) => setAllocNotes(e.target.value)} className="w-full rounded-xl border border-slate-200 px-3 py-2" />
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setAllocProject(null)} className="px-4 py-2 rounded-xl border border-slate-200 font-semibold">Cancel</button>
                <button type="submit" className="px-4 py-2 rounded-xl bg-[#16A34A] hover:bg-[#15803D] font-bold text-white cursor-pointer">Confirm Allocation</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* RECORD REVENUE MODAL */}
      {revProject && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full shadow-2xl overflow-hidden">
            <div className="px-5 py-4 bg-[#0D4A1F] text-white flex justify-between items-center">
              <h3 className="font-bold">Record Return for {revProject.name}</h3>
              <button onClick={() => setRevProject(null)}><X className="w-5 h-5" /></button>
            </div>
            <form onSubmit={handleRecordRevenue} className="p-5 space-y-3 text-sm">
              <input required placeholder="Revenue Title (e.g. Harvest Batch #2) *" value={revForm.title} onChange={(e) => setRevForm({ ...revForm, title: e.target.value })} className="w-full rounded-xl border border-slate-200 px-3 py-2" />
              <div className="grid grid-cols-2 gap-3">
                <select value={revForm.revenue_type} onChange={(e) => setRevForm({ ...revForm, revenue_type: e.target.value as typeof revForm.revenue_type })} className="rounded-xl border border-slate-200 px-3 py-2">
                  <option value="harvest">Harvest</option>
                  <option value="sale">Produce Sale</option>
                  <option value="dividend">Dividend</option>
                  <option value="capital_return">Capital Return</option>
                  <option value="other">Other</option>
                </select>
                <input type="date" value={revForm.received_date} onChange={(e) => setRevForm({ ...revForm, received_date: e.target.value })} className="rounded-xl border border-slate-200 px-3 py-2" />
              </div>
              <input type="number" min={100} required value={revForm.amount} onChange={(e) => setRevForm({ ...revForm, amount: Number(e.target.value) })} className="w-full rounded-xl border border-slate-200 px-3 py-2 font-bold" />
              <input placeholder="Bank / Invoice Reference No" value={revForm.reference_no} onChange={(e) => setRevForm({ ...revForm, reference_no: e.target.value })} className="w-full rounded-xl border border-slate-200 px-3 py-2" />
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setRevProject(null)} className="px-4 py-2 rounded-xl border border-slate-200 font-semibold">Cancel</button>
                <button type="submit" className="px-4 py-2 rounded-xl bg-[#16A34A] hover:bg-[#15803D] font-bold text-white cursor-pointer">Save Revenue</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* RECORD PROJECT EXPENSE MODAL */}
      {expProject && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full shadow-2xl overflow-hidden">
            <div className="px-5 py-4 bg-[#0D4A1F] text-white flex justify-between items-center">
              <h3 className="font-bold">Record Expense for {expProject.name}</h3>
              <button onClick={() => setExpProject(null)}><X className="w-5 h-5" /></button>
            </div>
            <form onSubmit={handleRecordProjectExpense} className="p-5 space-y-3 text-sm">
              <input required placeholder="Expense Title (e.g. Organic Fertilizer Batch) *" value={projExpForm.title} onChange={(e) => setProjExpForm({ ...projExpForm, title: e.target.value })} className="w-full rounded-xl border border-slate-200 px-3 py-2" />
              <div className="grid grid-cols-2 gap-3">
                <select value={projExpForm.category} onChange={(e) => setProjExpForm({ ...projExpForm, category: e.target.value })} className="rounded-xl border border-slate-200 px-3 py-2 text-xs bg-white">
                  <option value="Fertilizer & Plantation Inputs">Fertilizer &amp; Plantation Inputs</option>
                  <option value="Maintenance & Repairs">Maintenance &amp; Repairs</option>
                  <option value="Salaries & Wages">Salaries &amp; Wages</option>
                  <option value="Electricity / Light Bill">Electricity / Light Bill</option>
                  <option value="Water Bill">Water Bill</option>
                  <option value="Rent & Lease">Rent &amp; Lease</option>
                  <option value="Other Expenses">Other Expenses</option>
                </select>
                <input placeholder="Vendor / Payee" value={projExpForm.vendor_name} onChange={(e) => setProjExpForm({ ...projExpForm, vendor_name: e.target.value })} className="rounded-xl border border-slate-200 px-3 py-2" />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <input type="number" min={100} required value={projExpForm.amount} onChange={(e) => setProjExpForm({ ...projExpForm, amount: Number(e.target.value) })} className="w-full rounded-xl border border-slate-200 px-3 py-2 font-bold" />
                <input type="date" value={projExpForm.expense_date} onChange={(e) => setProjExpForm({ ...projExpForm, expense_date: e.target.value })} className="rounded-xl border border-slate-200 px-3 py-2" />
              </div>
              <textarea rows={2} placeholder="Voucher notes..." value={projExpForm.description} onChange={(e) => setProjExpForm({ ...projExpForm, description: e.target.value })} className="w-full rounded-xl border border-slate-200 px-3 py-2" />
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setExpProject(null)} className="px-4 py-2 rounded-xl border border-slate-200 font-semibold">Cancel</button>
                <button type="submit" className="px-4 py-2 rounded-xl bg-rose-700 hover:bg-rose-800 font-bold text-white cursor-pointer">Save Project Expense</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

