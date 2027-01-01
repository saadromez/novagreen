'use client';

import React, { useEffect, useMemo, useState } from 'react';
import {
  FileText,
  Plus,
  CheckCircle2,
  XCircle,
  RotateCcw,
  Eye,
  Upload,
  Download,
  Clock,
  X,
  Search,
  AlertTriangle,
  Trash2,
} from 'lucide-react';
import {
  DEFAULT_TERMINATION_POLICY,
  calculateEarlyTermination,
  calculateProposalPreview,
  canPerform,
  findDuplicateInvestor,
  formatLKR,
  formatNameWithInitials,
  matchesInvestorQuery,
  matchesProposalQuery,
  numberToWordsLKR,
  resolveProposalAgreementNo,
  resolveProposalCommissionTiers,
  ROLE_LABELS,
  type AgreementCustomFields,
  type CommissionTierAllocation,
  type DocType,
  type InvestmentPaymentKind,
  type InvestmentPaymentRecord,
  type Investor,
  type PaymentSettlementMethod,
  type PayoutFrequency,
  type Proposal,
  type ProposalStatus,
  type TerminationPolicyConfig,
  type TerminationSettlementRecord,
  summarizeProposalPayments,
  DISTRICT_BY_CODE,
  SRI_LANKA_DISTRICTS,
  SRI_LANKA_DISTRICT_SINHALA,
  DEFAULT_PROPOSAL_SMS_PREFS,
  resolveProposalSmsPref,
  type ProposalSmsPrefs,
  type ProposalSmsPrefValue,
} from '@novagreen/shared';
import { useApp } from '@/components/AppProvider';
import { getSupabaseBrowser } from '@/lib/supabase';
import {
  allocateAgreementNumberForProposal,
  loadAgreementNumberState,
  saveAgreementCustomFields,
  saveCustomAgreementNumber,
  saveProposalSmsPref,
} from '@/lib/agreementNumbering';
import {
  exportBrandedPdf,
  exportMultiSheetExcel,
  exportNGZAgreementSchedulePdf,
  exportNGZProposalPdf,
  exportOfficialLegalReceiptPdf,
  exportTerminationSettlementPdf,
} from '@/lib/exports';
import { optimizeUploadFileToWebp } from '@/lib/imageWebp';
import { executeAdminDelete } from '@/lib/adminDelete';
import { ReceiptPreviewModal, useReceiptPreview } from '@/components/ReceiptPreviewModal';
import { prefetchSignedDocUrls } from '@/lib/docPreviewCache';
import { InfoTip } from '@/components/InfoTip';

const STATUS_BADGE: Record<ProposalStatus, string> = {
  draft: 'bg-slate-100 text-slate-700',
  pending_branch: 'bg-amber-100 text-amber-800',
  pending_region: 'bg-orange-100 text-orange-800',
  pending_zone: 'bg-blue-100 text-blue-800',
  pending_admin: 'bg-purple-100 text-purple-800',
  returned: 'bg-rose-100 text-rose-700',
  approved: 'bg-lime-100 text-lime-900',
  rejected: 'bg-red-100 text-red-800',
};

function applyCustomDocumentName(file: File, customName?: string): File {
  const trimmed = customName?.trim();
  if (!trimmed) return file;
  const dotIdx = file.name.lastIndexOf('.');
  const ext = dotIdx > 0 ? file.name.slice(dotIdx) : '';
  const hasExt = /\.[a-z0-9]{2,5}$/i.test(trimmed);
  const finalName = hasExt ? trimmed : `${trimmed}${ext}`;
  return new File([file], finalName, { type: file.type, lastModified: file.lastModified });
}

export function ProposalsView({ searchQuery }: { searchQuery: string }) {
  const {
    currentUser,
    permissions,
    hierarchyScope,
    proposals,
    investors,
    investorDocuments,
    plans,
    users,
    branches,
    regions,
    zones,
    payouts,
    commissions,
    refreshAll,
    apiFetch,
  } = useApp();

  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [showCreate, setShowCreate] = useState(false);
  const [createStep, setCreateStep] = useState<1 | 2 | 3>(1);
  const [selectedProposal, setSelectedProposal] = useState<Proposal | null>(null);
  const [remarks, setRemarks] = useState('');
  const [approvalDocs, setApprovalDocs] = useState<
    Array<{ docType: DocType; label: string; file: File; customName?: string }>
  >([]);
  const [detailDocCustomName, setDetailDocCustomName] = useState('');
  const [attachingScanned, setAttachingScanned] = useState(false);
  const { previewTarget, openPreview, closePreview } = useReceiptPreview();
  const [docUrlMap, setDocUrlMap] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [modalError, setModalError] = useState<string | null>(null);
  const [agreementMap, setAgreementMap] = useState<Record<string, string>>({});
  const [customFieldsMap, setCustomFieldsMap] = useState<Record<string, Partial<AgreementCustomFields>>>({});
  const [terminationPolicy, setTerminationPolicy] = useState<TerminationPolicyConfig>(DEFAULT_TERMINATION_POLICY);
  const [terminatedMap, setTerminatedMap] = useState<Record<string, TerminationSettlementRecord>>({});
  const [paymentsMap, setPaymentsMap] = useState<Record<string, InvestmentPaymentRecord[]>>({});
  const [smsPrefsMap, setSmsPrefsMap] = useState<Record<string, ProposalSmsPrefValue>>({});
  const [createSmsPrefs, setCreateSmsPrefs] = useState<ProposalSmsPrefs>({ ...DEFAULT_PROPOSAL_SMS_PREFS });
  const [agreementDistrict, setAgreementDistrict] = useState('');
  const [agreementTown, setAgreementTown] = useState('');
  const [actionSendSms, setActionSendSms] = useState(true);

  // Investment Capital Payment (Full / Partial) & Handover Recorder State
  const [showPayBox, setShowPayBox] = useState(false);
  const [payKind, setPayKind] = useState<InvestmentPaymentKind>('investment_capital');
  const [payAmount, setPayAmount] = useState('');
  const [payMethod, setPayMethod] = useState<PaymentSettlementMethod>('Cash');
  const [payRef, setPayRef] = useState('');
  const [payNotes, setPayNotes] = useState('');
  const [paySendSms, setPaySendSms] = useState(true);
  const [payBusy, setPayBusy] = useState(false);

  // Custom Highlighted Agreement Editor State
  const [showAgrEditor, setShowAgrEditor] = useState(false);
  const [agrDraft, setAgrDraft] = useState<Partial<AgreementCustomFields>>({});

  // Terminate / Cancel Modal State
  const [showTerminateBox, setShowTerminateBox] = useState(false);
  const [termReason, setTermReason] = useState('');
  const [termPenaltyPct, setTermPenaltyPct] = useState<number>(25);
  const [termAdminFee, setTermAdminFee] = useState<number>(5000);

  // Admin Approval Commission Customization State
  const [commissionAllocations, setCommissionAllocations] = useState<CommissionTierAllocation[]>([]);

  const selectedCommissionResolution = useMemo(() => {
    if (!selectedProposal) return null;
    return resolveProposalCommissionTiers({
      proposal: selectedProposal,
      users,
      branches,
      regions,
      zones,
    });
  }, [selectedProposal, users, branches, regions, zones]);

  useEffect(() => {
    if (!selectedCommissionResolution) {
      setCommissionAllocations([]);
      return;
    }
    setCommissionAllocations(selectedCommissionResolution.tiers);
  }, [selectedProposal?.id, selectedCommissionResolution]);

  useEffect(() => {
    if (!selectedProposal) return;
    const relDocs = investorDocuments.filter(
      (d) =>
        (d.investor_id === selectedProposal.investor_id || d.proposal_id === selectedProposal.id) &&
        !d.file_name.startsWith('[PAYOUT_RECEIPT:')
    );
    const missingDocs = relDocs.filter((doc) => !docUrlMap[doc.id]);
    if (missingDocs.length === 0) return;

    void prefetchSignedDocUrls(
      apiFetch,
      missingDocs.map((doc) => ({
        fileName: doc.b2_file_name,
        isPdf: doc.mime_type === 'application/pdf' || /\.pdf(\?|$)/i.test(doc.file_name),
      }))
    ).then((resolvedMap) => {
      const updates: Record<string, string> = {};
      for (const doc of missingDocs) {
        const key = doc.b2_file_name.replace(/^\/+/, '');
        const hit = resolvedMap[doc.b2_file_name] || resolvedMap[key];
        if (hit?.url) updates[doc.id] = hit.url;
      }
      if (Object.keys(updates).length > 0) {
        setDocUrlMap((prev) => ({ ...prev, ...updates }));
      }
    });
  }, [selectedProposal, investorDocuments, docUrlMap, apiFetch]);

  useEffect(() => {
    loadAgreementNumberState(getSupabaseBrowser())
      .then((st) => {
        setAgreementMap(st.agreementMap);
        setCustomFieldsMap(st.customFieldsMap);
        setTerminationPolicy(st.terminationPolicy);
        setTerminatedMap(st.terminatedMap);
        setPaymentsMap(st.paymentsMap || {});
        setSmsPrefsMap(st.smsPrefsMap || {});
        setTermPenaltyPct(st.terminationPolicy.defaultPenaltyPct);
        setTermAdminFee(st.terminationPolicy.adminFeeLkr);
      })
      .catch(() => {});
  }, [proposals.length]);

  useEffect(() => {
    if (!selectedProposal) return;
    const pref = smsPrefsMap[selectedProposal.id];
    setActionSendSms(
      resolveProposalSmsPref(
        pref,
        selectedProposal.status === 'draft' || selectedProposal.status === 'returned' ? 'onCreate' : 'onApproval'
      )
    );
    setPaySendSms(resolveProposalSmsPref(pref, 'onPayouts'));
  }, [selectedProposal?.id, selectedProposal?.status, smsPrefsMap]);

  const ensureAgreementNoForProposal = async (p: Proposal): Promise<string> => {
    if (agreementMap[p.id]) return agreementMap[p.id];
    const br = branches.find((b) => b.id === p.branch_id);
    const allocated = await allocateAgreementNumberForProposal(getSupabaseBrowser(), {
      proposalId: p.id,
      startDate: p.start_date,
      branchCode: br?.code || null,
    });
    setAgreementMap((prev) => ({ ...prev, [p.id]: allocated }));
    return allocated;
  };

  const openAgreementCustomizer = async (p: Proposal) => {
    const inv = investors.find((i) => i.id === p.investor_id);
    const planObj = plans.find((pl) => pl.id === p.plan_id);
    const agrNo = await ensureAgreementNoForProposal(p);
    const saved = customFieldsMap[p.id] || {};
    const totalInt =
      Number(p.principal_amount) * (Number(p.annual_interest_rate) / 100) * (Number(p.tenure_months) / 12);
    const defaultMonthly = totalInt / Math.max(1, Number(p.tenure_months));

    setAgrDraft({
      agreementNo: saved.agreementNo || agrNo,
      planName: saved.planName || planObj?.name || 'Privilege Plan 01',
      investorName: saved.investorName || inv?.full_name || 'Investor',
      nameWithInitials: saved.nameWithInitials || formatNameWithInitials(inv?.full_name),
      address: saved.address || inv?.residential_address || 'N/A',
      nicOrPassport: saved.nicOrPassport || inv?.nic_or_passport || 'N/A',
      beneficiaryText:
        saved.beneficiaryText ||
        `${inv?.nominee_name || '—'} (NIC - ${inv?.nominee_nic || '—'})`,
      startDate: saved.startDate || p.start_date,
      maturityDate: saved.maturityDate || p.maturity_date,
      principalAmount: saved.principalAmount ?? Number(p.principal_amount),
      cultivationTermLabel:
        saved.cultivationTermLabel || `${(Number(p.tenure_months) / 12).toFixed(1)} Year(s) (${p.tenure_months} Months)`,
      modeOfPayment: saved.modeOfPayment || p.payout_frequency.replace('_', ' ').toUpperCase(),
      endValue: saved.endValue ?? Number(p.principal_amount) + totalInt,
      monthlyIncome: saved.monthlyIncome ?? defaultMonthly,
      dueDayLabel: saved.dueDayLabel || `${p.start_date.slice(8, 10)} Day of The Month`,
      allocatedExtent: saved.allocatedExtent || 'Designated Nova Green Zest Estate Block',
      securityText:
        saved.securityText ||
        'Land as security will be provided based on total payment amount (as per Agreement Clauses 07–11).',
      arbitrationDistrict: saved.arbitrationDistrict || '',
      executionTown: saved.executionTown || 'Moratuwa',
    });
    setShowAgrEditor((v) => !v);
  };

  const scopedProposals = useMemo(
    () => proposals.filter((p) => hierarchyScope.canSeeProposal(p)),
    [proposals, hierarchyScope]
  );

  const scopedInvestors = useMemo(
    () => investors.filter((inv) => hierarchyScope.canSeeInvestor(inv, scopedProposals)),
    [investors, hierarchyScope, scopedProposals]
  );

  // Create form state
  const [investorMode, setInvestorMode] = useState<'existing' | 'new'>('existing');
  const [investorPickerSearch, setInvestorPickerSearch] = useState('');
  const [investorId, setInvestorId] = useState<string>(scopedInvestors[0]?.id || '');
  const [newInv, setNewInv] = useState({
    full_name: '',
    nic_or_passport: '',
    dob: '',
    phone: '',
    email: '',
    residential_address: '',
    occupation: '',
    nominee_name: '',
    nominee_nic: '',
    nominee_relationship: '',
    bank_name: '',
    bank_branch: '',
    bank_account_no: '',
    bank_account_holder: '',
  });
  const [initPayStatus, setInitPayStatus] = useState<'not_paid' | 'part' | 'full'>('not_paid');
  const [initPayAmount, setInitPayAmount] = useState('');
  const [initPayMethod, setInitPayMethod] = useState<PaymentSettlementMethod>('Cash');
  const [initPayRef, setInitPayRef] = useState('');
  const [kycFiles, setKycFiles] = useState<
    Array<{
      docType: DocType;
      label?: string;
      tag?: 'DRIVING_LICENSE' | 'SIGNATURE';
      file: File;
      customName?: string;
      replaceDocId?: string;
    }>
  >([]);
  const [showRedoExistingKyc, setShowRedoExistingKyc] = useState(false);

  const [planId, setPlanId] = useState<string>(plans[0]?.id || '');
  const [principalAmount, setPrincipalAmount] = useState<number>(1000000);
  const [annualRate, setAnnualRate] = useState<number>(plans[0]?.annual_interest_rate || 18);
  const [tenureMonths, setTenureMonths] = useState<number>(plans[0]?.default_tenure_months || 12);
  const [payoutFrequency, setPayoutFrequency] = useState<PayoutFrequency>('monthly');
  const [mutualNote, setMutualNote] = useState('');
  const [startDate, setStartDate] = useState(new Date().toISOString().slice(0, 10));
  const [createOriginatorId, setCreateOriginatorId] = useState<string>('');
  const [createProposalNo, setCreateProposalNo] = useState<string>('');
  const [createAgreementNo, setCreateAgreementNo] = useState<string>('');
  const [reassignBusy, setReassignBusy] = useState(false);

  const ROLE_SHORT_LABELS: Record<string, string> = {
    bdo: 'BDO',
    branch_manager: 'BM',
    regional_manager: 'RM',
    zonal_manager: 'ZM',
    sales_director: 'Sales Director',
    finance_officer: 'Finance',
    super_admin: 'Super Admin',
  };

  const selectableOriginators = useMemo(() => {
    const order: Record<string, number> = {
      bdo: 1,
      branch_manager: 2,
      regional_manager: 3,
      zonal_manager: 4,
      sales_director: 5,
      finance_officer: 6,
      super_admin: 7,
    };
    return [...users]
      .filter((u) => u.is_active !== false)
      .sort((a, b) => (order[a.role] ?? 9) - (order[b.role] ?? 9) || a.full_name.localeCompare(b.full_name));
  }, [users]);

  const formatStaffOptionLabel = (u: { full_name: string; role: string; employee_code?: string | null; branch_id?: string | null }) => {
    const roleTag = ROLE_SHORT_LABELS[u.role] || u.role.toUpperCase();
    const brName = branches.find((b) => b.id === u.branch_id)?.name;
    const extras = [u.employee_code, brName].filter(Boolean).join(' • ');
    return `${u.full_name} — ${roleTag}${extras ? ` (${extras})` : ''}`;
  };

  const selectedPlan = useMemo(() => plans.find((p) => p.id === planId), [plans, planId]);

  const existingInvestorKycDocs = useMemo(() => {
    if (investorMode !== 'existing' || !investorId) return [];
    return investorDocuments
      .filter((d) => d.investor_id === investorId && !d.file_name.startsWith('[PAYOUT_RECEIPT:'))
      .sort((a, b) => (a.created_at || '').localeCompare(b.created_at || ''));
  }, [investorMode, investorId, investorDocuments]);

  useEffect(() => {
    setShowRedoExistingKyc(false);
    setKycFiles([]);
  }, [investorId, investorMode]);

  const filteredPickerInvestors = useMemo(() => {
    const q = investorPickerSearch.trim();
    if (!q) return scopedInvestors.slice(0, 80);
    return scopedInvestors
      .filter((inv) => matchesInvestorQuery(inv, q, { proposals: scopedProposals, agreementMap }))
      .slice(0, 80);
  }, [scopedInvestors, investorPickerSearch, scopedProposals, agreementMap]);

  const duplicateInvestorMatch = useMemo(
    () =>
      findDuplicateInvestor(scopedInvestors, {
        fullName: newInv.full_name,
        nicOrPassport: newInv.nic_or_passport,
      }),
    [scopedInvestors, newInv.full_name, newInv.nic_or_passport]
  );

  useEffect(() => {
    if ((!investorId || !scopedInvestors.some((i) => i.id === investorId)) && scopedInvestors.length > 0) {
      setInvestorId(scopedInvestors[0].id);
    } else if (scopedInvestors.length === 0 && investorId) {
      setInvestorId('');
    }
  }, [investorId, scopedInvestors]);

  useEffect(() => {
    if (!planId && plans.length > 0) {
      setPlanId(plans[0].id);
      setAnnualRate(plans[0].annual_interest_rate);
      setTenureMonths(plans[0].default_tenure_months);
    }
  }, [planId, plans]);

  const preview = useMemo(
    () =>
      calculateProposalPreview({
        principalAmount: Number(principalAmount || 0),
        annualInterestRate: Number(annualRate || 0),
        tenureMonths: Number(tenureMonths || 12),
        payoutFrequency,
        bdoPct: selectedPlan?.bdo_commission_pct ?? 9.0,
        bmPct: selectedPlan?.bm_commission_pct ?? 3.5,
        rmPct: selectedPlan?.rm_commission_pct ?? 1.5,
        zmPct: selectedPlan?.zm_commission_pct ?? 1.0,
      }),
    [principalAmount, annualRate, tenureMonths, payoutFrequency, selectedPlan]
  );

  const todayIso = new Date().toISOString().slice(0, 10);

  const filteredProposals = useMemo(() => {
    return scopedProposals.filter((p) => {
      const isTerminated = Boolean(terminatedMap[p.id]);
      const isOngoing = p.status === 'approved' && !isTerminated && p.maturity_date >= todayIso;
      const isMatured = p.status === 'approved' && !isTerminated && p.maturity_date < todayIso;

      if (statusFilter === 'ongoing' && !isOngoing) return false;
      else if (statusFilter === 'terminated' && !isTerminated) return false;
      else if (statusFilter === 'matured' && !isMatured) return false;
      else if (statusFilter === 'pending_all' && !p.status.startsWith('pending')) return false;
      else if (
        statusFilter !== 'all' &&
        statusFilter !== 'ongoing' &&
        statusFilter !== 'terminated' &&
        statusFilter !== 'matured' &&
        statusFilter !== 'pending_all' &&
        p.status !== statusFilter
      ) {
        return false;
      }

      if (searchQuery) {
        const inv = investors.find((i) => i.id === p.investor_id);
        const pl = plans.find((x) => x.id === p.plan_id);
        return matchesProposalQuery(p, searchQuery, {
          investor: inv,
          agreementMap,
          planName: pl?.name,
        });
      }
      return true;
    });
  }, [scopedProposals, terminatedMap, todayIso, statusFilter, searchQuery, investors, plans, agreementMap]);

  const canActOnProposal = (p: Proposal): { canApprove: boolean; canReject: boolean } => {
    if (p.status === 'approved' || p.status === 'rejected') return { canApprove: false, canReject: false };
    const isAdmin = hierarchyScope.isAdmin || canPerform(permissions, 'proposals', 'approve_admin');
    return {
      canApprove: isAdmin,
      canReject: isAdmin && canPerform(permissions, 'proposals', 'reject'),
    };
  };

  const handlePlanChange = (nextPlanId: string) => {
    setPlanId(nextPlanId);
    const pl = plans.find((x) => x.id === nextPlanId);
    if (pl) {
      setAnnualRate(pl.annual_interest_rate);
      setTenureMonths(pl.default_tenure_months);
    }
  };

  const handleCreateProposal = async (e?: React.FormEvent, saveAsDraft = false) => {
    e?.preventDefault();
    if (!currentUser) return;
    setBusy(true);
    setFeedback(null);
    setModalError(null);

    try {
      let targetInvestorId = investorId;
      if (investorMode === 'existing' && !targetInvestorId) {
        throw new Error('Please select a registered investor (or switch to + New Investor).');
      }
      if (investorMode === 'new') {
        if (
          !newInv.full_name.trim() ||
          !newInv.nic_or_passport.trim() ||
          !newInv.phone.trim() ||
          !newInv.residential_address.trim()
        ) {
          throw new Error('Full Legal Name, NIC / ID, Mobile Phone, and Residential Address are required.');
        }
        if (duplicateInvestorMatch) {
          throw new Error(duplicateInvestorMatch.message);
        }
      }

      const matDateObj = new Date(startDate);
      matDateObj.setMonth(matDateObj.getMonth() + Number(tenureMonths || 12));
      const maturityDate = matDateObj.toISOString().slice(0, 10);

      const yy = String(new Date().getFullYear()).slice(-2);
      const nextPropSeq = proposals.length + 101;
      const defaultPropNo = `NGZ${yy}P${String(nextPropSeq).padStart(7, '0')}`;
      const propNo = createProposalNo.trim() || defaultPropNo;
      if (proposals.some((p) => p.proposal_no.trim().toLowerCase() === propNo.toLowerCase())) {
        throw new Error(`Proposal Number "${propNo}" is already in use. Please enter a unique Proposal Number.`);
      }
      const initialStatus: ProposalStatus = saveAsDraft ? 'draft' : 'pending_admin';

      const sb = getSupabaseBrowser();

      const originator =
        (createOriginatorId ? users.find((u) => u.id === createOriginatorId) : null) || currentUser;

      let targetInvestorName = newInv.full_name;
      let targetInvestorPhone = newInv.phone;

      if (investorMode === 'new') {
        const { data: existingRows } = await sb
          .from('investors')
          .select('id, investor_code, full_name, nic_or_passport, phone, residential_address');
        const liveDup = findDuplicateInvestor((existingRows as Investor[]) || investors, {
          fullName: newInv.full_name,
          nicOrPassport: newInv.nic_or_passport,
        });
        if (liveDup) {
          throw new Error(liveDup.message);
        }

        const invCode = `INV-${new Date().getFullYear()}-${Math.floor(1000 + Math.random() * 9000)}`;
        const { data: invData, error: invErr } = await sb
          .from('investors')
          .insert({
            investor_code: invCode,
            full_name: newInv.full_name.trim(),
            nic_or_passport: newInv.nic_or_passport.trim(),
            dob: newInv.dob.trim() || null,
            phone: newInv.phone.trim(),
            email: newInv.email.trim() || null,
            residential_address: newInv.residential_address.trim(),
            occupation: newInv.occupation.trim() || null,
            nominee_name: newInv.nominee_name.trim() || null,
            nominee_nic: newInv.nominee_nic.trim() || null,
            nominee_relationship: newInv.nominee_relationship.trim() || null,
            bank_name: newInv.bank_name.trim() || null,
            bank_branch: newInv.bank_branch.trim() || null,
            bank_account_no: newInv.bank_account_no.trim() || null,
            bank_account_holder: newInv.bank_account_holder.trim() || null,
            assigned_bdo_id: originator.id,
            branch_id: originator.branch_id || currentUser.branch_id || null,
            created_by: currentUser.id,
          })
          .select()
          .single();

        if (invErr || !invData) throw new Error(invErr?.message || 'Failed to register investor');
        targetInvestorId = invData.id;

        if (createSmsPrefs.onCreate && newInv.phone) {
          apiFetch('/api/sms/send', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              triggerEvent: 'client_created',
              templateId: 'client_welcome',
              recipients: [{ phone: newInv.phone, name: newInv.full_name }],
              vars: { fullName: newInv.full_name, investorCode: invCode },
              entityId: invData.id,
              isAutoTrigger: true,
            }),
          }).catch(() => {});
        }
      } else {
        const existingInv = investors.find((i) => i.id === targetInvestorId);
        targetInvestorName = existingInv?.full_name || 'Valued Investor';
        targetInvestorPhone = existingInv?.phone || '';
      }

      const originBranchId = originator.branch_id || null;
      const submitterBranch = branches.find((b) => b.id === originBranchId);
      const resolvedRegionId = originator.region_id || submitterBranch?.region_id || null;
      const submitterRegion = regions.find((r) => r.id === resolvedRegionId);
      const resolvedZoneId = originator.zone_id || submitterRegion?.zone_id || null;

      const { data: propData, error: propErr } = await sb
        .from('proposals')
        .insert({
          proposal_no: propNo,
          investor_id: targetInvestorId,
          plan_id: planId || null,
          submitted_by: currentUser.id,
          bdo_id: originator.id,
          branch_id: originBranchId,
          region_id: resolvedRegionId,
          zone_id: resolvedZoneId,
          principal_amount: Number(principalAmount),
          annual_interest_rate: Number(annualRate),
          tenure_months: Number(tenureMonths),
          payout_frequency: payoutFrequency,
          mutual_terms_note: mutualNote || null,
          start_date: startDate,
          maturity_date: maturityDate,
          approval_mode: 'direct_to_admin',
          status: initialStatus,
          bdo_commission_pct: selectedPlan?.bdo_commission_pct ?? 9.0,
          bm_commission_pct: selectedPlan?.bm_commission_pct ?? 3.5,
          rm_commission_pct: selectedPlan?.rm_commission_pct ?? 1.5,
          zm_commission_pct: selectedPlan?.zm_commission_pct ?? 1.0,
        })
        .select()
        .single();

      if (propErr || !propData) throw new Error(propErr?.message || 'Failed to create proposal');

      const customAgrInput = createAgreementNo.trim();
      const allocatedAgrNo = customAgrInput
        ? await saveCustomAgreementNumber(sb, propData.id, customAgrInput)
            .then((savedNo) => {
              setAgreementMap((prev) => ({ ...prev, [propData.id]: savedNo }));
              return savedNo;
            })
            .catch(() => '')
        : await ensureAgreementNoForProposal(propData as Proposal).catch(() => '');

      try {
        const nextPrefs = await saveProposalSmsPref(sb, propData.id, createSmsPrefs);
        setSmsPrefsMap(nextPrefs);
      } catch {}

      const effectiveDistrict = agreementDistrict.trim();
      const effectiveTown = agreementTown.trim();
      if (effectiveDistrict || effectiveTown) {
        try {
          const nextCustom = await saveAgreementCustomFields(sb, propData.id, {
            ...(effectiveDistrict ? { arbitrationDistrict: effectiveDistrict } : {}),
            ...(effectiveTown ? { executionTown: effectiveTown } : {}),
          });
          setCustomFieldsMap(nextCustom);
        } catch {}
      }

      // Record optional Part or Full Payment received at Proposal creation via /api/proposals/payments
      const paidNowNum =
        initPayStatus === 'full'
          ? Number(principalAmount || 0)
          : initPayStatus === 'part'
          ? Number(initPayAmount || 0)
          : 0;
      if (initPayStatus !== 'not_paid' && paidNowNum > 0) {
        try {
          await apiFetch('/api/proposals/payments', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              action: 'record',
              proposalId: propData.id,
              paymentKind: 'investment_capital',
              amount: paidNowNum,
              paymentMethod: initPayMethod,
              referenceNo: initPayRef.trim() || undefined,
              notes: initPayStatus === 'full' ? 'Full investment payment at proposal' : 'Part investment payment at proposal',
              sendSms: createSmsPrefs.onInitialPayment,
            }),
          });
        } catch {}
      }

      // Save attached KYC documents (auto-converted to WebP for images)
      for (const item of kycFiles) {
        const renamedFile = applyCustomDocumentName(item.file, item.customName);
        const preparedFile = await optimizeUploadFileToWebp(renamedFile);
        const fd = new FormData();
        fd.append('file', preparedFile);
        fd.append('category', 'kyc');
        fd.append('entityId', targetInvestorId);
        fd.append('docType', item.docType);
        const upRes = await apiFetch('/api/storage/upload', { method: 'POST', body: fd });
        const upJson = await upRes.json();
        if (!upRes.ok) {
          throw new Error(upJson.error || `Could not save ${item.label || item.docType} attachment`);
        }
        const rawDisplayName = item.customName?.trim()
          ? renamedFile.name.replace(/\.[^/.]+$/, '') +
            (upJson.mimeType === 'image/webp'
              ? '.webp'
              : renamedFile.name.includes('.')
              ? renamedFile.name.slice(renamedFile.name.lastIndexOf('.'))
              : '')
          : upJson.originalName;
        const storedName = item.tag ? `[${item.tag}] ${rawDisplayName}` : rawDisplayName;
        const { error: docErr } = await sb.from('investor_documents').insert({
          investor_id: targetInvestorId,
          proposal_id: propData.id,
          doc_type: item.docType,
          file_name: storedName,
          b2_file_id: upJson.fileId,
          b2_file_name: upJson.fileName,
          b2_bucket: upJson.bucketName,
          mime_type: upJson.mimeType,
          file_size: upJson.contentLength,
          uploaded_by: currentUser.id,
        });
        if (docErr) {
          throw new Error(docErr.message || 'Could not record saved document metadata');
        }
        if (item.replaceDocId) {
          await apiFetch('/api/admin/delete', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ entityType: 'investor_document', id: item.replaceDocId }),
          }).catch(() => {});
        }
      }

      apiFetch('/api/notifications/approval-email', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          eventType: 'proposal_submitted',
          title: `New Investment Proposal ${propNo}`,
          referenceNo: propNo,
          investorOrVendor: targetInvestorName,
          amount: Number(principalAmount),
          documentName: kycFiles.map((k) => `${k.label || k.docType}: ${k.file.name}`).join(', ') || undefined,
          notes: `Plan: ${selectedPlan?.name || 'Custom'}`,
          sendSms: createSmsPrefs.onCreate,
        }),
      }).catch(() => {});

      await refreshAll();
      setShowCreate(false);
      setCreateStep(1);
      setCreateSmsPrefs({ ...DEFAULT_PROPOSAL_SMS_PREFS });
      setAgreementDistrict('');
      setAgreementTown('');
      setKycFiles([]);
      setModalError(null);
      setFeedback(
        `Proposal ${propNo}${allocatedAgrNo ? ` (Agreement ${allocatedAgrNo})` : ''} submitted${createSmsPrefs.onCreate ? ' & SMS notifications queued!' : ' (creation SMS skipped).'}`
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to create proposal';
      setModalError(msg);
      setFeedback(msg);
    } finally {
      setBusy(false);
    }
  };

  const saveProposalAttachment = async (
    proposal: Proposal,
    docType: DocType,
    file: File,
    customName?: string
  ): Promise<string> => {
    const renamedFile = applyCustomDocumentName(file, customName);
    const preparedFile = await optimizeUploadFileToWebp(renamedFile);
    const fd = new FormData();
    fd.append('file', preparedFile);
    fd.append('category', 'kyc');
    fd.append('entityId', proposal.investor_id);
    fd.append('docType', docType);

    const upRes = await apiFetch('/api/storage/upload', { method: 'POST', body: fd });
    const upJson = await upRes.json();
    if (!upRes.ok) {
      throw new Error(upJson.error || `Could not save ${renamedFile.name}`);
    }

    const displayName = customName?.trim()
      ? renamedFile.name.replace(/\.[^/.]+$/, '') +
        (upJson.mimeType === 'image/webp'
          ? '.webp'
          : renamedFile.name.includes('.')
          ? renamedFile.name.slice(renamedFile.name.lastIndexOf('.'))
          : '')
      : upJson.originalName;

    const sb = getSupabaseBrowser();
    const { error } = await sb.from('investor_documents').insert({
      investor_id: proposal.investor_id,
      proposal_id: proposal.id,
      doc_type: docType,
      file_name: displayName,
      b2_file_id: upJson.fileId,
      b2_file_name: upJson.fileName,
      b2_bucket: upJson.bucketName,
      mime_type: upJson.mimeType,
      file_size: upJson.contentLength,
      uploaded_by: currentUser?.id || null,
    });
    if (error) throw new Error(error.message);
    return displayName;
  };

  const handleAttachScannedAgreement = async (
    proposal: Proposal,
    docType: DocType,
    file: File,
    customName?: string
  ) => {
    setAttachingScanned(true);
    setModalError(null);
    try {
      const savedName = await saveProposalAttachment(proposal, docType, file, customName);
      setDetailDocCustomName('');
      await refreshAll();
      setFeedback(`Attached document (${savedName}) to ${proposal.proposal_no}.`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to save scanned document';
      setModalError(msg);
    } finally {
      setAttachingScanned(false);
    }
  };

  const handleWorkflowAction = async (
    proposal: Proposal,
    action: 'submit' | 'approve' | 'return' | 'reject'
  ) => {
    if ((action === 'return' || action === 'reject') && !remarks.trim()) {
      setModalError('Please enter remarks before returning or rejecting a proposal.');
      return;
    }
    setBusy(true);
    setFeedback(null);
    setModalError(null);
    try {
      if ((action === 'approve' || action === 'submit') && approvalDocs.length > 0) {
        for (const item of approvalDocs) {
          await saveProposalAttachment(proposal, item.docType, item.file, item.customName);
        }
      }

      const isAdminApprove =
        action === 'approve' && canPerform(permissions, 'proposals', 'approve_admin');
      const res = await apiFetch('/api/proposals/action', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          proposalId: proposal.id,
          action,
          remarks,
          sendSms: actionSendSms,
          ...(isAdminApprove && commissionAllocations.length > 0
            ? {
                commissionAllocations: commissionAllocations.map((c) => ({
                  tier: c.tier,
                  include: c.include,
                  staffId: c.staffId,
                  ratePct: Number(c.ratePct || 0),
                })),
              }
            : {}),
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Action failed');

      await refreshAll();
      setSelectedProposal(null);
      setRemarks('');
      setApprovalDocs([]);
      setModalError(null);
      setFeedback(`Proposal ${proposal.proposal_no} -> ${json.status}`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Action failed';
      setModalError(msg);
      setFeedback(msg);
    } finally {
      setBusy(false);
    }
  };

  const handleOpenSignedDoc = async (b2FileName: string, title = 'Document Preview', subtitle?: string) => {
    await openPreview(b2FileName, title, subtitle);
  };

  const handleExportProposals = (type: 'pdf' | 'excel') => {
    const rows = filteredProposals.map((p) => {
      const inv = investors.find((i) => i.id === p.investor_id);
      const bdo = users.find((u) => u.id === p.bdo_id);
      const br = branches.find((b) => b.id === p.branch_id);
      return {
        ProposalNo: p.proposal_no,
        Investor: inv?.full_name || p.investor_id,
        NIC: inv?.nic_or_passport || '',
        Branch: br?.name || '',
        BDO: bdo?.full_name || '',
        PrincipalLKR: Number(p.principal_amount),
        RatePA: `${p.annual_interest_rate}%`,
        TenureMonths: p.tenure_months,
        Frequency: p.payout_frequency,
        Status: p.status,
        StartDate: p.start_date,
        MaturityDate: p.maturity_date,
      };
    });

    if (type === 'excel') {
      exportMultiSheetExcel([{ sheetName: 'Proposals', rows }], 'NovaGreen_Proposals_Report.xlsx');
    } else {
      exportBrandedPdf({
        title: 'Investment Proposals & Pipeline Report',
        subtitle: `Filter: ${statusFilter.toUpperCase()}`,
        summaryCards: [
          { label: 'Total Proposals', value: String(filteredProposals.length) },
          {
            label: 'Total Principal',
            value: formatLKR(filteredProposals.reduce((s, p) => s + Number(p.principal_amount), 0), true),
          },
          {
            label: 'Approved Volume',
            value: formatLKR(
              filteredProposals
                .filter((p) => p.status === 'approved')
                .reduce((s, p) => s + Number(p.principal_amount), 0),
              true
            ),
          },
        ],
        columns: ['Proposal No', 'Investor', 'Branch', 'BDO', 'Principal (Rs.)', 'Rate', 'Tenure', 'Frequency', 'Status'],
        rows: rows.map((r) => [
          r.ProposalNo,
          r.Investor,
          r.Branch,
          r.BDO,
          formatLKR(r.PrincipalLKR),
          r.RatePA,
          `${r.TenureMonths}M`,
          r.Frequency,
          r.Status,
        ]),
        filename: 'NovaGreen_Proposals_Report.pdf',
      });
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <h1 className="text-2xl font-bold text-slate-900">Proposals</h1>
          <InfoTip text="Create, review, and approve investment proposals and legal agreements." />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {canPerform(permissions, 'proposals', 'export') && (
            <>
              <button
                onClick={() => handleExportProposals('excel')}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" /> Excel
              </button>
              <button
                onClick={() => handleExportProposals('pdf')}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer"
              >
                <FileText className="w-3.5 h-3.5" /> PDF
              </button>
            </>
          )}
          {canPerform(permissions, 'proposals', 'create') && (
            <button
              onClick={() => {
                setCreateStep(1);
                setModalError(null);
                setKycFiles([]);
                const yyInit = String(new Date().getFullYear()).slice(-2);
                setCreateProposalNo(`NGZ${yyInit}P${String(proposals.length + 101).padStart(7, '0')}`);
                setCreateAgreementNo('');
                setShowCreate(true);
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#0D4A1F] hover:bg-[#083615] text-[#C4E344] font-bold text-sm shadow-xs cursor-pointer"
            >
              <Plus className="w-4 h-4" /> New Proposal
            </button>
          )}
        </div>
      </div>

      {feedback && (
        <div className="p-3.5 rounded-xl bg-[#0D4A1F] text-[#C4E344] text-sm font-medium flex items-center justify-between">
          <span>{feedback}</span>
          <button onClick={() => setFeedback(null)} className="text-white/70 hover:text-white">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Lifecycle & Status Tabs */}
      <div className="flex flex-wrap items-center gap-2">
        {[
          { id: 'all', label: 'All Deals', count: scopedProposals.length },
          {
            id: 'ongoing',
            label: 'Ongoing / Active',
            count: scopedProposals.filter((p) => p.status === 'approved' && !terminatedMap[p.id] && p.maturity_date >= todayIso).length,
          },
          {
            id: 'pending_all',
            label: 'Pending Approval',
            count: scopedProposals.filter((p) => p.status.startsWith('pending')).length,
          },
          {
            id: 'returned',
            label: 'Returned (Re-do)',
            count: scopedProposals.filter((p) => p.status === 'returned').length,
          },
          {
            id: 'terminated',
            label: 'Terminated',
            count: scopedProposals.filter((p) => Boolean(terminatedMap[p.id])).length,
          },
          {
            id: 'matured',
            label: 'Matured / Old',
            count: scopedProposals.filter((p) => p.status === 'approved' && !terminatedMap[p.id] && p.maturity_date < todayIso).length,
          },
          {
            id: 'rejected',
            label: 'Rejected / Canceled',
            count: scopedProposals.filter((p) => p.status === 'rejected').length,
          },
          {
            id: 'draft',
            label: 'Drafts',
            count: scopedProposals.filter((p) => p.status === 'draft').length,
          },
        ].map((tab) => (
          <button
            key={tab.id}
            onClick={() => setStatusFilter(tab.id)}
            className={`px-3.5 py-1.5 rounded-xl text-xs font-semibold transition cursor-pointer inline-flex items-center gap-1.5 ${
              statusFilter === tab.id
                ? 'bg-[#0D4A1F] text-[#C4E344]'
                : 'bg-white border border-slate-200 text-slate-600 hover:text-slate-900'
            }`}
          >
            <span>{tab.label}</span>
            <span
              className={`px-1.5 py-0.5 rounded-md text-[10px] font-bold ${
                statusFilter === tab.id ? 'bg-white/15 text-[#C4E344]' : 'bg-slate-100 text-slate-600'
              }`}
            >
              {tab.count}
            </span>
          </button>
        ))}
      </div>

      {/* Proposals Table */}
      <div className="bg-white rounded-2xl border border-slate-200/80 shadow-sm overflow-x-auto">
        <table className="w-full text-sm text-left">
          <thead>
            <tr className="text-xs uppercase text-slate-400 border-b border-slate-100 bg-slate-50/50">
              <th className="py-3 px-4">Proposal No</th>
              <th className="py-3 px-4">Investor</th>
              <th className="py-3 px-4">Branch / BDO</th>
              <th className="py-3 px-4">Principal &amp; Paid</th>
              <th className="py-3 px-4">Terms</th>
              <th className="py-3 px-4">Status</th>
              <th className="py-3 px-4 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {filteredProposals.map((p) => {
              const inv = investors.find((i) => i.id === p.investor_id);
              const bdo = users.find((u) => u.id === p.bdo_id);
              const br = branches.find((b) => b.id === p.branch_id);
              const { canApprove } = canActOnProposal(p);
              const termRec = terminatedMap[p.id];
              const agrNo = agreementMap[p.id];
              const paySummary = summarizeProposalPayments(Number(p.principal_amount), paymentsMap[p.id]);
              const propRowDocs = investorDocuments.filter(
                (d) =>
                  (d.investor_id === p.investor_id || d.proposal_id === p.id) &&
                  !d.file_name.startsWith('[PAYOUT_RECEIPT:')
              );
              const sigDocCount = propRowDocs.filter((d) =>
                /^\[(SIGNATURE_INVESTOR|SIGNATURE_BDO|SIGNATURE_MANAGER|SIGNATURE)\]/i.test(d.file_name)
              ).length;
              const signedDocCount = propRowDocs.filter(
                (d) =>
                  d.doc_type === 'signed_agreement' ||
                  /^\[(ADMIN_SEALED_PROPOSAL|ADMIN_SEALED_AGREEMENT|ZM_RM_SIGNED_PROPOSAL|INVESTOR_SIGNED_PROPOSAL|INVESTOR_SIGNED_AGREEMENT|SIGNED_PROPOSAL)\]/i.test(
                    d.file_name
                  )
              ).length;
              const kycDocCount = propRowDocs.length - sigDocCount - signedDocCount;
              return (
                <tr key={p.id} className="hover:bg-slate-50/70">
                  <td className="py-3.5 px-4">
                    <div className="font-semibold text-slate-900">{p.proposal_no}</div>
                    {agrNo && (
                      <div className="text-[10px] font-mono text-emerald-700 font-semibold">{agrNo}</div>
                    )}
                  </td>
                  <td className="py-3.5 px-4">
                    <div className="font-medium text-slate-900">{inv?.full_name || 'Investor'}</div>
                    <div className="text-xs text-slate-400">{inv?.nic_or_passport}</div>
                  </td>
                  <td className="py-3.5 px-4">
                    <div className="text-slate-800">{br?.name || 'Head Office'}</div>
                    <div className="text-xs text-slate-400">BDO: {bdo?.full_name || 'Direct'}</div>
                  </td>
                  <td className="py-3.5 px-4">
                    <div className="font-bold text-slate-900">{formatLKR(p.principal_amount)}</div>
                    {p.status === 'approved' && (
                      <div className="text-[10.5px] font-semibold mt-0.5">
                        {paySummary.isFullyPaid ? (
                          <span className="text-emerald-700">Paid 100%</span>
                        ) : paySummary.totalCapitalPaid > 0 ? (
                          <span className="text-amber-700">
                            Paid {formatLKR(paySummary.totalCapitalPaid)} • Due {formatLKR(paySummary.balanceDue)}
                          </span>
                        ) : (
                          <span className="text-rose-600">Unpaid / Pending Payment</span>
                        )}
                      </div>
                    )}
                  </td>
                  <td className="py-3.5 px-4 text-xs text-slate-600">
                    <div>{p.annual_interest_rate}% p.a. • {p.tenure_months} Months</div>
                    <div className="capitalize text-slate-400">{p.payout_frequency.replace('_', ' ')}</div>
                  </td>
                  <td className="py-3.5 px-4">
                    {termRec ? (
                      <span className="px-2.5 py-1 rounded-full text-xs font-semibold bg-rose-100 text-rose-800">
                        Terminated (Penalty {termRec.penaltyPct}%)
                      </span>
                    ) : (
                      <span className={`px-2.5 py-1 rounded-full text-xs font-semibold ${STATUS_BADGE[p.status]}`}>
                        {p.status.replace('_', ' ')}
                      </span>
                    )}
                    <div className="flex flex-wrap items-center gap-1 mt-1.5">
                      {propRowDocs.length > 0 ? (
                        <>
                          {kycDocCount > 0 && (
                            <span className="px-1.5 py-0.5 rounded bg-emerald-50 border border-emerald-200 text-emerald-800 text-[10px] font-bold">
                              {kycDocCount} KYC
                            </span>
                          )}
                          {sigDocCount > 0 && (
                            <span className="px-1.5 py-0.5 rounded bg-indigo-50 border border-indigo-200 text-indigo-800 text-[10px] font-bold">
                              {sigDocCount} Sig{sigDocCount > 1 ? 's' : ''}
                            </span>
                          )}
                          {signedDocCount > 0 && (
                            <span className="px-1.5 py-0.5 rounded bg-amber-50 border border-amber-200 text-amber-800 text-[10px] font-bold">
                              {signedDocCount} Signed Doc
                            </span>
                          )}
                        </>
                      ) : (
                        <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-500 text-[10px] font-semibold">
                          No Docs Yet
                        </span>
                      )}
                    </div>
                  </td>
                  <td className="py-3.5 px-4 text-right whitespace-nowrap">
                    <div className="inline-flex items-center gap-1.5">
                      <button
                        onClick={() => {
                          setSelectedProposal(p);
                          setRemarks('');
                          setApprovalDocs([]);
                          setModalError(null);
                        }}
                        className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                          canApprove
                            ? 'bg-[#0D4A1F] text-[#C4E344] hover:bg-[#083615]'
                            : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                        }`}
                      >
                        <Eye className="w-3.5 h-3.5" /> {canApprove ? 'Review / Approve' : 'View'}
                      </button>
                      {(currentUser?.role === 'super_admin' || canPerform(permissions, 'proposals', 'approve_admin')) && (
                        <button
                          type="button"
                          title={`Delete ${p.proposal_no}`}
                          onClick={async () => {
                            const res = await executeAdminDelete(apiFetch, {
                              entityType: 'proposal',
                              id: p.id,
                              label: `Deal / Proposal ${p.proposal_no}`,
                              warning:
                                'Any generated payout schedule, commissions, and approval history for this proposal will also be permanently deleted.',
                            });
                            if (res.error) {
                              setFeedback(`Error: ${res.error}`);
                            } else if (res.deleted) {
                              if (selectedProposal?.id === p.id) setSelectedProposal(null);
                              setFeedback(`Deleted proposal ${p.proposal_no}`);
                              await refreshAll();
                            }
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700 text-xs font-bold cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              );
            })}
            {filteredProposals.length === 0 && (
              <tr>
                <td colSpan={7} className="py-10 text-center text-slate-400 text-sm">
                  No proposals match the current filter.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {/* CREATE PROPOSAL MODAL — 3-STEP WIZARD */}
      {showCreate && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-2xl max-w-4xl w-full max-h-[92vh] overflow-y-auto shadow-2xl border border-[#E2E8F0]">
            <div className="px-6 py-4 bg-[#0D4A1F] text-white sticky top-0 z-10 space-y-3">
              <div className="flex items-center justify-between">
                <div>
                  <div className="text-[11px] font-extrabold tracking-wider text-[#C4E344] uppercase">
                    Step {createStep} of 3 • New Investment Proposal (නව ආයෝජන යෝජනාව)
                  </div>
                  <h2 className="text-lg font-bold">
                    {createStep === 1
                      ? 'Investor Bio-Data & Identity KYC Documents (ආයෝජක විස්තර සහ හැඳුනුම්පත්)'
                      : createStep === 2
                        ? 'Investment Plan, Principal & Payout Terms (ආයෝජන සැලසුම සහ ගෙවීම් කොන්දේසි)'
                        : 'Review Summary & Submit for Approval (සමාලෝචනය සහ ඉදිරිපත් කිරීම)'}
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setShowCreate(false);
                    setCreateStep(1);
                    setModalError(null);
                  }}
                  className="text-emerald-200 hover:text-white cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {/* Step Indicator */}
              <div className="grid grid-cols-3 gap-2">
                {[
                  { n: 1, title: '1. Investor & KYC (ආයෝජක)' },
                  { n: 2, title: '2. Plan & Terms (සැලසුම)' },
                  { n: 3, title: '3. Review & Submit (ඉදිරිපත්)' },
                ].map((s) => (
                  <div key={s.n} className="space-y-1">
                    <div
                      className={`h-1.5 rounded-full transition-colors ${
                        createStep >= s.n ? 'bg-[#C4E344]' : 'bg-white/20'
                      }`}
                    />
                    <div
                      className={`text-[10px] font-bold ${
                        createStep >= s.n ? 'text-[#C4E344]' : 'text-emerald-200/70'
                      }`}
                    >
                      {s.title}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <form onSubmit={handleCreateProposal} className="p-6 space-y-5">
              {modalError && (
                <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs font-bold text-rose-800 flex items-center justify-between gap-2">
                  <span>{modalError}</span>
                  <button type="button" onClick={() => setModalError(null)} className="text-rose-600 cursor-pointer">
                    <X className="w-4 h-4" />
                  </button>
                </div>
              )}

              {/* STEP 1: INVESTOR & KYC */}
              {createStep === 1 && (
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="font-bold text-[#0D4A1F] text-sm uppercase tracking-wider">
                      Select Investor or Register New Bio-Data (ආයෝජකයා තෝරන්න / නව ලියාපදිංචිය)
                    </h3>
                    <div className="flex gap-2 bg-[#F1EFE2] p-1 rounded-xl text-xs">
                      <button
                        type="button"
                        onClick={() => setInvestorMode('existing')}
                        className={`px-3 py-1.5 rounded-lg font-bold cursor-pointer ${
                          investorMode === 'existing' ? 'bg-[#0D4A1F] text-[#C4E344]' : 'text-slate-600'
                        }`}
                      >
                        Existing Investor (පවතින)
                      </button>
                      <button
                        type="button"
                        onClick={() => setInvestorMode('new')}
                        className={`px-3 py-1.5 rounded-lg font-bold cursor-pointer ${
                          investorMode === 'new' ? 'bg-[#0D4A1F] text-[#C4E344]' : 'text-slate-600'
                        }`}
                      >
                        + New Investor (නව ආයෝජක)
                      </button>
                    </div>
                  </div>

                  {investorMode === 'existing' ? (
                    <div className="space-y-3 bg-[#F8FAFC] p-4 rounded-xl border border-[#E2E8F0]">
                      <div className="relative">
                        <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                        <input
                          type="text"
                          value={investorPickerSearch}
                          onChange={(e) => setInvestorPickerSearch(e.target.value)}
                          placeholder="Search investor by Name, NIC / Passport, Phone, Investor Code, or Agreement No..."
                          className="w-full rounded-xl border border-[#E2E8F0] bg-white pl-9 pr-8 py-2.5 text-sm focus:outline-none focus:border-[#0D4A1F]"
                        />
                        {investorPickerSearch && (
                          <button
                            type="button"
                            onClick={() => setInvestorPickerSearch('')}
                            className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                          >
                            <X className="w-4 h-4" />
                          </button>
                        )}
                      </div>

                      <div className="max-h-56 overflow-y-auto grid grid-cols-1 md:grid-cols-2 gap-2 pr-1">
                        {filteredPickerInvestors.map((inv) => {
                          const selected = investorId === inv.id;
                          const invPlansCount = scopedProposals.filter((pr) => pr.investor_id === inv.id).length;
                          return (
                            <button
                              key={inv.id}
                              type="button"
                              onClick={() => setInvestorId(inv.id)}
                              className={`text-left p-3 rounded-xl border transition cursor-pointer ${
                                selected
                                  ? 'bg-[#ECF6D5] border-[#0D4A1F] ring-1 ring-[#0D4A1F]'
                                  : 'bg-white border-slate-200 hover:border-[#0D4A1F]/60'
                              }`}
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span className="font-bold text-sm text-slate-900 truncate">{inv.full_name}</span>
                                <span className="shrink-0 px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-[#0D4A1F] text-[#C4E344]">
                                  {invPlansCount} Plan{invPlansCount === 1 ? '' : 's'}
                                </span>
                              </div>
                              <div className="text-xs text-slate-600 mt-0.5 truncate">
                                {inv.investor_code} • NIC: {inv.nic_or_passport} • {inv.phone}
                              </div>
                            </button>
                          );
                        })}
                        {filteredPickerInvestors.length === 0 && (
                          <div className="md:col-span-2 py-6 text-center text-xs text-slate-500 space-y-2">
                            <div>No investor matched &ldquo;{investorPickerSearch}&rdquo;.</div>
                            <button
                              type="button"
                              onClick={() => setInvestorMode('new')}
                              className="px-3 py-1.5 rounded-lg bg-[#0D4A1F] text-[#C4E344] font-bold cursor-pointer"
                            >
                              + Register New Investor
                            </button>
                          </div>
                        )}
                      </div>
                    </div>
                  ) : (
                    <div className="space-y-3">
                      <div className="bg-[#F8FAFC] p-4 rounded-xl border border-[#E2E8F0] space-y-3">
                        <div className="text-[11px] font-extrabold uppercase tracking-wide text-[#0D4A1F]">
                          01. Proposer Details (යෝජකයාගේ විස්තර)
                        </div>
                        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                          <label className="block">
                            <span className="text-[11px] font-semibold text-slate-600">Full Legal Name * <span className="text-slate-400 font-normal">(සම්පූර්ණ නම)</span></span>
                            <input
                              placeholder="e.g. Kasun Chamara Perera"
                              value={newInv.full_name}
                              onChange={(e) => setNewInv({ ...newInv, full_name: e.target.value })}
                              className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm"
                            />
                          </label>
                          <label className="block">
                            <span className="text-[11px] font-semibold text-slate-600">NIC / DL / Passport No * <span className="text-slate-400 font-normal">(හැඳුනුම්පත් අංකය)</span></span>
                            <input
                              placeholder="e.g. 882281234V"
                              value={newInv.nic_or_passport}
                              onChange={(e) => setNewInv({ ...newInv, nic_or_passport: e.target.value })}
                              className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm"
                            />
                          </label>
                          <label className="block">
                            <span className="text-[11px] font-semibold text-slate-600">Mobile Phone * <span className="text-slate-400 font-normal">(දුරකථන අංකය)</span></span>
                            <input
                              placeholder="e.g. 0771234567"
                              value={newInv.phone}
                              onChange={(e) => setNewInv({ ...newInv, phone: e.target.value })}
                              className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm"
                            />
                          </label>
                          <label className="block">
                            <span className="text-[11px] font-semibold text-slate-600">Date of Birth <span className="text-slate-400 font-normal">(උපන් දිනය)</span></span>
                            <input
                              type="date"
                              value={newInv.dob}
                              onChange={(e) => setNewInv({ ...newInv, dob: e.target.value })}
                              className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm"
                            />
                          </label>
                          <label className="block">
                            <span className="text-[11px] font-semibold text-slate-600">Occupation <span className="text-slate-400 font-normal">(රැකියාව)</span></span>
                            <input
                              placeholder="e.g. Business Owner"
                              value={newInv.occupation}
                              onChange={(e) => setNewInv({ ...newInv, occupation: e.target.value })}
                              className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm"
                            />
                          </label>
                          <label className="block">
                            <span className="text-[11px] font-semibold text-slate-600">Email Address <span className="text-slate-400 font-normal">(විද්‍යුත් තැපෑල)</span></span>
                            <input
                              placeholder="Optional email"
                              value={newInv.email}
                              onChange={(e) => setNewInv({ ...newInv, email: e.target.value })}
                              className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm"
                            />
                          </label>
                          <label className="block md:col-span-3">
                            <span className="text-[11px] font-semibold text-slate-600">Residential / Postal Address * <span className="text-slate-400 font-normal">(ස්ථිර පදිංචි ලිපිනය)</span></span>
                            <input
                              placeholder="Full postal address / සම්පූර්ණ ලිපිනය"
                              value={newInv.residential_address}
                              onChange={(e) => setNewInv({ ...newInv, residential_address: e.target.value })}
                              className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm"
                            />
                          </label>
                        </div>

                        <div className="pt-2 border-t border-slate-200/70 text-[11px] font-extrabold uppercase tracking-wide text-[#0D4A1F]">
                          02. Nominee Details (නම්කළ අයගේ / ප්‍රතිලාභියාගේ විස්තර)
                        </div>
                        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                          <label className="block">
                            <span className="text-[11px] font-semibold text-slate-600">Nominee Full Name <span className="text-slate-400 font-normal">(සම්පූර්ණ නම)</span></span>
                            <input
                              placeholder="Nominee full name"
                              value={newInv.nominee_name}
                              onChange={(e) => setNewInv({ ...newInv, nominee_name: e.target.value })}
                              className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm"
                            />
                          </label>
                          <label className="block">
                            <span className="text-[11px] font-semibold text-slate-600">Nominee NIC / DOB <span className="text-slate-400 font-normal">(හැඳුනුම්පත් අංකය)</span></span>
                            <input
                              placeholder="e.g. 905123456V"
                              value={newInv.nominee_nic}
                              onChange={(e) => setNewInv({ ...newInv, nominee_nic: e.target.value })}
                              className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm"
                            />
                          </label>
                          <label className="block">
                            <span className="text-[11px] font-semibold text-slate-600">Relationship <span className="text-slate-400 font-normal">(ඥාතිත්වය)</span></span>
                            <input
                              placeholder="e.g. Spouse / Child"
                              value={newInv.nominee_relationship}
                              onChange={(e) => setNewInv({ ...newInv, nominee_relationship: e.target.value })}
                              className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm"
                            />
                          </label>
                        </div>

                        <div className="pt-2 border-t border-slate-200/70 text-[11px] font-extrabold uppercase tracking-wide text-[#0D4A1F]">
                          04. Bank Details (බැංකු ගිණුම් විස්තර)
                        </div>
                        <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
                          <label className="block">
                            <span className="text-[11px] font-semibold text-slate-600">Account Holder Name <span className="text-slate-400 font-normal">(ගිණුම් හිමියා)</span></span>
                            <input
                              placeholder="Holder name"
                              value={newInv.bank_account_holder}
                              onChange={(e) => setNewInv({ ...newInv, bank_account_holder: e.target.value })}
                              className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm"
                            />
                          </label>
                          <label className="block">
                            <span className="text-[11px] font-semibold text-slate-600">Bank Name <span className="text-slate-400 font-normal">(බැංකුව)</span></span>
                            <input
                              placeholder="e.g. Commercial Bank"
                              value={newInv.bank_name}
                              onChange={(e) => setNewInv({ ...newInv, bank_name: e.target.value })}
                              className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm"
                            />
                          </label>
                          <label className="block">
                            <span className="text-[11px] font-semibold text-slate-600">Bank Branch <span className="text-slate-400 font-normal">(ශාඛාව)</span></span>
                            <input
                              placeholder="Branch name"
                              value={newInv.bank_branch}
                              onChange={(e) => setNewInv({ ...newInv, bank_branch: e.target.value })}
                              className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm"
                            />
                          </label>
                          <label className="block">
                            <span className="text-[11px] font-semibold text-slate-600">Bank Account No <span className="text-slate-400 font-normal">(ගිණුම් අංකය)</span></span>
                            <input
                              placeholder="Account number"
                              value={newInv.bank_account_no}
                              onChange={(e) => setNewInv({ ...newInv, bank_account_no: e.target.value })}
                              className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm"
                            />
                          </label>
                        </div>
                      </div>

                      {duplicateInvestorMatch && (
                        <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-300 text-xs text-rose-900 flex flex-wrap items-center justify-between gap-3">
                          <div className="flex items-start gap-2 flex-1 min-w-[220px]">
                            <AlertTriangle className="w-4 h-4 text-rose-700 shrink-0 mt-0.5" />
                            <div>
                              <div className="font-extrabold">Duplicate Investor Detected — Creation Blocked</div>
                              <div className="mt-0.5">{duplicateInvestorMatch.message}</div>
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              setInvestorMode('existing');
                              setInvestorId(duplicateInvestorMatch.investor.id);
                              setInvestorPickerSearch(duplicateInvestorMatch.investor.nic_or_passport);
                              setModalError(null);
                            }}
                            className="px-3.5 py-2 rounded-xl bg-[#0D4A1F] text-[#C4E344] font-extrabold cursor-pointer shrink-0"
                          >
                            Select Existing: {duplicateInvestorMatch.investor.full_name} →
                          </button>
                        </div>
                      )}
                    </div>
                  )}

                  {/* Existing Investor Auto-Loaded KYC (No re-upload needed unless Re-doing) */}
                  {investorMode === 'existing' && investorId && (
                    <div className="p-4 rounded-xl border border-emerald-200 bg-emerald-50/50 space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <div className="text-xs font-extrabold text-[#0D4A1F] flex items-center gap-2">
                            <span>Existing Investor KYC On File ({existingInvestorKycDocs.length})</span>
                            {existingInvestorKycDocs.length > 0 && (
                              <span className="px-2 py-0.5 rounded-full bg-[#0D4A1F] text-[#C4E344] text-[10px] font-bold">
                                Loaded from Earliest KYC ✓ No re-upload needed
                              </span>
                            )}
                          </div>
                          <p className="text-[11px] text-slate-600 mt-0.5">
                            {existingInvestorKycDocs.length > 0
                              ? 'Existing KYC documents are reused automatically for this deal. Only re-do if a document expired or needs correction.'
                              : 'No KYC documents are on file yet for this investor. You can upload them below if needed.'}
                          </p>
                        </div>
                        {existingInvestorKycDocs.length > 0 && (
                          <button
                            type="button"
                            onClick={() => setShowRedoExistingKyc((v) => !v)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-emerald-300 bg-white hover:bg-emerald-50 text-[#0D4A1F] text-xs font-bold cursor-pointer"
                          >
                            <RotateCcw className="w-3.5 h-3.5" />
                            {showRedoExistingKyc ? 'Hide KYC Uploader' : 'Re-do / Add KYC'}
                          </button>
                        )}
                      </div>

                      {existingInvestorKycDocs.length > 0 && (
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          {existingInvestorKycDocs.map((doc) => {
                            const label = doc.file_name.startsWith('[DRIVING_LICENSE]')
                              ? 'Driving License'
                              : doc.file_name.startsWith('[SIGNATURE]')
                              ? 'Investor Signature'
                              : doc.doc_type.replace(/_/g, ' ');
                            const cleanName = doc.file_name.replace(/^\[(DRIVING_LICENSE|SIGNATURE)\]\s*/i, '');
                            const queuedReplace = kycFiles.find((k) => k.replaceDocId === doc.id);
                            return (
                              <div
                                key={doc.id}
                                className="flex items-center justify-between gap-2 rounded-xl bg-white border border-slate-200 px-3 py-2 text-xs"
                              >
                                <div className="min-w-0">
                                  <div className="font-bold text-slate-900 capitalize">{label}</div>
                                  <div className="text-[11px] text-slate-500 truncate">{cleanName}</div>
                                  {doc.created_at && (
                                    <div className="text-[10px] text-slate-400">On file since {doc.created_at.slice(0, 10)}</div>
                                  )}
                                </div>
                                <label className="cursor-pointer shrink-0 inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-emerald-50 border border-slate-200 hover:border-emerald-300 text-[11px] font-bold text-[#0D4A1F]">
                                  <RotateCcw className="w-3 h-3" />
                                  {queuedReplace ? 'Redo Queued ✓' : 'Re-do'}
                                  <input
                                    type="file"
                                    accept="image/*,.pdf"
                                    className="hidden"
                                    onChange={(ev) => {
                                      const f = ev.target.files?.[0];
                                      if (f) {
                                        const tag = doc.file_name.startsWith('[DRIVING_LICENSE]')
                                          ? ('DRIVING_LICENSE' as const)
                                          : doc.file_name.startsWith('[SIGNATURE]')
                                          ? ('SIGNATURE' as const)
                                          : undefined;
                                        setKycFiles((prev) => [
                                          ...prev.filter((x) => x.replaceDocId !== doc.id),
                                          { docType: doc.doc_type, label, tag, file: f, replaceDocId: doc.id },
                                        ]);
                                        setShowRedoExistingKyc(true);
                                      }
                                      ev.target.value = '';
                                    }}
                                  />
                                </label>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  )}

                  {/* Full KYC & ID Upload Dropzone (Always shown for New Investor; shown for Existing when Re-doing or empty) */}
                  {(investorMode === 'new' || showRedoExistingKyc || existingInvestorKycDocs.length === 0 || kycFiles.length > 0) && (
                    <div className="p-4 rounded-xl border border-dashed border-[#0D4A1F]/40 bg-[#F8FAFC] space-y-3">
                      <div>
                        <span className="text-xs font-extrabold text-[#0D4A1F] flex items-center gap-1.5">
                          <Upload className="w-4 h-4" />{' '}
                          {investorMode === 'existing'
                            ? 'Upload Updated / Replacement KYC or New Signed Agreement (WebP / PDF)'
                            : 'Attach NIC, Driving License, Passport, Photo, Signature & Agreement (Auto WebP / PDF)'}
                        </span>
                        <p className="text-[11px] text-slate-500 mt-0.5">
                          Images automatically compress to WebP. Need to fix a blurry upload? Click <strong>Re-do</strong> on any file below.
                        </p>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        {(
                          [
                            { docType: 'nic_front' as DocType, label: 'NIC Front' },
                            { docType: 'nic_back' as DocType, label: 'NIC Back' },
                            { docType: 'other' as DocType, label: 'Driving License', tag: 'DRIVING_LICENSE' as const },
                            { docType: 'passport' as DocType, label: 'Passport' },
                            { docType: 'photo' as DocType, label: 'Investor Photo' },
                            { docType: 'other' as DocType, label: 'Investor Signature', tag: 'SIGNATURE' as const },
                            { docType: 'signed_agreement' as DocType, label: 'Signed Agreement' },
                          ]
                        ).map((opt) => (
                          <label
                            key={opt.label}
                            className="cursor-pointer px-3 py-1.5 rounded-lg bg-white border border-[#E2E8F0] hover:border-[#0D4A1F] text-xs font-bold text-[#0D4A1F]"
                          >
                            + {opt.label}
                            <input
                              type="file"
                              accept="image/*,.pdf"
                              className="hidden"
                              onChange={(ev) => {
                                const file = ev.target.files?.[0];
                                if (file) {
                                  setKycFiles((prev) => [
                                    ...prev,
                                    { docType: opt.docType, label: opt.label, tag: opt.tag, file },
                                  ]);
                                }
                                ev.target.value = '';
                              }}
                            />
                          </label>
                        ))}
                      </div>
                      {kycFiles.length > 0 && (
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
                          {kycFiles.map((k, idx) => (
                            <div
                              key={`${k.label}-${idx}`}
                              className="flex flex-col gap-1.5 rounded-xl bg-white border border-emerald-200 px-3 py-2 text-xs shadow-2xs"
                            >
                              <div className="flex items-center justify-between gap-2">
                                <div className="min-w-0">
                                  <div className="font-bold text-[#0D4A1F] flex items-center gap-1.5">
                                    <span>{k.label || k.docType.replace('_', ' ')}</span>
                                    {k.replaceDocId && (
                                      <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 text-[10px]">
                                        Replacing
                                      </span>
                                    )}
                                  </div>
                                  <div className="text-[11px] text-slate-500 truncate">{k.file.name}</div>
                                </div>
                                <div className="flex items-center gap-1.5 shrink-0">
                                  <label className="cursor-pointer inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-slate-100 hover:bg-emerald-50 border border-slate-200 text-[11px] font-bold text-[#0D4A1F]">
                                    <RotateCcw className="w-3 h-3" /> Re-do
                                    <input
                                      type="file"
                                      accept="image/*,.pdf"
                                      className="hidden"
                                      onChange={(ev) => {
                                        const newFile = ev.target.files?.[0];
                                        if (newFile) {
                                          setKycFiles((prev) =>
                                            prev.map((item, i) => (i === idx ? { ...item, file: newFile } : item))
                                          );
                                        }
                                        ev.target.value = '';
                                      }}
                                    />
                                  </label>
                                  <button
                                    type="button"
                                    title="Remove upload"
                                    onClick={() => setKycFiles((prev) => prev.filter((_, i) => i !== idx))}
                                    className="p-1 rounded-lg text-rose-600 hover:bg-rose-50 cursor-pointer"
                                  >
                                    <X className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              </div>
                              <input
                                type="text"
                                value={k.customName ?? ''}
                                onChange={(ev) => {
                                  const val = ev.target.value;
                                  setKycFiles((prev) =>
                                    prev.map((item, i) => (i === idx ? { ...item, customName: val } : item))
                                  );
                                }}
                                placeholder={`Custom document name (optional)`}
                                className="w-full rounded-lg border border-slate-200 px-2.5 py-1 text-[11px] text-slate-800 placeholder:text-slate-400 focus:border-[#0D4A1F] outline-none"
                              />
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* STEP 2: PLAN, PRINCIPAL & PAYOUT TERMS */}
              {createStep === 2 && (
                <div className="space-y-4">
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                    <div>
                      <label className="block text-xs font-semibold text-slate-500 mb-1">Investment Plan <span className="text-slate-400 font-normal">(ආයෝජන සැලසුම)</span></label>
                      <select
                        value={planId}
                        onChange={(e) => handlePlanChange(e.target.value)}
                        className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm bg-white"
                      >
                        <option value="">Custom Terms</option>
                        {plans.map((pl) => (
                          <option key={pl.id} value={pl.id}>
                            {pl.name} ({pl.annual_interest_rate}% p.a.)
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-500 mb-1">Principal Amount (Rs.) * <span className="text-slate-400 font-normal">(ආයෝජන මුදල)</span></label>
                      <input
                        type="number"
                        min={1000}
                        value={principalAmount}
                        onChange={(e) => setPrincipalAmount(Number(e.target.value))}
                        className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm font-bold text-[#0D4A1F]"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-500 mb-1">Annual Interest (% p.a.) <span className="text-slate-400 font-normal">(වාර්ෂික පොළිය %)</span></label>
                      <input
                        type="number"
                        step="0.1"
                        min={0}
                        value={annualRate}
                        onChange={(e) => setAnnualRate(Number(e.target.value))}
                        className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-500 mb-1">Tenure (Months) <span className="text-slate-400 font-normal">(කාලය - මාස)</span></label>
                      <input
                        type="number"
                        min={1}
                        value={tenureMonths}
                        onChange={(e) => setTenureMonths(Number(e.target.value))}
                        className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-500 mb-1">Payout Frequency <span className="text-slate-400 font-normal">(ගෙවීම් ක්‍රමය)</span></label>
                      <select
                        value={payoutFrequency}
                        onChange={(e) => setPayoutFrequency(e.target.value as PayoutFrequency)}
                        className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm bg-white"
                      >
                        <option value="monthly">Monthly Interest (මාසිකව)</option>
                        <option value="quarterly">Quarterly Interest (කාර්තුමය)</option>
                        <option value="bi_annual">Bi-Annual Interest (මාස 6කට වරක්)</option>
                        <option value="annual">Annual Interest (වාර්ෂිකව)</option>
                        <option value="at_maturity">At Maturity (කල් පිරීමේදී)</option>
                        <option value="mutual">Mutual Custom Agreement (අන්‍යෝන්‍ය ගිවිසුම)</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-500 mb-1">Start Date <span className="text-slate-400 font-normal">(ආරම්භක දිනය)</span></label>
                      <input
                        type="date"
                        value={startDate}
                        onChange={(e) => setStartDate(e.target.value)}
                        className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs"
                      />
                    </div>
                  </div>

                  {payoutFrequency === 'mutual' && (
                    <input
                      placeholder="Specify Mutual Payout Agreement Terms..."
                      value={mutualNote}
                      onChange={(e) => setMutualNote(e.target.value)}
                      className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm"
                    />
                  )}

                  {/* Live Commission & Return Preview */}
                  <div className="rounded-2xl bg-[#0D4A1F] text-white p-4 grid grid-cols-2 md:grid-cols-4 gap-4">
                    <div>
                      <div className="text-[11px] text-emerald-200">Total Interest ({tenureMonths}M)</div>
                      <div className="text-base font-bold text-[#C4E344]">{formatLKR(preview.totalInterest)}</div>
                      <div className="text-[11px] text-emerald-100">
                        {preview.installmentCount}x {formatLKR(preview.periodicInterestAmount, true)}
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-emerald-200">BDO + BM Commission</div>
                      <div className="text-base font-bold">{formatLKR(preview.bdoCommission + preview.bmCommission)}</div>
                      <div className="text-[11px] text-emerald-100">
                        BDO {selectedPlan?.bdo_commission_pct ?? 9}% + BM {selectedPlan?.bm_commission_pct ?? 3.5}%
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-emerald-200">Total Tier Commissions</div>
                      <div className="text-base font-bold text-amber-300">{formatLKR(preview.totalCommission)}</div>
                      <div className="text-[11px] text-emerald-100">Includes RM &amp; ZM overrides</div>
                    </div>
                    <div>
                      <div className="text-[11px] text-emerald-200">Net Capital to Project Pool</div>
                      <div className="text-base font-bold text-emerald-300">{formatLKR(preview.netCapitalForPool)}</div>
                      <div className="text-[11px] text-emerald-100">Deployable capital</div>
                    </div>
                  </div>

                  {/* Custom Proposal Number & Agreement Number (pre-filled / optional override for old or custom deals) */}
                  <div className="p-3.5 rounded-xl bg-blue-50/60 border border-blue-200 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <div className="text-xs font-extrabold uppercase text-blue-950">
                        Proposal Number &amp; Agreement Number (Editable / Custom)
                      </div>
                      <span className="text-[10.5px] font-semibold text-blue-700">
                        Optional Override
                      </span>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                      <label className="space-y-1">
                        <span className="font-semibold text-slate-700">Proposal Number</span>
                        <input
                          placeholder="Auto-generated if blank (e.g. NGZ26P0000105)"
                          value={createProposalNo}
                          onChange={(e) => setCreateProposalNo(e.target.value)}
                          className="w-full rounded-xl border border-blue-200 bg-white px-3.5 py-2 text-sm font-mono font-semibold text-slate-900"
                        />
                      </label>
                      <label className="space-y-1">
                        <span className="font-semibold text-slate-700">Agreement Number</span>
                        <input
                          placeholder="Leave blank for auto-sequence (e.g. NGZ-AGR-2026-0115)"
                          value={createAgreementNo}
                          onChange={(e) => setCreateAgreementNo(e.target.value)}
                          className="w-full rounded-xl border border-blue-200 bg-white px-3.5 py-2 text-sm font-mono font-semibold text-slate-900"
                        />
                      </label>
                    </div>
                    <div className="text-[11px] text-blue-900/75">
                      Edit these for old/migrated records or custom numbering. Leave Agreement Number blank to automatically assign the next number from Settings.
                    </div>
                  </div>

                  {/* Proposal Brought / Introduced By (BDO / BM / RM / ZM) — especially useful for old / head-office entered proposals */}
                  <div className="p-3.5 rounded-xl bg-amber-50/70 border border-amber-200 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <div className="text-xs font-extrabold uppercase text-amber-900">
                        Proposal Introduced / Brought By (BDO / BM / RM / ZM)
                      </div>
                      <span className="text-[10.5px] font-semibold text-amber-700">
                        Sets Advisor, Territory &amp; Commission Hierarchy
                      </span>
                    </div>
                    <select
                      value={createOriginatorId}
                      onChange={(e) => setCreateOriginatorId(e.target.value)}
                      className="w-full rounded-xl border border-amber-300 bg-white px-3.5 py-2 text-sm font-medium text-slate-800"
                    >
                      <option value="">
                        {currentUser
                          ? `Logged-in User (Default): ${formatStaffOptionLabel(currentUser)}`
                          : 'Logged-in User (Default)'}
                      </option>
                      {selectableOriginators
                        .filter((u) => u.id !== currentUser?.id)
                        .map((u) => (
                          <option key={u.id} value={u.id}>
                            {formatStaffOptionLabel(u)}
                          </option>
                        ))}
                    </select>
                    <div className="text-[11px] text-amber-900/80">
                      When entering an old or field proposal from Head Office, choose the exact BDO, Branch Manager (BM), Regional Manager (RM), or Zonal Manager (ZM) who brought the investor.
                    </div>
                  </div>

                  {/* Legal Agreement Location Details: Ratnapura is always included; optional 2nd district + Signed Town */}
                  <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
                    <div className="text-xs font-extrabold uppercase text-[#0D4A1F]">
                      Legal Agreement Location Details (Sinhala / English Supported)
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                      <label className="space-y-1">
                        <span className="font-semibold text-slate-700">2nd District (Clause 20 — Optional)</span>
                        <input
                          list="ngz-sri-lanka-districts"
                          placeholder="Leave blank if Ratnapura only (e.g. කොළඹ, මහනුවර, Colombo)"
                          value={agreementDistrict}
                          onChange={(e) => setAgreementDistrict(e.target.value)}
                          className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-sm"
                        />
                      </label>
                      <label className="space-y-1">
                        <span className="font-semibold text-slate-700">Signed Town / Place (Execution Clause)</span>
                        <input
                          placeholder="Default: මොරටුව (Sinhala or English, e.g. බලංගොඩ, මහනුවර)"
                          value={agreementTown}
                          onChange={(e) => setAgreementTown(e.target.value)}
                          className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-sm"
                        />
                      </label>
                    </div>
                    <datalist id="ngz-sri-lanka-districts">
                      {SRI_LANKA_DISTRICTS.filter((d) => d.name.toLowerCase() !== 'ratnapura').map((d) => {
                        const si = SRI_LANKA_DISTRICT_SINHALA[d.name.toLowerCase()];
                        return <option key={d.code} value={si || d.name} label={`${si || d.name} (${d.name})`} />;
                      })}
                    </datalist>
                    <div className="text-[11px] text-slate-500">
                      <strong>රත්නපුර දිස්ත්‍රික්කයේ</strong> is always included. Leave 2nd District blank for Ratnapura investors, or select/type a 2nd district in Sinhala or English to print <strong>රත්නපුර දිස්ත්‍රික්කයේ හෝ [2nd District] දිස්ත්‍රික්කයේ</strong>.
                    </div>
                  </div>

                  {/* 05. Optional Investment Payment Received at Proposal */}
                  <div className="p-4 rounded-xl bg-emerald-50/70 border border-emerald-200 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <div className="text-xs font-extrabold uppercase text-[#0D4A1F]">
                          05. Investment Payment at Proposal (Optional)
                        </div>
                        <div className="text-[11px] text-slate-600">
                          Record if the investor paid part or full amount now (auto-populates Pre-Sign Proposal &amp; sends accurate Receipt SMS).
                        </div>
                      </div>
                      <div className="flex gap-1.5">
                        {(
                          [
                            { id: 'not_paid' as const, label: 'Not Paid Yet' },
                            { id: 'part' as const, label: 'Part Payment' },
                            { id: 'full' as const, label: 'Full Payment' },
                          ]
                        ).map((opt) => (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => {
                              setInitPayStatus(opt.id);
                              if (opt.id === 'full') setInitPayAmount(String(principalAmount));
                              if (opt.id === 'not_paid') setInitPayAmount('');
                            }}
                            className={`px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer border ${
                              initPayStatus === opt.id
                                ? 'bg-[#0D4A1F] text-[#C4E344] border-[#0D4A1F]'
                                : 'bg-white text-slate-700 border-slate-200'
                            }`}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    {initPayStatus !== 'not_paid' && (
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                        <label className="space-y-1">
                          <span className="font-semibold text-slate-700">Amount Received Now (Rs.)</span>
                          <input
                            type="number"
                            value={initPayStatus === 'full' ? principalAmount : initPayAmount}
                            disabled={initPayStatus === 'full'}
                            onChange={(e) => setInitPayAmount(e.target.value)}
                            placeholder="e.g. 100000"
                            className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-bold disabled:bg-slate-100"
                          />
                        </label>
                        <label className="space-y-1">
                          <span className="font-semibold text-slate-700">Payment Method</span>
                          <select
                            value={initPayMethod}
                            onChange={(e) => setInitPayMethod(e.target.value as PaymentSettlementMethod)}
                            className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm"
                          >
                            <option value="Cash">Cash</option>
                            <option value="Bank Transfer">Bank Transfer</option>
                            <option value="Cheque">Cheque</option>
                            <option value="Other">Other</option>
                          </select>
                        </label>
                        <label className="space-y-1">
                          <span className="font-semibold text-slate-700">Cheque / Bank Slip Ref</span>
                          <input
                            value={initPayRef}
                            onChange={(e) => setInitPayRef(e.target.value)}
                            placeholder="Optional reference no"
                            className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm"
                          />
                        </label>
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* STEP 3: REVIEW SUMMARY & SUBMIT */}
              {createStep === 3 && (
                <div className="space-y-4">
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                    <div className="p-4 rounded-xl bg-[#F8FAFC] border border-[#E2E8F0] space-y-1.5">
                      <div className="font-extrabold uppercase text-[#0D4A1F]">Investor Bio-Data</div>
                      {investorMode === 'existing' ? (() => {
                        const invObj = investors.find((i) => i.id === investorId);
                        return (
                          <>
                            <div className="text-sm font-bold text-slate-900">{invObj?.full_name || '—'}</div>
                            <div>Code: {invObj?.investor_code} • ID: {invObj?.nic_or_passport}</div>
                            <div>Phone: {invObj?.phone} • {invObj?.residential_address}</div>
                          </>
                        );
                      })() : (
                        <>
                          <div className="text-sm font-bold text-slate-900">{newInv.full_name} (New Investor)</div>
                          <div>ID: {newInv.nic_or_passport} • Phone: {newInv.phone}</div>
                          <div>Address: {newInv.residential_address}</div>
                        </>
                      )}
                      <div className="pt-1 font-semibold text-[#0D4A1F]">
                        KYC Attachments Ready: {kycFiles.length} file(s)
                      </div>
                    </div>

                    <div className="p-4 rounded-xl bg-[#F8FAFC] border border-[#E2E8F0] space-y-1.5">
                      <div className="font-extrabold uppercase text-[#0D4A1F]">Plan &amp; Investment Summary</div>
                      <div className="text-lg font-extrabold text-[#0D4A1F]">{formatLKR(principalAmount)}</div>
                      <div>
                        Plan: <strong>{selectedPlan?.name || 'Custom Terms'}</strong> ({annualRate}% p.a. • {tenureMonths} Months)
                      </div>
                      <div className="capitalize">
                        Payout: {payoutFrequency.replace('_', ' ')} • Start: {startDate}
                      </div>
                      <div className="text-emerald-700 font-bold">
                        Total Benefit Interest: {formatLKR(preview.totalInterest)} • Net Pool: {formatLKR(preview.netCapitalForPool)}
                      </div>
                    </div>
                  </div>

                  <div className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/80 space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <div className="text-xs font-extrabold text-slate-900">
                          SMS Notifications for this Deal (Choose Each Individually)
                        </div>
                        <div className="text-[11px] text-slate-500">
                          Tick only the alerts you want sent — ideal for entering historical/past deals without sending old SMS.
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setCreateSmsPrefs({ onCreate: true, onInitialPayment: true, onApproval: true, onPayouts: true })}
                          className="px-2.5 py-1 rounded-lg bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-[11px] font-bold text-[#0D4A1F] cursor-pointer"
                        >
                          All On
                        </button>
                        <button
                          type="button"
                          onClick={() => setCreateSmsPrefs({ onCreate: false, onInitialPayment: false, onApproval: false, onPayouts: false })}
                          className="px-2.5 py-1 rounded-lg bg-amber-50 hover:bg-amber-100 border border-amber-200 text-[11px] font-bold text-amber-900 cursor-pointer"
                        >
                          All Off
                        </button>
                      </div>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                      {(
                        [
                          {
                            key: 'onCreate' as const,
                            title: 'Creation & Welcome SMS',
                            desc: 'New investor welcome & Admin submission alert',
                          },
                          {
                            key: 'onInitialPayment' as const,
                            title: 'Initial Payment Receipt SMS',
                            desc: 'SMS for part/full payment entered in Step 2',
                          },
                          {
                            key: 'onApproval' as const,
                            title: 'Approval / Return / Reject SMS',
                            desc: 'Investor & staff alert when proposal is actioned',
                          },
                          {
                            key: 'onPayouts' as const,
                            title: 'Future Payments & Payouts SMS',
                            desc: 'Capital receipts & monthly/maturity payout alerts',
                          },
                        ]
                      ).map((opt) => (
                        <label
                          key={opt.key}
                          className={`flex items-start gap-2 p-2.5 rounded-xl border cursor-pointer select-none ${
                            createSmsPrefs[opt.key]
                              ? 'bg-emerald-50/80 border-emerald-200'
                              : 'bg-white border-slate-200'
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={createSmsPrefs[opt.key]}
                            onChange={(e) =>
                              setCreateSmsPrefs((prev) => ({
                                ...prev,
                                [opt.key]: e.target.checked,
                              }))
                            }
                            className="mt-0.5 w-4 h-4 accent-[#0D4A1F]"
                          />
                          <span>
                            <span className="font-bold text-slate-900 block">{opt.title}</span>
                            <span className="text-[10.5px] text-slate-500">{opt.desc}</span>
                          </span>
                        </label>
                      ))}
                    </div>
                  </div>
                </div>
              )}

              {/* STEP NAVIGATION FOOTER */}
              <div className="flex items-center justify-between gap-3 pt-3 border-t border-slate-100">
                <div>
                  {createStep > 1 && (
                    <button
                      type="button"
                      onClick={() => {
                        setModalError(null);
                        setCreateStep((s) => (s - 1) as 1 | 2);
                      }}
                      className="px-4 py-2.5 rounded-xl border border-slate-200 text-sm font-semibold text-slate-700 cursor-pointer"
                    >
                      ← Back
                    </button>
                  )}
                </div>
                <div className="flex items-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => {
                      setShowCreate(false);
                      setCreateStep(1);
                      setModalError(null);
                    }}
                    className="px-4 py-2.5 rounded-xl border border-slate-200 text-sm font-semibold text-slate-600 cursor-pointer"
                  >
                    Cancel
                  </button>
                  {createStep < 3 ? (
                    <button
                      type="button"
                      onClick={() => {
                        setModalError(null);
                        if (createStep === 1) {
                          if (investorMode === 'existing' && !investorId) {
                            setModalError('Please select a registered investor or click "+ New Investor".');
                            return;
                          }
                          if (investorMode === 'new') {
                            if (
                              !newInv.full_name.trim() ||
                              !newInv.nic_or_passport.trim() ||
                              !newInv.phone.trim() ||
                              !newInv.residential_address.trim()
                            ) {
                              setModalError('Please fill Full Name, NIC / ID, Mobile Phone, and Residential Address.');
                              return;
                            }
                            if (duplicateInvestorMatch) {
                              setModalError(duplicateInvestorMatch.message);
                              return;
                            }
                          }
                        }
                        if (createStep === 2 && Number(principalAmount) < 1000) {
                          setModalError('Principal Amount must be at least Rs. 1,000.');
                          return;
                        }
                        setCreateStep((s) => (s + 1) as 2 | 3);
                      }}
                      className="px-5 py-2.5 rounded-xl bg-[#0D4A1F] hover:bg-[#083615] text-[#C4E344] text-sm font-extrabold cursor-pointer"
                    >
                      Continue Step {createStep + 1} →
                    </button>
                  ) : (
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleCreateProposal(undefined, true)}
                        className="px-4 py-2.5 rounded-xl bg-amber-50 hover:bg-amber-100 border border-amber-300 text-amber-900 text-sm font-extrabold cursor-pointer disabled:opacity-50"
                      >
                        {busy ? 'Saving...' : 'Save as Draft (Print & Sign First)'}
                      </button>
                      <button
                        type="submit"
                        disabled={busy}
                        className="px-5 py-2.5 rounded-xl bg-[#0D4A1F] hover:bg-[#083615] text-[#C4E344] text-sm font-extrabold cursor-pointer disabled:opacity-50"
                      >
                        {busy ? 'Optimizing & Submitting...' : 'Submit to Admin Now'}
                      </button>
                    </div>
                  )}
                </div>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* REVIEW & APPROVAL MODAL */}
      {selectedProposal && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-2xl max-w-3xl w-full max-h-[90vh] overflow-y-auto shadow-2xl border border-slate-200">
            <div className="px-6 py-4 bg-[#0D4A1F] text-white flex items-center justify-between">
              <div>
                <h2 className="text-lg font-bold">{selectedProposal.proposal_no}</h2>
                <p className="text-xs text-[#C4E344] uppercase font-semibold">
                  Status: {selectedProposal.status.replace('_', ' ')}
                </p>
              </div>
              <button
                onClick={() => {
                  setSelectedProposal(null);
                  setModalError(null);
                  setRemarks('');
                  setApprovalDocs([]);
                }}
                className="text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {(() => {
              const inv = investors.find((i) => i.id === selectedProposal.investor_id);
              const docs = investorDocuments.filter(
                (d) =>
                  (d.investor_id === selectedProposal.investor_id || d.proposal_id === selectedProposal.id) &&
                  !d.file_name.startsWith('[PAYOUT_RECEIPT:')
              );
              const { canApprove, canReject } = canActOnProposal(selectedProposal);
              const isAdminUser = canPerform(permissions, 'proposals', 'approve_admin');
              const isApprovedDeal = selectedProposal.status === 'approved';
              const isSealedDoc = (name: string) =>
                name.startsWith('[ADMIN_SEALED_PROPOSAL]') || name.startsWith('[ADMIN_SEALED_AGREEMENT]');
              const isProposalOrAgreementDoc = (docType: string, name: string) =>
                docType === 'signed_agreement' ||
                name.startsWith('[SIGNED_PROPOSAL]') ||
                name.startsWith('[ZM_RM_SIGNED_PROPOSAL]') ||
                name.startsWith('[INVESTOR_SIGNED_PROPOSAL]') ||
                name.startsWith('[INVESTOR_SIGNED_AGREEMENT]') ||
                isSealedDoc(name);

              const visibleDocs = docs.filter((d) => {
                if (isApprovedDeal && !isAdminUser) {
                  // On approved deals, non-admin roles (ZM/RM/BM/BDO) only see Admin-Approved & Sealed copies + standard KYC
                  if (isProposalOrAgreementDoc(d.doc_type, d.file_name)) {
                    return isSealedDoc(d.file_name);
                  }
                }
                return true;
              });

              const formatDocBadge = (rawType: string, rawName: string) => {
                if (rawName.startsWith('[ADMIN_SEALED_PROPOSAL]')) return 'Admin Sealed Proposal';
                if (rawName.startsWith('[ADMIN_SEALED_AGREEMENT]')) return 'Admin Sealed Agreement';
                if (rawName.startsWith('[ZM_RM_SIGNED_PROPOSAL]')) return 'ZM / RM Signed Proposal';
                if (rawName.startsWith('[INVESTOR_SIGNED_PROPOSAL]') || rawName.startsWith('[SIGNED_PROPOSAL]'))
                  return 'Investor-Signed Proposal';
                if (rawName.startsWith('[INVESTOR_SIGNED_AGREEMENT]')) return 'Investor-Signed Agreement';
                if (rawName.startsWith('[SIGNATURE_INVESTOR]')) return 'Investor Digital Signature';
                if (rawName.startsWith('[SIGNATURE_BDO]')) return 'BDO Digital Signature';
                if (rawName.startsWith('[SIGNATURE_MANAGER]')) return 'BM / RM / ZM Signature';
                if (rawName.startsWith('[DRIVING_LICENSE]')) return 'Driving License';
                if (rawName.startsWith('[SIGNATURE]')) return 'Investor Signature';
                const labels: Record<string, string> = {
                  nic_front: 'NIC Front',
                  nic_back: 'NIC Back',
                  passport: 'Passport',
                  photo: 'Investor Photo',
                  billing_proof: 'Billing Proof',
                  signed_agreement: 'Signed Agreement',
                  other: 'Supporting Document',
                };
                return labels[rawType] || rawType.replace(/_/g, ' ');
              };
              const cleanDocFilename = (rawName: string) =>
                rawName.replace(
                  /^\[(ADMIN_SEALED_PROPOSAL|ADMIN_SEALED_AGREEMENT|ZM_RM_SIGNED_PROPOSAL|INVESTOR_SIGNED_PROPOSAL|INVESTOR_SIGNED_AGREEMENT|SIGNED_PROPOSAL|SIGNATURE_INVESTOR|SIGNATURE_BDO|SIGNATURE_MANAGER|DRIVING_LICENSE|SIGNATURE)\]\s*/i,
                  ''
                );

              const digitalSigSlots = [
                {
                  key: 'investor',
                  label: 'Investor / Proposer Signature',
                  doc:
                    visibleDocs.find((d) => d.file_name.startsWith('[SIGNATURE_INVESTOR]')) ||
                    visibleDocs.find((d) => d.file_name.startsWith('[SIGNATURE]')),
                },
                {
                  key: 'bdo',
                  label: 'BDO Signature',
                  doc: visibleDocs.find((d) => d.file_name.startsWith('[SIGNATURE_BDO]')),
                },
                {
                  key: 'manager',
                  label: 'Manager (BM / RM / ZM) Signature',
                  doc: visibleDocs.find((d) => d.file_name.startsWith('[SIGNATURE_MANAGER]')),
                },
              ];
              const hasAnyDigitalSig = digitalSigSlots.some((s) => Boolean(s.doc));

              return (
                <div className="p-6 space-y-5">
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-1.5">
                      <div className="text-xs font-bold uppercase text-slate-400">Investor Details</div>
                      <div className="font-bold text-slate-900">{inv?.full_name}</div>
                      <div className="text-xs text-slate-600">NIC/Passport: {inv?.nic_or_passport}</div>
                      <div className="text-xs text-slate-600">Phone: {inv?.phone}</div>
                      <div className="text-xs text-slate-600">Address: {inv?.residential_address}</div>
                      <div className="text-xs text-slate-600">
                        Bank: {inv?.bank_name || 'N/A'} ({inv?.bank_account_no || 'N/A'})
                      </div>
                    </div>

                    <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-1.5">
                      <div className="text-xs font-bold uppercase text-slate-400">Investment Terms</div>
                      <div className="text-xl font-bold text-slate-900">{formatLKR(selectedProposal.principal_amount)}</div>
                      <div className="text-xs text-slate-600">
                        Interest: {selectedProposal.annual_interest_rate}% p.a. • Tenure: {selectedProposal.tenure_months} months
                      </div>
                      <div className="text-xs text-slate-600 capitalize">
                        Payout: {selectedProposal.payout_frequency.replace('_', ' ')}
                      </div>
                      <div className="text-xs text-slate-600">
                        Period: {selectedProposal.start_date} to {selectedProposal.maturity_date}
                      </div>
                      {(() => {
                        const introducer = users.find((u) => u.id === selectedProposal.bdo_id);
                        return (
                          <div className="pt-1.5 mt-1.5 border-t border-slate-200/80 space-y-1">
                            <div className="text-xs text-slate-700">
                              <span className="font-semibold text-slate-500">Introduced By: </span>
                              <span className="font-bold text-[#0D4A1F]">
                                {introducer ? formatStaffOptionLabel(introducer) : 'Unassigned'}
                              </span>
                            </div>
                            {isAdminUser && (
                              <div className="flex items-center gap-1.5">
                                <select
                                  disabled={reassignBusy}
                                  value={selectedProposal.bdo_id || ''}
                                  onChange={async (e) => {
                                    const nextStaffId = e.target.value;
                                    if (!nextStaffId || nextStaffId === selectedProposal.bdo_id) return;
                                    const nextStaff = users.find((u) => u.id === nextStaffId);
                                    if (!nextStaff) return;
                                    setReassignBusy(true);
                                    setModalError(null);
                                    try {
                                      const nextBrId = nextStaff.branch_id || null;
                                      const nextBr = branches.find((b) => b.id === nextBrId);
                                      const nextRegId = nextStaff.region_id || nextBr?.region_id || null;
                                      const nextReg = regions.find((r) => r.id === nextRegId);
                                      const nextZoneId = nextStaff.zone_id || nextReg?.zone_id || null;
                                      const sb = getSupabaseBrowser();
                                      const { error: upErr } = await sb
                                        .from('proposals')
                                        .update({
                                          bdo_id: nextStaff.id,
                                          branch_id: nextBrId,
                                          region_id: nextRegId,
                                          zone_id: nextZoneId,
                                        })
                                        .eq('id', selectedProposal.id);
                                      if (upErr) throw new Error(upErr.message);
                                      setSelectedProposal({
                                        ...selectedProposal,
                                        bdo_id: nextStaff.id,
                                        branch_id: nextBrId,
                                        region_id: nextRegId,
                                        zone_id: nextZoneId,
                                      });
                                      setFeedback(`Updated introducer for ${selectedProposal.proposal_no} to ${nextStaff.full_name}.`);
                                      await refreshAll();
                                    } catch (err) {
                                      setModalError(err instanceof Error ? err.message : 'Failed to update introducer');
                                    } finally {
                                      setReassignBusy(false);
                                    }
                                  }}
                                  className="w-full rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] text-slate-700"
                                >
                                  <option value="">Change BDO / BM / RM / ZM...</option>
                                  {selectableOriginators.map((u) => (
                                    <option key={u.id} value={u.id}>
                                      {formatStaffOptionLabel(u)}
                                    </option>
                                  ))}
                                </select>
                              </div>
                            )}
                          </div>
                        );
                      })()}
                      {selectedProposal.mutual_terms_note && (
                        <div className="text-xs text-amber-700 font-medium">
                          Mutual Terms: {selectedProposal.mutual_terms_note}
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Mobile / Field Captured Digital Signatures Summary */}
                  <div className="p-4 rounded-xl border border-emerald-200 bg-emerald-50/40 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <div className="text-xs font-bold uppercase text-[#0D4A1F]">
                        Field / Mobile Digital Signatures ({digitalSigSlots.filter((s) => Boolean(s.doc)).length} / 3 Captured)
                      </div>
                      <span className="text-[11px] font-semibold text-slate-500">
                        {hasAnyDigitalSig ? 'Synced from Field App' : 'No digital pad signatures uploaded yet'}
                      </span>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      {digitalSigSlots.map((slot) => {
                        const sigUrl = slot.doc ? docUrlMap[slot.doc.id] : undefined;
                        return (
                          <div
                            key={slot.key}
                            className={`rounded-xl border p-2.5 flex flex-col justify-between ${
                              slot.doc ? 'bg-white border-emerald-300' : 'bg-slate-50/70 border-slate-200 border-dashed'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-1 mb-1.5">
                              <span className="text-[11px] font-bold text-slate-700">{slot.label}</span>
                              {slot.doc ? (
                                <span className="px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 text-[9.5px] font-extrabold">
                                  SIGNED ✓
                                </span>
                              ) : (
                                <span className="px-1.5 py-0.5 rounded bg-slate-200 text-slate-500 text-[9.5px] font-bold">
                                  PENDING
                                </span>
                              )}
                            </div>
                            {slot.doc && sigUrl ? (
                              <button
                                type="button"
                                onClick={() =>
                                  handleOpenSignedDoc(
                                    slot.doc!.b2_file_name,
                                    `${slot.label} — ${selectedProposal.proposal_no}`,
                                    cleanDocFilename(slot.doc!.file_name)
                                  )
                                }
                                className="h-14 w-full bg-slate-50 rounded-lg border border-slate-100 flex items-center justify-center p-1 hover:border-[#0D4A1F] cursor-pointer"
                              >
                                <img src={sigUrl} alt={slot.label} className="max-h-full max-w-full object-contain" />
                              </button>
                            ) : (
                              <div className="h-14 w-full rounded-lg flex items-center justify-center text-[11px] text-slate-400">
                                {slot.doc ? 'Loading signature...' : 'Not signed on device'}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {/* Visual KYC & Two-Stage Signed Documents Preview */}
                  <div className="p-4 rounded-xl border border-slate-200 bg-white space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <div className="text-xs font-bold uppercase text-[#0D4A1F]">
                          Investor KYC, Signed Proposal &amp; Agreement Vault ({visibleDocs.length})
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {isApprovedDeal && !isAdminUser
                            ? 'Approved Deal: Only Admin-Approved & Sealed Proposal/Agreement copies and KYC are downloadable.'
                            : isAdminUser
                            ? 'Admin Review: Inspect Investor-Signed copies, Return for re-sign if needed, or upload Admin-Sealed copies.'
                            : 'Pre-Approval Stage: Download blank forms below, get investor signatures, and upload signed copies for Admin approval.'}
                        </div>
                      </div>
                      {(isAdminUser || !isApprovedDeal) && (
                        <div className="flex flex-wrap items-center gap-2">
                          <input
                            type="text"
                            value={detailDocCustomName}
                            onChange={(e) => setDetailDocCustomName(e.target.value)}
                            placeholder="Custom doc name (optional)"
                            className="rounded-xl border border-slate-200 px-3 py-1.5 text-[11px] text-slate-800 placeholder:text-slate-400 focus:border-[#0D4A1F] outline-none w-44"
                          />
                          {isAdminUser ? (
                            <>
                              <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-[11px] font-bold cursor-pointer">
                                <Upload className="w-3.5 h-3.5" />
                                {attachingScanned ? 'Saving...' : '+ Admin Sealed Proposal'}
                                <input
                                  type="file"
                                  accept="image/*,.pdf,application/pdf"
                                  disabled={attachingScanned}
                                  onChange={(e) => {
                                    const f = e.target.files?.[0];
                                    if (f) {
                                      const base = detailDocCustomName.trim() || f.name.replace(/\.[^/.]+$/, '') || 'Admin_Sealed_Proposal';
                                      void handleAttachScannedAgreement(
                                        selectedProposal,
                                        'signed_agreement',
                                        f,
                                        `[ADMIN_SEALED_PROPOSAL] ${base}`
                                      );
                                    }
                                    e.target.value = '';
                                  }}
                                  className="hidden"
                                />
                              </label>
                              <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#0D4A1F] hover:bg-[#083615] text-[#C4E344] text-[11px] font-bold cursor-pointer">
                                <Upload className="w-3.5 h-3.5" />
                                {attachingScanned ? 'Saving...' : '+ Admin Sealed Agreement'}
                                <input
                                  type="file"
                                  accept="image/*,.pdf,application/pdf"
                                  disabled={attachingScanned}
                                  onChange={(e) => {
                                    const f = e.target.files?.[0];
                                    if (f) {
                                      const base = detailDocCustomName.trim() || f.name.replace(/\.[^/.]+$/, '') || 'Admin_Sealed_Agreement';
                                      void handleAttachScannedAgreement(
                                        selectedProposal,
                                        'signed_agreement',
                                        f,
                                        `[ADMIN_SEALED_AGREEMENT] ${base}`
                                      );
                                    }
                                    e.target.value = '';
                                  }}
                                  className="hidden"
                                />
                              </label>
                            </>
                          ) : (
                            <>
                              <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-[11px] font-bold cursor-pointer">
                                <Upload className="w-3.5 h-3.5" />
                                {attachingScanned ? 'Saving...' : '+ Investor-Signed Proposal'}
                                <input
                                  type="file"
                                  accept="image/*,.pdf,application/pdf"
                                  disabled={attachingScanned}
                                  onChange={(e) => {
                                    const f = e.target.files?.[0];
                                    if (f) {
                                      const base = detailDocCustomName.trim() || f.name.replace(/\.[^/.]+$/, '') || 'Investor_Signed_Proposal';
                                      void handleAttachScannedAgreement(
                                        selectedProposal,
                                        'signed_agreement',
                                        f,
                                        `[INVESTOR_SIGNED_PROPOSAL] ${base}`
                                      );
                                    }
                                    e.target.value = '';
                                  }}
                                  className="hidden"
                                />
                              </label>
                              <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#0D4A1F] hover:bg-[#083615] text-[#C4E344] text-[11px] font-bold cursor-pointer">
                                <Upload className="w-3.5 h-3.5" />
                                {attachingScanned ? 'Saving...' : '+ Investor-Signed Agreement'}
                                <input
                                  type="file"
                                  accept="image/*,.pdf,application/pdf"
                                  disabled={attachingScanned}
                                  onChange={(e) => {
                                    const f = e.target.files?.[0];
                                    if (f) {
                                      const base = detailDocCustomName.trim() || f.name.replace(/\.[^/.]+$/, '') || 'Investor_Signed_Agreement';
                                      void handleAttachScannedAgreement(
                                        selectedProposal,
                                        'signed_agreement',
                                        f,
                                        `[INVESTOR_SIGNED_AGREEMENT] ${base}`
                                      );
                                    }
                                    e.target.value = '';
                                  }}
                                  className="hidden"
                                />
                              </label>
                              <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-[11px] font-bold cursor-pointer">
                                <Upload className="w-3.5 h-3.5" />
                                {attachingScanned ? 'Saving...' : '+ ZM / RM Signed Proposal'}
                                <input
                                  type="file"
                                  accept="image/*,.pdf,application/pdf"
                                  disabled={attachingScanned}
                                  onChange={(e) => {
                                    const f = e.target.files?.[0];
                                    if (f) {
                                      const base = detailDocCustomName.trim() || f.name.replace(/\.[^/.]+$/, '') || 'ZM_RM_Signed_Proposal';
                                      void handleAttachScannedAgreement(
                                        selectedProposal,
                                        'signed_agreement',
                                        f,
                                        `[ZM_RM_SIGNED_PROPOSAL] ${base}`
                                      );
                                    }
                                    e.target.value = '';
                                  }}
                                  className="hidden"
                                />
                              </label>
                            </>
                          )}
                        </div>
                      )}
                    </div>

                    {isApprovedDeal && !isAdminUser && !visibleDocs.some((d) => isSealedDoc(d.file_name)) && (
                      <div className="p-2.5 rounded-lg bg-amber-50 border border-amber-200 text-[11px] font-semibold text-amber-800">
                        Awaiting Admin Approved &amp; Sealed Proposal / Agreement copy upload.
                      </div>
                    )}

                    {visibleDocs.length === 0 ? (
                      <p className="text-xs text-slate-400 py-2">
                        No documents available for this stage yet.
                      </p>
                    ) : (
                      <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
                        {visibleDocs.map((d) => {
                          const label = formatDocBadge(d.doc_type, d.file_name);
                          const cleanName = cleanDocFilename(d.file_name);
                          const isPdf = d.mime_type === 'application/pdf' || /\.pdf$/i.test(d.file_name);
                          const isSvg = d.mime_type === 'image/svg+xml' || /\.svg$/i.test(d.file_name);
                          const thumbUrl = docUrlMap[d.id];
                          return (
                            <div
                              key={d.id}
                              className="group rounded-xl border border-slate-200 hover:border-[#0D4A1F] bg-[#F8FAFC] overflow-hidden transition shadow-2xs flex flex-col"
                            >
                              <button
                                type="button"
                                onClick={() => handleOpenSignedDoc(d.b2_file_name, `${label} — ${selectedProposal.proposal_no}`, cleanName)}
                                className="h-24 w-full bg-white flex items-center justify-center overflow-hidden border-b border-slate-100 relative cursor-pointer"
                              >
                                {isPdf ? (
                                  <div className="flex flex-col items-center justify-center text-rose-700 gap-1">
                                    <FileText className="w-7 h-7" />
                                    <span className="text-[10px] font-extrabold uppercase">PDF Document</span>
                                  </div>
                                ) : thumbUrl ? (
                                  <img
                                    src={thumbUrl}
                                    alt={label}
                                    className={`w-full h-full ${isSvg ? 'object-contain p-2' : 'object-cover'} group-hover:scale-105 transition`}
                                  />
                                ) : (
                                  <div className="flex flex-col items-center justify-center text-slate-400 gap-1">
                                    <Eye className="w-5 h-5" />
                                    <span className="text-[10px]">Loading...</span>
                                  </div>
                                )}
                                <span className="absolute top-1.5 left-1.5 px-2 py-0.5 rounded-md bg-[#0D4A1F]/90 text-[#C4E344] text-[10px] font-bold">
                                  {label}
                                </span>
                              </button>
                              <div className="p-2 flex items-center justify-between gap-1.5">
                                <span className="text-[11px] font-semibold text-slate-700 truncate" title={cleanName}>
                                  {cleanName}
                                </span>
                                <div className="flex items-center gap-1 shrink-0">
                                  <button
                                    type="button"
                                    title="View document"
                                    onClick={() => handleOpenSignedDoc(d.b2_file_name, `${label} — ${selectedProposal.proposal_no}`, cleanName)}
                                    className="p-1 rounded-md hover:bg-slate-200 text-[#0D4A1F] cursor-pointer"
                                  >
                                    <Eye className="w-3.5 h-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    title="Download document"
                                    onClick={async () => {
                                      let dlUrl = thumbUrl;
                                      if (!dlUrl) {
                                        const res = await apiFetch(
                                          `/api/storage/signed-url?fileName=${encodeURIComponent(d.b2_file_name)}`
                                        );
                                        const j = await res.json().catch(() => ({}));
                                        dlUrl = j?.url;
                                      }
                                      if (dlUrl) {
                                        const a = document.createElement('a');
                                        a.href = dlUrl;
                                        a.download = cleanName || 'document';
                                        a.target = '_blank';
                                        a.rel = 'noopener noreferrer';
                                        document.body.appendChild(a);
                                        a.click();
                                        a.remove();
                                      }
                                    }}
                                    className="p-1 rounded-md hover:bg-emerald-100 text-emerald-700 cursor-pointer"
                                  >
                                    <Download className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  {/* Official Nova Green Zest (Pvt) Ltd. Proposal (A4) & Agreement (Legal Size) PDFs */}
                  <div className="p-4 rounded-xl bg-emerald-50/70 border border-emerald-200 flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <div className="text-xs font-bold text-emerald-950 flex items-center gap-2">
                        <span>
                          {isApprovedDeal && !isAdminUser
                            ? 'Approved Deal — Sealed Legal Copies Only'
                            : 'Official Nova Green Zest (Pvt) Ltd. Print Forms (Pre-Sign)'}
                        </span>
                        {agreementMap[selectedProposal.id] && (
                          <span className="px-2 py-0.5 rounded-md bg-[#0D4A1F] text-[#C4E344] font-mono text-[10px]">
                            Agreement No: {agreementMap[selectedProposal.id]}
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-emerald-700">
                        {isApprovedDeal && !isAdminUser
                          ? 'Pre-sign templates are disabled after Admin approval. Download the Admin-Approved & Sealed copy from the Vault above.'
                          : 'PV 00349123 • Proposal Form (A4) & Legal Instrument Schedule (8.5″ × 14″ Legal)'}
                      </div>
                    </div>
                    {(isAdminUser || !isApprovedDeal) && (
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={async () => {
                          const advisor = users.find((u) => u.id === (selectedProposal.bdo_id || selectedProposal.submitted_by));
                          const planObj = plans.find((pl) => pl.id === selectedProposal.plan_id);
                          const br = branches.find((b) => b.id === selectedProposal.branch_id);
                          const reg = regions.find((r) => r.id === selectedProposal.region_id);
                          const zn = zones.find((z) => z.id === selectedProposal.zone_id);
                          const submittedByUser =
                            users.find((u) => u.id === selectedProposal.submitted_by) || advisor;
                          const approvedByUser = users.find((u) => u.id === selectedProposal.approved_by);
                          const agrNo = await ensureAgreementNoForProposal(selectedProposal);
                          await exportNGZProposalPdf({
                            proposalNo: selectedProposal.proposal_no,
                            agreementNo: agrNo,
                            planName: planObj?.name || 'Privilege Plan 01',
                            principalAmount: Number(selectedProposal.principal_amount),
                            annualInterestRate: Number(selectedProposal.annual_interest_rate),
                            tenureMonths: Number(selectedProposal.tenure_months),
                            payoutFrequency: selectedProposal.payout_frequency,
                            startDate: selectedProposal.start_date,
                            maturityDate: selectedProposal.maturity_date,
                            investorName: inv?.full_name || 'Investor',
                            nicOrPassport: inv?.nic_or_passport || 'N/A',
                            dob: inv?.dob,
                            phone: inv?.phone || 'N/A',
                            address: inv?.residential_address || 'N/A',
                            occupation: inv?.occupation,
                            nomineeName: inv?.nominee_name,
                            nomineeNic: inv?.nominee_nic,
                            nomineeRelationship: inv?.nominee_relationship,
                            bankHolder: inv?.bank_account_holder,
                            bankName: inv?.bank_name,
                            bankAccountNo: inv?.bank_account_no,
                            bankBranch: inv?.bank_branch,
                            advisorName: advisor?.full_name,
                            advisorCode: advisor?.employee_code || undefined,
                            advisorBranch: br?.name,
                            advisorRegion: reg?.name,
                            advisorZone: zn?.name,
                            status: selectedProposal.status,
                            paymentMethod:
                              (paymentsMap[selectedProposal.id] || []).find(
                                (r) => !r.paymentKind || r.paymentKind === 'investment_capital'
                              )?.paymentMethod === 'Cheque'
                                ? 'Cheque'
                                : 'Cash',
                            zmRmSignatureNote: docs.some((d) => d.file_name.startsWith('[ZM_RM_SIGNED_PROPOSAL]'))
                              ? 'Signed / Endorsed by ZM / RM (On File)'
                              : undefined,
                            dataEnteredBy: submittedByUser?.full_name || advisor?.full_name,
                            dataCheckedBy: approvedByUser?.full_name,
                            approvedByName: approvedByUser?.full_name,
                          });
                        }}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0D4A1F] text-[#C4E344] text-xs font-bold cursor-pointer"
                      >
                        <Download className="w-3.5 h-3.5" /> Proposal Form (A4)
                      </button>
                      <button
                        type="button"
                        onClick={() => void openAgreementCustomizer(selectedProposal)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-emerald-300 text-emerald-900 hover:bg-emerald-100 text-xs font-bold cursor-pointer"
                      >
                        {showAgrEditor ? 'Hide Field Customizer' : 'Customize Highlighted Fields'}
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          const planObj = plans.find((pl) => pl.id === selectedProposal.plan_id);
                          const br = branches.find((b) => b.id === selectedProposal.branch_id);
                          const agrNo = await ensureAgreementNoForProposal(selectedProposal);
                          const custom = customFieldsMap[selectedProposal.id] || {};
                          await exportNGZAgreementSchedulePdf({
                            agreementNo: custom.agreementNo || agrNo,
                            proposalNo: selectedProposal.proposal_no,
                            planName: custom.planName || planObj?.name || 'Privilege Plan 01',
                            investorName: custom.investorName || inv?.full_name || 'Investor',
                            nameWithInitials: custom.nameWithInitials,
                            address: custom.address || inv?.residential_address || 'N/A',
                            nicOrPassport: custom.nicOrPassport || inv?.nic_or_passport || 'N/A',
                            nomineeName: inv?.nominee_name,
                            nomineeNic: inv?.nominee_nic,
                            beneficiaryText: custom.beneficiaryText,
                            startDate: custom.startDate || selectedProposal.start_date,
                            maturityDate: custom.maturityDate || selectedProposal.maturity_date,
                            principalAmount: Number(custom.principalAmount ?? selectedProposal.principal_amount),
                            annualInterestRate: Number(selectedProposal.annual_interest_rate),
                            tenureMonths: Number(selectedProposal.tenure_months),
                            payoutFrequency: selectedProposal.payout_frequency,
                            cultivationTermLabel: custom.cultivationTermLabel,
                            modeOfPayment: custom.modeOfPayment,
                            endValueOverride: custom.endValue,
                            monthlyIncomeOverride: custom.monthlyIncome,
                            dueDayLabel: custom.dueDayLabel,
                            allocatedExtent: custom.allocatedExtent,
                            securityText: custom.securityText,
                            arbitrationDistrict: custom.arbitrationDistrict || undefined,
                            executionTown: custom.executionTown || undefined,
                          });
                        }}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#16A34A] hover:bg-[#15803D] text-white text-xs font-bold cursor-pointer"
                      >
                        <FileText className="w-3.5 h-3.5" /> Agreement PDF (Legal Size)
                      </button>
                    </div>
                    )}
                  </div>

                  {/* Investment Capital Payment (Full / Half / Partial) & Capital Handover Ledger */}
                  {selectedProposal.status === 'approved' && (() => {
                    const propPayments = paymentsMap[selectedProposal.id] || [];
                    const summary = summarizeProposalPayments(Number(selectedProposal.principal_amount), propPayments);
                    const canRecordPay =
                      canPerform(permissions, 'proposals', 'approve_admin') ||
                      canPerform(permissions, 'payouts', 'mark_paid');
                    const planObj = plans.find((pl) => pl.id === selectedProposal.plan_id);
                    const agrNo = agreementMap[selectedProposal.id] || selectedProposal.proposal_no.replace('PROP', 'NGZ');
                    const paidPct =
                      summary.principal > 0 ? Math.min(100, Math.round((summary.totalCapitalPaid / summary.principal) * 100)) : 0;

                    return (
                      <div className="p-4 rounded-2xl border border-slate-200 bg-slate-50/70 space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div>
                            <div className="text-xs font-extrabold uppercase text-[#0D4A1F]">
                              Investment Capital Payments &amp; Handover Receipts
                            </div>
                            <div className="text-[11px] text-slate-600 mt-0.5">
                              Paid: <strong>{formatLKR(summary.totalCapitalPaid)}</strong> / {formatLKR(summary.principal)} ({paidPct}%) • Balance Due:{' '}
                              <strong className={summary.balanceDue > 0 ? 'text-rose-700' : 'text-emerald-700'}>
                                {formatLKR(summary.balanceDue)}
                              </strong>
                              {summary.totalHandedOver > 0 && (
                                <> • Capital Handed Over: <strong className="text-emerald-800">{formatLKR(summary.totalHandedOver)}</strong></>
                              )}
                            </div>
                          </div>
                          {canRecordPay && (
                            <div className="flex flex-wrap gap-2">
                              <button
                                type="button"
                                onClick={() => {
                                  setPayKind('investment_capital');
                                  setPayAmount(
                                    summary.balanceDue > 0 ? String(summary.balanceDue) : String(summary.principal)
                                  );
                                  setShowPayBox((v) => !v || payKind !== 'investment_capital');
                                }}
                                className="px-3 py-1.5 rounded-xl bg-[#0D4A1F] hover:bg-[#083615] text-[#C4E344] text-[11px] font-bold cursor-pointer"
                              >
                                + Record Investment Payment (Full / Partial)
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  const termRec = terminatedMap[selectedProposal.id];
                                  setPayKind('capital_handover');
                                  setPayAmount(
                                    termRec ? String(termRec.netRefundable) : String(summary.totalCapitalPaid || summary.principal)
                                  );
                                  setShowPayBox((v) => !v || payKind !== 'capital_handover');
                                }}
                                className="px-3 py-1.5 rounded-xl bg-white border border-emerald-300 text-emerald-900 hover:bg-emerald-50 text-[11px] font-bold cursor-pointer"
                              >
                                + Record Capital Handover
                              </button>
                            </div>
                          )}
                        </div>

                        <div className="w-full h-2 rounded-full bg-slate-200 overflow-hidden">
                          <div className="h-full bg-emerald-600 transition-all" style={{ width: `${paidPct}%` }} />
                        </div>

                        {showPayBox && canRecordPay && (
                          <div className="p-3.5 rounded-xl bg-white border border-emerald-200 space-y-2.5 text-xs">
                            <div className="font-bold text-[#0D4A1F]">
                              {payKind === 'capital_handover'
                                ? 'Record Capital Handover to Investor (Triggers SMS + Legal Handover Receipt)'
                                : 'Record Investment Capital Payment — Full, Half, or Partial (Triggers SMS + Legal Receipt)'}
                            </div>
                            <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
                              <label>
                                <span className="text-[10px] font-bold text-slate-500">Amount (LKR) *</span>
                                <input
                                  type="number"
                                  min={1}
                                  value={payAmount}
                                  onChange={(e) => setPayAmount(e.target.value)}
                                  className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 font-bold"
                                />
                              </label>
                              <label>
                                <span className="text-[10px] font-bold text-slate-500">Payment Method</span>
                                <select
                                  value={payMethod}
                                  onChange={(e) => setPayMethod(e.target.value as PaymentSettlementMethod)}
                                  className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 bg-white"
                                >
                                  <option value="Cash">Cash</option>
                                  <option value="Bank Transfer">Bank Transfer</option>
                                  <option value="Cheque">Cheque</option>
                                  <option value="Other">Other</option>
                                </select>
                              </label>
                              <label>
                                <span className="text-[10px] font-bold text-slate-500">Bank / Cheque Ref</span>
                                <input
                                  value={payRef}
                                  onChange={(e) => setPayRef(e.target.value)}
                                  placeholder="Optional ref no"
                                  className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5"
                                />
                              </label>
                              <label>
                                <span className="text-[10px] font-bold text-slate-500">Notes</span>
                                <input
                                  value={payNotes}
                                  onChange={(e) => setPayNotes(e.target.value)}
                                  placeholder="e.g. 50% Advance / Final Balance"
                                  className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5"
                                />
                              </label>
                            </div>
                            <label className="flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 cursor-pointer select-none">
                              <input
                                type="checkbox"
                                checked={paySendSms}
                                onChange={(e) => setPaySendSms(e.target.checked)}
                                className="w-3.5 h-3.5 accent-[#0D4A1F]"
                              />
                              <span className="text-[11px] font-bold text-slate-700">
                                Send SMS Receipt to Investor (uncheck for historical / past payments)
                              </span>
                            </label>
                            <div className="flex justify-end gap-2">
                              <button
                                type="button"
                                onClick={() => setShowPayBox(false)}
                                className="px-3 py-1.5 rounded-lg border border-slate-200 text-slate-600 font-semibold cursor-pointer"
                              >
                                Cancel
                              </button>
                              <button
                                type="button"
                                disabled={payBusy || !(Number(payAmount) > 0)}
                                onClick={async () => {
                                  setPayBusy(true);
                                  setModalError(null);
                                  try {
                                    const res = await apiFetch('/api/proposals/payments', {
                                      method: 'POST',
                                      headers: { 'Content-Type': 'application/json' },
                                      body: JSON.stringify({
                                        proposalId: selectedProposal.id,
                                        amount: Number(payAmount),
                                        paymentMethod: payMethod,
                                        paymentKind: payKind,
                                        referenceNo: payRef,
                                        notes: payNotes,
                                        sendSms: paySendSms,
                                      }),
                                    });
                                    const json = await res.json();
                                    if (!res.ok) throw new Error(json.error || 'Failed to save payment');
                                    setPaymentsMap((prev) => ({
                                      ...prev,
                                      [selectedProposal.id]: json.records || [],
                                    }));
                                    setShowPayBox(false);
                                    setPayRef('');
                                    setPayNotes('');
                                    setFeedback(
                                      `Saved receipt ${json.record.receiptNo}${paySendSms ? ' & triggered Investor SMS.' : ' (SMS skipped).'}`
                                    );
                                  } catch (err) {
                                    setModalError(err instanceof Error ? err.message : 'Payment failed');
                                  } finally {
                                    setPayBusy(false);
                                  }
                                }}
                                className="px-4 py-1.5 rounded-lg bg-[#0D4A1F] text-[#C4E344] font-bold disabled:opacity-50 cursor-pointer"
                              >
                                {payBusy
                                  ? paySendSms
                                    ? 'Recording & Sending SMS...'
                                    : 'Recording...'
                                  : paySendSms
                                  ? 'Save Payment & Trigger SMS'
                                  : 'Save Payment (No SMS)'}
                              </button>
                            </div>
                          </div>
                        )}

                        {propPayments.length > 0 && (
                          <div className="space-y-1.5">
                            {propPayments.map((rec, idx) => {
                              const prevPaid = propPayments
                                .slice(0, idx)
                                .filter((x) => x.paymentKind === 'investment_capital')
                                .reduce((s, x) => s + Number(x.amount || 0), 0);
                              const afterBalance = Math.max(
                                0,
                                Number(selectedProposal.principal_amount) -
                                  (prevPaid + (rec.paymentKind === 'investment_capital' ? Number(rec.amount) : 0))
                              );
                              return (
                                <div
                                  key={rec.id}
                                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs"
                                >
                                  <div>
                                    <div className="font-bold text-slate-900">
                                      {rec.receiptNo} •{' '}
                                      <span className={rec.paymentKind === 'capital_handover' ? 'text-emerald-800' : 'text-[#0D4A1F]'}>
                                        {rec.paymentKind === 'capital_handover' ? 'Capital Handover' : 'Investment Payment'}
                                      </span>{' '}
                                      — {formatLKR(rec.amount)}
                                    </div>
                                    <div className="text-[11px] text-slate-500">
                                      {rec.paidAt.slice(0, 10)} • {rec.paymentMethod}
                                      {rec.referenceNo ? ` (${rec.referenceNo})` : ''} • By {rec.receivedBy}
                                      {rec.notes ? ` • ${rec.notes}` : ''}
                                    </div>
                                  </div>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      void exportOfficialLegalReceiptPdf({
                                        receiptNo: rec.receiptNo,
                                        receiptKind: rec.paymentKind,
                                        agreementNo: agrNo,
                                        proposalNo: selectedProposal.proposal_no,
                                        planName: planObj?.name || 'Cultivation Plan',
                                        investorName: inv?.full_name || 'Investor',
                                        nicOrPassport: inv?.nic_or_passport || 'N/A',
                                        address: inv?.residential_address || 'N/A',
                                        phone: inv?.phone || 'N/A',
                                        purposeOfPayment:
                                          rec.paymentKind === 'capital_handover'
                                            ? 'Cultivation Investment Capital Handover / Settlement'
                                            : `Cultivation Investment Capital Payment (${afterBalance <= 0.01 ? 'Full / Final Settlement' : 'Partial / Installment'})`,
                                        businessAmount: Number(selectedProposal.principal_amount),
                                        previouslyPaid: prevPaid,
                                        currentAmount: Number(rec.amount),
                                        balanceDue: afterBalance,
                                        paymentMethod: rec.paymentMethod,
                                        referenceNo: rec.referenceNo,
                                        paidAt: rec.paidAt,
                                        checkedBy: rec.receivedBy,
                                        notes: rec.notes,
                                      })
                                    }
                                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-[#0D4A1F] font-bold text-[11px] cursor-pointer"
                                  >
                                    <Download className="w-3 h-3" /> Legal Receipt PDF
                                  </button>
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    );
                  })()}

                  {/* Customizable Highlighted Fields from Agreement.pdf */}
                  {showAgrEditor && (
                    <div className="p-4 rounded-2xl bg-amber-50/60 border border-amber-200 space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <div className="text-xs font-extrabold text-slate-900">
                            Customize Agreement Highlighted Fields (Auto-Filled Defaults + Override)
                          </div>
                          <div className="text-[11px] text-slate-500">
                            Matches all yellow-highlighted clauses in official NGZ Agreement.pdf before Legal-size printout.
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={async () => {
                            const updated = await saveAgreementCustomFields(
                              getSupabaseBrowser(),
                              selectedProposal.id,
                              agrDraft
                            );
                            setCustomFieldsMap(updated);
                            setFeedback(`Saved custom Agreement Schedule overrides for ${selectedProposal.proposal_no}`);
                          }}
                          className="px-3.5 py-1.5 rounded-lg bg-[#0D4A1F] text-[#C4E344] text-xs font-bold cursor-pointer"
                        >
                          Save Agreement Overrides
                        </button>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 text-xs">
                        <label>
                          <span className="text-[10px] font-bold text-slate-500">Agreement No</span>
                          <input
                            value={agrDraft.agreementNo || ''}
                            onChange={(e) => setAgrDraft({ ...agrDraft, agreementNo: e.target.value })}
                            className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-mono"
                          />
                        </label>
                        <label>
                          <span className="text-[10px] font-bold text-slate-500">01.i Full Name</span>
                          <input
                            value={agrDraft.investorName || ''}
                            onChange={(e) => setAgrDraft({ ...agrDraft, investorName: e.target.value })}
                            className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5"
                          />
                        </label>
                        <label>
                          <span className="text-[10px] font-bold text-slate-500">01.ii Name with Initials</span>
                          <input
                            value={agrDraft.nameWithInitials || ''}
                            onChange={(e) => setAgrDraft({ ...agrDraft, nameWithInitials: e.target.value })}
                            className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5"
                          />
                        </label>
                        <label className="sm:col-span-2">
                          <span className="text-[10px] font-bold text-slate-500">01.iii Residential Address</span>
                          <input
                            value={agrDraft.address || ''}
                            onChange={(e) => setAgrDraft({ ...agrDraft, address: e.target.value })}
                            className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5"
                          />
                        </label>
                        <label>
                          <span className="text-[10px] font-bold text-slate-500">01.iv NIC / Passport</span>
                          <input
                            value={agrDraft.nicOrPassport || ''}
                            onChange={(e) => setAgrDraft({ ...agrDraft, nicOrPassport: e.target.value })}
                            className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5"
                          />
                        </label>
                        <label className="sm:col-span-2">
                          <span className="text-[10px] font-bold text-slate-500">01.v Beneficiary &amp; NIC</span>
                          <input
                            value={agrDraft.beneficiaryText || ''}
                            onChange={(e) => setAgrDraft({ ...agrDraft, beneficiaryText: e.target.value })}
                            className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5"
                          />
                        </label>
                        <label>
                          <span className="text-[10px] font-bold text-slate-500">02.i Commencement Date</span>
                          <input
                            type="date"
                            value={agrDraft.startDate || ''}
                            onChange={(e) => setAgrDraft({ ...agrDraft, startDate: e.target.value })}
                            className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5"
                          />
                        </label>
                        <label>
                          <span className="text-[10px] font-bold text-slate-500">02.ii Termination Date</span>
                          <input
                            type="date"
                            value={agrDraft.maturityDate || ''}
                            onChange={(e) => setAgrDraft({ ...agrDraft, maturityDate: e.target.value })}
                            className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5"
                          />
                        </label>
                        <label>
                          <span className="text-[10px] font-bold text-slate-500">03. Contribution (LKR)</span>
                          <input
                            type="number"
                            value={agrDraft.principalAmount ?? 0}
                            onChange={(e) => setAgrDraft({ ...agrDraft, principalAmount: Number(e.target.value) })}
                            className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5"
                          />
                        </label>
                        <label>
                          <span className="text-[10px] font-bold text-slate-500">04. Cultivation Term Label</span>
                          <input
                            value={agrDraft.cultivationTermLabel || ''}
                            onChange={(e) => setAgrDraft({ ...agrDraft, cultivationTermLabel: e.target.value })}
                            className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5"
                          />
                        </label>
                        <label>
                          <span className="text-[10px] font-bold text-slate-500">06. Investment Value at End (LKR)</span>
                          <input
                            type="number"
                            value={agrDraft.endValue ?? 0}
                            onChange={(e) => setAgrDraft({ ...agrDraft, endValue: Number(e.target.value) })}
                            className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5"
                          />
                        </label>
                        <label>
                          <span className="text-[10px] font-bold text-slate-500">07. Monthly Harvest Income (LKR)</span>
                          <input
                            type="number"
                            value={agrDraft.monthlyIncome ?? 0}
                            onChange={(e) => setAgrDraft({ ...agrDraft, monthlyIncome: Number(e.target.value) })}
                            className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5"
                          />
                        </label>
                        <label>
                          <span className="text-[10px] font-bold text-slate-500">08. Due Day Label</span>
                          <input
                            value={agrDraft.dueDayLabel || ''}
                            onChange={(e) => setAgrDraft({ ...agrDraft, dueDayLabel: e.target.value })}
                            className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5"
                          />
                        </label>
                        <label className="sm:col-span-2">
                          <span className="text-[10px] font-bold text-slate-500">09. Allocated Land / Trees Extent</span>
                          <input
                            value={agrDraft.allocatedExtent || ''}
                            onChange={(e) => setAgrDraft({ ...agrDraft, allocatedExtent: e.target.value })}
                            className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5"
                          />
                        </label>
                        <label>
                          <span className="text-[10px] font-bold text-slate-500">2nd District (Clause 20 — Blank = Ratnapura only)</span>
                          <input
                            list="ngz-sri-lanka-districts-edit"
                            placeholder="e.g. කොළඹ, මහනුවර, Colombo, Kandy"
                            value={agrDraft.arbitrationDistrict || ''}
                            onChange={(e) => setAgrDraft({ ...agrDraft, arbitrationDistrict: e.target.value })}
                            className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5"
                          />
                          <datalist id="ngz-sri-lanka-districts-edit">
                            {SRI_LANKA_DISTRICTS.filter((d) => d.name.toLowerCase() !== 'ratnapura').map((d) => {
                              const si = SRI_LANKA_DISTRICT_SINHALA[d.name.toLowerCase()];
                              return <option key={d.code} value={si || d.name} label={`${si || d.name} (${d.name})`} />;
                            })}
                          </datalist>
                        </label>
                        <label>
                          <span className="text-[10px] font-bold text-slate-500">Signed Town / Place (Sinhala / English)</span>
                          <input
                            placeholder="Default: මොරටුව (e.g. බලංගොඩ, මහනුවර)"
                            value={agrDraft.executionTown || ''}
                            onChange={(e) => setAgrDraft({ ...agrDraft, executionTown: e.target.value })}
                            className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5"
                          />
                        </label>
                        <label className="sm:col-span-3">
                          <span className="text-[10px] font-bold text-slate-500">10. Security Statement</span>
                          <input
                            value={agrDraft.securityText || ''}
                            onChange={(e) => setAgrDraft({ ...agrDraft, securityText: e.target.value })}
                            className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5"
                          />
                        </label>
                      </div>
                    </div>
                  )}

                  {/* Terminated Agreement Record & A4 Settlement Receipt */}
                  {terminatedMap[selectedProposal.id] && (() => {
                    const tr = terminatedMap[selectedProposal.id];
                    return (
                      <div className="p-4 rounded-2xl bg-rose-50 border border-rose-200 space-y-2.5 text-xs">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="font-extrabold text-rose-900">
                            AGREEMENT TERMINATED — Penalty {tr.penaltyPct}% ({formatLKR(tr.penaltyAmount)}) • Net Refundable {formatLKR(tr.netRefundable)}
                          </div>
                          <button
                            type="button"
                            onClick={() =>
                              void exportTerminationSettlementPdf({
                                ...tr,
                                investorName: inv?.full_name || 'Investor',
                                nicOrPassport: inv?.nic_or_passport || 'N/A',
                                amountInWords: numberToWordsLKR(tr.netRefundable),
                              })
                            }
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-rose-700 hover:bg-rose-800 text-white font-bold cursor-pointer"
                          >
                            <Download className="w-3.5 h-3.5" /> Termination Settlement (A4)
                          </button>
                        </div>
                        <div className="text-rose-800">
                          Reason: {tr.reason} · Benefits Deducted: {formatLKR(tr.benefitsAlreadyPaid)} · Admin Fee: {formatLKR(tr.adminFeeLkr)} · Closed by {tr.terminatedBy}
                        </div>
                      </div>
                    );
                  })()}

                  {/* Early Termination Trigger Button & Penalty Calculator on Active Approved Agreements */}
                  {selectedProposal.status === 'approved' &&
                    !terminatedMap[selectedProposal.id] &&
                    (canPerform(permissions, 'proposals', 'approve_admin') || canPerform(permissions, 'proposals', 'reject')) && (
                      <div className="pt-2 border-t border-slate-100 space-y-3">
                        <div className="flex items-center justify-between">
                          <span className="text-xs text-slate-500">
                            Active Legal Agreement • Scheduled payouts live
                          </span>
                          <button
                            type="button"
                            onClick={() => setShowTerminateBox((v) => !v)}
                            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700 text-xs font-bold cursor-pointer"
                          >
                            <XCircle className="w-3.5 h-3.5" />
                            {showTerminateBox ? 'Close Termination Calculator' : 'Cancel / Terminate Agreement'}
                          </button>
                        </div>

                        {showTerminateBox && (() => {
                          const paidBenefits = payouts
                            .filter((py) => py.proposal_id === selectedProposal.id && py.status === 'paid')
                            .reduce((s, py) => s + Number(py.amount || 0), 0);
                          const commTotal = commissions
                            .filter((c) => c.proposal_id === selectedProposal.id)
                            .reduce((s, c) => s + Number(c.commission_amount || 0), 0);
                          const calc = calculateEarlyTermination({
                            principalAmount: Number(selectedProposal.principal_amount),
                            benefitsAlreadyPaid: paidBenefits,
                            commissionsTotal: commTotal,
                            policy: terminationPolicy,
                            overridePenaltyPct: termPenaltyPct,
                            overrideAdminFee: termAdminFee,
                          });
                          return (
                            <div className="p-4 rounded-2xl bg-rose-50/70 border border-rose-200 space-y-3 text-xs">
                              <div className="font-bold text-rose-900">
                                Clause 6 Early Termination &amp; Penalty Settlement Calculator
                              </div>
                              <p className="text-[11px] text-rose-700">{terminationPolicy.clauseNote}</p>

                              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                                <label>
                                  <span className="text-[10px] font-bold text-slate-600">Penalty Rate (%)</span>
                                  <input
                                    type="number"
                                    min={0}
                                    max={100}
                                    step="0.5"
                                    value={termPenaltyPct}
                                    onChange={(e) => setTermPenaltyPct(Number(e.target.value))}
                                    className="w-full rounded-lg border border-rose-200 bg-white px-2.5 py-1.5 font-bold"
                                  />
                                </label>
                                <label>
                                  <span className="text-[10px] font-bold text-slate-600">Admin Fee (LKR)</span>
                                  <input
                                    type="number"
                                    min={0}
                                    step="500"
                                    value={termAdminFee}
                                    onChange={(e) => setTermAdminFee(Number(e.target.value))}
                                    className="w-full rounded-lg border border-rose-200 bg-white px-2.5 py-1.5 font-bold"
                                  />
                                </label>
                                <div className="p-2 rounded-lg bg-white border border-rose-100">
                                  <div className="text-[10px] text-slate-500">Benefits Already Paid</div>
                                  <div className="font-bold text-rose-700">{formatLKR(calc.benefitsDeducted)}</div>
                                </div>
                                <div className="p-2 rounded-lg bg-[#0D4A1F] text-white">
                                  <div className="text-[10px] text-emerald-200">Net Refundable Settlement</div>
                                  <div className="font-extrabold text-[#C4E344]">{formatLKR(calc.netRefundable)}</div>
                                </div>
                              </div>

                              <textarea
                                rows={2}
                                placeholder="Enter customer termination request details & settlement authorization note *"
                                value={termReason}
                                onChange={(e) => setTermReason(e.target.value)}
                                className="w-full rounded-xl border border-rose-200 bg-white px-3 py-2 text-xs"
                              />

                              <div className="flex justify-end">
                                <button
                                  type="button"
                                  disabled={busy || !termReason.trim()}
                                  onClick={async () => {
                                    setBusy(true);
                                    setFeedback(null);
                                    try {
                                      const agrNo = await ensureAgreementNoForProposal(selectedProposal);
                                      const res = await apiFetch('/api/proposals/action', {
                                        method: 'POST',
                                        headers: { 'Content-Type': 'application/json' },
                                        body: JSON.stringify({
                                          proposalId: selectedProposal.id,
                                          action: 'terminate',
                                          remarks: termReason,
                                          settlement: {
                                            agreementNo: agrNo,
                                            penaltyPct: calc.penaltyPct,
                                            penaltyAmount: calc.penaltyAmount,
                                            benefitsAlreadyPaid: calc.benefitsDeducted,
                                            commissionsDeducted: calc.commissionsDeducted,
                                            adminFeeLkr: calc.adminFee,
                                            netRefundable: calc.netRefundable,
                                          },
                                        }),
                                      });
                                      const json = await res.json();
                                      if (!res.ok) throw new Error(json.error || 'Termination failed');
                                      await refreshAll();
                                      setTerminatedMap((prev) => ({
                                        ...prev,
                                        [selectedProposal.id]: json.termRecord,
                                      }));
                                      setShowTerminateBox(false);
                                      setTermReason('');
                                      setFeedback(
                                        `Agreement ${agrNo} terminated. Penalty ${formatLKR(calc.penaltyAmount)}; Net Refundable ${formatLKR(calc.netRefundable)}.`
                                      );
                                    } catch (err) {
                                      setFeedback(err instanceof Error ? err.message : 'Termination failed');
                                    } finally {
                                      setBusy(false);
                                    }
                                  }}
                                  className="px-4 py-2 rounded-xl bg-rose-700 hover:bg-rose-800 disabled:opacity-50 text-white text-xs font-bold cursor-pointer"
                                >
                                  {busy ? 'Processing...' : 'Confirm Agreement Termination & Cancel Future Payouts'}
                                </button>
                              </div>
                            </div>
                          );
                        })()}
                      </div>
                    )}

                  {selectedProposal.return_remarks && (
                    <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800">
                      <strong>Previous Remarks:</strong> {selectedProposal.return_remarks}
                    </div>
                  )}

                  {modalError && (
                    <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs font-semibold text-red-700">
                      {modalError}
                    </div>
                  )}

                  {/* Submitted By & Commission Recipients (Admin Customizable on Approval) */}
                  {selectedCommissionResolution && (() => {
                    const isAdminApprovingNow =
                      canApprove &&
                      selectedProposal.status !== 'approved' &&
                      canPerform(permissions, 'proposals', 'approve_admin');
                    const principal = Number(selectedProposal.principal_amount || 0);
                    const awardedRows = commissions.filter((c) => c.proposal_id === selectedProposal.id);
                    const totalSelectedPct = commissionAllocations
                      .filter((c) => c.include && c.staffId && Number(c.ratePct) > 0)
                      .reduce((s, c) => s + Number(c.ratePct || 0), 0);
                    const totalSelectedAmt = commissionAllocations
                      .filter((c) => c.include && c.staffId && Number(c.ratePct) > 0)
                      .reduce((s, c) => s + Math.round(((principal * Number(c.ratePct || 0)) / 100) * 100) / 100, 0);
                    const expectedRoleForTier = (tier: string) =>
                      tier === 'bdo'
                        ? 'bdo'
                        : tier === 'bm'
                        ? 'branch_manager'
                        : tier === 'rm'
                        ? 'regional_manager'
                        : 'zonal_manager';
                    const activeStaff = users.filter((u) => u.is_active !== false);

                    return (
                      <div className="rounded-2xl border border-emerald-200/80 bg-white/75 backdrop-blur-md p-4 space-y-3 shadow-xs">
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div>
                            <div className="text-xs font-extrabold uppercase tracking-wide text-[#0D4A1F]">
                              Submitted By &amp; Commission Eligibility
                            </div>
                            <div className="text-xs text-slate-700 mt-0.5">
                              Originated by{' '}
                              <span className="font-bold text-slate-900">
                                {selectedCommissionResolution.submitter
                                  ? `${selectedCommissionResolution.submitter.full_name} (${ROLE_LABELS[selectedCommissionResolution.submitter.role]})`
                                  : 'Unknown Submitter'}
                              </span>
                            </div>
                            <div className="flex flex-wrap gap-1.5 mt-1.5 text-[10.5px]">
                              <span className="px-2 py-0.5 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-900 font-semibold">
                                Branch: {selectedCommissionResolution.branch?.name || 'Unassigned'}
                              </span>
                              <span className="px-2 py-0.5 rounded-full bg-slate-100 border border-slate-200 text-slate-700 font-semibold">
                                Region: {selectedCommissionResolution.region?.name || 'Unassigned'}
                              </span>
                              <span className="px-2 py-0.5 rounded-full bg-slate-100 border border-slate-200 text-slate-700 font-semibold">
                                Zone: {selectedCommissionResolution.zone?.name || 'Unassigned'}
                              </span>
                            </div>
                          </div>
                          {isAdminApprovingNow && (
                            <button
                              type="button"
                              onClick={() => setCommissionAllocations(selectedCommissionResolution.tiers)}
                              className="px-2.5 py-1 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-[11px] font-bold text-slate-700 cursor-pointer"
                            >
                              Reset Defaults
                            </button>
                          )}
                        </div>

                        {selectedProposal.status === 'approved' ? (
                          awardedRows.length === 0 ? (
                            <div className="text-xs text-slate-500 italic">
                              Approved with 0% commissions awarded (all tiers excluded by Admin).
                            </div>
                          ) : (
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                              {awardedRows.map((c) => {
                                const recipient = users.find((u) => u.id === c.staff_id);
                                return (
                                  <div
                                    key={c.id}
                                    className="flex items-center justify-between gap-2 rounded-xl border border-emerald-100 bg-emerald-50/60 px-3 py-2 text-xs"
                                  >
                                    <div>
                                      <div className="font-bold text-slate-900">
                                        {recipient?.full_name || 'Staff Member'}
                                      </div>
                                      <div className="text-[11px] text-slate-600">
                                        {ROLE_LABELS[c.staff_role as keyof typeof ROLE_LABELS] || c.staff_role} • {c.rate_pct}%
                                      </div>
                                    </div>
                                    <div className="font-extrabold text-[#0D4A1F] text-right">
                                      {formatLKR(c.commission_amount)}
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          )
                        ) : isAdminApprovingNow ? (
                          <>
                            <p className="text-[11px] text-slate-500">
                              Role-based defaults are pre-checked (e.g. Branch Manager proposals exclude BDO). Toggle who receives commission, reassign staff, or adjust % before final Admin approval.
                            </p>
                            <div className="space-y-2">
                              {commissionAllocations.map((row, idx) => {
                                const preferredRole = expectedRoleForTier(row.tier);
                                const roleMatches = activeStaff.filter((u) => u.role === preferredRole);
                                const otherStaff = activeStaff.filter((u) => u.role !== preferredRole);
                                const rowAmt =
                                  row.include && row.staffId && Number(row.ratePct) > 0
                                    ? Math.round(((principal * Number(row.ratePct)) / 100) * 100) / 100
                                    : 0;
                                return (
                                  <div
                                    key={row.tier}
                                    className={`grid grid-cols-1 md:grid-cols-12 items-center gap-2 rounded-xl border px-3 py-2 text-xs transition ${
                                      row.include
                                        ? 'bg-emerald-50/50 border-emerald-200'
                                        : 'bg-slate-50/70 border-slate-200 opacity-75'
                                    }`}
                                  >
                                    <label className="md:col-span-4 flex items-start gap-2 cursor-pointer">
                                      <input
                                        type="checkbox"
                                        checked={row.include}
                                        onChange={(e) => {
                                          const checked = e.target.checked;
                                          setCommissionAllocations((prev) =>
                                            prev.map((item, i) =>
                                              i === idx
                                                ? {
                                                    ...item,
                                                    include: checked,
                                                    amount:
                                                      checked && item.staffId
                                                        ? Math.round(((principal * Number(item.ratePct || 0)) / 100) * 100) / 100
                                                        : 0,
                                                  }
                                                : item
                                            )
                                          );
                                        }}
                                        className="mt-0.5 h-4 w-4 accent-[#0D4A1F] cursor-pointer"
                                      />
                                      <div>
                                        <div className="font-bold text-slate-900">{row.tierLabel}</div>
                                        <div className="text-[10.5px] text-slate-500">{row.note}</div>
                                      </div>
                                    </label>

                                    <div className="md:col-span-4">
                                      <select
                                        value={row.staffId || ''}
                                        onChange={(e) => {
                                          const nextId = e.target.value || null;
                                          const nextUser = activeStaff.find((u) => u.id === nextId) || null;
                                          setCommissionAllocations((prev) =>
                                            prev.map((item, i) =>
                                              i === idx
                                                ? {
                                                    ...item,
                                                    staffId: nextId,
                                                    staffName: nextUser?.full_name || 'Unassigned',
                                                    staffRole: nextUser?.role || null,
                                                    include: nextId ? item.include || true : false,
                                                  }
                                                : item
                                            )
                                          );
                                        }}
                                        className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-800"
                                      >
                                        <option value="">-- Exclude / Unassigned --</option>
                                        {roleMatches.length > 0 && (
                                          <optgroup label={ROLE_LABELS[preferredRole]}>
                                            {roleMatches.map((u) => (
                                              <option key={u.id} value={u.id}>
                                                {u.full_name} ({u.employee_code || u.email})
                                              </option>
                                            ))}
                                          </optgroup>
                                        )}
                                        {otherStaff.length > 0 && (
                                          <optgroup label="Other Active Staff">
                                            {otherStaff.map((u) => (
                                              <option key={u.id} value={u.id}>
                                                {u.full_name} — {ROLE_LABELS[u.role]}
                                              </option>
                                            ))}
                                          </optgroup>
                                        )}
                                      </select>
                                    </div>

                                    <div className="md:col-span-2 flex items-center gap-1">
                                      <input
                                        type="number"
                                        min="0"
                                        max="50"
                                        step="0.1"
                                        disabled={!row.include}
                                        value={row.ratePct}
                                        onChange={(e) => {
                                          const nextPct = Math.max(0, Number(e.target.value || 0));
                                          setCommissionAllocations((prev) =>
                                            prev.map((item, i) =>
                                              i === idx
                                                ? {
                                                    ...item,
                                                    ratePct: nextPct,
                                                    amount:
                                                      item.include && item.staffId
                                                        ? Math.round(((principal * nextPct) / 100) * 100) / 100
                                                        : 0,
                                                  }
                                                : item
                                            )
                                          );
                                        }}
                                        className="w-full rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs font-mono text-right disabled:bg-slate-100"
                                      />
                                      <span className="text-[11px] font-bold text-slate-500">%</span>
                                    </div>

                                    <div className="md:col-span-2 text-right font-extrabold text-[#0D4A1F]">
                                      {row.include && row.staffId ? formatLKR(rowAmt) : 'Excluded'}
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-emerald-100 text-xs">
                              <span className="text-slate-600">
                                Total Approved Commissions:{' '}
                                <strong className="text-[#0D4A1F]">
                                  {totalSelectedPct.toFixed(2)}% ({formatLKR(totalSelectedAmt)})
                                </strong>
                              </span>
                              <span className="text-slate-600">
                                Net Capital Pool:{' '}
                                <strong className="text-slate-900">
                                  {formatLKR(Math.max(0, principal - totalSelectedAmt))}
                                </strong>
                              </span>
                            </div>
                          </>
                        ) : (
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                            {selectedCommissionResolution.tiers.map((row) => (
                              <div
                                key={row.tier}
                                className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs ${
                                  row.include
                                    ? 'bg-emerald-50/50 border-emerald-200'
                                    : 'bg-slate-50 border-slate-200 opacity-70'
                                }`}
                              >
                                <div>
                                  <div className="font-bold text-slate-900">
                                    {row.tierLabel} • {row.staffName}
                                  </div>
                                  <div className="text-[10.5px] text-slate-500">
                                    {row.include ? `${row.ratePct}% eligible` : `Excluded (${row.note})`}
                                  </div>
                                </div>
                                <div className="font-bold text-[#0D4A1F]">
                                  {row.include ? formatLKR(row.amount) : '—'}
                                </div>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    );
                  })()}

                  {(canApprove || canReject) && (
                    <div className="space-y-3 pt-3 border-t border-slate-200">
                      {/* Scanned Approved Agreement / Photo Upload Bar during Approval */}
                      <div className="p-3.5 rounded-xl bg-[#F8FAFC] border border-[#E2E8F0] space-y-2.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div>
                            <div className="text-xs font-bold text-[#0D4A1F]">
                              Attach Scanned Approved Agreement / Document (Optional)
                            </div>
                            <div className="text-[11px] text-slate-500">
                              Images are compressed automatically to WebP; PDFs upload securely alongside approval.
                            </div>
                          </div>
                          <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#0D4A1F] hover:bg-[#083615] text-[#C4E344] text-xs font-bold cursor-pointer">
                            <Upload className="w-3.5 h-3.5" /> Add File (Image / PDF)
                            <input
                              type="file"
                              accept="image/*,.pdf,application/pdf"
                              onChange={(e) => {
                                const f = e.target.files?.[0];
                                if (f) {
                                  setApprovalDocs((prev) => [
                                    ...prev,
                                    { docType: 'signed_agreement', label: 'Signed Agreement', file: f },
                                  ]);
                                }
                                e.target.value = '';
                              }}
                              className="hidden"
                            />
                          </label>
                        </div>

                        {approvalDocs.length > 0 && (
                          <div className="space-y-2">
                            {approvalDocs.map((item, idx) => (
                              <div
                                key={`${item.file.name}-${idx}`}
                                className="flex flex-wrap items-center gap-2 p-2 rounded-lg bg-white border border-emerald-300 text-xs"
                              >
                                <FileText className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                                <input
                                  type="text"
                                  value={item.customName ?? ''}
                                  onChange={(ev) => {
                                    const val = ev.target.value;
                                    setApprovalDocs((prev) =>
                                      prev.map((row, i) => (i === idx ? { ...row, customName: val } : row))
                                    );
                                  }}
                                  placeholder={`Custom name (${item.file.name})`}
                                  className="flex-1 min-w-[160px] rounded-md border border-slate-200 px-2 py-1 text-[11px] text-slate-800 placeholder:text-slate-400 focus:border-[#0D4A1F] outline-none"
                                />
                                <select
                                  value={item.docType}
                                  onChange={(ev) => {
                                    const dt = ev.target.value as DocType;
                                    setApprovalDocs((prev) =>
                                      prev.map((row, i) => (i === idx ? { ...row, docType: dt } : row))
                                    );
                                  }}
                                  className="rounded-md border border-slate-200 px-2 py-1 text-[11px] font-semibold text-slate-700 bg-slate-50"
                                >
                                  <option value="signed_agreement">Signed Agreement</option>
                                  <option value="other">Approval Document</option>
                                  <option value="billing_proof">Bank Slip / Proof</option>
                                </select>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setApprovalDocs((prev) => prev.filter((_, i) => i !== idx))
                                  }
                                  className="text-rose-600 hover:text-rose-800 p-1 cursor-pointer"
                                  title="Remove"
                                >
                                  <X className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>

                      <textarea
                        rows={2}
                        placeholder="Reviewer remarks (mandatory if returning or rejecting)..."
                        value={remarks}
                        onChange={(e) => setRemarks(e.target.value)}
                        className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                      />
                      <label className={`flex items-center gap-2 rounded-xl border px-3 py-2 cursor-pointer select-none ${actionSendSms ? 'bg-emerald-50/70 border-emerald-200' : 'bg-amber-50/80 border-amber-200'}`}>
                        <input
                          type="checkbox"
                          checked={actionSendSms}
                          onChange={(e) => setActionSendSms(e.target.checked)}
                          className="w-4 h-4 accent-[#0D4A1F]"
                        />
                        <span className="text-xs font-bold text-slate-800">
                          Send SMS Notification (Customer / Staff)
                          <span className="ml-1.5 font-normal text-slate-500">
                            {actionSendSms ? '— SMS will be sent on Approve / Return / Reject' : '— Historical / No-SMS mode: SMS skipped'}
                          </span>
                        </span>
                      </label>
                      <div className="flex flex-wrap justify-between items-center gap-2.5">
                        <div>
                          {canReject && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => handleWorkflowAction(selectedProposal, 'reject')}
                              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
                            >
                              <XCircle className="w-4 h-4" /> Reject Proposal
                            </button>
                          )}
                        </div>
                        {canApprove && (
                          <div className="flex flex-wrap gap-2.5">
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => handleWorkflowAction(selectedProposal, 'return')}
                              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-amber-100 hover:bg-amber-200 text-amber-900 text-xs font-bold cursor-pointer disabled:opacity-50"
                            >
                              <RotateCcw className="w-4 h-4" /> Return for Correction
                            </button>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => handleWorkflowAction(selectedProposal, 'approve')}
                              className="inline-flex items-center gap-1.5 px-5 py-2 rounded-xl bg-[#16A34A] hover:bg-[#15803D] text-white text-xs font-bold cursor-pointer disabled:opacity-50"
                            >
                              <CheckCircle2 className="w-4 h-4" />
                              Approve &amp; Generate Schedules
                            </button>
                          </div>
                        )}
                      </div>
                    </div>
                  )}

                  {(selectedProposal.status === 'draft' || selectedProposal.status === 'returned') &&
                    (currentUser?.id === selectedProposal.bdo_id ||
                      canPerform(permissions, 'proposals', 'create') ||
                      canPerform(permissions, 'proposals', 'approve_admin')) && (
                      <div className={`p-4 rounded-xl border space-y-3 ${selectedProposal.status === 'draft' ? 'bg-emerald-50 border-emerald-300' : 'bg-amber-50 border-amber-300'}`}>
                        <div className={`text-xs font-bold ${selectedProposal.status === 'draft' ? 'text-emerald-900' : 'text-amber-900'}`}>
                          {selectedProposal.status === 'draft'
                            ? 'DRAFT PROPOSAL — Download & print the Pre-Sign Proposal above, collect signatures, upload the signed copy, then submit to Admin for Approval.'
                            : 'Returned for Re-do — Attach corrected document(s) above if needed, then resubmit for approval.'}
                        </div>
                        <label className="inline-flex items-center gap-2 text-xs font-bold text-slate-800 cursor-pointer select-none">
                          <input
                            type="checkbox"
                            checked={actionSendSms}
                            onChange={(e) => setActionSendSms(e.target.checked)}
                            className="w-3.5 h-3.5 accent-[#0D4A1F]"
                          />
                          Send Admin SMS Alert on Submit (uncheck for historical deals)
                        </label>
                        <div className="flex flex-wrap items-center gap-2">
                          <input
                            type="text"
                            placeholder={selectedProposal.status === 'draft' ? 'Submission notes for Admin (optional)...' : 'Correction notes for reviewer (optional)...'}
                            value={remarks}
                            onChange={(e) => setRemarks(e.target.value)}
                            className="flex-1 min-w-[220px] rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900"
                          />
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => handleWorkflowAction(selectedProposal, 'submit')}
                            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#0D4A1F] hover:bg-[#083615] text-[#C4E344] text-xs font-bold cursor-pointer disabled:opacity-50"
                          >
                            <CheckCircle2 className="w-4 h-4" />
                            {busy
                              ? 'Submitting...'
                              : selectedProposal.status === 'draft'
                              ? 'Submit Draft to Admin for Approval'
                              : 'Resubmit for Approval'}
                          </button>
                        </div>
                      </div>
                    )}

                  {(currentUser?.role === 'super_admin' || canPerform(permissions, 'proposals', 'approve_admin')) && (
                    <div className="pt-3 border-t border-rose-100 flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[11px] text-slate-500">
                        Admin Record Control • Permanently erase this proposal and linked payouts/commissions
                      </span>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={async () => {
                          const res = await executeAdminDelete(apiFetch, {
                            entityType: 'proposal',
                            id: selectedProposal.id,
                            label: `Deal / Proposal ${selectedProposal.proposal_no}`,
                            warning:
                              'All generated payout schedules, commissions, and approval records for this deal will be permanently deleted.',
                          });
                          if (res.error) {
                            setModalError(res.error);
                          } else if (res.deleted) {
                            setSelectedProposal(null);
                            setFeedback(`Deleted proposal ${selectedProposal.proposal_no}`);
                            await refreshAll();
                          }
                        }}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700 text-xs font-bold cursor-pointer disabled:opacity-50"
                      >
                        <Trash2 className="w-3.5 h-3.5" /> Delete Deal / Proposal
                      </button>
                    </div>
                  )}
                </div>
              );
            })()}
          </div>
        </div>
      )}

      <ReceiptPreviewModal target={previewTarget} onClose={closePreview} />
    </div>
  );
}
