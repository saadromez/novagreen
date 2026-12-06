'use client';

import React, { useMemo, useState } from 'react';
import {
  buildNacMonthlyReport,
  formatLKR,
  type Branch,
  type Commission,
  type Expense,
  type InvestmentPlan,
  type NacTerritoryRow,
  type Proposal,
  type Region,
  type UserProfile,
  type Zone,
} from '@novagreen/shared';
import { exportBrandedPdf, exportMultiSheetExcel } from '@/lib/exports';
import {
  Award,
  BarChart3,
  Building2,
  Calendar,
  Crown,
  Download,
  FileSpreadsheet,
  Flame,
  Lightbulb,
  Droplets,
  Home,
  Users,
  TrendingUp,
  Briefcase,
} from 'lucide-react';
import { InfoTip } from '@/components/InfoTip';

interface NacAnalyticsReportSectionProps {
  selectedMonth: string;
  onMonthChange: (month: string) => void;
  zones: Zone[];
  regions: Region[];
  branches: Branch[];
  users: UserProfile[];
  plans: InvestmentPlan[];
  proposals: Proposal[];
  commissions: Commission[];
  expenses: Expense[];
  onInspectZone?: (zoneId: string) => void;
  onInspectRegion?: (region: Region) => void;
  onInspectBranch?: (branch: Branch) => void;
}

type NacTab = 'zones' | 'regions' | 'branches' | 'leaderboard' | 'bdm_payroll';

function formatMonthLabel(ym: string): string {
  if (ym === 'ALL') return 'All Months';
  const [y, m] = ym.split('-');
  const d = new Date(Number(y), Math.max(0, Number(m) - 1), 1);
  if (Number.isNaN(d.getTime())) return ym;
  return d.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
}

export function NacAnalyticsReportSection({
  selectedMonth,
  onMonthChange,
  zones,
  regions,
  branches,
  users,
  plans,
  proposals,
  commissions,
  expenses,
  onInspectZone,
  onInspectRegion,
  onInspectBranch,
}: NacAnalyticsReportSectionProps) {
  const [activeTab, setActiveTab] = useState<NacTab>('zones');

  const report = useMemo(
    () =>
      buildNacMonthlyReport({
        selectedMonth,
        zones,
        regions,
        branches,
        users,
        plans,
        proposals,
        commissions,
        expenses,
      }),
    [selectedMonth, zones, regions, branches, users, plans, proposals, commissions, expenses]
  );

  const activeRows: NacTerritoryRow[] = useMemo(() => {
    if (activeTab === 'regions') return report.regions;
    if (activeTab === 'branches') return report.branches;
    return report.zones;
  }, [activeTab, report]);

  const activeLeader = useMemo(() => {
    if (activeTab === 'regions') return report.leadingRegion;
    if (activeTab === 'branches') return report.leadingBranch;
    return report.leadingZone;
  }, [activeTab, report]);

  const activeMostProfitable = useMemo(() => {
    if (activeTab === 'regions') return report.mostProfitableRegion;
    if (activeTab === 'branches') return report.mostProfitableBranch;
    return report.mostProfitableZone;
  }, [activeTab, report]);

  const handleRowClick = (row: NacTerritoryRow) => {
    if (row.level === 'zone' && onInspectZone) onInspectZone(row.id);
    if (row.level === 'region' && onInspectRegion) {
      const reg = regions.find((r) => r.id === row.id);
      if (reg) onInspectRegion(reg);
    }
    if (row.level === 'branch' && onInspectBranch) {
      const br = branches.find((b) => b.id === row.id);
      if (br) onInspectBranch(br);
    }
  };

  const handleExportNacFormatPdf = () => {
    const totalPerf = report.staffPayrollRows.reduce((s, r) => s + r.performanceAmount, 0);
    const total10th = report.staffPayrollRows.reduce((s, r) => s + r.salary10th, 0);
    const total25th = report.staffPayrollRows.reduce((s, r) => s + r.commission25th, 0);
    const grandTotal = report.staffPayrollRows.reduce((s, r) => s + r.totalPackage, 0);
    const totalBiz = report.staffPayrollRows.reduce((s, r) => s + r.businessCount, 0);

    void exportBrandedPdf({
      title: `NAC Format Staff Payroll & Performance Report — ${formatMonthLabel(report.selectedMonth)}`,
      subtitle: `Nova Green Zest (Pvt) Ltd. | Hierarchical ZM → RM → (Z Direct) → BDM → BDO Business, 10th Salary & 25th Commission Schedule`,
      orientation: 'landscape',
      summaryCards: [
        { label: 'Total Performance / Volume', value: formatLKR(totalPerf) },
        { label: '10th Salary Total', value: formatLKR(total10th) },
        { label: '25th Comm. & Incentives', value: formatLKR(total25th) },
        { label: 'Grand Total Package', value: formatLKR(grandTotal) },
      ],
      columns: [
        'Designation',
        'Name',
        'Mobile',
        'Business Count',
        'Performance / Amount',
        '10th Salary',
        '25th Commision & Incentives',
        'Total',
      ],
      rows: [
        ...report.staffPayrollRows.map((s) => [
          s.designation,
          s.isZoneDirect ? `${s.fullName} ( Z Direct )` : s.fullName,
          s.mobile || '—',
          s.businessCount,
          formatLKR(s.performanceAmount),
          formatLKR(s.salary10th),
          formatLKR(s.commission25th),
          formatLKR(s.totalPackage),
        ]),
        [
          'TOTAL',
          `${report.staffPayrollRows.length} Staff Members`,
          '—',
          totalBiz,
          formatLKR(totalPerf),
          formatLKR(total10th),
          formatLKR(total25th),
          formatLKR(grandTotal),
        ],
      ],
      filename: `NGZ-NAC-Format-${report.selectedMonth}.pdf`,
    });
  };

  const handleExportPdf = () => {
    if (activeTab === 'bdm_payroll') {
      handleExportNacFormatPdf();
      return;
    }

    const rowsToPrint = activeTab === 'leaderboard' ? report.branches : activeRows;
    void exportBrandedPdf({
      title: `NAC Monthly Territory Profitability Report — ${formatMonthLabel(report.selectedMonth)}`,
      subtitle: `Nova Green Zest (Pvt) Ltd. | Capital Brought In vs. Rent, Light Bill, Water Bill, Salaries, Other OpEx & Commissions`,
      orientation: 'landscape',
      summaryCards: [
        { label: 'Total Capital Brought In', value: formatLKR(report.totals.investmentBrought) },
        { label: 'Total Operating & Commission Costs', value: formatLKR(report.totals.costs.totalCosts) },
        { label: 'Net Territorial Profitability', value: formatLKR(report.totals.netProfitability) },
        {
          label: 'Leading Zone / Branch',
          value: `${report.leadingZone?.name || 'N/A'} / ${report.leadingBranch?.name || 'N/A'}`,
        },
      ],
      columns: [
        'Level',
        'Unit & Lead',
        'Deals',
        'Capital In',
        'Rent',
        'Light Bill',
        'Water Bill',
        'Salaries',
        'Other OpEx',
        'Commissions',
        'Total Costs',
        'Net Profit',
        'Margin %',
      ],
      rows: rowsToPrint.map((r) => [
        r.level.toUpperCase(),
        `${r.name} (${r.leaderName})`,
        r.dealsCount,
        formatLKR(r.investmentBrought),
        formatLKR(r.costs.rent),
        formatLKR(r.costs.electricity),
        formatLKR(r.costs.water),
        formatLKR(r.costs.salaries),
        formatLKR(r.costs.other),
        formatLKR(r.costs.commissions),
        formatLKR(r.costs.totalCosts),
        formatLKR(r.netProfitability),
        `${r.profitMarginPct.toFixed(1)}%`,
      ]),
      filename: `NGZ-NAC-Territory-Report-${report.selectedMonth}.pdf`,
    });
  };

  const handleExportExcel = () => {
    const mapSheet = (rows: NacTerritoryRow[], sheetName: string) => {
      const formatted = rows.map((r) => ({
        Code: r.code,
        Name: r.name,
        Leader: r.leaderName,
        Role: r.leaderRole,
        Deals: r.dealsCount,
        'Capital Brought (LKR)': r.investmentBrought,
        'Monthly Target (LKR)': r.monthlyTarget,
        'Target %': Number(r.targetAttainmentPct.toFixed(1)),
        'Rent (LKR)': r.costs.rent,
        'Light Bill (LKR)': r.costs.electricity,
        'Water Bill (LKR)': r.costs.water,
        'Salaries (LKR)': r.costs.salaries,
        'Other OpEx (LKR)': r.costs.other,
        'Commissions (LKR)': r.costs.commissions,
        'Total Costs (LKR)': r.costs.totalCosts,
        'Net Profitability (LKR)': r.netProfitability,
        'Margin %': Number(r.profitMarginPct.toFixed(1)),
      }));
      const lastDataRow = formatted.length + 1;
      const totalRowIndex = lastDataRow + 1;
      return {
        sheetName,
        rows: [
          ...formatted,
          {
            Code: 'TOTAL',
            Name: `All ${sheetName}`,
            Leader: '-',
            Role: '-',
            Deals: rows.reduce((s, x) => s + x.dealsCount, 0),
            'Capital Brought (LKR)': rows.reduce((s, x) => s + x.investmentBrought, 0),
            'Monthly Target (LKR)': rows.reduce((s, x) => s + x.monthlyTarget, 0),
            'Target %': 0,
            'Rent (LKR)': rows.reduce((s, x) => s + x.costs.rent, 0),
            'Light Bill (LKR)': rows.reduce((s, x) => s + x.costs.electricity, 0),
            'Water Bill (LKR)': rows.reduce((s, x) => s + x.costs.water, 0),
            'Salaries (LKR)': rows.reduce((s, x) => s + x.costs.salaries, 0),
            'Other OpEx (LKR)': rows.reduce((s, x) => s + x.costs.other, 0),
            'Commissions (LKR)': rows.reduce((s, x) => s + x.costs.commissions, 0),
            'Total Costs (LKR)': rows.reduce((s, x) => s + x.costs.totalCosts, 0),
            'Net Profitability (LKR)': rows.reduce((s, x) => s + x.netProfitability, 0),
            'Margin %': Number(report.totals.profitMarginPct.toFixed(1)),
          },
        ],
        formulaCells:
          formatted.length > 0
            ? [
                { cell: `F${totalRowIndex}`, formula: `SUM(F2:F${lastDataRow})`, value: rows.reduce((s, x) => s + x.investmentBrought, 0) },
                { cell: `I${totalRowIndex}`, formula: `SUM(I2:I${lastDataRow})`, value: rows.reduce((s, x) => s + x.costs.rent, 0) },
                { cell: `J${totalRowIndex}`, formula: `SUM(J2:J${lastDataRow})`, value: rows.reduce((s, x) => s + x.costs.electricity, 0) },
                { cell: `K${totalRowIndex}`, formula: `SUM(K2:K${lastDataRow})`, value: rows.reduce((s, x) => s + x.costs.water, 0) },
                { cell: `L${totalRowIndex}`, formula: `SUM(L2:L${lastDataRow})`, value: rows.reduce((s, x) => s + x.costs.salaries, 0) },
                { cell: `M${totalRowIndex}`, formula: `SUM(M2:M${lastDataRow})`, value: rows.reduce((s, x) => s + x.costs.other, 0) },
                { cell: `N${totalRowIndex}`, formula: `SUM(N2:N${lastDataRow})`, value: rows.reduce((s, x) => s + x.costs.commissions, 0) },
                { cell: `O${totalRowIndex}`, formula: `SUM(O2:O${lastDataRow})`, value: rows.reduce((s, x) => s + x.costs.totalCosts, 0) },
                { cell: `P${totalRowIndex}`, formula: `F${totalRowIndex}-O${totalRowIndex}`, value: rows.reduce((s, x) => s + x.netProfitability, 0) },
              ]
            : [],
      };
    };

    const nacPayrollFormatted = report.staffPayrollRows.map((s) => ({
      'Designation ': s.designation,
      Name: s.isZoneDirect ? `${s.fullName} ( Z Direct )` : s.fullName,
      Mobile: s.mobile,
      'Business Count': s.businessCount,
      'Performance/Amount': s.performanceAmount,
      '10th Salary': s.salary10th,
      '25th Commision & Incentives': s.commission25th,
      Total: s.totalPackage,
    }));

    exportMultiSheetExcel(
      [
        {
          sheetName: 'NAC Format (Payroll)',
          rows: nacPayrollFormatted,
          formulaCells: nacPayrollFormatted.map((row, idx) => {
            const excelRow = idx + 2;
            return {
              cell: `H${excelRow}`,
              formula: `F${excelRow}+G${excelRow}`,
              value: row.Total,
            };
          }),
        },
        {
          sheetName: 'BDM Team Ranking',
          rows: report.bdmRankings.map((b, idx) => ({
            Rank: idx + 1,
            BDM: b.bdmName,
            Mobile: b.mobile,
            Zone: b.zoneName,
            'Region / Reporting': b.regionOrDirectLabel,
            Branch: b.branchName,
            'Subordinate BDOs': b.subordinateBdoCount,
            'Team Business Count': b.teamBusinessCount,
            'Performance / Amount (LKR)': b.teamPerformanceAmount,
            'BDM+BDO 10th Salary (LKR)': b.team10thSalary,
            'BDM+BDO 25th Comm & Inc (LKR)': b.team25thCommission,
            'BDO & BDM Total Package (LKR)': b.teamTotalPackage,
            'Water / Light / Rent (LKR)': b.utilitiesAndRent,
            'Total Expenses (LKR)': b.totalExpenses,
            'Net Profit (LKR)': b.netProfit,
          })),
        },
        mapSheet(report.zones, 'Zones NAC'),
        mapSheet(report.regions, 'Regions NAC'),
        mapSheet(report.branches, 'Branches NAC'),
        {
          sheetName: 'BDO Leaderboard',
          rows: report.bdoLeaderboard.map((b, idx) => ({
            Rank: idx + 1,
            Name: b.fullName,
            Code: b.employeeCode,
            Branch: b.branchName,
            Deals: b.dealsCount,
            'Capital Brought (LKR)': b.investmentBrought,
            'Commission Earned (LKR)': b.commissionEarned,
          })),
        },
        {
          sheetName: 'Plan Profitability',
          rows: report.planProfitability.map((p) => ({
            Plan: p.planName,
            Deals: p.dealsCount,
            'Capital Brought (LKR)': p.investmentBrought,
            'Interest Committed (LKR)': p.totalInterestCommitted,
            'Commissions (LKR)': p.totalCommissions,
            'Net Retained Capital (LKR)': p.netRetainedCapital,
            'Margin %': Number(p.marginPct.toFixed(1)),
          })),
        },
      ],
      `NGZ-NAC-Monthly-Report-${report.selectedMonth}.xlsx`
    );
  };

  return (
    <section className="bg-white rounded-3xl border border-slate-200/85 shadow-sm overflow-hidden">
      {/* Clean Minimalist Toolbar */}
      <div className="px-5 py-3.5 bg-white/95 border-b border-slate-200/80 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-xl bg-emerald-50 border border-emerald-200/70 flex items-center justify-center text-[#0D4A1F]">
            <BarChart3 className="w-4 h-4" />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-sm sm:text-base font-extrabold text-slate-900 tracking-tight">
              NAC Format &amp; Territory Analytics
            </h2>
            <InfoTip text="View all historical months or any selected month. Exports NAC Format.xlsx (Payroll & Hierarchy), BDM Ranking, and Territory P&L PDF/Excel reports." />
            <span className="px-2 py-0.5 rounded-full bg-emerald-50 border border-emerald-200/80 text-[#0D4A1F] text-[10px] font-bold uppercase tracking-wider">
              {formatMonthLabel(report.selectedMonth)}
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center gap-1.5 bg-slate-50 border border-slate-200/80 rounded-xl px-2.5 py-1.5">
            <Calendar className="w-3.5 h-3.5 text-[#0D4A1F]" />
            <select
              value={selectedMonth}
              onChange={(e) => onMonthChange(e.target.value)}
              aria-label="Select Analytics Month"
              className="bg-transparent text-xs font-semibold text-slate-800 outline-none cursor-pointer"
            >
              <option value="ALL">All Months (Full History)</option>
              {Array.from(
                new Set([
                  ...report.availableMonths,
                  ...(selectedMonth !== 'ALL' ? [selectedMonth] : []),
                ])
              )
                .sort((a, b) => b.localeCompare(a))
                .map((m) => (
                  <option key={m} value={m}>
                    {formatMonthLabel(m)}
                  </option>
                ))}
            </select>
          </div>

          <input
            type="month"
            value={selectedMonth === 'ALL' ? '' : selectedMonth}
            onChange={(e) => onMonthChange(e.target.value || 'ALL')}
            title="Jump to any historical month & year"
            aria-label="Jump to historical month"
            className="rounded-xl border border-slate-200/80 bg-slate-50 px-2.5 py-1.5 text-xs font-semibold text-slate-700"
          />

          <button
            onClick={handleExportNacFormatPdf}
            title="Download NAC Format Payroll & Hierarchy PDF"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#0D4A1F] hover:bg-[#083615] text-[#C4E344] text-xs font-bold transition cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" /> NAC PDF
          </button>

          <button
            onClick={handleExportPdf}
            title="Download Current Territory / BDM Tab PDF"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-[#0D4A1F] text-xs font-bold transition cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" /> Territory PDF
          </button>

          <button
            onClick={handleExportExcel}
            title="Download NAC Format.xlsx Multi-Sheet Excel Workbook"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 text-xs font-semibold transition cursor-pointer"
          >
            <FileSpreadsheet className="w-3.5 h-3.5 text-[#16A34A]" /> NAC Excel (.xlsx)
          </button>
        </div>
      </div>

      {/* 4 Clean Summary Cards */}
      <div className="p-5 bg-slate-50/50 border-b border-slate-200/80 grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3.5">
        {/* Card 1: Top Investment Unit */}
        <div className="bg-white rounded-2xl p-4 border border-slate-200/80 shadow-2xs space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
              <Crown className="w-3.5 h-3.5 text-[#16A34A]" /> Top {activeTab === 'regions' ? 'Region' : activeTab === 'branches' ? 'Branch' : 'Zone'}
            </span>
            <span className="px-2 py-0.5 rounded-full bg-emerald-50 border border-emerald-200/80 text-[#0D4A1F] text-[10px] font-bold">
              #1 Capital
            </span>
          </div>
          {activeLeader ? (
            <>
              <div>
                <div className="text-sm font-extrabold text-slate-900 truncate">{activeLeader.name}</div>
                <div className="text-[11px] text-slate-500">Lead: {activeLeader.leaderName}</div>
              </div>
              <div className="flex items-baseline justify-between pt-1 border-t border-slate-100">
                <span className="text-lg font-extrabold text-[#15803D]">
                  {formatLKR(activeLeader.investmentBrought, true)}
                </span>
                <span className="text-[11px] text-slate-500">{activeLeader.dealsCount} deals</span>
              </div>
            </>
          ) : (
            <div className="text-xs text-slate-400 py-3">No recorded deals in selected period.</div>
          )}
        </div>

        {/* Card 2: Most Profitable Unit */}
        <div className="bg-white rounded-2xl p-4 border border-emerald-200/80 shadow-2xs space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-[#0D4A1F] flex items-center gap-1.5">
              <Flame className="w-3.5 h-3.5 text-[#16A34A]" /> Most Profitable
            </span>
            <span className="px-2 py-0.5 rounded-full bg-emerald-50 text-[#0D4A1F] text-[10px] font-bold">
              {activeMostProfitable ? `${activeMostProfitable.profitMarginPct.toFixed(1)}% Margin` : 'Net'}
            </span>
          </div>
          {activeMostProfitable ? (
            <>
              <div>
                <div className="text-sm font-extrabold text-slate-900 truncate">{activeMostProfitable.name}</div>
                <div className="text-[11px] text-slate-500">
                  Costs {formatLKR(activeMostProfitable.costs.totalCosts, true)} · {activeMostProfitable.leaderName}
                </div>
              </div>
              <div className="flex items-baseline justify-between pt-1 border-t border-slate-100">
                <span className="text-lg font-extrabold text-[#0D4A1F]">
                  {formatLKR(activeMostProfitable.netProfitability, true)}
                </span>
                <span className="text-[11px] text-emerald-700 font-medium">Net Profit</span>
              </div>
            </>
          ) : (
            <div className="text-xs text-slate-400 py-3">Awaiting expense &amp; capital data.</div>
          )}
        </div>

        {/* Card 3: Top BDO Performer */}
        <div className="bg-white rounded-2xl p-4 border border-slate-200/80 shadow-xs space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
              <Award className="w-3.5 h-3.5 text-[#16A34A]" /> Leading BDO
            </span>
            <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 text-[10px] font-bold">
              Top Producer
            </span>
          </div>
          {report.leadingBdo ? (
            <>
              <div>
                <div className="text-sm font-extrabold text-slate-900 truncate">
                  {report.leadingBdo.fullName}
                </div>
                <div className="text-[11px] text-slate-500 truncate">
                  {report.leadingBdo.branchName} · {report.leadingBdo.employeeCode}
                </div>
              </div>
              <div className="flex items-baseline justify-between pt-1 border-t border-slate-100">
                <span className="text-lg font-extrabold text-slate-900">
                  {formatLKR(report.leadingBdo.investmentBrought, true)}
                </span>
                <span className="text-[11px] text-emerald-700 font-semibold">
                  {report.leadingBdo.dealsCount} deals
                </span>
              </div>
            </>
          ) : (
            <div className="text-xs text-slate-400 py-3">No BDO deals logged for this month.</div>
          )}
        </div>

        {/* Card 4: Most Profitable Investment Plan */}
        <div className="bg-white rounded-2xl p-4 border border-slate-200/80 shadow-xs space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
              <TrendingUp className="w-3.5 h-3.5 text-[#16A34A]" /> Most Profitable Plan
            </span>
            <span className="px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 text-[10px] font-bold">
              {report.mostProfitablePlan ? `${report.mostProfitablePlan.marginPct.toFixed(1)}% Retained` : 'Plan'}
            </span>
          </div>
          {report.mostProfitablePlan ? (
            <>
              <div>
                <div className="text-sm font-extrabold text-slate-900 truncate">
                  {report.mostProfitablePlan.planName}
                </div>
                <div className="text-[11px] text-slate-500">
                  Brought {formatLKR(report.mostProfitablePlan.investmentBrought, true)} ({report.mostProfitablePlan.dealsCount} deals)
                </div>
              </div>
              <div className="flex items-baseline justify-between pt-1 border-t border-slate-100">
                <span className="text-lg font-extrabold text-[#15803D]">
                  {formatLKR(report.mostProfitablePlan.netRetainedCapital, true)}
                </span>
                <span className="text-[11px] text-slate-500">Net Retained</span>
              </div>
            </>
          ) : (
            <div className="text-xs text-slate-400 py-3">No plan inflows in selected month.</div>
          )}
        </div>
      </div>

      {/* Expense Breakdown Pill Strip + Level Tabs */}
      <div className="px-6 py-3.5 bg-white border-b border-slate-200/80 flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex flex-wrap rounded-xl bg-slate-100 p-1">
          {[
            { id: 'zones' as const, label: `Zones (${report.zones.length})` },
            { id: 'regions' as const, label: `Regions (${report.regions.length})` },
            { id: 'branches' as const, label: `Branches (${report.branches.length})` },
            { id: 'leaderboard' as const, label: 'Top BDOs & Plans' },
            { id: 'bdm_payroll' as const, label: `BDM & NAC Format (${report.bdmRankings.length})` },
          ].map((t) => (
            <button
              key={t.id}
              onClick={() => setActiveTab(t.id)}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer ${
                activeTab === t.id
                  ? 'bg-[#0D4A1F] text-[#C4E344] shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {/* Period OpEx Quick Breakdown */}
        <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-600">
          <span className="inline-flex items-center gap-1 font-medium">
            <Home className="w-3.5 h-3.5 text-slate-400" /> Rent:{' '}
            <strong className="text-slate-900">{formatLKR(report.totals.costs.rent, true)}</strong>
          </span>
          <span className="inline-flex items-center gap-1 font-medium">
            <Lightbulb className="w-3.5 h-3.5 text-amber-500" /> Light:{' '}
            <strong className="text-slate-900">{formatLKR(report.totals.costs.electricity, true)}</strong>
          </span>
          <span className="inline-flex items-center gap-1 font-medium">
            <Droplets className="w-3.5 h-3.5 text-sky-500" /> Water:{' '}
            <strong className="text-slate-900">{formatLKR(report.totals.costs.water, true)}</strong>
          </span>
          <span className="inline-flex items-center gap-1 font-medium">
            <Users className="w-3.5 h-3.5 text-emerald-600" /> Salaries:{' '}
            <strong className="text-slate-900">{formatLKR(report.totals.costs.salaries, true)}</strong>
          </span>
          <span className="inline-flex items-center gap-1 font-medium">
            <Briefcase className="w-3.5 h-3.5 text-slate-500" /> Other:{' '}
            <strong className="text-slate-900">{formatLKR(report.totals.costs.other, true)}</strong>
          </span>
        </div>
      </div>

      {/* Main NAC Table or BDO/Plan View */}
      {activeTab === 'leaderboard' ? (
        <div className="p-6 grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* BDO Monthly Leaderboard */}
          <div className="rounded-2xl border border-slate-200 overflow-hidden">
            <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
              <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-700 flex items-center gap-1.5">
                <Users className="w-4 h-4 text-[#16A34A]" /> BDO Investment Leaderboard
              </h3>
              <span className="text-[11px] text-slate-500">{report.bdoLeaderboard.length} Staff</span>
            </div>
            <div className="overflow-x-auto max-h-96">
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-50 text-[10px] uppercase text-slate-500 border-b border-slate-200">
                  <tr>
                    <th className="py-2.5 px-3">#</th>
                    <th className="py-2.5 px-3">BDO / Staff</th>
                    <th className="py-2.5 px-3">Branch</th>
                    <th className="py-2.5 px-3 text-right">Deals</th>
                    <th className="py-2.5 px-3 text-right">Capital Brought</th>
                    <th className="py-2.5 px-3 text-right">Commissions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {report.bdoLeaderboard.map((b, i) => (
                    <tr key={b.staffId} className="hover:bg-emerald-50/40 transition">
                      <td className="py-2.5 px-3 font-bold text-slate-400">
                        {i === 0 ? '🏆 1' : i + 1}
                      </td>
                      <td className="py-2.5 px-3">
                        <div className="font-bold text-slate-900">{b.fullName}</div>
                        <div className="text-[10px] text-slate-400 font-mono">{b.employeeCode}</div>
                      </td>
                      <td className="py-2.5 px-3 text-slate-600">{b.branchName}</td>
                      <td className="py-2.5 px-3 text-right font-semibold">{b.dealsCount}</td>
                      <td className="py-2.5 px-3 text-right font-extrabold text-[#15803D]">
                        {formatLKR(b.investmentBrought)}
                      </td>
                      <td className="py-2.5 px-3 text-right text-slate-600">
                        {formatLKR(b.commissionEarned)}
                      </td>
                    </tr>
                  ))}
                  {report.bdoLeaderboard.length === 0 && (
                    <tr>
                      <td colSpan={6} className="py-8 text-center text-slate-400">
                        No approved deals by BDOs in {formatMonthLabel(report.selectedMonth)}.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Plan Profitability */}
          <div className="rounded-2xl border border-slate-200 overflow-hidden">
            <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
              <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-700 flex items-center gap-1.5">
                <Building2 className="w-4 h-4 text-[#16A34A]" /> Most Profitable Cultivation Plans
              </h3>
              <span className="text-[11px] text-slate-500">{report.planProfitability.length} Plans</span>
            </div>
            <div className="overflow-x-auto max-h-96">
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-50 text-[10px] uppercase text-slate-500 border-b border-slate-200">
                  <tr>
                    <th className="py-2.5 px-3">Plan</th>
                    <th className="py-2.5 px-3 text-right">Deals</th>
                    <th className="py-2.5 px-3 text-right">Capital In</th>
                    <th className="py-2.5 px-3 text-right">Interest + Comm</th>
                    <th className="py-2.5 px-3 text-right">Net Retained</th>
                    <th className="py-2.5 px-3 text-right">Margin</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {report.planProfitability.map((p) => (
                    <tr key={p.planId} className="hover:bg-emerald-50/40 transition">
                      <td className="py-2.5 px-3 font-bold text-slate-900">{p.planName}</td>
                      <td className="py-2.5 px-3 text-right font-semibold">{p.dealsCount}</td>
                      <td className="py-2.5 px-3 text-right font-bold text-slate-900">
                        {formatLKR(p.investmentBrought)}
                      </td>
                      <td className="py-2.5 px-3 text-right text-rose-600">
                        {formatLKR(p.totalInterestCommitted + p.totalCommissions)}
                      </td>
                      <td className="py-2.5 px-3 text-right font-extrabold text-[#15803D]">
                        {formatLKR(p.netRetainedCapital)}
                      </td>
                      <td className="py-2.5 px-3 text-right">
                        <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 font-bold text-[10px]">
                          {p.marginPct.toFixed(1)}%
                        </span>
                      </td>
                    </tr>
                  ))}
                  {report.planProfitability.length === 0 && (
                    <tr>
                      <td colSpan={6} className="py-8 text-center text-slate-400">
                        No approved proposals for plans in {formatMonthLabel(report.selectedMonth)}.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      ) : activeTab === 'bdm_payroll' ? (
        <div className="p-6 space-y-6">
          {/* Card 1: BDM Team Profitability Ranking */}
          <div className="rounded-2xl border border-slate-200 overflow-hidden">
            <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-800 flex items-center gap-1.5">
                  <Award className="w-4 h-4 text-[#16A34A]" /> BDM Team Profitability Ranking (BDM + Subordinate BDOs)
                </h3>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Team Business Count &amp; Performance include BDM + subordinate BDOs. Total Package combines 10th Salary + 25th Commission &amp; Incentives plus Rent, Water &amp; Electricity overheads.
                </p>
              </div>
              <span className="text-[11px] font-bold text-[#0D4A1F] bg-emerald-50 px-2.5 py-1 rounded-full border border-emerald-200">
                {report.bdmRankings.length} BDMs Ranked
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-50 text-[10px] uppercase text-slate-500 border-b border-slate-200">
                  <tr>
                    <th className="py-2.5 px-3">#</th>
                    <th className="py-2.5 px-3">BDM &amp; Territory</th>
                    <th className="py-2.5 px-2.5 text-right">BDOs</th>
                    <th className="py-2.5 px-2.5 text-right">Team Business</th>
                    <th className="py-2.5 px-3 text-right">Performance / Amount</th>
                    <th className="py-2.5 px-2.5 text-right">10th Salary</th>
                    <th className="py-2.5 px-2.5 text-right">25th Comm &amp; Inc.</th>
                    <th className="py-2.5 px-2.5 text-right">BDO+BDM Package</th>
                    <th className="py-2.5 px-2.5 text-right">Rent+Elec+Water</th>
                    <th className="py-2.5 px-3 text-right">Total Expenses</th>
                    <th className="py-2.5 px-3 text-right">Net Profit</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {report.bdmRankings.map((b, i) => (
                    <tr key={b.bdmId} className={`hover:bg-emerald-50/40 transition ${i === 0 && b.teamPerformanceAmount > 0 ? 'bg-emerald-50/30' : ''}`}>
                      <td className="py-2.5 px-3 font-bold text-slate-500">{i === 0 ? '🏆 1' : i + 1}</td>
                      <td className="py-2.5 px-3">
                        <div className="font-bold text-slate-900">{b.bdmName}</div>
                        <div className="text-[10px] text-slate-500">
                          {b.zoneName} · {b.regionOrDirectLabel} · {b.branchName}
                        </div>
                      </td>
                      <td className="py-2.5 px-2.5 text-right font-semibold">{b.subordinateBdoCount}</td>
                      <td className="py-2.5 px-2.5 text-right font-semibold">{b.teamBusinessCount}</td>
                      <td className="py-2.5 px-3 text-right font-extrabold text-slate-900">{formatLKR(b.teamPerformanceAmount)}</td>
                      <td className="py-2.5 px-2.5 text-right text-slate-600">{formatLKR(b.team10thSalary)}</td>
                      <td className="py-2.5 px-2.5 text-right text-amber-700">{formatLKR(b.team25thCommission)}</td>
                      <td className="py-2.5 px-2.5 text-right font-bold text-slate-800">{formatLKR(b.teamTotalPackage)}</td>
                      <td className="py-2.5 px-2.5 text-right text-slate-600">{formatLKR(b.utilitiesAndRent)}</td>
                      <td className="py-2.5 px-3 text-right font-bold text-rose-700">{formatLKR(b.totalExpenses)}</td>
                      <td className={`py-2.5 px-3 text-right font-extrabold ${b.netProfit >= 0 ? 'text-[#15803D]' : 'text-rose-600'}`}>
                        {formatLKR(b.netProfit)}
                      </td>
                    </tr>
                  ))}
                  {report.bdmRankings.length === 0 && (
                    <tr>
                      <td colSpan={11} className="py-8 text-center text-slate-400">
                        No BDMs (Branch Managers) active yet. Assign BDMs and BDOs under Territories &amp; Staff.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Card 2: NAC Format.xlsx Sales Hierarchy Sheet */}
          <div className="rounded-2xl border border-slate-200 overflow-hidden">
            <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-800 flex items-center gap-1.5">
                  <Users className="w-4 h-4 text-[#16A34A]" /> NAC Sales Payroll Sheet (`NAC Format.xlsx` Standard)
                </h3>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Ordered by Zone (ZM) → Region (RM) / ( Z Direct ) → BDM → BDO. Click <strong>Excel</strong> above to export this exact format.
                </p>
              </div>
              <span className="text-[11px] text-slate-500">{report.staffPayrollRows.length} Sales Members</span>
            </div>
            <div className="overflow-x-auto max-h-96">
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-50 text-[10px] uppercase text-slate-500 border-b border-slate-200">
                  <tr>
                    <th className="py-2.5 px-3">Designation</th>
                    <th className="py-2.5 px-3">Name</th>
                    <th className="py-2.5 px-3">Mobile</th>
                    <th className="py-2.5 px-3 text-right">Business Count</th>
                    <th className="py-2.5 px-3 text-right">Performance / Amount</th>
                    <th className="py-2.5 px-3 text-right">10th Salary</th>
                    <th className="py-2.5 px-3 text-right">25th Commision &amp; Incentives</th>
                    <th className="py-2.5 px-3 text-right">Total</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {report.staffPayrollRows.map((s) => (
                    <tr key={s.staffId} className={s.designation === 'ZM' ? 'bg-emerald-50/40 font-semibold' : s.designation === 'RM' ? 'bg-slate-50/60' : ''}>
                      <td className="py-2 px-3">
                        <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-800 font-mono text-[10px] font-bold">
                          {s.designation}
                        </span>
                      </td>
                      <td className="py-2 px-3">
                        <span className="font-bold text-slate-900">{s.fullName}</span>
                        {s.isZoneDirect && (
                          <span className="ml-2 px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 text-[10px] font-bold">
                            ( Z Direct )
                          </span>
                        )}
                      </td>
                      <td className="py-2 px-3 font-mono text-[11px] text-slate-500">{s.mobile || '—'}</td>
                      <td className="py-2 px-3 text-right font-semibold">{s.businessCount}</td>
                      <td className="py-2 px-3 text-right font-bold text-slate-900">{formatLKR(s.performanceAmount)}</td>
                      <td className="py-2 px-3 text-right text-slate-600">{formatLKR(s.salary10th)}</td>
                      <td className="py-2 px-3 text-right text-amber-700">{formatLKR(s.commission25th)}</td>
                      <td className="py-2 px-3 text-right font-extrabold text-[#0D4A1F]">{formatLKR(s.totalPackage)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="bg-slate-50/90 text-[10px] font-bold uppercase tracking-wider text-slate-500 border-b border-slate-200">
              <tr>
                <th className="py-3 px-4">Territory & Lead</th>
                <th className="py-3 px-2.5 text-right">Deals</th>
                <th className="py-3 px-3 text-right">Investment In</th>
                <th className="py-3 px-2.5 text-right">Rent</th>
                <th className="py-3 px-2.5 text-right">Light Bill</th>
                <th className="py-3 px-2.5 text-right">Water Bill</th>
                <th className="py-3 px-2.5 text-right">Salaries</th>
                <th className="py-3 px-2.5 text-right">Other OpEx</th>
                <th className="py-3 px-2.5 text-right">Commissions</th>
                <th className="py-3 px-3 text-right">Total Costs</th>
                <th className="py-3 px-3 text-right">Net Profit</th>
                <th className="py-3 px-3 text-right">Margin %</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {activeRows.map((row, idx) => {
                const isWinner = activeLeader?.id === row.id && row.investmentBrought > 0;
                const positiveProfit = row.netProfitability >= 0;
                return (
                  <tr
                    key={row.id}
                    onClick={() => handleRowClick(row)}
                    className={`hover:bg-emerald-50/50 transition ${
                      onInspectZone || onInspectRegion || onInspectBranch ? 'cursor-pointer' : ''
                    } ${isWinner ? 'bg-emerald-50/35' : ''}`}
                  >
                    <td className="py-3 px-4">
                      <div className="flex items-center gap-2">
                        <span
                          className="w-2.5 h-2.5 rounded-full shrink-0"
                          style={{ backgroundColor: row.color }}
                        />
                        <div>
                          <div className="font-bold text-slate-900 flex items-center gap-1.5">
                            <span>{row.name}</span>
                            {isWinner && (
                              <span className="px-1.5 py-0.5 rounded bg-[#16A34A] text-white text-[9px] font-bold uppercase">
                                #1 Lead
                              </span>
                            )}
                            {idx > 0 && activeMostProfitable?.id === row.id && row.netProfitability > 0 && (
                              <span className="px-1.5 py-0.5 rounded bg-[#0D4A1F] text-[#C4E344] text-[9px] font-bold uppercase">
                                Top Profit
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] text-slate-400">
                            {row.code} · Lead: {row.leaderName}
                          </div>
                        </div>
                      </div>
                    </td>
                    <td className="py-3 px-2.5 text-right font-semibold text-slate-700">{row.dealsCount}</td>
                    <td className="py-3 px-3 text-right font-extrabold text-slate-900">
                      {formatLKR(row.investmentBrought)}
                    </td>
                    <td className="py-3 px-2.5 text-right text-slate-600">{formatLKR(row.costs.rent)}</td>
                    <td className="py-3 px-2.5 text-right text-slate-600">{formatLKR(row.costs.electricity)}</td>
                    <td className="py-3 px-2.5 text-right text-slate-600">{formatLKR(row.costs.water)}</td>
                    <td className="py-3 px-2.5 text-right text-slate-600">{formatLKR(row.costs.salaries)}</td>
                    <td className="py-3 px-2.5 text-right text-slate-600">{formatLKR(row.costs.other)}</td>
                    <td className="py-3 px-2.5 text-right text-amber-700 font-medium">
                      {formatLKR(row.costs.commissions)}
                    </td>
                    <td className="py-3 px-3 text-right font-bold text-rose-700">
                      {formatLKR(row.costs.totalCosts)}
                    </td>
                    <td
                      className={`py-3 px-3 text-right font-extrabold ${
                        positiveProfit ? 'text-[#15803D]' : 'text-rose-600'
                      }`}
                    >
                      {formatLKR(row.netProfitability)}
                    </td>
                    <td className="py-3 px-3 text-right">
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                          row.profitMarginPct >= 60
                            ? 'bg-emerald-100 text-emerald-800'
                            : row.profitMarginPct >= 0
                            ? 'bg-lime-100 text-lime-800'
                            : 'bg-rose-100 text-rose-700'
                        }`}
                      >
                        {row.profitMarginPct.toFixed(1)}%
                      </span>
                    </td>
                  </tr>
                );
              })}

              {activeRows.length === 0 && (
                <tr>
                  <td colSpan={12} className="py-10 text-center text-slate-400">
                    No territories configured at this level yet.
                  </td>
                </tr>
              )}
            </tbody>

            {activeRows.length > 0 && (
              <tfoot className="bg-[#0D4A1F] text-white font-bold text-xs">
                <tr>
                  <td className="py-3 px-4">
                    TOTAL ({formatMonthLabel(report.selectedMonth)})
                  </td>
                  <td className="py-3 px-2.5 text-right">{report.totals.dealsCount}</td>
                  <td className="py-3 px-3 text-right text-[#C4E344]">
                    {formatLKR(report.totals.investmentBrought)}
                  </td>
                  <td className="py-3 px-2.5 text-right">{formatLKR(report.totals.costs.rent)}</td>
                  <td className="py-3 px-2.5 text-right">{formatLKR(report.totals.costs.electricity)}</td>
                  <td className="py-3 px-2.5 text-right">{formatLKR(report.totals.costs.water)}</td>
                  <td className="py-3 px-2.5 text-right">{formatLKR(report.totals.costs.salaries)}</td>
                  <td className="py-3 px-2.5 text-right">{formatLKR(report.totals.costs.other)}</td>
                  <td className="py-3 px-2.5 text-right text-amber-300">
                    {formatLKR(report.totals.costs.commissions)}
                  </td>
                  <td className="py-3 px-3 text-right text-rose-300">
                    {formatLKR(report.totals.costs.totalCosts)}
                  </td>
                  <td className="py-3 px-3 text-right text-[#C4E344]">
                    {formatLKR(report.totals.netProfitability)}
                  </td>
                  <td className="py-3 px-3 text-right text-[#86EFAC]">
                    {report.totals.profitMarginPct.toFixed(1)}%
                  </td>
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      )}
    </section>
  );
}
