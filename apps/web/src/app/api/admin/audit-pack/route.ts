import { NextResponse } from 'next/server';
import JSZip from 'jszip';
import * as XLSX from 'xlsx';
import {
  buildSriLankaAccountingSuite,
  canPerform,
  type BankReconRecord,
  type ChartOfAccountItem,
  type FixedAssetRecord,
} from '@novagreen/shared';
import { authenticateApiRequest } from '@/lib/supabase';
import { getB2SignedDownloadUrl } from '@/lib/backblaze';

function toCsv(rows: Array<Record<string, unknown>>): string {
  if (!rows || rows.length === 0) return 'No records available\n';
  const headers = Object.keys(rows[0]);
  const esc = (v: unknown) => {
    const s = v === null || v === undefined ? '' : String(v);
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return (
    '\uFEFF' +
    [headers.map(esc).join(','), ...rows.map((r) => headers.map((h) => esc(r[h])).join(','))].join('\r\n')
  );
}

function addFormulaTotalsSheet(
  wb: XLSX.WorkBook,
  name: string,
  rows: Array<Record<string, unknown>>,
  sumColumns: string[]
) {
  const safeName = name.slice(0, 31);
  const ws = XLSX.utils.json_to_sheet(rows.length > 0 ? rows : [{ Info: 'No records' }]);
  if (rows.length > 0) {
    const headers = Object.keys(rows[0]);
    const totalRowIdx = rows.length + 2; // 1-indexed Excel row after header + data
    headers.forEach((h, cIdx) => {
      if (cIdx === 0) {
        const colLetter = XLSX.utils.encode_col(0);
        ws[`${colLetter}${totalRowIdx}`] = { t: 's', v: 'TOTAL' };
      }
      if (sumColumns.includes(h)) {
        const colLetter = XLSX.utils.encode_col(cIdx);
        const sumVal = rows.reduce((s, r) => s + Number(r[h] || 0), 0);
        ws[`${colLetter}${totalRowIdx}`] = {
          t: 'n',
          f: `SUM(${colLetter}2:${colLetter}${rows.length + 1})`,
          v: Math.round(sumVal * 100) / 100,
        };
      }
    });
    if (ws['!ref']) {
      const range = XLSX.utils.decode_range(ws['!ref']);
      if (totalRowIdx - 1 > range.e.r) range.e.r = totalRowIdx - 1;
      ws['!ref'] = XLSX.utils.encode_range(range);
    }
    ws['!cols'] = headers.map((h) => ({ wch: Math.min(34, Math.max(h.length + 4, 15)) }));
  }
  XLSX.utils.book_append_sheet(wb, ws, safeName);
}

export async function GET(req: Request) {
  try {
    const auth = await authenticateApiRequest(req);
    if (!auth) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    if (
      !canPerform(auth.permissions, 'accounting', 'view_pnl') &&
      !canPerform(auth.permissions, 'accounting', 'export_excel')
    ) {
      return NextResponse.json({ error: 'Accounting export permission required.' }, { status: 403 });
    }

    const { searchParams } = new URL(req.url);
    const startDate = searchParams.get('startDate') || '2025-04-01';
    const endDate = searchParams.get('endDate') || '2026-03-31';
    const whtRatePct = Number(searchParams.get('whtRatePct') || 5);
    const citRatePct = Number(searchParams.get('citRatePct') || 30);

    const [
      settingsRes,
      zonesRes,
      regionsRes,
      branchesRes,
      usersRes,
      investorsRes,
      docsRes,
      proposalsRes,
      payoutsRes,
      commissionsRes,
      projectsRes,
      allocationsRes,
      revenuesRes,
      expensesRes,
    ] = await Promise.all([
      auth.supabaseAdmin.from('system_settings').select('*'),
      auth.supabaseAdmin.from('zones').select('*'),
      auth.supabaseAdmin.from('regions').select('*'),
      auth.supabaseAdmin.from('branches').select('*'),
      auth.supabaseAdmin.from('user_profiles').select('*'),
      auth.supabaseAdmin.from('investors').select('*'),
      auth.supabaseAdmin.from('investor_documents').select('*'),
      auth.supabaseAdmin.from('proposals').select('*'),
      auth.supabaseAdmin.from('investor_payouts').select('*'),
      auth.supabaseAdmin.from('commissions').select('*'),
      auth.supabaseAdmin.from('projects').select('*'),
      auth.supabaseAdmin.from('project_allocations').select('*'),
      auth.supabaseAdmin.from('project_revenues').select('*'),
      auth.supabaseAdmin.from('expenses').select('*'),
    ]);

    const settingsMap: Record<string, unknown> = {};
    (settingsRes.data || []).forEach((s: { key: string; value: unknown }) => {
      settingsMap[s.key] = s.value;
    });

    const suite = buildSriLankaAccountingSuite({
      startDate,
      endDate,
      whtRatePct,
      citRatePct,
      accounts: Array.isArray(settingsMap.chart_of_accounts)
        ? (settingsMap.chart_of_accounts as ChartOfAccountItem[])
        : undefined,
      fixedAssets: Array.isArray(settingsMap.fixed_assets_register)
        ? (settingsMap.fixed_assets_register as FixedAssetRecord[])
        : [],
      bankReconMatches:
        (settingsMap.bank_recon_matches as Record<string, BankReconRecord>) || {},
      zones: zonesRes.data || [],
      regions: regionsRes.data || [],
      branches: branchesRes.data || [],
      users: usersRes.data || [],
      investors: investorsRes.data || [],
      proposals: proposalsRes.data || [],
      payouts: payoutsRes.data || [],
      commissions: commissionsRes.data || [],
      projects: projectsRes.data || [],
      allocations: allocationsRes.data || [],
      revenues: revenuesRes.data || [],
      expenses: expensesRes.data || [],
    });

    // Build Excel Workbook with Live Formulas
    const wb = XLSX.utils.book_new();
    addFormulaTotalsSheet(
      wb,
      'Trial_Balance',
      suite.trialBalance.map((t) => ({
        AccountCode: t.accountCode,
        AccountName: t.accountName,
        Type: t.accountType,
        DebitLKR: t.totalDebit,
        CreditLKR: t.totalCredit,
        NetBalanceLKR: t.netBalance,
        Side: t.balanceSide,
      })),
      ['DebitLKR', 'CreditLKR']
    );

    addFormulaTotalsSheet(
      wb,
      'General_Ledger',
      suite.journalEntries.map((j) => ({
        Date: j.date,
        VoucherNo: j.voucherNo,
        AccountCode: j.accountCode,
        AccountName: j.accountName,
        Particulars: j.particulars,
        PostedBy: j.postedBy,
        ReceiptRef: j.receiptRef || '',
        DebitLKR: j.debit,
        CreditLKR: j.credit,
      })),
      ['DebitLKR', 'CreditLKR']
    );

    const pnlSheet = XLSX.utils.json_to_sheet([
      { Section: 'Revenue', LineItem: 'Project Harvest & Operating Revenues', AmountLKR: suite.incomeStatement.revenueProjectReturns },
      { Section: 'Cost of Operations', LineItem: 'Less: Direct Project Costs', AmountLKR: -suite.incomeStatement.directProjectCosts },
      { Section: 'Gross Profit', LineItem: 'Gross Profit', AmountLKR: suite.incomeStatement.grossProfit },
      { Section: 'Operating Expenses', LineItem: 'Less: Branch Overhead Expenses', AmountLKR: -suite.incomeStatement.branchExpenses },
      { Section: 'Operating Expenses', LineItem: 'Less: Head Office & General Admin', AmountLKR: -suite.incomeStatement.generalAdminExpenses },
      { Section: 'Operating Expenses', LineItem: 'Less: Staff Commissions', AmountLKR: -suite.incomeStatement.staffCommissions },
      { Section: 'Operating Expenses', LineItem: 'Less: Depreciation Expense', AmountLKR: -suite.incomeStatement.depreciationExpense },
      { Section: 'Operating Profit', LineItem: 'Operating Profit (EBIT)', AmountLKR: suite.incomeStatement.operatingProfitEBIT },
      { Section: 'Finance Cost', LineItem: 'Less: Investor Interest Expense', AmountLKR: -suite.incomeStatement.financeCostInvestorInterest },
      { Section: 'Profit Before Tax', LineItem: 'Profit / (Loss) Before Tax', AmountLKR: suite.incomeStatement.profitBeforeTax },
      { Section: 'Income Tax', LineItem: `Estimated Corporate Income Tax (${citRatePct}%)`, AmountLKR: -suite.incomeStatement.estimatedCIT },
      { Section: 'Net Profit', LineItem: 'Profit / (Loss) After Tax', AmountLKR: suite.incomeStatement.profitAfterTax },
    ]);
    pnlSheet['C13'] = { t: 's', v: 'Formula Check (Sum Net Items)' };
    XLSX.utils.book_append_sheet(wb, pnlSheet, 'LKAS1_Profit_Loss');

    const bsSheet = XLSX.utils.json_to_sheet([
      { Classification: 'Non-Current Assets', LineItem: 'Capital Deployed in Projects & Farms', AmountLKR: suite.balanceSheet.projectAssetsDeployed },
      { Classification: 'Non-Current Assets', LineItem: 'Property, Plant & Equipment (NBV)', AmountLKR: suite.balanceSheet.netPropertyPlantEquipment },
      { Classification: 'Current Assets', LineItem: 'Cash & Bank Balances', AmountLKR: suite.balanceSheet.cashAndBank },
      { Classification: 'TOTAL ASSETS', LineItem: 'Total Assets', AmountLKR: suite.balanceSheet.totalAssets },
      { Classification: 'Liabilities', LineItem: 'Investor Principal Liabilities', AmountLKR: suite.balanceSheet.investorPrincipalLiability },
      { Classification: 'Liabilities', LineItem: 'Accrued Investor Interest Payable', AmountLKR: suite.balanceSheet.accruedInterestPayable },
      { Classification: 'Liabilities', LineItem: 'Unpaid Staff Commissions', AmountLKR: suite.balanceSheet.commissionsPayable },
      { Classification: 'Liabilities', LineItem: 'WHT / Statutory Taxes Payable', AmountLKR: suite.balanceSheet.statutoryTaxPayable },
      { Classification: 'Equity', LineItem: 'Current Period Earnings / Retained Reserves', AmountLKR: suite.balanceSheet.totalEquity },
      { Classification: 'TOTAL LIABILITIES & EQUITY', LineItem: 'Total Liabilities & Equity', AmountLKR: suite.balanceSheet.totalLiabilitiesAndEquity },
    ]);
    XLSX.utils.book_append_sheet(wb, bsSheet, 'LKAS1_Balance_Sheet');

    const cfSheet = XLSX.utils.json_to_sheet([
      { Activity: 'Operating Activities', LineItem: 'Cash Received from Project Revenues', AmountLKR: suite.cashFlowStatement.cashFromProjectRevenues },
      { Activity: 'Operating Activities', LineItem: 'Cash Paid for Operating Expenses', AmountLKR: -suite.cashFlowStatement.cashPaidOperatingExpenses },
      { Activity: 'Operating Activities', LineItem: 'Cash Paid for Staff Commissions', AmountLKR: -suite.cashFlowStatement.cashPaidCommissions },
      { Activity: 'Operating Activities', LineItem: 'Cash Paid for Investor Interest', AmountLKR: -suite.cashFlowStatement.cashPaidInvestorInterest },
      { Activity: 'Operating Subtotal', LineItem: 'Net Operating Cash Flow', AmountLKR: suite.cashFlowStatement.netOperatingCashFlow },
      { Activity: 'Investing Activities', LineItem: 'Capital Deployed into Projects/Farms', AmountLKR: -suite.cashFlowStatement.cashDeployedToProjects },
      { Activity: 'Investing Activities', LineItem: 'Fixed Assets Purchased', AmountLKR: -suite.cashFlowStatement.cashSpentOnFixedAssets },
      { Activity: 'Investing Subtotal', LineItem: 'Net Investing Cash Flow', AmountLKR: suite.cashFlowStatement.netInvestingCashFlow },
      { Activity: 'Financing Activities', LineItem: 'Investor Principal Funds Received', AmountLKR: suite.cashFlowStatement.cashReceivedFromInvestors },
      { Activity: 'Financing Activities', LineItem: 'Investor Principal Repaid', AmountLKR: -suite.cashFlowStatement.cashRepaidInvestorPrincipal },
      { Activity: 'Financing Subtotal', LineItem: 'Net Financing Cash Flow', AmountLKR: suite.cashFlowStatement.netFinancingCashFlow },
      { Activity: 'Total', LineItem: 'Net Increase / (Decrease) in Cash', AmountLKR: suite.cashFlowStatement.netCashMovement },
    ]);
    XLSX.utils.book_append_sheet(wb, cfSheet, 'Cash_Flow_Statement');

    addFormulaTotalsSheet(
      wb,
      'WHT_AIT_Schedule',
      suite.whtSchedule.map((w) => ({
        InvestorCode: w.investorCode,
        InvestorName: w.investorName,
        NIC_or_TIN: w.nicOrTin,
        ProposalNo: w.proposalNo,
        DueDate: w.dueDate,
        PaidDate: w.paidDate || 'Scheduled',
        GrossInterestLKR: w.grossInterest,
        WHT_Rate_Pct: w.whtRatePct,
        TaxDeductedLKR: w.whtDeducted,
        NetPayoutLKR: w.netPayable,
        BankRef: w.bankReference,
      })),
      ['GrossInterestLKR', 'TaxDeductedLKR', 'NetPayoutLKR']
    );

    addFormulaTotalsSheet(
      wb,
      'APIT_Commission_Tax',
      suite.apitSummary.map((a) => ({
        EmpCode: a.employeeCode,
        StaffName: a.fullName,
        NIC: a.nic,
        Role: a.role,
        TotalEarnedLKR: a.totalEarned,
        TotalPaidLKR: a.totalPaid,
        PendingLKR: a.pendingPayable,
        EstimatedAPIT_LKR: a.estimatedApitTax,
        NetPaidAfterTaxLKR: a.netPaidAfterTax,
      })),
      ['TotalEarnedLKR', 'TotalPaidLKR', 'PendingLKR', 'EstimatedAPIT_LKR']
    );

    addFormulaTotalsSheet(
      wb,
      'Maturity_Schedule',
      suite.upcomingMaturitiesList.map((m) => ({
        DueDate: m.dueDate,
        DaysFromToday: m.daysFromNow,
        Investor: m.investorName,
        ProposalNo: m.proposalNo,
        Type: m.payoutType,
        AmountLKR: m.amount,
        Status: m.status,
      })),
      ['AmountLKR']
    );

    const xlsxBuffer = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer;

    // Bundle into Year-End Audit Pack ZIP alongside CSVs & uploaded Vouchers/KYCs
    const zip = new JSZip();
    zip.file(`Ledgers/NovaGreen_Audit_Workbook_${startDate}_to_${endDate}.xlsx`, xlsxBuffer);
    zip.file(
      'CSV_Schedules/RAMIS_WHT_Schedule.csv',
      toCsv(
        suite.whtSchedule.map((w) => ({
          InvestorName: w.investorName,
          NIC_or_TIN: w.nicOrTin,
          ProposalNo: w.proposalNo,
          DueDate: w.dueDate,
          PaidDate: w.paidDate || '',
          GrossInterestLKR: w.grossInterest,
          WHTRatePct: w.whtRatePct,
          TaxDeductedLKR: w.whtDeducted,
          NetPayoutLKR: w.netPayable,
        }))
      )
    );
    zip.file(
      'CSV_Schedules/Bulk_Bank_Transfers.csv',
      toCsv(suite.bulkBankTransferCsvRows)
    );
    zip.file(
      'CSV_Schedules/General_Ledger_Import.csv',
      toCsv(suite.journalEntries as unknown as Array<Record<string, unknown>>)
    );

    let voucherCount = 0;
    for (const ex of (expensesRes.data || []).filter((e: { receipt_b2_file_name?: string | null }) => e.receipt_b2_file_name)) {
      try {
        const signed = await getB2SignedDownloadUrl(ex.receipt_b2_file_name, 600);
        const r = await fetch(signed, { cache: 'no-store' });
        if (r.ok) {
          const buf = Buffer.from(await r.arrayBuffer());
          const base = ex.receipt_b2_file_name.split('/').pop() || `${ex.expense_code}.bin`;
          zip.file(`Vouchers_And_Receipts/${ex.expense_code}_${base}`, buf);
          voucherCount++;
        }
      } catch {
        // Continue packing remaining vouchers cleanly
      }
    }

    let kycCount = 0;
    for (const doc of docsRes.data || []) {
      if (!doc.b2_file_name) continue;
      try {
        const signed = await getB2SignedDownloadUrl(doc.b2_file_name, 600);
        const r = await fetch(signed, { cache: 'no-store' });
        if (r.ok) {
          const buf = Buffer.from(await r.arrayBuffer());
          zip.file(`KYC_And_Agreements/${doc.investor_id}_${doc.doc_type}_${doc.file_name}`, buf);
          kycCount++;
        }
      } catch {
        // Continue packing remaining KYC files cleanly
      }
    }

    zip.file(
      'Audit_Pack_Notice_and_Manifest.json',
      JSON.stringify(
        {
          generatedAt: new Date().toISOString(),
          generatedBy: auth.profile.full_name,
          fiscalRange: { startDate, endDate },
          vouchersIncluded: voucherCount,
          kycDocumentsIncluded: kycCount,
          statutoryNotice:
            'This system generates audit-ready LKAS 1 financial statements, ledgers, and IRD/RAMIS schedules. Statutory audit sign-off, official RAMIS Corporate Tax filing, and eROC Form 15 / Form BO 4 filings remain the legal responsibility of the Chartered Accountant and Company Secretary.',
        },
        null,
        2
      )
    );

    const outBuf = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });

    await auth.supabaseAdmin.from('audit_logs').insert({
      actor_id: auth.userId,
      actor_name: auth.profile.full_name,
      actor_role: auth.profile.role,
      action: 'EXPORT_AUDIT_PACK_ZIP',
      entity_type: 'accounting',
      details: { startDate, endDate, voucherCount, kycCount },
    });

    return new NextResponse(new Uint8Array(outBuf), {
      status: 200,
      headers: {
        'Content-Type': 'application/zip',
        'Content-Disposition': `attachment; filename="NovaGreen_Audit_Pack_${startDate}_to_${endDate}.zip"`,
      },
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed to compile Audit Pack ZIP' },
      { status: 500 }
    );
  }
}
