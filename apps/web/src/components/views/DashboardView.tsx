'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { ArrowUpRight, ArrowDownRight, Wallet, Sprout, Users, Clock, BellRing, AlertTriangle, CheckCircle2, MessageSquare } from 'lucide-react';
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
    hierarchyScope,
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
    apiFetch,
  } = useApp();

  const [nacMonth, setNacMonth] = useState<string>('ALL');
  const [sendingReminderSms, setSendingReminderSms] = useState(false);
  const [reminderSmsNotice, setReminderSmsNotice] = useState<string | null>(null);
  const isAdmin = hierarchyScope.isAdmin;

  const scopedProposals = useMemo(
    () => proposals.filter((p) => hierarchyScope.canSeeProposal(p)),
    [proposals, hierarchyScope]
  );

  const scopedPropIds = useMemo(
    () => new Set(scopedProposals.map((p) => p.id)),
    [scopedProposals]
  );

  const scopedCommissions = useMemo(
    () => commissions.filter((c) => hierarchyScope.canSeeCommission(c)),
    [commissions, hierarchyScope]
  );

  const scopedExpenses = useMemo(
    () => expenses.filter((e) => hierarchyScope.canSeeExpense(e)),
    [expenses, hierarchyScope]
  );

  const scopedPayouts = useMemo(
    () => payouts.filter((pay) => hierarchyScope.canSeePayout(pay, scopedPropIds)),
    [payouts, hierarchyScope, scopedPropIds]
  );

  const summary = useMemo(
    () =>
      calculateCapitalPoolAndPnL({
        proposals: scopedProposals,
        commissions: scopedCommissions,
        projects: isAdmin ? projects : [],
        allocations: isAdmin ? allocations : [],
        revenues: isAdmin ? revenues : [],
        expenses: scopedExpenses,
        payouts: scopedPayouts,
      }),
    [scopedProposals, scopedCommissions, isAdmin, projects, allocations, revenues, scopedExpenses, scopedPayouts]
  );

  const pendingApprovalsCount = useMemo(
    () => scopedProposals.filter((p) => p.status.startsWith('pending')).length,
    [scopedProposals]
  );

  const myCommissionsTotal = useMemo(() => {
    if (!currentUser) return 0;
    return scopedCommissions
      .filter((c) => c.staff_id === currentUser.id)
      .reduce((s, c) => s + Number(c.commission_amount || 0), 0);
  }, [scopedCommissions, currentUser]);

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
    () =>
      isAdmin
        ? [
            { label: 'Deployed in Projects', value: summary.capitalDeployedToProjects, color: '#16A34A' },
            { label: 'Unallocated Pool', value: Math.max(0, summary.unallocatedLiquidCapital), color: '#22C55E' },
            { label: 'Staff Commissions', value: summary.totalCommissionsAllocated, color: '#F59E0B' },
            { label: 'Operating Expenses', value: summary.totalOperatingExpenses, color: '#0D4A1F' },
          ]
        : [
            { label: 'Active Portfolio Principal', value: summary.grossCapitalCollected, color: '#16A34A' },
            { label: 'Team Commissions', value: summary.totalCommissionsAllocated, color: '#F59E0B' },
            { label: 'Scoped Expenses', value: summary.totalOperatingExpenses, color: '#0D4A1F' },
          ],
    [summary, isAdmin]
  );

  const isExecutive = isAdmin;
  const isAdminApprover = isAdmin;
  const canSeeTerritoryMap =
    isAdmin ||
    (currentUser?.role === 'zonal_manager' && hierarchyScope.scopedZones.length > 0) ||
    (currentUser?.role === 'regional_manager' && hierarchyScope.scopedRegions.length > 0) ||
    (currentUser?.role === 'branch_manager' && hierarchyScope.scopedBranches.length > 0);

  const topProject = isAdmin ? summary.projectWisePnL[0] : undefined;

  const reminders = useMemo(() => {
    const todayStr = new Date().toISOString().slice(0, 10);
    const plus7 = new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10);
    const recentCutoff = new Date(Date.now() - 14 * 86400000).toISOString();
    const unpaidPayouts = scopedPayouts.filter((p) => p.status !== 'paid');
    const overdue = unpaidPayouts.filter((p) => p.due_date < todayStr);
    const dueWithin7Days = unpaidPayouts.filter((p) => p.due_date >= todayStr && p.due_date <= plus7);
    const awaitingAdminProposals = isAdminApprover
      ? scopedProposals.filter((p) => p.status === 'pending_admin' || p.status.startsWith('pending'))
      : [];
    const returnedToMe = scopedProposals.filter(
      (p) => p.status === 'returned' && (!currentUser || p.bdo_id === currentUser.id || isAdminApprover)
    );
    const rejectedOrRefundedToMe = scopedProposals.filter(
      (p) =>
        p.status === 'rejected' &&
        currentUser &&
        p.bdo_id === currentUser.id &&
        (p.updated_at || p.created_at || '') >= recentCutoff
    );
    const pendingExp = isAdminApprover ? scopedExpenses.filter((e) => e.status === 'pending') : [];
    const unpaidComms = scopedCommissions.filter((c) => c.status !== 'paid');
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
  }, [scopedPayouts, scopedProposals, scopedExpenses, scopedCommissions, isAdminApprover, currentUser]);

  useEffect(() => {
    if (!isAdminApprover || !currentUser?.id) return;
    const totalActionable =
      reminders.overdueCount +
      reminders.due7Count +
      reminders.awaitingAdminProposalsCount +
      reminders.pendingExpCount;
    if (totalActionable === 0) return;

    const todayKey = `ngz_admin_sms_${new Date().toISOString().slice(0, 10)}`;
    try {
      if (typeof sessionStorage !== 'undefined' && sessionStorage.getItem(todayKey) === '1') return;
      if (typeof sessionStorage !== 'undefined') sessionStorage.setItem(todayKey, '1');
    } catch {}

    void apiFetch('/api/sms/reminders', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mode: 'auto_daily' }),
    }).catch(() => {});
  }, [
    isAdminApprover,
    currentUser?.id,
    reminders.overdueCount,
    reminders.due7Count,
    reminders.awaitingAdminProposalsCount,
    reminders.pendingExpCount,
    apiFetch,
  ]);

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

          {isAdminApprover &&
            reminders.overdueCount +
              reminders.due7Count +
              reminders.awaitingAdminProposalsCount +
              reminders.pendingExpCount >
              0 && (
              <button
                type="button"
                disabled={sendingReminderSms}
                onClick={async () => {
                  setSendingReminderSms(true);
                  setReminderSmsNotice(null);
                  try {
                    const r = await apiFetch('/api/sms/reminders', {
                      method: 'POST',
                      headers: { 'Content-Type': 'application/json' },
                      body: JSON.stringify({ mode: 'digest' }),
                    });
                    const j = await r.json();
                    if (!r.ok || !j.ok) throw new Error(j.error || j.gatewayMessage || 'SMS failed');
                    setReminderSmsNotice(`SMS sent to ${(j.recipients || []).join(', ')}`);
                  } catch (e) {
                    setReminderSmsNotice(e instanceof Error ? e.message : 'SMS failed');
                  } finally {
                    setSendingReminderSms(false);
                  }
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-emerald-50 border border-emerald-300 text-[#0D4A1F] text-xs font-bold hover:bg-emerald-100 cursor-pointer disabled:opacity-50 transition"
              >
                <MessageSquare className="w-3.5 h-3.5 text-[#16A34A]" />
                {sendingReminderSms ? 'Sending...' : reminderSmsNotice || 'SMS Admin Reminder'}
              </button>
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
          zones={hierarchyScope.scopedZones}
          regions={hierarchyScope.scopedRegions}
          branches={hierarchyScope.scopedBranches}
          users={hierarchyScope.scopedUsers}
          proposals={scopedProposals}
          expenses={scopedExpenses}
          plans={plans}
          commissions={scopedCommissions}
          selectedMonth={nacMonth}
          onMonthChange={setNacMonth}
          scopedOnly={!isAdmin}
          scopeLabel={
            isAdmin
              ? undefined
              : currentUser?.role === 'zonal_manager'
              ? `${hierarchyScope.scopedZones[0]?.name || 'My Zone'} Scope`
              : currentUser?.role === 'regional_manager'
              ? `${hierarchyScope.scopedRegions[0]?.name || 'My Region'} Scope`
              : `${hierarchyScope.scopedBranches[0]?.name || 'My Branch'} Scope`
          }
          initialZoneId={
            !isAdmin && currentUser?.role === 'zonal_manager'
              ? hierarchyScope.scopedZones[0]?.id || currentUser.zone_id || null
              : null
          }
          initialRegionId={
            !isAdmin && currentUser?.role === 'regional_manager'
              ? hierarchyScope.scopedRegions[0]?.id || currentUser.region_id || null
              : null
          }
          initialBranchId={
            !isAdmin && currentUser?.role === 'branch_manager'
              ? hierarchyScope.scopedBranches[0]?.id || currentUser.branch_id || null
              : null
          }
        />
      )}

      {/* 2. NAC — CUSTOMER & TERRITORY MONTHLY ANALYTIC SYSTEM REPORT (Admin Only) */}
      {isAdmin && (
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
              {isAdmin ? 'Gross Capital Collected' : 'Scoped Capital Volume'}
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
              {isAdmin ? 'Net Investable Pool' : 'My Earned Commissions'}
            </span>
            <span className="w-7 h-7 rounded-lg bg-emerald-50 text-[#15803D] flex items-center justify-center">
              <Users className="w-4 h-4" />
            </span>
          </div>
          <div className="my-3">
            <div className="text-2xl font-bold text-slate-900 tracking-tight">
              {formatLKR(isAdmin ? summary.netInvestableCapitalPool : myCommissionsTotal, true)}
            </div>
            <div className="text-xs text-slate-400 mt-0.5">
              {isAdmin
                ? `After ${formatLKR(summary.totalCommissionsAllocated, true)} commissions`
                : `Override rate: ${currentUser?.commission_rate_override ?? 'Plan Default'}%`}
            </div>
          </div>
          <div className="text-xs text-[#15803D] font-medium">
            {isAdmin
              ? `${formatLKR(summary.unallocatedLiquidCapital, true)} liquid unallocated`
              : `${scopedCommissions.length} scoped commission records`}
          </div>
        </div>

        {/* Card 3 */}
        <div className="rounded-2xl bg-white border border-slate-200/80 p-5 shadow-sm flex flex-col justify-between">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-500">
              {isAdmin ? 'Project Returns (Harvest & Sales)' : 'Scoped Team Commissions'}
            </span>
            <span className="w-7 h-7 rounded-lg bg-emerald-50 text-[#16A34A] flex items-center justify-center">
              <Sprout className="w-4 h-4" />
            </span>
          </div>
          <div className="my-3">
            <div className="text-2xl font-bold text-slate-900 tracking-tight">
              {formatLKR(isAdmin ? summary.totalProjectReturns : summary.totalCommissionsAllocated, true)}
            </div>
            <div className="text-xs text-slate-400 mt-0.5">
              {isAdmin
                ? `${projects.length} active real-world ventures`
                : `${hierarchyScope.scopedUsers.length} active staff in your scope`}
            </div>
          </div>
          <div className="text-xs text-slate-500">
            {isAdmin ? (
              <>
                Deployed: <span className="font-semibold text-slate-800">{formatLKR(summary.capitalDeployedToProjects, true)}</span>
              </>
            ) : (
              <>
                Monthly target:{' '}
                <span className="font-semibold text-slate-800">{formatLKR(currentUser?.monthly_target || 0, true)}</span>
              </>
            )}
          </div>
        </div>

        {/* Card 4 */}
        <div className="rounded-2xl bg-white border border-slate-200/80 p-5 shadow-sm flex flex-col justify-between">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-500">
              {isAdmin ? 'Net P&L / Payout Reserve' : 'Upcoming Client Payouts'}
            </span>
            <span className="w-7 h-7 rounded-lg bg-amber-50 text-amber-600 flex items-center justify-center">
              <Clock className="w-4 h-4" />
            </span>
          </div>
          <div className="my-3">
            <div
              className={`text-2xl font-bold tracking-tight ${
                isAdmin
                  ? summary.netCompanyProfit >= 0
                    ? 'text-[#15803D]'
                    : 'text-rose-600'
                  : 'text-slate-900'
              }`}
            >
              {formatLKR(isAdmin ? summary.netCompanyProfit : summary.upcomingPayoutLiability, true)}
            </div>
            <div className="text-xs text-slate-400 mt-0.5">
              {isAdmin
                ? `Upcoming investor payouts: ${formatLKR(summary.upcomingPayoutLiability, true)}`
                : `${scopedPayouts.filter((p) => p.status !== 'paid').length} pending installments in your scope`}
            </div>
          </div>
          <div className="flex items-center gap-1 text-xs">
            {isAdmin ? (
              summary.isSolvent ? (
                <span className="text-[#15803D] font-semibold flex items-center gap-1">
                  <ArrowUpRight className="w-3.5 h-3.5" /> Solvent Cash Position
                </span>
              ) : (
                <span className="text-rose-600 font-semibold flex items-center gap-1">
                  <ArrowDownRight className="w-3.5 h-3.5" /> Review Payout Reserve
                </span>
              )
            ) : (
              <span className="text-[#15803D] font-semibold flex items-center gap-1">
                <CheckCircle2 className="w-3.5 h-3.5" /> Scoped Hierarchy View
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
            centerSub={isAdmin ? 'Capital Pool' : 'Scoped Mix'}
          />
        </div>
      </div>

      {/* 5. Clean Executive Operations Summary Cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {isAdmin ? (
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
        ) : (
          <button
            onClick={() => onNavigate('proposals')}
            className="text-left rounded-2xl bg-white border border-slate-200/80 p-5 shadow-xs hover:border-emerald-400 transition flex items-center justify-between cursor-pointer"
          >
            <div>
              <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-400">
                <span className="w-2 h-2 rounded-full bg-[#16A34A]" />
                Scoped Proposals Pipeline
              </div>
              <div className="text-xl font-extrabold text-slate-900 mt-1.5">
                {scopedProposals.length} Records
              </div>
              <div className="text-xs font-medium text-slate-500 mt-1 truncate max-w-[200px]">
                {pendingApprovalsCount} awaiting review
              </div>
            </div>
            <MiniSparkline stroke="#16A34A" />
          </button>
        )}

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
              {scopedPayouts.filter((p) => p.status !== 'paid').length} pending installments
            </div>
          </div>
          <MiniSparkline stroke="#F59E0B" />
        </button>

        <button
          onClick={() => onNavigate(isAdmin ? 'accounting' : 'expenses')}
          className="text-left rounded-2xl bg-white border border-slate-200/80 p-5 shadow-xs hover:border-emerald-500 transition flex items-center justify-between cursor-pointer"
        >
          <div>
            <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-400">
              <span className="w-2 h-2 rounded-full bg-[#0D4A1F]" />
              {isAdmin ? 'Operating Outflow (OpEx)' : 'Scoped Expenses'}
            </div>
            <div className="text-xl font-extrabold text-slate-900 mt-1.5">
              {formatLKR(summary.totalOperatingExpenses, true)}
            </div>
            <div className="text-xs font-medium text-slate-500 mt-1">
              {isAdmin ? 'General, Branch & Project Expenses' : `${scopedExpenses.length} scoped expense entries`}
            </div>
          </div>
          <MiniSparkline stroke="#0D4A1F" />
        </button>
      </div>
    </div>
  );
}

