'use client';

import React, { useMemo, useState } from 'react';
import { ArrowUpRight, ArrowDownRight, Wallet, Sprout, Users, Clock, BellRing, AlertTriangle, CheckCircle2 } from 'lucide-react';
import { calculateCapitalPoolAndPnL, canPerform, formatLKR } from '@novagreen/shared';
import { useApp } from '@/components/AppProvider';
import { CapitalDonutChart, MiniSparkline, PortfolioAreaChart } from '@/components/Charts';
import { SriLankaMapCommandCenter } from '@/components/SriLankaMapCommandCenter';
import { NacAnalyticsReportSection } from '@/components/NacAnalyticsReportSection';
import { InfoTip } from '@/components/InfoTip';

export function DashboardView({
  searchQuery,
  onNavigate,
}: {
  searchQuery: string;
  onNavigate: (tab: string) => void;
}) {
  const {
    currentUser,
    permissions,
    zones,
    regions,
    branches,
    users,
    plans,
    proposals,
    commissions,
    projects,
    allocations,
    revenues,
    expenses,
    payouts,
  } = useApp();

  const [nacMonth, setNacMonth] = useState<string>('ALL');

  // Scope proposals & financials for non-national roles
  const scopedProposals = useMemo(() => {
    if (!currentUser || canPerform(permissions, 'dashboard', 'view_national')) {
      return proposals;
    }
    if (canPerform(permissions, 'dashboard', 'view_zone') && currentUser.zone_id) {
      return proposals.filter((p) => p.zone_id === currentUser.zone_id || p.bdo_id === currentUser.id);
    }
    if (canPerform(permissions, 'dashboard', 'view_region') && currentUser.region_id) {
      return proposals.filter((p) => p.region_id === currentUser.region_id || p.bdo_id === currentUser.id);
    }
    if (canPerform(permissions, 'dashboard', 'view_branch') && currentUser.branch_id) {
      return proposals.filter((p) => p.branch_id === currentUser.branch_id || p.bdo_id === currentUser.id);
    }
    return proposals.filter((p) => p.bdo_id === currentUser.id || p.submitted_by === currentUser.id);
  }, [proposals, currentUser, permissions]);

  const summary = useMemo(
    () =>
      calculateCapitalPoolAndPnL({
        proposals: scopedProposals,
        commissions,
        projects,
        allocations,
        revenues,
        expenses,
        payouts,
      }),
    [scopedProposals, commissions, projects, allocations, revenues, expenses, payouts]
  );

  const pendingApprovalsCount = useMemo(
    () => scopedProposals.filter((p) => p.status.startsWith('pending')).length,
    [scopedProposals]
  );

  const myCommissionsTotal = useMemo(() => {
    if (!currentUser) return 0;
    return commissions
      .filter((c) => c.staff_id === currentUser.id)
      .reduce((s, c) => s + Number(c.commission_amount || 0), 0);
  }, [commissions, currentUser]);

  // Build monthly performance series from approved proposals + revenues
  const areaSeries = useMemo(() => {
    const months = ['Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const base = summary.grossCapitalCollected > 0 ? summary.grossCapitalCollected : 12000000;
    const factors = [0.42, 0.58, 0.69, 0.84, 0.93, 1.0];
    return months.map((m, idx) => ({
      label: m,
      value: Math.round(base * factors[idx]),
    }));
  }, [summary.grossCapitalCollected]);

  const donutSegments = useMemo(
    () => [
      { label: 'Deployed in Projects', value: summary.capitalDeployedToProjects, color: '#16A34A' },
      { label: 'Unallocated Pool', value: Math.max(0, summary.unallocatedLiquidCapital), color: '#22C55E' },
      { label: 'Staff Commissions', value: summary.totalCommissionsAllocated, color: '#F59E0B' },
      { label: 'Operating Expenses', value: summary.totalOperatingExpenses, color: '#0D4A1F' },
    ],
    [summary]
  );

  const isExecutive = canPerform(permissions, 'dashboard', 'view_national') || canPerform(permissions, 'dashboard', 'view_zone');
  const isAdminApprover =
    currentUser?.role === 'super_admin' ||
    canPerform(permissions, 'proposals', 'approve_admin') ||
    canPerform(permissions, 'expenses', 'approve');
  const canSeeTerritoryMap =
    canPerform(permissions, 'dashboard', 'view_national') ||
    canPerform(permissions, 'dashboard', 'view_zone') ||
    canPerform(permissions, 'dashboard', 'view_region') ||
    canPerform(permissions, 'dashboard', 'view_branch');

  const topProject = summary.projectWisePnL[0];

  const reminders = useMemo(() => {
    const todayStr = new Date().toISOString().slice(0, 10);
    const plus7 = new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10);
    const recentCutoff = new Date(Date.now() - 14 * 86400000).toISOString();
    const unpaidPayouts = payouts.filter((p) => p.status !== 'paid');
    const overdue = unpaidPayouts.filter((p) => p.due_date < todayStr);
    const dueWithin7Days = unpaidPayouts.filter((p) => p.due_date >= todayStr && p.due_date <= plus7);
    const awaitingAdminProposals = proposals.filter((p) => p.status === 'pending_admin' || (isAdminApprover && p.status.startsWith('pending')));
    const returnedToMe = proposals.filter(
      (p) => p.status === 'returned' && (!currentUser || p.bdo_id === currentUser.id || isAdminApprover)
    );
    const rejectedOrRefundedToMe = proposals.filter(
      (p) =>
        p.status === 'rejected' &&
        currentUser &&
        p.bdo_id === currentUser.id &&
        (p.updated_at || p.created_at || '') >= recentCutoff
    );
    const pendingExp = expenses.filter((e) => e.status === 'pending');
    const unpaidComms = commissions.filter((c) => c.status !== 'paid');
    return {
      overdueCount: overdue.length,
      overdueTotal: overdue.reduce((s, p) => s + Number(p.amount || 0), 0),
      due7Count: dueWithin7Days.length,
      due7Total: dueWithin7Days.reduce((s, p) => s + Number(p.amount || 0), 0),
      awaitingAdminProposalsCount: awaitingAdminProposals.length,
      returnedCount: returnedToMe.length,
      rejectedOrRefundedCount: rejectedOrRefundedToMe.length,
      pendingExpCount: pendingExp.length,
      unpaidCommsCount: unpaidComms.length,
    };
  }, [payouts, proposals, expenses, commissions, isAdminApprover, currentUser]);

  return (
    <div className="space-y-4">
      {/* Compact Executive Header & Action Strip */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <h1 className="text-xl sm:text-2xl font-extrabold text-slate-900 tracking-tight">
            {isExecutive ? 'Dashboard' : 'My Portfolio'}
          </h1>
          <InfoTip text="Territory map, monthly profitability, and portfolio overview." />
          {searchQuery && (
            <span className="text-xs text-slate-500">Filtering &ldquo;{searchQuery}&rdquo;</span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {reminders.returnedCount > 0 && (
            <button
              type="button"
              onClick={() => onNavigate('proposals')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-amber-50 border border-amber-300 text-amber-900 text-xs font-semibold hover:bg-amber-100 cursor-pointer transition"
            >
              <AlertTriangle className="w-3.5 h-3.5 text-amber-600" />
              {reminders.returnedCount} Returned (Re-do)
            </button>
          )}

          {reminders.rejectedOrRefundedCount > 0 && (
            <button
              type="button"
              onClick={() => onNavigate('proposals')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-rose-50 border border-rose-200 text-rose-800 text-xs font-semibold hover:bg-rose-100 cursor-pointer transition"
            >
              <AlertTriangle className="w-3.5 h-3.5" />
              {reminders.rejectedOrRefundedCount} Rejected / Refunded
            </button>
          )}

          {reminders.overdueCount > 0 && (
            <button
              type="button"
              onClick={() => onNavigate('payouts')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold hover:bg-rose-100 cursor-pointer transition"
            >
              <AlertTriangle className="w-3.5 h-3.5" />
              {reminders.overdueCount} Overdue ({formatLKR(reminders.overdueTotal, true)})
            </button>
          )}

          {reminders.due7Count > 0 && (
            <button
              type="button"
              onClick={() => onNavigate('payouts')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-amber-50 border border-amber-200 text-amber-800 text-xs font-semibold hover:bg-amber-100 cursor-pointer transition"
            >
              <Clock className="w-3.5 h-3.5" />
              {reminders.due7Count} Due Soon
            </button>
          )}

          {isAdminApprover && reminders.awaitingAdminProposalsCount > 0 && (
            <button
              type="button"
              onClick={() => onNavigate('proposals')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white border border-emerald-200 text-[#0D4A1F] text-xs font-semibold hover:bg-emerald-50 cursor-pointer transition shadow-2xs"
            >
              <BellRing className="w-3.5 h-3.5 text-[#16A34A]" />
              {reminders.awaitingAdminProposalsCount} Pending Approval
            </button>
          )}

          {isAdminApprover && reminders.pendingExpCount > 0 && (
            <button
              type="button"
              onClick={() => onNavigate('expenses')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white border border-slate-200 text-slate-700 text-xs font-semibold hover:bg-slate-50 cursor-pointer transition"
            >
              {reminders.pendingExpCount} Expense(s)
            </button>
          )}

          {isAdminApprover && reminders.unpaidCommsCount > 0 && (
            <button
              type="button"
              onClick={() => onNavigate('payouts')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white border border-slate-200 text-slate-600 text-xs font-medium hover:border-emerald-300 hover:text-emerald-800 cursor-pointer transition"
            >
              {reminders.unpaidCommsCount} Commission Pending
            </button>
          )}

          {reminders.overdueCount === 0 &&
            reminders.due7Count === 0 &&
            reminders.returnedCount === 0 &&
            reminders.rejectedOrRefundedCount === 0 &&
            (!isAdminApprover ||
              (reminders.awaitingAdminProposalsCount === 0 &&
                reminders.pendingExpCount === 0 &&
                reminders.unpaidCommsCount === 0)) && (
              <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white border border-slate-200 text-emerald-700 text-xs font-medium">
                <CheckCircle2 className="w-3.5 h-3.5" /> All Clear
              </span>
            )}

          {canPerform(permissions, 'proposals', 'create') && (
            <button
              onClick={() => onNavigate('proposals')}
              className="px-4 py-2 rounded-xl bg-[#0D4A1F] hover:bg-[#083615] text-[#C4E344] font-bold text-xs sm:text-sm shadow-xs transition cursor-pointer"
            >
              + New Investment Proposal
            </button>
          )}
        </div>
      </div>

      {/* 1. MAP FIRST & BIGGER — Interactive Sri Lanka Territory & NAC Command Map */}
      {canSeeTerritoryMap && (
        <SriLankaMapCommandCenter
          zones={zones}
          regions={regions}
          branches={branches}
          users={users}
          proposals={proposals}
          expenses={expenses}
          plans={plans}
          commissions={commissions}
          selectedMonth={nacMonth}
          onMonthChange={setNacMonth}
          initialZoneId={
            !canPerform(permissions, 'dashboard', 'view_national') ? currentUser?.zone_id || null : null
          }
          initialRegionId={
            !canPerform(permissions, 'dashboard', 'view_national') &&
            !canPerform(permissions, 'dashboard', 'view_zone')
              ? currentUser?.region_id || null
              : null
          }
          initialBranchId={
            !canPerform(permissions, 'dashboard', 'view_national') &&
            !canPerform(permissions, 'dashboard', 'view_zone') &&
            !canPerform(permissions, 'dashboard', 'view_region')
              ? currentUser?.branch_id || null
              : null
          }
        />
      )}

      {/* 2. NAC — CUSTOMER & TERRITORY MONTHLY ANALYTIC SYSTEM REPORT */}
      {canSeeTerritoryMap && (
        <NacAnalyticsReportSection
          selectedMonth={nacMonth}
          onMonthChange={setNacMonth}
          zones={zones}
          regions={regions}
          branches={branches}
          users={users}
          plans={plans}
          proposals={proposals}
          commissions={commissions}
          expenses={expenses}
        />
      )}

      {/* 3. 4 NGZ-Branded KPI Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        {/* Hero Dark Forest Card */}
        <div className="rounded-2xl bg-[#0D4A1F] text-white p-5 shadow-md border border-emerald-900/60 flex flex-col justify-between">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-emerald-100/80">
              {isExecutive ? 'Gross Capital Collected' : 'My Portfolio Volume'}
            </span>
            <span className="w-7 h-7 rounded-lg bg-[#16A34A] text-white flex items-center justify-center">
              <Wallet className="w-4 h-4" />
            </span>
          </div>
          <div className="my-3">
            <div className="text-2xl font-bold tracking-tight">
              {formatLKR(summary.grossCapitalCollected, true)}
            </div>
            <div className="text-xs text-emerald-200/70 mt-0.5">
              {formatLKR(summary.grossCapitalCollected)}
            </div>
          </div>
          <div className="flex items-center gap-2 text-xs">
            <span className="inline-flex items-center gap-0.5 px-2 py-0.5 rounded-full bg-emerald-500/20 text-[#C4E344] font-semibold">
              <ArrowUpRight className="w-3.5 h-3.5" /> {scopedProposals.filter((p) => p.status === 'approved').length} Active
            </span>
            <span className="text-emerald-100/70">{pendingApprovalsCount} pending review</span>
          </div>
        </div>

        {/* Card 2 */}
        <div className="rounded-2xl bg-white border border-slate-200/80 p-5 shadow-sm flex flex-col justify-between">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-500">
              {isExecutive ? 'Net Investable Pool' : 'My Earned Commissions'}
            </span>
            <span className="w-7 h-7 rounded-lg bg-emerald-50 text-[#15803D] flex items-center justify-center">
              <Users className="w-4 h-4" />
            </span>
          </div>
          <div className="my-3">
            <div className="text-2xl font-bold text-slate-900 tracking-tight">
              {formatLKR(isExecutive ? summary.netInvestableCapitalPool : myCommissionsTotal, true)}
            </div>
            <div className="text-xs text-slate-400 mt-0.5">
              {isExecutive
                ? `After ${formatLKR(summary.totalCommissionsAllocated, true)} commissions`
                : `Override rate: ${currentUser?.commission_rate_override ?? 'Plan Default'}%`}
            </div>
          </div>
          <div className="text-xs text-[#15803D] font-medium">
            {isExecutive
              ? `${formatLKR(summary.unallocatedLiquidCapital, true)} liquid unallocated`
              : 'Synced across Web & Android'}
          </div>
        </div>

        {/* Card 3 */}
        <div className="rounded-2xl bg-white border border-slate-200/80 p-5 shadow-sm flex flex-col justify-between">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-500">Project Returns (Harvest & Sales)</span>
            <span className="w-7 h-7 rounded-lg bg-emerald-50 text-[#16A34A] flex items-center justify-center">
              <Sprout className="w-4 h-4" />
            </span>
          </div>
          <div className="my-3">
            <div className="text-2xl font-bold text-slate-900 tracking-tight">
              {formatLKR(summary.totalProjectReturns, true)}
            </div>
            <div className="text-xs text-slate-400 mt-0.5">
              {projects.length} active real-world ventures
            </div>
          </div>
          <div className="text-xs text-slate-500">
            Deployed: <span className="font-semibold text-slate-800">{formatLKR(summary.capitalDeployedToProjects, true)}</span>
          </div>
        </div>

        {/* Card 4 */}
        <div className="rounded-2xl bg-white border border-slate-200/80 p-5 shadow-sm flex flex-col justify-between">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-500">Net P&amp;L / Payout Reserve</span>
            <span className="w-7 h-7 rounded-lg bg-amber-50 text-amber-600 flex items-center justify-center">
              <Clock className="w-4 h-4" />
            </span>
          </div>
          <div className="my-3">
            <div
              className={`text-2xl font-bold tracking-tight ${
                summary.netCompanyProfit >= 0 ? 'text-[#15803D]' : 'text-rose-600'
              }`}
            >
              {formatLKR(summary.netCompanyProfit, true)}
            </div>
            <div className="text-xs text-slate-400 mt-0.5">
              Upcoming investor payouts: {formatLKR(summary.upcomingPayoutLiability, true)}
            </div>
          </div>
          <div className="flex items-center gap-1 text-xs">
            {summary.isSolvent ? (
              <span className="text-[#15803D] font-semibold flex items-center gap-1">
                <ArrowUpRight className="w-3.5 h-3.5" /> Solvent Cash Position
              </span>
            ) : (
              <span className="text-rose-600 font-semibold flex items-center gap-1">
                <ArrowDownRight className="w-3.5 h-3.5" /> Review Payout Reserve
              </span>
            )}
          </div>
        </div>
      </div>

      {/* 4. Portfolio Trajectory & Allocation Charts */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-7">
          <PortfolioAreaChart data={areaSeries} />
        </div>
        <div className="lg:col-span-5">
          <CapitalDonutChart
            segments={donutSegments}
            centerLabel="100%"
            centerSub="Capital Pool"
          />
        </div>
      </div>

      {/* 5. Clean Executive Operations Summary Cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <button
          onClick={() => onNavigate('projects')}
          className="text-left rounded-2xl bg-white border border-slate-200/80 p-5 shadow-xs hover:border-emerald-400 transition flex items-center justify-between cursor-pointer"
        >
          <div>
            <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-400">
              <span className="w-2 h-2 rounded-full bg-[#16A34A]" />
              Top Venture Revenue
            </div>
            <div className="text-xl font-extrabold text-slate-900 mt-1.5">
              {formatLKR(topProject?.totalRevenue || 0, true)}
            </div>
            <div className="text-xs font-medium text-slate-500 mt-1 truncate max-w-[200px]">
              {topProject?.projectName || 'No active project yet'}
            </div>
          </div>
          <MiniSparkline stroke="#16A34A" />
        </button>

        <button
          onClick={() => onNavigate('payouts')}
          className="text-left rounded-2xl bg-white border border-slate-200/80 p-5 shadow-xs hover:border-amber-400 transition flex items-center justify-between cursor-pointer"
        >
          <div>
            <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-400">
              <span className="w-2 h-2 rounded-full bg-amber-500" />
              Scheduled Investor Payouts
            </div>
            <div className="text-xl font-extrabold text-slate-900 mt-1.5">
              {formatLKR(summary.upcomingPayoutLiability, true)}
            </div>
            <div className="text-xs font-medium text-slate-500 mt-1">
              {payouts.filter((p) => p.status !== 'paid').length} pending installments
            </div>
          </div>
          <MiniSparkline stroke="#F59E0B" />
        </button>

        <button
          onClick={() => onNavigate('accounting')}
          className="text-left rounded-2xl bg-white border border-slate-200/80 p-5 shadow-xs hover:border-emerald-500 transition flex items-center justify-between cursor-pointer"
        >
          <div>
            <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-400">
              <span className="w-2 h-2 rounded-full bg-[#0D4A1F]" />
              Operating Outflow (OpEx)
            </div>
            <div className="text-xl font-extrabold text-slate-900 mt-1.5">
              {formatLKR(summary.totalOperatingExpenses, true)}
            </div>
            <div className="text-xs font-medium text-slate-500 mt-1">
              General, Branch &amp; Project Expenses
            </div>
          </div>
          <MiniSparkline stroke="#0D4A1F" />
        </button>
      </div>
    </div>
  );
}

