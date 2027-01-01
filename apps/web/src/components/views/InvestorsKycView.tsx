'use client';

import React, { useEffect, useMemo, useState } from 'react';
import {
  UserPlus,
  Eye,
  Upload,
  FileText,
  Download,
  ShieldCheck,
  X,
  Phone,
  MapPin,
  Landmark,
  Table2,
  LayoutGrid,
  Printer,
  FileSignature,
  CheckCircle2,
  Clock,
  Mail,
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  Trash2,
  RotateCcw,
} from 'lucide-react';
import {
  canPerform,
  findDuplicateInvestor,
  formatLKR,
  matchesInvestorQuery,
  numberToWordsLKR,
  resolveProposalAgreementNo,
  type DocType,
  type Investor,
  type InvestorDocument,
} from '@novagreen/shared';
import { useApp } from '@/components/AppProvider';
import { getSupabaseBrowser } from '@/lib/supabase';
import { loadAgreementNumberState } from '@/lib/agreementNumbering';
import {
  exportBenefitPayoutReceiptPdf,
  exportBrandedPdf,
  exportInvestorStatementPdf,
  exportMultiSheetExcel,
  exportNGZAgreementSchedulePdf,
  exportNGZProposalPdf,
} from '@/lib/exports';
import { optimizeUploadFileToWebp } from '@/lib/imageWebp';
import { executeAdminDelete } from '@/lib/adminDelete';
import { ReceiptPreviewModal, useReceiptPreview } from '@/components/ReceiptPreviewModal';
import { prefetchSignedDocUrls } from '@/lib/docPreviewCache';
import { InfoTip } from '@/components/InfoTip';

type ProfileTab = 'bio' | 'plans' | 'transactions' | 'kyc';
type LedgerFilter = 'all' | 'paid' | 'due';

function resolveDocLabel(docType: string, fileName: string): string {
  if (fileName.startsWith('[ADMIN_SEALED_PROPOSAL]')) return 'Admin Sealed Proposal';
  if (fileName.startsWith('[ADMIN_SEALED_AGREEMENT]')) return 'Admin Sealed Agreement';
  if (fileName.startsWith('[ZM_RM_SIGNED_PROPOSAL]')) return 'ZM / RM Signed Proposal';
  if (fileName.startsWith('[INVESTOR_SIGNED_PROPOSAL]') || fileName.startsWith('[SIGNED_PROPOSAL]'))
    return 'Investor-Signed Proposal';
  if (fileName.startsWith('[INVESTOR_SIGNED_AGREEMENT]')) return 'Investor-Signed Agreement';
  if (fileName.startsWith('[SIGNATURE_INVESTOR]')) return 'Investor Digital Signature';
  if (fileName.startsWith('[SIGNATURE_BDO]')) return 'BDO Digital Signature';
  if (fileName.startsWith('[SIGNATURE_MANAGER]')) return 'BM / RM / ZM Signature';
  if (fileName.startsWith('[DRIVING_LICENSE]')) return 'Driving License';
  if (fileName.startsWith('[SIGNATURE]')) return 'Investor Signature';
  return docType.replace(/_/g, ' ');
}

function cleanDocFileName(fileName: string): string {
  return fileName.replace(
    /^\[(ADMIN_SEALED_PROPOSAL|ADMIN_SEALED_AGREEMENT|ZM_RM_SIGNED_PROPOSAL|INVESTOR_SIGNED_PROPOSAL|INVESTOR_SIGNED_AGREEMENT|SIGNED_PROPOSAL|SIGNATURE_INVESTOR|SIGNATURE_BDO|SIGNATURE_MANAGER|DRIVING_LICENSE|SIGNATURE|PAYOUT_RECEIPT:[^\]]+)\]\s*/i,
    ''
  );
}

const DOC_UPLOAD_OPTIONS: Array<{
  id: string;
  docType: DocType;
  label: string;
  tag?: 'DRIVING_LICENSE' | 'SIGNATURE';
}> = [
  { id: 'nic_front', docType: 'nic_front', label: 'NIC Front' },
  { id: 'nic_back', docType: 'nic_back', label: 'NIC Back' },
  { id: 'driving_license', docType: 'other', label: 'Driving License', tag: 'DRIVING_LICENSE' },
  { id: 'passport', docType: 'passport', label: 'Passport' },
  { id: 'signature', docType: 'other', label: 'Investor Signature', tag: 'SIGNATURE' },
  { id: 'signed_agreement', docType: 'signed_agreement', label: 'Signed Agreement' },
  { id: 'photo', docType: 'photo', label: 'Investor Photo' },
  { id: 'billing_proof', docType: 'billing_proof', label: 'Billing Proof' },
];

export function InvestorsKycView({ searchQuery }: { searchQuery: string }) {
  const {
    currentUser,
    permissions,
    hierarchyScope,
    investors,
    investorDocuments,
    proposals,
    payouts,
    plans,
    users,
    branches,
    regions,
    zones,
    refreshAll,
    apiFetch,
  } = useApp();

  const [viewMode, setViewMode] = useState<'datasheet' | 'cards'>('datasheet');
  const [selectedInvestor, setSelectedInvestor] = useState<Investor | null>(null);
  const [profileTab, setProfileTab] = useState<ProfileTab>('bio');
  const [ledgerFilter, setLedgerFilter] = useState<LedgerFilter>('all');
  const [ledgerProposalFilter, setLedgerProposalFilter] = useState<string>('all');
  const [expandedPlanIds, setExpandedPlanIds] = useState<Record<string, boolean>>({});
  const [agreementMap, setAgreementMap] = useState<Record<string, string>>({});
  const [showAddModal, setShowAddModal] = useState(false);
  const [regStep, setRegStep] = useState<1 | 2 | 3>(1);
  const [savingInvestor, setSavingInvestor] = useState(false);
  const [stagedRegDocs, setStagedRegDocs] = useState<
    Array<{ id: string; docType: DocType; label: string; tag?: 'DRIVING_LICENSE' | 'SIGNATURE'; file: File }>
  >([]);
  const [uploading, setUploading] = useState(false);
  const [selectedDocOptionId, setSelectedDocOptionId] = useState('nic_front');
  const [stagedDocFile, setStagedDocFile] = useState<File | null>(null);
  const [stagedDocProposalId, setStagedDocProposalId] = useState<string>('');
  const [docNotice, setDocNotice] = useState<string | null>(null);
  const { previewTarget, openPreview, closePreview } = useReceiptPreview();

  useEffect(() => {
    if (!selectedInvestor) return;
    const docs = investorDocuments.filter((d) => d.investor_id === selectedInvestor.id);
    if (docs.length === 0) return;
    void prefetchSignedDocUrls(
      apiFetch,
      docs.map((d) => ({
        fileName: d.b2_file_name,
        isPdf: d.mime_type === 'application/pdf' || /\.pdf(\?|$)/i.test(d.file_name),
      }))
    );
  }, [selectedInvestor?.id, investorDocuments, apiFetch]);

  const canDeleteInvestors =
    currentUser?.role === 'super_admin' ||
    canPerform(permissions, 'proposals', 'approve_admin') ||
    canPerform(permissions, 'admin', 'manage_users');

  const handleDeleteInvestor = async (inv: Investor) => {
    const invPropCount = proposals.filter((p) => p.investor_id === inv.id).length;
    const res = await executeAdminDelete(apiFetch, {
      entityType: 'investor',
      id: inv.id,
      label: `${inv.full_name} (${inv.investor_code})`,
      warning:
        invPropCount > 0
          ? `This investor has ${invPropCount} investment plan(s)/proposal(s). Deleting them will ALSO permanently delete their proposals, payout schedules, commissions, and KYC files.`
          : 'All KYC files attached to this investor will be permanently removed.',
    });
    if (res.error) {
      window.alert(res.error);
      return;
    }
    if (res.deleted) {
      if (selectedInvestor?.id === inv.id) setSelectedInvestor(null);
      await refreshAll();
    }
  };

  const [form, setForm] = useState({
    full_name: '',
    nic_or_passport: '',
    dob: '',
    gender: 'Male',
    phone: '',
    alt_phone: '',
    email: '',
    residential_address: '',
    correspondence_address: '',
    occupation: '',
    nominee_name: '',
    nominee_nic: '',
    nominee_relationship: '',
    nominee_phone: '',
    bank_name: '',
    bank_branch: '',
    bank_account_no: '',
    bank_account_holder: '',
  });

  useEffect(() => {
    loadAgreementNumberState(getSupabaseBrowser())
      .then((st) => setAgreementMap(st.agreementMap))
      .catch(() => {});
  }, [proposals.length]);

  const duplicateMatch = useMemo(
    () =>
      findDuplicateInvestor(investors, {
        fullName: form.full_name,
        nicOrPassport: form.nic_or_passport,
      }),
    [investors, form.full_name, form.nic_or_passport]
  );

  const scopedProposals = useMemo(
    () => proposals.filter((p) => hierarchyScope.canSeeProposal(p)),
    [proposals, hierarchyScope]
  );

  const scopedInvestors = useMemo(
    () => investors.filter((inv) => hierarchyScope.canSeeInvestor(inv, scopedProposals)),
    [investors, hierarchyScope, scopedProposals]
  );

  const filtered = useMemo(() => {
    if (!searchQuery) return scopedInvestors;
    return scopedInvestors.filter((i) =>
      matchesInvestorQuery(i, searchQuery, { proposals: scopedProposals, agreementMap })
    );
  }, [scopedInvestors, searchQuery, scopedProposals, agreementMap]);

  // Precompute financial metrics per investor for fast datasheet & cards rendering
  const investorStatsMap = useMemo(() => {
    const map = new Map<
      string,
      {
        totalInvested: number;
        benefitsPaid: number;
        leftToPay: number;
        activePlans: number;
        totalPlans: number;
        docsCount: number;
        hasSignature: boolean;
      }
    >();

    for (const inv of scopedInvestors) {
      const invProps = scopedProposals.filter((p) => p.investor_id === inv.id);
      const activeProps = invProps.filter((p) => p.status === 'approved');
      const totalInvested = activeProps.reduce((s, p) => s + Number(p.principal_amount || 0), 0);
      const invPropIds = new Set(invProps.map((p) => p.id));
      const invPays = payouts.filter((pay) => pay.investor_id === inv.id && (hierarchyScope.hasGlobalScope || invPropIds.has(pay.proposal_id)));
      const benefitsPaid = invPays
        .filter((pay) => pay.status === 'paid')
        .reduce((s, pay) => s + Number(pay.amount || 0), 0);
      const leftToPay = invPays
        .filter((pay) => pay.status !== 'paid')
        .reduce((s, pay) => s + Number(pay.amount || 0), 0);
      const docs = investorDocuments.filter(
        (d) => d.investor_id === inv.id && !d.file_name.startsWith('[PAYOUT_RECEIPT:')
      );
      const hasSignature = docs.some(
        (d) => d.file_name.startsWith('[SIGNATURE]') || d.doc_type === 'signed_agreement'
      );

      map.set(inv.id, {
        totalInvested,
        benefitsPaid,
        leftToPay,
        activePlans: activeProps.length,
        totalPlans: invProps.length,
        docsCount: docs.length,
        hasSignature,
      });
    }
    return map;
  }, [scopedInvestors, scopedProposals, payouts, investorDocuments, hierarchyScope.isAdmin]);

  const openInvestorProfile = (inv: Investor, initialTab: ProfileTab = 'bio') => {
    setSelectedInvestor(inv);
    setProfileTab(initialTab);
    setLedgerFilter('all');
    setLedgerProposalFilter('all');
    setStagedDocFile(null);
    setStagedDocProposalId('');
    setDocNotice(null);
  };

  const handleRegisterInvestor = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser) return;
    if (duplicateMatch) {
      alert(duplicateMatch.message);
      return;
    }
    setSavingInvestor(true);
    try {
      const sb = getSupabaseBrowser();
      const { data: existingRows } = await sb
        .from('investors')
        .select('id, investor_code, full_name, nic_or_passport, phone, residential_address');
      const liveDup = findDuplicateInvestor((existingRows as Investor[]) || investors, {
        fullName: form.full_name,
        nicOrPassport: form.nic_or_passport,
      });
      if (liveDup) {
        throw new Error(liveDup.message);
      }

      const code = `INV-${new Date().getFullYear()}-${Math.floor(1000 + Math.random() * 9000)}`;
      const { data: createdInv, error } = await sb
        .from('investors')
        .insert({
          investor_code: code,
          full_name: form.full_name.trim(),
          nic_or_passport: form.nic_or_passport.trim(),
          dob: form.dob || null,
          gender: form.gender || null,
          phone: form.phone.trim(),
          alt_phone: form.alt_phone.trim() || null,
          email: form.email.trim() || null,
          residential_address: form.residential_address.trim(),
          correspondence_address: form.correspondence_address.trim() || null,
          occupation: form.occupation.trim() || null,
          nominee_name: form.nominee_name.trim() || null,
          nominee_nic: form.nominee_nic.trim() || null,
          nominee_relationship: form.nominee_relationship.trim() || null,
          nominee_phone: form.nominee_phone.trim() || null,
          bank_name: form.bank_name.trim() || null,
          bank_branch: form.bank_branch.trim() || null,
          bank_account_no: form.bank_account_no.trim() || null,
          bank_account_holder: form.bank_account_holder.trim() || null,
          assigned_bdo_id: currentUser.id,
          branch_id: currentUser.branch_id || null,
          created_by: currentUser.id,
        })
        .select('id')
        .single();
      if (error || !createdInv) {
        throw new Error(error?.message || 'Unable to register investor');
      }

      const uploadedNames: string[] = [];
      for (const item of stagedRegDocs) {
        const preparedFile = await optimizeUploadFileToWebp(item.file);
        const fd = new FormData();
        fd.append('file', preparedFile);
        fd.append('category', 'kyc');
        fd.append('entityId', createdInv.id);
        fd.append('docType', item.docType);
        const upRes = await apiFetch('/api/storage/upload', { method: 'POST', body: fd });
        const upJson = await upRes.json();
        if (!upRes.ok) {
          throw new Error(upJson.error || `Could not save ${item.label}`);
        }
        const storedName = item.tag ? `[${item.tag}] ${upJson.originalName}` : upJson.originalName;
        await sb.from('investor_documents').insert({
          investor_id: createdInv.id,
          doc_type: item.docType,
          file_name: storedName,
          b2_file_id: upJson.fileId,
          b2_file_name: upJson.fileName,
          b2_bucket: upJson.bucketName,
          mime_type: upJson.mimeType,
          file_size: upJson.contentLength,
          uploaded_by: currentUser.id,
        });
        uploadedNames.push(`${item.label}: ${upJson.originalName}`);
      }

      if (uploadedNames.length > 0) {
        apiFetch('/api/notifications/approval-email', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            eventType: 'document_uploaded',
            title: `New Investor Registered with KYC Docs (${form.full_name})`,
            referenceNo: code,
            investorOrVendor: form.full_name,
            documentName: uploadedNames.join(', '),
            notes: `NIC/Passport: ${form.nic_or_passport} • ${uploadedNames.length} file(s) attached`,
          }),
        }).catch(() => {});
      }

      if (form.phone) {
        apiFetch('/api/sms/send', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            triggerEvent: 'client_created',
            templateId: 'client_welcome',
            recipients: [{ phone: form.phone, name: form.full_name }],
            vars: { fullName: form.full_name, investorCode: code },
            entityId: createdInv.id,
            isAutoTrigger: true,
          }),
        }).catch(() => {});
      }

      await refreshAll();
      setShowAddModal(false);
      setRegStep(1);
      setStagedRegDocs([]);
      setForm({
        full_name: '',
        nic_or_passport: '',
        dob: '',
        gender: 'Male',
        phone: '',
        alt_phone: '',
        email: '',
        residential_address: '',
        correspondence_address: '',
        occupation: '',
        nominee_name: '',
        nominee_nic: '',
        nominee_relationship: '',
        nominee_phone: '',
        bank_name: '',
        bank_branch: '',
        bank_account_no: '',
        bank_account_holder: '',
      });
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Unable to register investor');
    } finally {
      setSavingInvestor(false);
    }
  };

  // NOTE: DB CHECK constraint allows ('nic_front','nic_back','passport','photo','billing_proof','signed_agreement','other').
  // Custom categories like DRIVING_LICENSE and SIGNATURE use doc_type='other' + prefixed file_name tag.
  const handleSaveStagedDocument = async (investorId: string) => {
    if (!stagedDocFile) return;
    const opt = DOC_UPLOAD_OPTIONS.find((o) => o.id === selectedDocOptionId) || DOC_UPLOAD_OPTIONS[0];

    setUploading(true);
    setDocNotice(null);
    try {
      const preparedFile = await optimizeUploadFileToWebp(stagedDocFile);
      const fd = new FormData();
      fd.append('file', preparedFile);
      fd.append('category', 'kyc');
      fd.append('entityId', investorId);
      fd.append('docType', opt.docType);

      const res = await apiFetch('/api/storage/upload', { method: 'POST', body: fd });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Could not save document');

      const storedName = opt.tag ? `[${opt.tag}] ${json.originalName}` : json.originalName;
      const sb = getSupabaseBrowser();
      const { error } = await sb.from('investor_documents').insert({
        investor_id: investorId,
        proposal_id: stagedDocProposalId || null,
        doc_type: opt.docType,
        file_name: storedName,
        b2_file_id: json.fileId,
        b2_file_name: json.fileName,
        b2_bucket: json.bucketName,
        mime_type: json.mimeType,
        file_size: json.contentLength,
        uploaded_by: currentUser?.id || null,
      });
      if (error) throw new Error(error.message);

      apiFetch('/api/notifications/approval-email', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          eventType: 'document_uploaded',
          title: `Investor ${opt.label} Submitted`,
          referenceNo: selectedInvestor?.investor_code,
          investorOrVendor: selectedInvestor?.full_name,
          documentName: json.originalName,
          notes: `Saved in Investor 360° Repository (${opt.label})`,
        }),
      }).catch(() => {});

      setStagedDocFile(null);
      setStagedDocProposalId('');
      setDocNotice(`${opt.label} saved cleanly (${json.originalName}).`);
      await refreshAll();
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Unable to save document');
    } finally {
      setUploading(false);
    }
  };

  const handleReplaceSavedDoc = async (investorId: string, oldDoc: InvestorDocument, newFile: File) => {
    setUploading(true);
    setDocNotice(null);
    try {
      const preparedFile = await optimizeUploadFileToWebp(newFile);
      const fd = new FormData();
      fd.append('file', preparedFile);
      fd.append('category', 'kyc');
      fd.append('entityId', investorId);
      fd.append('docType', oldDoc.doc_type);

      const res = await apiFetch('/api/storage/upload', { method: 'POST', body: fd });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Could not upload replacement document');

      const tagMatch = oldDoc.file_name.match(/^(\[(DRIVING_LICENSE|SIGNATURE)\])\s*/i);
      const storedName = tagMatch ? `${tagMatch[1]} ${json.originalName}` : json.originalName;

      const sb = getSupabaseBrowser();
      const { error: insErr } = await sb.from('investor_documents').insert({
        investor_id: investorId,
        proposal_id: oldDoc.proposal_id || null,
        doc_type: oldDoc.doc_type,
        file_name: storedName,
        b2_file_id: json.fileId,
        b2_file_name: json.fileName,
        b2_bucket: json.bucketName,
        mime_type: json.mimeType,
        file_size: json.contentLength,
        uploaded_by: currentUser?.id || null,
      });
      if (insErr) throw new Error(insErr.message);

      await apiFetch('/api/admin/delete', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ entityType: 'investor_document', id: oldDoc.id }),
      }).catch(() => {});

      setDocNotice(`Replaced ${resolveDocLabel(oldDoc.doc_type, oldDoc.file_name)} with ${json.originalName}.`);
      await refreshAll();
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Unable to replace document');
    } finally {
      setUploading(false);
    }
  };

  const handleDeleteSavedDoc = async (doc: InvestorDocument) => {
    const res = await executeAdminDelete(apiFetch, {
      entityType: 'investor_document',
      id: doc.id,
      label: `${resolveDocLabel(doc.doc_type, doc.file_name)} (${cleanDocFileName(doc.file_name)})`,
    });
    if (res.error) {
      alert(res.error);
      return;
    }
    if (res.deleted) {
      setDocNotice('Document removed.');
      await refreshAll();
    }
  };

  const handleViewDoc = async (b2FileName: string, title = 'Document Preview', subtitle?: string) => {
    await openPreview(b2FileName, title, subtitle);
  };

  const handlePrintPayoutReceipt = async (inv: Investor, pay: (typeof payouts)[number]) => {
    const prop = proposals.find((p) => p.id === pay.proposal_id);
    const planObj = plans.find((pl) => pl.id === prop?.plan_id);
    const agreementNo = prop ? `NGZ${prop.start_date.slice(2, 4)}-${prop.proposal_no.replace(/\D/g, '').slice(-4) || '0101'}` : 'NGZ-AGR';
    const receiptNo = `NGZ-RCP-${new Date().getFullYear()}-${String(pay.installment_no).padStart(2, '0')}-${pay.id.slice(0, 5).toUpperCase()}`;
    const amt = Number(pay.amount || 0);

    await exportBenefitPayoutReceiptPdf({
      receiptNo,
      agreementNo,
      proposalNo: prop?.proposal_no || '—',
      planName: planObj?.name || 'Short term crop cultivation',
      investorName: inv.full_name,
      investorCode: inv.investor_code,
      nicOrPassport: inv.nic_or_passport,
      address: inv.residential_address,
      phone: inv.phone,
      installmentNo: pay.installment_no,
      payoutType: pay.payout_type,
      dueDate: pay.due_date,
      paidAt: pay.paid_at,
      status: pay.status,
      bankReference: pay.bank_reference,
      bankName: inv.bank_name,
      bankBranch: inv.bank_branch,
      bankAccountNo: inv.bank_account_no,
      grossAmount: amt,
      whtDeducted: 0,
      netPaidAmount: amt,
      amountInWords: numberToWordsLKR(amt),
      issuedBy: currentUser?.full_name || 'Nova Green Zest Treasury',
    });
  };

  const handleExport = (mode: 'excel' | 'pdf') => {
    const rows = filtered.map((i) => {
      const st = investorStatsMap.get(i.id);
      return {
        Code: i.investor_code,
        FullName: i.full_name,
        NIC_License_Passport: i.nic_or_passport,
        Phone: i.phone,
        Email: i.email || '-',
        Address: i.residential_address,
        Bank: `${i.bank_name || ''} (${i.bank_account_no || ''})`,
        Nominee: `${i.nominee_name || ''} (${i.nominee_relationship || ''})`,
        ActivePlans: st?.activePlans || 0,
        TotalInvestedLKR: st?.totalInvested || 0,
        BenefitsPaidLKR: st?.benefitsPaid || 0,
        LeftToPayLKR: st?.leftToPay || 0,
        DocsCount: st?.docsCount || 0,
      };
    });

    if (mode === 'excel') {
      exportMultiSheetExcel([{ sheetName: 'Investors_Datasheet', rows }], 'NovaGreen_Investors_Datasheet.xlsx');
    } else {
      exportBrandedPdf({
        title: 'Registered Investors Portfolio & Liability Datasheet',
        columns: ['Code', 'Investor Name', 'NIC / ID', 'Phone', 'Invested', 'Paid Out', 'Left To Pay'],
        rows: rows.map((r) => [
          r.Code,
          r.FullName,
          r.NIC_License_Passport,
          r.Phone,
          formatLKR(r.TotalInvestedLKR),
          formatLKR(r.BenefitsPaidLKR),
          formatLKR(r.LeftToPayLKR),
        ]),
        filename: 'NovaGreen_Investors_Datasheet.pdf',
      });
    }
  };

  const triggerScopedStatement = (
    inv: Investor,
    scope: 'all' | 'investments_only' | 'payouts_paid_only' | 'payouts_due_only'
  ) => {
    exportInvestorStatementPdf({
      investor: inv,
      proposals,
      payouts,
      plans,
      documents: investorDocuments,
      users,
      scope,
    });
  };

  return (
    <div className="space-y-5">
      {/* Page Header & Controls */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <h1 className="text-2xl font-bold text-slate-900">Investors</h1>
          <InfoTip text="Investor records, KYC files, active plans, payout schedules, and statements." />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {/* View Mode Toggle: Datasheet vs Cards */}
          <div className="inline-flex rounded-xl border border-[#E2E8F0] bg-[#F1EFE2] p-1">
            <button
              type="button"
              onClick={() => setViewMode('datasheet')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer transition-colors ${
                viewMode === 'datasheet'
                  ? 'bg-[#0D4A1F] text-[#C4E344] shadow-xs'
                  : 'text-slate-600 hover:text-[#0D4A1F]'
              }`}
            >
              <Table2 className="w-3.5 h-3.5" /> Datasheet
            </button>
            <button
              type="button"
              onClick={() => setViewMode('cards')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer transition-colors ${
                viewMode === 'cards'
                  ? 'bg-[#0D4A1F] text-[#C4E344] shadow-xs'
                  : 'text-slate-600 hover:text-[#0D4A1F]'
              }`}
            >
              <LayoutGrid className="w-3.5 h-3.5" /> Cards
            </button>
          </div>

          {hierarchyScope.hasGlobalScope && canPerform(permissions, 'investors', 'export') && (
            <>
              <button
                onClick={() => handleExport('excel')}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[#E2E8F0] bg-white text-xs font-semibold text-slate-700 hover:border-[#0D4A1F] cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" /> Excel
              </button>
              <button
                onClick={() => handleExport('pdf')}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[#E2E8F0] bg-white text-xs font-semibold text-slate-700 hover:border-[#0D4A1F] cursor-pointer"
              >
                <FileText className="w-3.5 h-3.5" /> Datasheet PDF
              </button>
            </>
          )}
          {canPerform(permissions, 'investors', 'create') && (
            <button
              onClick={() => setShowAddModal(true)}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#0D4A1F] hover:bg-[#083615] text-[#C4E344] font-bold text-sm shadow-xs cursor-pointer"
            >
              <UserPlus className="w-4 h-4" /> Register Investor
            </button>
          )}
        </div>
      </div>

      {/* DATASHEET VIEW */}
      {viewMode === 'datasheet' && (
        <div className="bg-white rounded-2xl border border-[#E2E8F0] shadow-sm overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left border-collapse min-w-[1140px]">
              <thead className="bg-[#0D4A1F] text-white uppercase tracking-wider text-[11px]">
                <tr>
                  <th className="py-3 px-3.5 font-bold">Code</th>
                  <th className="py-3 px-3.5 font-bold">Investor Bio-Data</th>
                  <th className="py-3 px-3.5 font-bold">NIC / Passport / License</th>
                  <th className="py-3 px-3.5 font-bold">Contact &amp; Email</th>
                  <th className="py-3 px-3.5 font-bold">Address</th>
                  <th className="py-3 px-3.5 font-bold">Bank &amp; Nominee</th>
                  <th className="py-3 px-3.5 font-bold text-right">Total Invested</th>
                  <th className="py-3 px-3.5 font-bold text-right">Benefits Paid</th>
                  <th className="py-3 px-3.5 font-bold text-right">Left To Pay</th>
                  <th className="py-3 px-3.5 font-bold text-center">KYC &amp; Sign</th>
                  <th className="py-3 px-3.5 font-bold text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EFECE0]">
                {filtered.map((inv, idx) => {
                  const st = investorStatsMap.get(inv.id) || {
                    totalInvested: 0,
                    benefitsPaid: 0,
                    leftToPay: 0,
                    activePlans: 0,
                    totalPlans: 0,
                    docsCount: 0,
                    hasSignature: false,
                  };
                  return (
                    <tr
                      key={inv.id}
                      onClick={() => openInvestorProfile(inv, 'bio')}
                      className={`cursor-pointer transition-colors hover:bg-[#F8FAFC] ${
                        idx % 2 === 1 ? 'bg-[#FCFBF7]' : 'bg-white'
                      }`}
                    >
                      <td className="py-3 px-3.5 font-mono font-bold text-[#0D4A1F] whitespace-nowrap">
                        {inv.investor_code}
                        <div className="text-[10px] font-sans font-normal text-slate-400">
                          {st.activePlans} Active / {st.totalPlans} Plan{st.totalPlans === 1 ? '' : 's'}
                        </div>
                      </td>
                      <td className="py-3 px-3.5">
                        <div className="font-bold text-slate-900 text-[13px]">{inv.full_name}</div>
                        <div className="text-[11px] text-slate-500">{inv.occupation || 'Private Investor'}</div>
                      </td>
                      <td className="py-3 px-3.5 font-mono font-semibold text-slate-800 whitespace-nowrap">
                        {inv.nic_or_passport}
                      </td>
                      <td className="py-3 px-3.5">
                        <div className="font-semibold text-slate-800 whitespace-nowrap">{inv.phone}</div>
                        <div className="text-[11px] text-slate-500 truncate max-w-[170px]">{inv.email || 'No email'}</div>
                      </td>
                      <td className="py-3 px-3.5 max-w-[200px]">
                        <div className="truncate text-slate-700" title={inv.residential_address}>
                          {inv.residential_address}
                        </div>
                      </td>
                      <td className="py-3 px-3.5 max-w-[190px]">
                        <div className="font-medium text-slate-800 truncate">
                          {inv.bank_name || '—'} • {inv.bank_account_no || '—'}
                        </div>
                        <div className="text-[11px] text-slate-500 truncate">
                          Nominee: {inv.nominee_name || '—'}
                        </div>
                      </td>
                      <td className="py-3 px-3.5 text-right font-extrabold text-[#0D4A1F] whitespace-nowrap">
                        {formatLKR(st.totalInvested)}
                      </td>
                      <td className="py-3 px-3.5 text-right font-bold text-emerald-700 whitespace-nowrap">
                        {formatLKR(st.benefitsPaid)}
                      </td>
                      <td className="py-3 px-3.5 text-right font-bold text-amber-700 whitespace-nowrap">
                        {formatLKR(st.leftToPay)}
                      </td>
                      <td className="py-3 px-3.5 text-center whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          <span className="px-2 py-0.5 rounded-md bg-lime-100 text-[#0D4A1F] font-bold text-[10px]">
                            {st.docsCount} Docs
                          </span>
                          {st.hasSignature && (
                            <span
                              title="Signature / Signed Agreement Recorded"
                              className="px-1.5 py-0.5 rounded-md bg-emerald-100 text-emerald-800 font-bold text-[10px]"
                            >
                              Signed
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="py-3 px-3.5 text-right whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => openInvestorProfile(inv, 'bio')}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#0D4A1F] text-[#C4E344] text-[11px] font-bold cursor-pointer hover:bg-[#083615]"
                          >
                            <Eye className="w-3 h-3" /> 360°
                          </button>
                          <button
                            type="button"
                            title="Print Full Statement PDF"
                            onClick={() => triggerScopedStatement(inv, 'all')}
                            className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg border border-[#E2E8F0] bg-white text-slate-700 text-[11px] font-bold cursor-pointer hover:border-[#0D4A1F]"
                          >
                            <Printer className="w-3 h-3" /> PDF
                          </button>
                          {canDeleteInvestors && (
                            <button
                              type="button"
                              title={`Delete ${inv.full_name}`}
                              onClick={() => void handleDeleteInvestor(inv)}
                              className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700 text-[11px] font-bold cursor-pointer"
                            >
                              <Trash2 className="w-3 h-3" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
                {filtered.length === 0 && (
                  <tr>
                    <td colSpan={11} className="py-10 text-center text-slate-400">
                      No investors match your current search filter.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* CARDS VIEW */}
      {viewMode === 'cards' && (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {filtered.map((inv) => {
            const st = investorStatsMap.get(inv.id) || {
              totalInvested: 0,
              benefitsPaid: 0,
              leftToPay: 0,
              activePlans: 0,
              totalPlans: 0,
              docsCount: 0,
              hasSignature: false,
            };

            return (
              <div
                key={inv.id}
                className="bg-white rounded-2xl border border-[#E2E8F0] p-5 shadow-sm flex flex-col justify-between gap-4 hover:border-[#0D4A1F]/40 transition-colors"
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <span className="text-[11px] font-bold px-2 py-0.5 rounded-md bg-[#F1EFE2] text-[#0D4A1F]">
                        {inv.investor_code}
                      </span>
                      <h3 className="text-base font-bold text-slate-900 mt-1.5">{inv.full_name}</h3>
                      <p className="text-xs text-slate-500">ID: {inv.nic_or_passport}</p>
                    </div>
                    <span className="inline-flex items-center gap-1 text-[11px] font-bold px-2 py-1 rounded-lg bg-[#C4E344]/35 text-[#0D4A1F]">
                      <ShieldCheck className="w-3.5 h-3.5" /> {st.docsCount} Docs
                    </span>
                  </div>

                  <div className="mt-3 space-y-1.5 text-xs text-slate-600">
                    <div className="flex items-center gap-2">
                      <Phone className="w-3.5 h-3.5 text-slate-400" /> {inv.phone}
                    </div>
                    <div className="flex items-center gap-2">
                      <Mail className="w-3.5 h-3.5 text-slate-400" /> {inv.email || 'No email'}
                    </div>
                    <div className="flex items-center gap-2">
                      <MapPin className="w-3.5 h-3.5 text-slate-400" />
                      <span className="truncate">{inv.residential_address}</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <Landmark className="w-3.5 h-3.5 text-slate-400" />
                      <span className="truncate">
                        {inv.bank_name || 'No bank'} • {inv.bank_account_no || 'N/A'}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-2 pt-3 border-t border-slate-100 text-[11px]">
                  <div>
                    <div className="text-slate-400">Invested</div>
                    <div className="font-extrabold text-[#0D4A1F]">{formatLKR(st.totalInvested)}</div>
                  </div>
                  <div>
                    <div className="text-slate-400">Paid Out</div>
                    <div className="font-bold text-emerald-700">{formatLKR(st.benefitsPaid)}</div>
                  </div>
                  <div>
                    <div className="text-slate-400">Left To Pay</div>
                    <div className="font-bold text-amber-700">{formatLKR(st.leftToPay)}</div>
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2 pt-2">
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => triggerScopedStatement(inv, 'all')}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl border border-[#E2E8F0] text-slate-700 text-xs font-bold cursor-pointer hover:border-[#0D4A1F]"
                    >
                      <Printer className="w-3.5 h-3.5" /> Statement
                    </button>
                    {canDeleteInvestors && (
                      <button
                        type="button"
                        title={`Delete ${inv.full_name}`}
                        onClick={() => void handleDeleteInvestor(inv)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700 text-xs font-bold cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => openInvestorProfile(inv, 'bio')}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-[#0D4A1F] text-[#C4E344] text-xs font-bold cursor-pointer hover:bg-[#083615]"
                  >
                    <Eye className="w-3.5 h-3.5" /> Open Full 360° Profile
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* INVESTOR FULL 360 PROFILE MODAL */}
      {selectedInvestor && (() => {
        const invProposals = scopedProposals.filter((p) => p.investor_id === selectedInvestor.id);
        const invPropIds = new Set(invProposals.map((p) => p.id));
        const invPayouts = payouts
          .filter((pay) => pay.investor_id === selectedInvestor.id && (hierarchyScope.hasGlobalScope || invPropIds.has(pay.proposal_id)))
          .sort((a, b) => a.due_date.localeCompare(b.due_date) || a.installment_no - b.installment_no);
        const activeProposals = invProposals.filter((p) => {
          if (p.status !== 'approved') return false;
          const pPays = invPayouts.filter((pay) => pay.proposal_id === p.id);
          const allSettled = pPays.length > 0 && pPays.every((pay) => pay.status === 'paid');
          return !allSettled;
        });
        const totalInvested = invProposals
          .filter((p) => p.status === 'approved')
          .reduce((s, p) => s + Number(p.principal_amount || 0), 0);
        const benefitsPaid = invPayouts
          .filter((pay) => pay.status === 'paid')
          .reduce((s, pay) => s + Number(pay.amount || 0), 0);
        const leftToPay = invPayouts
          .filter((pay) => pay.status !== 'paid')
          .reduce((s, pay) => s + Number(pay.amount || 0), 0);
        const nextOverallDue = invPayouts.find((p) => p.status !== 'paid');
        const allInvDocs = investorDocuments.filter((d) => d.investor_id === selectedInvestor.id);
        const invDocs = allInvDocs.filter((d) => !d.file_name.startsWith('[PAYOUT_RECEIPT:'));
        const findPayoutSlip = (payoutId: string) =>
          allInvDocs.find((d) => d.file_name.startsWith(`[PAYOUT_RECEIPT:${payoutId}]`));
        const ledgerByPlan =
          ledgerProposalFilter === 'all'
            ? invPayouts
            : invPayouts.filter((p) => p.proposal_id === ledgerProposalFilter);
        const filteredTransactions =
          ledgerFilter === 'paid'
            ? ledgerByPlan.filter((p) => p.status === 'paid')
            : ledgerFilter === 'due'
              ? ledgerByPlan.filter((p) => p.status !== 'paid')
              : ledgerByPlan;

        const lookupUser = (uid?: string | null) => users.find((u) => u.id === uid);

        return (
          <div className="fixed inset-0 z-50 bg-slate-950/65 backdrop-blur-xs flex items-center justify-center p-3 sm:p-5 overflow-y-auto">
            <div className="bg-white rounded-2xl max-w-5xl w-full max-h-[92vh] overflow-y-auto shadow-2xl border border-[#E2E8F0]">
              {/* Modal Top Branded Header */}
              <div className="px-6 py-4 bg-[#0D4A1F] text-white sticky top-0 z-10 border-b border-white/10">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="px-2 py-0.5 rounded-md bg-[#C4E344] text-[#0D4A1F] text-[11px] font-extrabold">
                        {selectedInvestor.investor_code}
                      </span>
                      <span className="text-xs text-emerald-100">
                        ID / NIC / Passport: <strong className="text-white">{selectedInvestor.nic_or_passport}</strong>
                      </span>
                    </div>
                    <h2 className="text-xl font-extrabold mt-1">{selectedInvestor.full_name}</h2>
                    <p className="text-xs text-emerald-100 mt-0.5">
                      {selectedInvestor.phone} • {selectedInvestor.email || 'No email'} • {selectedInvestor.occupation || 'Investor'}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => triggerScopedStatement(selectedInvestor, 'all')}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#C4E344] hover:bg-[#b5d634] text-[#0D4A1F] text-[11px] font-extrabold cursor-pointer"
                    >
                      <Printer className="w-3.5 h-3.5" /> Full Statement PDF
                    </button>
                    <button
                      type="button"
                      onClick={() => triggerScopedStatement(selectedInvestor, 'investments_only')}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white/15 hover:bg-white/25 text-white text-[11px] font-bold cursor-pointer"
                    >
                      <FileText className="w-3 h-3" /> Investments Only
                    </button>
                    <button
                      type="button"
                      onClick={() => triggerScopedStatement(selectedInvestor, 'payouts_paid_only')}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white/15 hover:bg-white/25 text-white text-[11px] font-bold cursor-pointer"
                    >
                      <CheckCircle2 className="w-3 h-3" /> Benefits Paid PDF
                    </button>
                    <button
                      type="button"
                      onClick={() => triggerScopedStatement(selectedInvestor, 'payouts_due_only')}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white/15 hover:bg-white/25 text-white text-[11px] font-bold cursor-pointer"
                    >
                      <Clock className="w-3 h-3" /> Remaining Due PDF
                    </button>
                    {canDeleteInvestors && (
                      <button
                        type="button"
                        onClick={() => void handleDeleteInvestor(selectedInvestor)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-bold cursor-pointer"
                      >
                        <Trash2 className="w-3 h-3" /> Delete Investor
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setSelectedInvestor(null)}
                      className="ml-1 p-1 rounded-lg text-emerald-200 hover:text-white hover:bg-white/10 cursor-pointer"
                    >
                      <X className="w-5 h-5" />
                    </button>
                  </div>
                </div>

                {/* 4 Profile Sub-Tabs */}
                <div className="flex flex-wrap gap-1.5 mt-4">
                  {(
                    [
                      { id: 'bio', label: 'Bio-Data, IDs & Nominee' },
                      { id: 'plans', label: `Investment Plans & Agreements (${invProposals.length})` },
                      { id: 'transactions', label: `Transactions & Payout Ledger (${invPayouts.length})` },
                      { id: 'kyc', label: `KYC Docs & Signatures (${invDocs.length})` },
                    ] as { id: ProfileTab; label: string }[]
                  ).map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setProfileTab(t.id)}
                      className={`px-3.5 py-1.5 rounded-lg text-xs font-bold cursor-pointer transition-colors ${
                        profileTab === t.id
                          ? 'bg-[#C4E344] text-[#0D4A1F]'
                          : 'bg-white/10 text-emerald-100 hover:bg-white/20'
                      }`}
                    >
                      {t.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="p-6 space-y-6 bg-[#F8FAFC]">
                {/* 4 KPI Summary Strip */}
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                  <div className="p-3.5 rounded-xl bg-white border border-[#E2E8F0]">
                    <div className="text-[11px] font-bold uppercase text-slate-400">Total Capital Invested</div>
                    <div className="text-lg font-extrabold text-[#0D4A1F] mt-0.5">{formatLKR(totalInvested)}</div>
                  </div>
                  <div className="p-3.5 rounded-xl bg-white border border-emerald-200">
                    <div className="text-[11px] font-bold uppercase text-emerald-700">Benefits &amp; Payouts Paid</div>
                    <div className="text-lg font-extrabold text-emerald-700 mt-0.5">{formatLKR(benefitsPaid)}</div>
                  </div>
                  <div className="p-3.5 rounded-xl bg-white border border-amber-200">
                    <div className="text-[11px] font-bold uppercase text-amber-800">Balance Left To Pay</div>
                    <div className="text-lg font-extrabold text-amber-800 mt-0.5">{formatLKR(leftToPay)}</div>
                  </div>
                  <div className="p-3.5 rounded-xl bg-white border border-[#E2E8F0]">
                    <div className="text-[11px] font-bold uppercase text-slate-400">Active Investment Plans</div>
                    <div className="text-lg font-extrabold text-slate-900 mt-0.5">
                      {activeProposals.length} Active / {invProposals.length} Total
                    </div>
                  </div>
                </div>

                {/* TAB 1: BIO-DATA, BANK & NOMINEE */}
                {profileTab === 'bio' && (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-sm">
                    <div className="p-5 rounded-xl bg-white border border-[#E2E8F0] space-y-2">
                      <div className="text-xs font-extrabold uppercase text-[#0D4A1F] border-b border-slate-100 pb-2">
                        Identity &amp; Contact Bio-Data
                      </div>
                      <div className="grid grid-cols-3 gap-2 text-xs">
                        <span className="text-slate-500">Full Name:</span>
                        <span className="col-span-2 font-bold text-slate-900">{selectedInvestor.full_name}</span>
                        <span className="text-slate-500">NIC / DL / Passport:</span>
                        <span className="col-span-2 font-mono font-bold text-[#0D4A1F]">{selectedInvestor.nic_or_passport}</span>
                        <span className="text-slate-500">Primary Phone:</span>
                        <span className="col-span-2 font-semibold">{selectedInvestor.phone}</span>
                        <span className="text-slate-500">Alt Phone:</span>
                        <span className="col-span-2">{selectedInvestor.alt_phone || '—'}</span>
                        <span className="text-slate-500">Email:</span>
                        <span className="col-span-2">{selectedInvestor.email || '—'}</span>
                        <span className="text-slate-500">DOB / Gender:</span>
                        <span className="col-span-2">{selectedInvestor.dob || '—'} • {selectedInvestor.gender || '—'}</span>
                        <span className="text-slate-500">Occupation:</span>
                        <span className="col-span-2">{selectedInvestor.occupation || '—'}</span>
                        <span className="text-slate-500">Residential Addr:</span>
                        <span className="col-span-2">{selectedInvestor.residential_address}</span>
                        <span className="text-slate-500">Correspondence:</span>
                        <span className="col-span-2">{selectedInvestor.correspondence_address || 'Same as residential'}</span>
                      </div>
                    </div>

                    <div className="p-5 rounded-xl bg-white border border-[#E2E8F0] space-y-4">
                      <div className="space-y-2">
                        <div className="text-xs font-extrabold uppercase text-[#0D4A1F] border-b border-slate-100 pb-2">
                          Disbursement Bank Details
                        </div>
                        <div className="grid grid-cols-3 gap-2 text-xs">
                          <span className="text-slate-500">Bank Name:</span>
                          <span className="col-span-2 font-bold text-slate-900">{selectedInvestor.bank_name || '—'}</span>
                          <span className="text-slate-500">Branch:</span>
                          <span className="col-span-2">{selectedInvestor.bank_branch || '—'}</span>
                          <span className="text-slate-500">Account No:</span>
                          <span className="col-span-2 font-mono font-bold">{selectedInvestor.bank_account_no || '—'}</span>
                          <span className="text-slate-500">Account Holder:</span>
                          <span className="col-span-2">{selectedInvestor.bank_account_holder || '—'}</span>
                        </div>
                      </div>

                      <div className="space-y-2 pt-2 border-t border-slate-100">
                        <div className="text-xs font-extrabold uppercase text-[#0D4A1F]">Beneficiary / Nominee</div>
                        <div className="grid grid-cols-3 gap-2 text-xs">
                          <span className="text-slate-500">Nominee Name:</span>
                          <span className="col-span-2 font-bold">{selectedInvestor.nominee_name || '—'}</span>
                          <span className="text-slate-500">Relationship:</span>
                          <span className="col-span-2">{selectedInvestor.nominee_relationship || '—'}</span>
                          <span className="text-slate-500">Nominee NIC:</span>
                          <span className="col-span-2 font-mono">{selectedInvestor.nominee_nic || '—'}</span>
                          <span className="text-slate-500">Nominee Phone:</span>
                          <span className="col-span-2">{selectedInvestor.nominee_phone || '—'}</span>
                        </div>
                      </div>
                    </div>
                  </div>
                )}

                {/* TAB 2: INVESTMENT PLANS, PROGRESS & PROPOSAL / AGREEMENT PRINTING */}
                {profileTab === 'plans' && (
                  <div className="space-y-3">
                    {invProposals.length > 0 && (
                      <div className="rounded-xl bg-[#ECF6D5] border border-[#0D4A1F]/20 px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs">
                        <div className="font-extrabold text-[#0D4A1F]">
                          {invProposals.length} Investment Plan{invProposals.length === 1 ? '' : 's'} ({activeProposals.length} Active) • Combined Active Capital: {formatLKR(totalInvested)}
                        </div>
                        <div className="font-semibold text-slate-700">
                          {nextOverallDue
                            ? `Next Upcoming Payout: ${nextOverallDue.due_date} (${formatLKR(nextOverallDue.amount)})`
                            : 'All scheduled installments settled'}
                        </div>
                      </div>
                    )}
                    {invProposals.length === 0 && (
                      <div className="bg-white rounded-xl border border-[#E2E8F0] p-8 text-center text-sm text-slate-500">
                        No investment proposals recorded yet for {selectedInvestor.full_name}.
                      </div>
                    )}
                    {invProposals.map((p, idx) => {
                      const plan = plans.find((pl) => pl.id === p.plan_id);
                      const propPayouts = invPayouts.filter((pay) => pay.proposal_id === p.id);
                      const paidForProp = propPayouts
                        .filter((pay) => pay.status === 'paid')
                        .reduce((s, pay) => s + Number(pay.amount || 0), 0);
                      const leftForProp = propPayouts
                        .filter((pay) => pay.status !== 'paid')
                        .reduce((s, pay) => s + Number(pay.amount || 0), 0);
                      const paidCount = propPayouts.filter((pay) => pay.status === 'paid').length;
                      const totalCount = propPayouts.length;
                      const progressPct = totalCount > 0 ? Math.round((paidCount / totalCount) * 100) : 0;
                      const nextPropDue = propPayouts.find((pay) => pay.status !== 'paid');
                      const isExpanded = Boolean(expandedPlanIds[p.id]);

                      const advisor = lookupUser(p.bdo_id || p.submitted_by);
                      const branch = branches.find((b) => b.id === (p.branch_id || advisor?.branch_id));
                      const region = regions.find((r) => r.id === (p.region_id || branch?.region_id));
                      const zone = zones.find((z) => z.id === (p.zone_id || region?.zone_id));
                      const agreementNo = resolveProposalAgreementNo(p, agreementMap);
                      const isPlanCompleted = p.status === 'approved' && totalCount > 0 && paidCount === totalCount;
                      const isAdminUser = canPerform(permissions, 'proposals', 'approve_admin');
                      const planSignedDocs = invDocs.filter((d) => {
                        if (d.proposal_id !== p.id) return false;
                        const isSealed =
                          d.file_name.startsWith('[ADMIN_SEALED_PROPOSAL]') ||
                          d.file_name.startsWith('[ADMIN_SEALED_AGREEMENT]');
                        const isSigned =
                          d.doc_type === 'signed_agreement' ||
                          d.file_name.startsWith('[SIGNED_PROPOSAL]') ||
                          d.file_name.startsWith('[ZM_RM_SIGNED_PROPOSAL]') ||
                          d.file_name.startsWith('[INVESTOR_SIGNED_PROPOSAL]') ||
                          d.file_name.startsWith('[INVESTOR_SIGNED_AGREEMENT]') ||
                          isSealed;
                        if (!isSigned) return false;
                        if (p.status === 'approved' && !isAdminUser) return isSealed;
                        return true;
                      });

                      return (
                        <div key={p.id} className="bg-white rounded-xl border border-[#E2E8F0] p-5 space-y-4">
                          <div className="flex flex-wrap items-start justify-between gap-3">
                            <div>
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="font-bold text-[10px] uppercase px-2 py-0.5 rounded bg-slate-100 text-slate-700">
                                  Plan {idx + 1} of {invProposals.length}
                                </span>
                                <span className="font-mono font-extrabold text-xs px-2 py-0.5 rounded bg-[#0D4A1F] text-[#C4E344]">
                                  {agreementNo}
                                </span>
                                <span className="font-mono text-xs text-slate-500">{p.proposal_no}</span>
                                <span
                                  className={`px-2 py-0.5 rounded-full text-[11px] font-bold uppercase ${
                                    isPlanCompleted
                                      ? 'bg-slate-200 text-slate-800'
                                      : 'bg-lime-100 text-[#0D4A1F]'
                                  }`}
                                >
                                  {isPlanCompleted ? 'COMPLETED / SETTLED' : p.status.replace(/_/g, ' ')}
                                </span>
                              </div>
                              <h4 className="text-base font-extrabold text-slate-900 mt-1.5">
                                {plan?.name || 'Custom Mutually Agreed Investment Plan'}
                              </h4>
                              <p className="text-xs text-slate-500">
                                {p.annual_interest_rate}% p.a. • {p.tenure_months} Months ({p.payout_frequency}) • Term: {p.start_date} to {p.maturity_date}
                              </p>
                            </div>

                            <div className="flex flex-wrap gap-2">
                              <button
                                type="button"
                                onClick={() =>
                                  setExpandedPlanIds((prev) => ({ ...prev, [p.id]: !prev[p.id] }))
                                }
                                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-[#E2E8F0] bg-white hover:border-[#0D4A1F] text-xs font-bold text-slate-700 cursor-pointer"
                              >
                                {isExpanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                                Installments ({totalCount})
                              </button>
                              {planSignedDocs.map((sd) => (
                                <button
                                  key={sd.id}
                                  type="button"
                                  onClick={() =>
                                    void openPreview(
                                      sd.b2_file_name,
                                      `${resolveDocLabel(sd.doc_type, sd.file_name)} — ${agreementNo}`,
                                      cleanDocFileName(sd.file_name)
                                    )
                                  }
                                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-xs font-bold text-[#0D4A1F] cursor-pointer"
                                >
                                  <Eye className="w-3.5 h-3.5" /> {resolveDocLabel(sd.doc_type, sd.file_name)}
                                </button>
                              ))}
                              {(canPerform(permissions, 'proposals', 'approve_admin') || p.status !== 'approved') && (
                                <>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      void exportNGZProposalPdf({
                                        proposalNo: p.proposal_no,
                                        agreementNo,
                                        planName: plan?.name || 'Custom Plan',
                                        principalAmount: Number(p.principal_amount),
                                        annualInterestRate: Number(p.annual_interest_rate),
                                        tenureMonths: Number(p.tenure_months),
                                        payoutFrequency: p.payout_frequency,
                                        startDate: p.start_date,
                                        maturityDate: p.maturity_date,
                                        investorName: selectedInvestor.full_name,
                                        nicOrPassport: selectedInvestor.nic_or_passport,
                                        dob: selectedInvestor.dob,
                                        phone: selectedInvestor.phone,
                                        address: selectedInvestor.residential_address,
                                        occupation: selectedInvestor.occupation,
                                        nomineeName: selectedInvestor.nominee_name,
                                        nomineeNic: selectedInvestor.nominee_nic,
                                        nomineeRelationship: selectedInvestor.nominee_relationship,
                                        bankHolder: selectedInvestor.bank_account_holder,
                                        bankName: selectedInvestor.bank_name,
                                        bankAccountNo: selectedInvestor.bank_account_no,
                                        bankBranch: selectedInvestor.bank_branch,
                                        advisorName: advisor?.full_name,
                                        advisorCode: advisor?.employee_code || undefined,
                                        advisorBranch: branch?.name,
                                        advisorRegion: region?.name,
                                        advisorZone: zone?.name,
                                        status: p.status,
                                      })
                                    }
                                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] hover:border-[#0D4A1F] text-xs font-bold text-[#0D4A1F] cursor-pointer"
                                  >
                                    <FileText className="w-3.5 h-3.5" /> Proposal PDF
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      void exportNGZAgreementSchedulePdf({
                                        agreementNo,
                                        proposalNo: p.proposal_no,
                                        planName: plan?.name || 'Custom Plan',
                                        investorName: selectedInvestor.full_name,
                                        address: selectedInvestor.residential_address,
                                        nicOrPassport: selectedInvestor.nic_or_passport,
                                        nomineeName: selectedInvestor.nominee_name,
                                        nomineeNic: selectedInvestor.nominee_nic,
                                        startDate: p.start_date,
                                        maturityDate: p.maturity_date,
                                        principalAmount: Number(p.principal_amount),
                                        annualInterestRate: Number(p.annual_interest_rate),
                                        tenureMonths: Number(p.tenure_months),
                                        payoutFrequency: p.payout_frequency,
                                      })
                                    }
                                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0D4A1F] hover:bg-[#083615] text-[#C4E344] text-xs font-bold cursor-pointer"
                                  >
                                    <Printer className="w-3.5 h-3.5" /> Agreement (8.5×14)
                                  </button>
                                </>
                              )}
                            </div>
                          </div>

                          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 text-xs pt-2 border-t border-slate-100">
                            <div>
                              <span className="text-slate-400">Principal Invested</span>
                              <div className="font-extrabold text-slate-900 text-sm">{formatLKR(p.principal_amount)}</div>
                            </div>
                            <div>
                              <span className="text-slate-400">Benefits / Returns Paid</span>
                              <div className="font-extrabold text-emerald-700 text-sm">{formatLKR(paidForProp)}</div>
                            </div>
                            <div>
                              <span className="text-slate-400">Remaining Left To Pay</span>
                              <div className="font-extrabold text-amber-700 text-sm">{formatLKR(leftForProp)}</div>
                            </div>
                            <div>
                              <span className="text-slate-400">Next Upcoming Due</span>
                              <div className="font-extrabold text-[#0D4A1F] text-sm">
                                {nextPropDue ? `${nextPropDue.due_date} (${formatLKR(nextPropDue.amount, true)})` : 'Settled'}
                              </div>
                            </div>
                          </div>

                          {/* Plan-specific Signed Agreements & Documents */}
                          {(() => {
                            const planDocs = invDocs.filter((d) => d.proposal_id === p.id);
                            if (planDocs.length === 0) return null;
                            return (
                              <div className="flex flex-wrap items-center gap-1.5 pt-1">
                                <span className="text-[11px] font-bold text-slate-500">Plan Docs:</span>
                                {planDocs.map((pd) => (
                                  <button
                                    key={pd.id}
                                    type="button"
                                    onClick={() =>
                                      void handleViewDoc(
                                        pd.b2_file_name,
                                        `${resolveDocLabel(pd.doc_type, pd.file_name)} — ${agreementNo}`,
                                        `${plan?.name || 'Custom Plan'} (${p.proposal_no}) • ${cleanDocFileName(pd.file_name)}`
                                      )
                                    }
                                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-[#0D4A1F] text-[11px] font-bold cursor-pointer"
                                  >
                                    <FileText className="w-3 h-3" />
                                    {resolveDocLabel(pd.doc_type, pd.file_name)}: {cleanDocFileName(pd.file_name)}
                                  </button>
                                ))}
                              </div>
                            );
                          })()}

                          {/* Installment Progress Bar */}
                          <div>
                            <div className="flex items-center justify-between text-[11px] font-semibold text-slate-600 mb-1">
                              <span>Plan Settlement Progress</span>
                              <span>
                                {paidCount} / {totalCount} Installments Paid ({progressPct}%)
                              </span>
                            </div>
                            <div className="h-2 w-full rounded-full bg-[#F1EFE2] overflow-hidden">
                              <div
                                className="h-full bg-[#0D4A1F] rounded-full transition-all"
                                style={{ width: `${progressPct}%` }}
                              />
                            </div>
                          </div>

                          {/* Expandable Per-Plan Schedule Breakdown */}
                          {isExpanded && (
                            <div className="border-t border-slate-100 pt-3 overflow-x-auto">
                              <table className="w-full text-xs text-left">
                                <thead className="bg-slate-50 text-slate-600 uppercase text-[10px]">
                                  <tr>
                                    <th className="py-2 px-2.5">Inst #</th>
                                    <th className="py-2 px-2.5">Due Date</th>
                                    <th className="py-2 px-2.5">Type</th>
                                    <th className="py-2 px-2.5 text-right">Amount</th>
                                    <th className="py-2 px-2.5">Status</th>
                                    <th className="py-2 px-2.5 text-right">Receipt</th>
                                  </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-100">
                                  {propPayouts.map((pay) => (
                                    <tr key={pay.id} className="hover:bg-[#F8FAFC]">
                                      <td className="py-2 px-2.5 font-bold">#{pay.installment_no}</td>
                                      <td className="py-2 px-2.5 font-mono">{pay.due_date}</td>
                                      <td className="py-2 px-2.5 capitalize">{pay.payout_type.replace(/_/g, ' ')}</td>
                                      <td className="py-2 px-2.5 text-right font-extrabold">{formatLKR(pay.amount)}</td>
                                      <td className="py-2 px-2.5">
                                        <span
                                          className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                                            pay.status === 'paid'
                                              ? 'bg-emerald-100 text-emerald-800'
                                              : pay.status === 'overdue'
                                                ? 'bg-rose-100 text-rose-800'
                                                : 'bg-amber-100 text-amber-800'
                                          }`}
                                        >
                                          {pay.status}
                                        </span>
                                      </td>
                                      <td className="py-2 px-2.5 text-right">
                                        <button
                                          type="button"
                                          onClick={() => void handlePrintPayoutReceipt(selectedInvestor, pay)}
                                          className="inline-flex items-center gap-1 px-2 py-1 rounded bg-[#0D4A1F] text-[#C4E344] text-[10px] font-bold cursor-pointer"
                                        >
                                          <Printer className="w-3 h-3" /> PDF
                                        </button>
                                      </td>
                                    </tr>
                                  ))}
                                  {propPayouts.length === 0 && (
                                    <tr>
                                      <td colSpan={6} className="py-4 text-center text-slate-400">
                                        Installment schedule will be generated upon approval.
                                      </td>
                                    </tr>
                                  )}
                                </tbody>
                              </table>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}

                {/* TAB 3: TRANSACTIONS & PAYOUTS DATASHEET */}
                {profileTab === 'transactions' && (
                  <div className="bg-white rounded-xl border border-[#E2E8F0] overflow-hidden">
                    <div className="p-4 border-b border-slate-100 space-y-2.5">
                      {invProposals.length > 1 && (
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-[11px] font-bold text-slate-500 mr-1">Filter by Plan:</span>
                          <button
                            type="button"
                            onClick={() => setLedgerProposalFilter('all')}
                            className={`px-2.5 py-1 rounded-lg text-[11px] font-bold cursor-pointer ${
                              ledgerProposalFilter === 'all'
                                ? 'bg-[#0D4A1F] text-[#C4E344]'
                                : 'bg-[#F1EFE2] text-slate-600'
                            }`}
                          >
                            All Plans ({invProposals.length})
                          </button>
                          {invProposals.map((pr, idx) => (
                            <button
                              key={pr.id}
                              type="button"
                              onClick={() => setLedgerProposalFilter(pr.id)}
                              className={`px-2.5 py-1 rounded-lg text-[11px] font-bold cursor-pointer ${
                                ledgerProposalFilter === pr.id
                                  ? 'bg-[#0D4A1F] text-[#C4E344]'
                                  : 'bg-[#F1EFE2] text-slate-600'
                              }`}
                            >
                              Plan {idx + 1}: {resolveProposalAgreementNo(pr, agreementMap)}
                            </button>
                          ))}
                        </div>
                      )}
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="inline-flex rounded-xl bg-[#F1EFE2] p-1 gap-1">
                          {(
                            [
                              { id: 'all', label: `All Records (${ledgerByPlan.length})` },
                              {
                                id: 'paid',
                                label: `Benefits Paid (${ledgerByPlan.filter((x) => x.status === 'paid').length})`,
                              },
                              {
                                id: 'due',
                                label: `Left To Pay (${ledgerByPlan.filter((x) => x.status !== 'paid').length})`,
                              },
                            ] as { id: LedgerFilter; label: string }[]
                          ).map((f) => (
                            <button
                              key={f.id}
                              type="button"
                              onClick={() => setLedgerFilter(f.id)}
                              className={`px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer ${
                                ledgerFilter === f.id ? 'bg-[#0D4A1F] text-[#C4E344]' : 'text-slate-600'
                              }`}
                            >
                              {f.label}
                            </button>
                          ))}
                        </div>

                        <button
                          type="button"
                          onClick={() =>
                            triggerScopedStatement(
                              selectedInvestor,
                              ledgerFilter === 'paid'
                                ? 'payouts_paid_only'
                                : ledgerFilter === 'due'
                                  ? 'payouts_due_only'
                                  : 'all'
                            )
                          }
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0D4A1F] text-[#C4E344] text-xs font-bold cursor-pointer"
                        >
                          <Printer className="w-3.5 h-3.5" /> Print This Filtered PDF
                        </button>
                      </div>
                    </div>

                    <div className="overflow-x-auto">
                      <table className="w-full text-xs text-left">
                        <thead className="bg-[#0D4A1F]/5 text-[#0D4A1F] uppercase text-[11px]">
                          <tr>
                            <th className="py-2.5 px-3">Due Date</th>
                            <th className="py-2.5 px-3">Proposal</th>
                            <th className="py-2.5 px-3">Inst #</th>
                            <th className="py-2.5 px-3">Type</th>
                            <th className="py-2.5 px-3 text-right">Amount</th>
                            <th className="py-2.5 px-3">Status</th>
                            <th className="py-2.5 px-3">Paid Date</th>
                            <th className="py-2.5 px-3">Bank Reference</th>
                            <th className="py-2.5 px-3 text-right">Receipts / PDF</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {filteredTransactions.map((pay) => {
                            const prop = invProposals.find((pr) => pr.id === pay.proposal_id);
                            const isPaid = pay.status === 'paid';
                            const isOverdue = pay.status === 'overdue';
                            const slipDoc = findPayoutSlip(pay.id);
                            return (
                              <tr key={pay.id} className="hover:bg-[#F8FAFC]">
                                <td className="py-2.5 px-3 font-mono font-semibold">{pay.due_date}</td>
                                <td className="py-2.5 px-3 font-semibold">{prop?.proposal_no || '—'}</td>
                                <td className="py-2.5 px-3">#{pay.installment_no}</td>
                                <td className="py-2.5 px-3 capitalize">{pay.payout_type.replace(/_/g, ' ')}</td>
                                <td className="py-2.5 px-3 text-right font-extrabold text-slate-900">
                                  {formatLKR(pay.amount)}
                                </td>
                                <td className="py-2.5 px-3">
                                  <span
                                    className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                                      isPaid
                                        ? 'bg-emerald-100 text-emerald-800'
                                        : isOverdue
                                          ? 'bg-rose-100 text-rose-800'
                                          : 'bg-amber-100 text-amber-800'
                                    }`}
                                  >
                                    {pay.status}
                                  </span>
                                </td>
                                <td className="py-2.5 px-3">{pay.paid_at ? pay.paid_at.slice(0, 10) : '—'}</td>
                                <td className="py-2.5 px-3 font-mono text-[11px]">{pay.bank_reference || '—'}</td>
                                <td className="py-2.5 px-3 text-right whitespace-nowrap">
                                  <div className="inline-flex items-center gap-1">
                                    {slipDoc && (
                                      <button
                                        type="button"
                                        onClick={() =>
                                          void handleViewDoc(
                                            slipDoc.b2_file_name,
                                            `Payment Slip • ${prop?.proposal_no || ''} #${pay.installment_no}`,
                                            `${selectedInvestor.full_name} • ${formatLKR(pay.amount)} • Ref: ${pay.bank_reference || 'Settled'}`
                                          )
                                        }
                                        className="px-2 py-1 rounded-md border border-[#E2E8F0] bg-white hover:border-[#0D4A1F] text-[#0D4A1F] text-[11px] font-bold cursor-pointer"
                                      >
                                        View Slip
                                      </button>
                                    )}
                                    <button
                                      type="button"
                                      onClick={() => void handlePrintPayoutReceipt(selectedInvestor, pay)}
                                      className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-[#0D4A1F] text-[#C4E344] text-[11px] font-bold cursor-pointer"
                                    >
                                      <Printer className="w-3 h-3" /> {isPaid ? 'Receipt PDF' : 'Voucher PDF'}
                                    </button>
                                  </div>
                                </td>
                              </tr>
                            );
                          })}
                          {filteredTransactions.length === 0 && (
                            <tr>
                              <td colSpan={9} className="py-8 text-center text-slate-400">
                                No transactions match this filter.
                              </td>
                            </tr>
                          )}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}

                {/* TAB 4: KYC DOCUMENTS, SIGNATURES & APPROVAL SIGN-OFF AUDIT */}
                {profileTab === 'kyc' && (
                  <div className="space-y-4">
                    {/* KYC & Signature Repository */}
                    <div className="p-5 rounded-xl bg-white border border-[#E2E8F0] space-y-4">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <h4 className="font-bold text-[#0D4A1F] text-sm">
                            Identity Documents, Agreements &amp; Signature Records
                          </h4>
                          <p className="text-xs text-slate-500">
                            Images are automatically converted to compact WebP for fast viewing &amp; storage efficiency
                          </p>
                        </div>
                      </div>

                      {docNotice && (
                        <div className="p-2.5 rounded-lg bg-emerald-50 border border-emerald-200 text-xs font-semibold text-emerald-800">
                          {docNotice}
                        </div>
                      )}

                      {canPerform(permissions, 'investors', 'upload_kyc') && (
                        <div className="p-3.5 rounded-xl bg-[#F8FAFC] border border-[#E2E8F0] flex flex-wrap items-center gap-2.5">
                          <select
                            value={selectedDocOptionId}
                            onChange={(e) => setSelectedDocOptionId(e.target.value)}
                            className="rounded-lg border border-[#E2E8F0] bg-white px-3 py-2 text-xs font-semibold text-slate-800"
                          >
                            {DOC_UPLOAD_OPTIONS.map((opt) => (
                              <option key={opt.id} value={opt.id}>
                                {opt.label}
                              </option>
                            ))}
                          </select>

                          {invProposals.length > 0 && (
                            <select
                              value={stagedDocProposalId}
                              onChange={(e) => setStagedDocProposalId(e.target.value)}
                              className="rounded-lg border border-[#E2E8F0] bg-white px-3 py-2 text-xs font-semibold text-slate-800 max-w-xs"
                            >
                              <option value="">Master Investor KYC (All Plans)</option>
                              {invProposals.map((p, idx) => {
                                const pl = plans.find((x) => x.id === p.plan_id);
                                const agrNo = resolveProposalAgreementNo(p, agreementMap);
                                return (
                                  <option key={p.id} value={p.id}>
                                    Plan {idx + 1}: {agrNo} • {pl?.name || 'Custom'} ({formatLKR(p.principal_amount, true)})
                                  </option>
                                );
                              })}
                            </select>
                          )}

                          <label className="cursor-pointer inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-dashed border-[#0D4A1F]/40 bg-white text-xs font-semibold text-slate-700 hover:border-[#0D4A1F]">
                            <Upload className="w-3.5 h-3.5 text-[#0D4A1F]" />
                            <span>
                              {stagedDocFile ? `Attached: ${stagedDocFile.name}` : 'Select Photo / PDF...'}
                            </span>
                            <input
                              type="file"
                              accept="image/*,.pdf"
                              disabled={uploading}
                              className="hidden"
                              onChange={(ev) => {
                                const f = ev.target.files?.[0] || null;
                                setStagedDocFile(f);
                                setDocNotice(null);
                                ev.target.value = '';
                              }}
                            />
                          </label>

                          {stagedDocFile && !uploading && (
                            <button
                              type="button"
                              onClick={() => setStagedDocFile(null)}
                              className="px-2.5 py-2 rounded-lg border border-slate-200 bg-white hover:bg-rose-50 text-xs font-bold text-rose-600 cursor-pointer"
                            >
                              Clear / Re-do
                            </button>
                          )}

                          <button
                            type="button"
                            disabled={!stagedDocFile || uploading}
                            onClick={() => void handleSaveStagedDocument(selectedInvestor.id)}
                            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#0D4A1F] hover:bg-[#083615] disabled:opacity-45 text-[#C4E344] text-xs font-extrabold cursor-pointer"
                          >
                            {uploading ? 'Optimizing & Saving...' : 'Save Document'}
                          </button>
                        </div>
                      )}

                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                        {invDocs
                          .filter((doc) => {
                            const isAdminUser = canPerform(permissions, 'proposals', 'approve_admin');
                            if (isAdminUser) return true;
                            const linkedProp = doc.proposal_id
                              ? invProposals.find((p) => p.id === doc.proposal_id) || null
                              : null;
                            const isSealed =
                              doc.file_name.startsWith('[ADMIN_SEALED_PROPOSAL]') ||
                              doc.file_name.startsWith('[ADMIN_SEALED_AGREEMENT]');
                            const isPropOrAgr =
                              doc.doc_type === 'signed_agreement' ||
                              doc.file_name.startsWith('[SIGNED_PROPOSAL]') ||
                              doc.file_name.startsWith('[INVESTOR_SIGNED_PROPOSAL]') ||
                              doc.file_name.startsWith('[INVESTOR_SIGNED_AGREEMENT]') ||
                              isSealed;
                            if (linkedProp?.status === 'approved' && isPropOrAgr) {
                              return isSealed;
                            }
                            return true;
                          })
                          .map((doc) => {
                          const linkedProp = doc.proposal_id
                            ? invProposals.find((p) => p.id === doc.proposal_id) || null
                            : null;
                          const linkedPlan = linkedProp ? plans.find((x) => x.id === linkedProp.plan_id) || null : null;
                          const linkedAgr = linkedProp ? resolveProposalAgreementNo(linkedProp, agreementMap) : null;
                          const planTagText = linkedProp
                            ? `${linkedAgr} • ${linkedPlan?.name || linkedProp.proposal_no} (${formatLKR(linkedProp.principal_amount, true)})`
                            : 'Master Investor KYC';
                          return (
                            <div
                              key={doc.id}
                              className="p-3.5 rounded-xl bg-[#F8FAFC] border border-[#E2E8F0] flex flex-col justify-between gap-2.5"
                            >
                              <div className="min-w-0 space-y-1">
                                <div className="flex flex-wrap items-center justify-between gap-1.5">
                                  <span className="text-xs font-extrabold text-[#0D4A1F] uppercase">
                                    {resolveDocLabel(doc.doc_type, doc.file_name)}
                                  </span>
                                  <span
                                    className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                                      linkedProp
                                        ? 'bg-emerald-100 text-[#0D4A1F]'
                                        : 'bg-slate-200/70 text-slate-700'
                                    }`}
                                  >
                                    {planTagText}
                                  </span>
                                </div>
                                <div className="text-xs text-slate-600 truncate">{cleanDocFileName(doc.file_name)}</div>
                                {doc.created_at && (
                                  <div className="text-[10px] text-slate-400">
                                    Saved {doc.created_at.slice(0, 10)}
                                  </div>
                                )}
                              </div>

                              <div className="flex flex-wrap items-center justify-end gap-1.5 pt-1 border-t border-slate-200/70">
                                <button
                                  type="button"
                                  onClick={() =>
                                    void handleViewDoc(
                                      doc.b2_file_name,
                                      `${resolveDocLabel(doc.doc_type, doc.file_name)} — ${selectedInvestor.full_name}`,
                                      `${planTagText} • ${cleanDocFileName(doc.file_name)}`
                                    )
                                  }
                                  className="px-3 py-1.5 rounded-lg bg-[#0D4A1F] text-[#C4E344] text-xs font-bold cursor-pointer"
                                >
                                  View / Print
                                </button>
                                {canPerform(permissions, 'investors', 'upload_kyc') && (
                                  <label className="cursor-pointer inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white hover:bg-emerald-50 border border-slate-200 hover:border-emerald-300 text-xs font-bold text-[#0D4A1F]">
                                    <RotateCcw className="w-3 h-3" /> Re-do
                                    <input
                                      type="file"
                                      accept="image/*,.pdf"
                                      disabled={uploading}
                                      className="hidden"
                                      onChange={(ev) => {
                                        const f = ev.target.files?.[0];
                                        if (f) void handleReplaceSavedDoc(selectedInvestor.id, doc, f);
                                        ev.target.value = '';
                                      }}
                                    />
                                  </label>
                                )}
                                {(canDeleteInvestors || canPerform(permissions, 'investors', 'upload_kyc')) && (
                                  <button
                                    type="button"
                                    disabled={uploading}
                                    onClick={() => void handleDeleteSavedDoc(doc)}
                                    title="Delete Document"
                                    className="p-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700 cursor-pointer"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                )}
                              </div>
                            </div>
                          );
                        })}
                        {invDocs.length === 0 && (
                          <p className="text-xs text-slate-400 col-span-2 py-2">
                            No KYC documents or signatures saved yet for this investor.
                          </p>
                        )}
                      </div>
                    </div>

                    {/* Digital Signature & Approval Execution History */}
                    <div className="p-5 rounded-xl bg-white border border-[#E2E8F0] space-y-3">
                      <div className="flex items-center gap-2">
                        <FileSignature className="w-4 h-4 text-[#0D4A1F]" />
                        <h4 className="font-bold text-[#0D4A1F] text-sm">
                          Agreement Execution &amp; Approval Sign-Off Audit
                        </h4>
                      </div>
                      <div className="overflow-x-auto">
                        <table className="w-full text-xs text-left">
                          <thead className="bg-[#0D4A1F]/5 text-[#0D4A1F] uppercase text-[11px]">
                            <tr>
                              <th className="py-2 px-3">Proposal / Agreement</th>
                              <th className="py-2 px-3">Submitted Advisor</th>
                              <th className="py-2 px-3">Approved By</th>
                              <th className="py-2 px-3">Approval Timestamp</th>
                              <th className="py-2 px-3">Status</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {invProposals.map((p) => {
                              const submitter = lookupUser(p.submitted_by);
                              const approver = lookupUser(p.approved_by);
                              return (
                                <tr key={p.id}>
                                  <td className="py-2 px-3 font-mono font-bold text-[#0D4A1F]">{p.proposal_no}</td>
                                  <td className="py-2 px-3">
                                    {submitter ? `${submitter.full_name} (${submitter.employee_code || submitter.role})` : p.submitted_by}
                                  </td>
                                  <td className="py-2 px-3">{approver ? approver.full_name : p.approved_by || 'Pending Sign-off'}</td>
                                  <td className="py-2 px-3 font-mono text-[11px]">
                                    {p.approved_at ? p.approved_at.replace('T', ' ').slice(0, 16) : '—'}
                                  </td>
                                  <td className="py-2 px-3 capitalize font-bold text-[#0D4A1F]">{p.status.replace(/_/g, ' ')}</td>
                                </tr>
                              );
                            })}
                            {invProposals.length === 0 && (
                              <tr>
                                <td colSpan={5} className="py-6 text-center text-slate-400">
                                  No proposals submitted yet for approval sign-off.
                                </td>
                              </tr>
                            )}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        );
      })()}

      {/* REGISTER INVESTOR MODAL — 3-STEP WIZARD */}
      {showAddModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-2xl max-w-3xl w-full max-h-[92vh] overflow-y-auto shadow-2xl border border-[#E2E8F0]">
            <div className="px-6 py-4 bg-[#0D4A1F] text-white sticky top-0 z-10 space-y-3">
              <div className="flex items-center justify-between">
                <div>
                  <div className="text-[11px] font-extrabold tracking-wider text-[#C4E344] uppercase">
                    Step {regStep} of 3 • Register New Investor (නව ආයෝජකයෙකු ලියාපදිංචි කිරීම)
                  </div>
                  <h2 className="text-lg font-bold">
                    {regStep === 1
                      ? 'Identity & Contact Bio-Data (පුද්ගලික සහ සම්බන්ධතා විස්තර)'
                      : regStep === 2
                        ? 'Nominee & Disbursement Bank (නම්කළ අය සහ බැංකු ගිණුම් විස්තර)'
                        : 'NIC, ID Documents & Investor Signature (හැඳුනුම්පත් සහ අත්සන)'}
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setShowAddModal(false);
                    setRegStep(1);
                    setStagedRegDocs([]);
                  }}
                  className="text-emerald-200 hover:text-white cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {/* Progress Steps */}
              <div className="grid grid-cols-3 gap-2">
                {[
                  { n: 1, title: '1. Bio-Data (පුද්ගලික)' },
                  { n: 2, title: '2. Bank & Nominee (බැංකු / නම්කළ)' },
                  { n: 3, title: '3. NIC & KYC Docs (ලේඛන)' },
                ].map((s) => (
                  <div key={s.n} className="space-y-1">
                    <div
                      className={`h-1.5 rounded-full transition-colors ${
                        regStep >= s.n ? 'bg-[#C4E344]' : 'bg-white/20'
                      }`}
                    />
                    <div
                      className={`text-[10px] font-bold ${
                        regStep >= s.n ? 'text-[#C4E344]' : 'text-emerald-200/70'
                      }`}
                    >
                      {s.title}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <form onSubmit={handleRegisterInvestor} className="p-6 space-y-5 text-sm">
              {regStep === 1 && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                  <label>
                    <span className="text-xs font-semibold text-slate-600 block mb-1">Full Legal Name * <span className="text-slate-400 font-normal">(සම්පූර්ණ නම)</span></span>
                    <input
                      required
                      placeholder="Full Legal Name / සම්පූර්ණ නම"
                      value={form.full_name}
                      onChange={(e) => setForm({ ...form, full_name: e.target.value })}
                      className="w-full rounded-xl border border-slate-200 px-3 py-2"
                    />
                  </label>
                  <label>
                    <span className="text-xs font-semibold text-slate-600 block mb-1">NIC / Driving License / Passport No * <span className="text-slate-400 font-normal">(හැඳුනුම්පත් / බලපත්‍ර අංකය)</span></span>
                    <input
                      required
                      placeholder="e.g. 198912345678 / 901234567V"
                      value={form.nic_or_passport}
                      onChange={(e) => setForm({ ...form, nic_or_passport: e.target.value })}
                      className="w-full rounded-xl border border-slate-200 px-3 py-2"
                    />
                  </label>
                  {duplicateMatch && (
                    <div className="md:col-span-2 p-3.5 rounded-xl bg-rose-50 border border-rose-300 text-xs text-rose-900 flex flex-wrap items-center justify-between gap-3">
                      <div className="flex items-start gap-2 flex-1 min-w-[220px]">
                        <AlertTriangle className="w-4 h-4 text-rose-700 shrink-0 mt-0.5" />
                        <div>
                          <div className="font-extrabold">Existing Investor Found — Duplicate Blocked</div>
                          <div className="mt-0.5">{duplicateMatch.message}</div>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          const existing = duplicateMatch.investor;
                          setShowAddModal(false);
                          setRegStep(1);
                          setStagedRegDocs([]);
                          openInvestorProfile(existing, 'plans');
                        }}
                        className="px-3.5 py-2 rounded-xl bg-[#0D4A1F] text-[#C4E344] font-extrabold cursor-pointer shrink-0"
                      >
                        Open Existing: {duplicateMatch.investor.full_name} →
                      </button>
                    </div>
                  )}
                  <label>
                    <span className="text-xs font-semibold text-slate-600 block mb-1">Date of Birth <span className="text-slate-400 font-normal">(උපන් දිනය)</span></span>
                    <input
                      type="date"
                      value={form.dob}
                      onChange={(e) => setForm({ ...form, dob: e.target.value })}
                      className="w-full rounded-xl border border-slate-200 px-3 py-2"
                    />
                  </label>
                  <label>
                    <span className="text-xs font-semibold text-slate-600 block mb-1">Gender <span className="text-slate-400 font-normal">(ස්ත්‍රී / පුරුෂ භාවය)</span></span>
                    <select
                      value={form.gender}
                      onChange={(e) => setForm({ ...form, gender: e.target.value })}
                      className="w-full rounded-xl border border-slate-200 px-3 py-2 bg-white"
                    >
                      <option value="Male">Male (පුරුෂ)</option>
                      <option value="Female">Female (ස්ත්‍රී)</option>
                      <option value="Other">Other (වෙනත්)</option>
                    </select>
                  </label>
                  <label>
                    <span className="text-xs font-semibold text-slate-600 block mb-1">Primary Phone * <span className="text-slate-400 font-normal">(දුරකථන අංකය)</span></span>
                    <input
                      required
                      placeholder="0771234567"
                      value={form.phone}
                      onChange={(e) => setForm({ ...form, phone: e.target.value })}
                      className="w-full rounded-xl border border-slate-200 px-3 py-2"
                    />
                  </label>
                  <label>
                    <span className="text-xs font-semibold text-slate-600 block mb-1">Alternative Phone <span className="text-slate-400 font-normal">(විකල්ප දුරකථන අංකය)</span></span>
                    <input
                      placeholder="Optional"
                      value={form.alt_phone}
                      onChange={(e) => setForm({ ...form, alt_phone: e.target.value })}
                      className="w-full rounded-xl border border-slate-200 px-3 py-2"
                    />
                  </label>
                  <label>
                    <span className="text-xs font-semibold text-slate-600 block mb-1">Email Address <span className="text-slate-400 font-normal">(විද්‍යුත් තැපෑල)</span></span>
                    <input
                      type="email"
                      placeholder="investor@email.com"
                      value={form.email}
                      onChange={(e) => setForm({ ...form, email: e.target.value })}
                      className="w-full rounded-xl border border-slate-200 px-3 py-2"
                    />
                  </label>
                  <label>
                    <span className="text-xs font-semibold text-slate-600 block mb-1">Occupation / Employer <span className="text-slate-400 font-normal">(රැකියාව / ව්‍යාපාරය)</span></span>
                    <input
                      placeholder="Business Owner / Executive"
                      value={form.occupation}
                      onChange={(e) => setForm({ ...form, occupation: e.target.value })}
                      className="w-full rounded-xl border border-slate-200 px-3 py-2"
                    />
                  </label>
                  <label className="md:col-span-2">
                    <span className="text-xs font-semibold text-slate-600 block mb-1">Residential Address * <span className="text-slate-400 font-normal">(ස්ථිර පදිංචි ලිපිනය)</span></span>
                    <input
                      required
                      placeholder="Permanent residential address / ස්ථිර ලිපිනය"
                      value={form.residential_address}
                      onChange={(e) => setForm({ ...form, residential_address: e.target.value })}
                      className="w-full rounded-xl border border-slate-200 px-3 py-2"
                    />
                  </label>
                  <label className="md:col-span-2">
                    <span className="text-xs font-semibold text-slate-600 block mb-1">Correspondence Address <span className="text-slate-400 font-normal">(ලිපි යැවීමේ ලිපිනය - වෙනස් නම්)</span></span>
                    <input
                      placeholder="Leave blank if same as residential"
                      value={form.correspondence_address}
                      onChange={(e) => setForm({ ...form, correspondence_address: e.target.value })}
                      className="w-full rounded-xl border border-slate-200 px-3 py-2"
                    />
                  </label>
                </div>
              )}

              {regStep === 2 && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                  <div className="md:col-span-2 text-xs font-extrabold uppercase text-[#0D4A1F] border-b border-slate-100 pb-1.5">
                    Beneficiary / Nominee Details (ප්‍රතිලාභියාගේ / නම්කළ අයගේ විස්තර)
                  </div>
                  <input placeholder="Nominee Full Name (නම්කළ අයගේ සම්පූර්ණ නම)" value={form.nominee_name} onChange={(e) => setForm({ ...form, nominee_name: e.target.value })} className="rounded-xl border border-slate-200 px-3 py-2" />
                  <input placeholder="Nominee NIC / ID (හැඳුනුම්පත් අංකය)" value={form.nominee_nic} onChange={(e) => setForm({ ...form, nominee_nic: e.target.value })} className="rounded-xl border border-slate-200 px-3 py-2" />
                  <input placeholder="Relationship (ඥාතිත්වය - e.g. Spouse)" value={form.nominee_relationship} onChange={(e) => setForm({ ...form, nominee_relationship: e.target.value })} className="rounded-xl border border-slate-200 px-3 py-2" />
                  <input placeholder="Nominee Phone (දුරකථන අංකය)" value={form.nominee_phone} onChange={(e) => setForm({ ...form, nominee_phone: e.target.value })} className="rounded-xl border border-slate-200 px-3 py-2" />

                  <div className="md:col-span-2 text-xs font-extrabold uppercase text-[#0D4A1F] border-b border-slate-100 pb-1.5 pt-2">
                    Benefit Disbursement Bank Account (බැංකු ගිණුම් විස්තර)
                  </div>
                  <input placeholder="Bank Name (බැංකුවේ නම - e.g. BOC / Commercial)" value={form.bank_name} onChange={(e) => setForm({ ...form, bank_name: e.target.value })} className="rounded-xl border border-slate-200 px-3 py-2" />
                  <input placeholder="Bank Branch (බැංකු ශාඛාව)" value={form.bank_branch} onChange={(e) => setForm({ ...form, bank_branch: e.target.value })} className="rounded-xl border border-slate-200 px-3 py-2" />
                  <input placeholder="Bank Account No (ගිණුම් අංකය)" value={form.bank_account_no} onChange={(e) => setForm({ ...form, bank_account_no: e.target.value })} className="rounded-xl border border-slate-200 px-3 py-2" />
                  <input placeholder="Account Holder Name (ගිණුම් හිමියාගේ නම)" value={form.bank_account_holder} onChange={(e) => setForm({ ...form, bank_account_holder: e.target.value })} className="rounded-xl border border-slate-200 px-3 py-2" />
                </div>
              )}

              {regStep === 3 && (
                <div className="space-y-4">
                  <div className="p-4 rounded-xl bg-[#F8FAFC] border border-[#E2E8F0] text-xs space-y-1">
                    <div className="font-extrabold text-[#0D4A1F] uppercase">Investor Summary</div>
                    <div className="text-sm font-bold text-slate-900">
                      {form.full_name} • {form.nic_or_passport}
                    </div>
                    <div className="text-slate-600">
                      {form.phone} {form.email ? `• ${form.email}` : ''} • {form.residential_address}
                    </div>
                    {form.bank_name && (
                      <div className="text-slate-600">
                        Bank: {form.bank_name} ({form.bank_branch || '—'}) • {form.bank_account_no || '—'}
                      </div>
                    )}
                  </div>

                  <div className="p-4 rounded-xl border border-dashed border-[#0D4A1F]/40 bg-slate-50/70 space-y-3">
                    <div>
                      <h4 className="font-bold text-[#0D4A1F] text-xs uppercase">
                        Attach NIC, Driving License, Passport &amp; Signature (Auto WebP / PDF)
                      </h4>
                      <p className="text-[11px] text-slate-500">
                        Select document files below. Photos automatically convert to space-saving WebP when you save.
                      </p>
                    </div>

                    <div className="flex flex-wrap gap-2">
                      {DOC_UPLOAD_OPTIONS.map((opt) => (
                        <label
                          key={opt.id}
                          className="cursor-pointer inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-[#E2E8F0] hover:border-[#0D4A1F] text-xs font-bold text-[#0D4A1F]"
                        >
                          <Upload className="w-3.5 h-3.5" /> + {opt.label}
                          <input
                            type="file"
                            accept="image/*,.pdf"
                            className="hidden"
                            onChange={(ev) => {
                              const file = ev.target.files?.[0];
                              if (file) {
                                setStagedRegDocs((prev) => [
                                  ...prev,
                                  { id: opt.id, docType: opt.docType, label: opt.label, tag: opt.tag, file },
                                ]);
                              }
                            }}
                          />
                        </label>
                      ))}
                    </div>

                    {stagedRegDocs.length > 0 && (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
                        {stagedRegDocs.map((d, idx) => (
                          <div
                            key={`${d.id}-${idx}`}
                            className="flex items-center justify-between gap-2 rounded-xl bg-white border border-emerald-200 px-3 py-2 text-xs shadow-2xs"
                          >
                            <div className="min-w-0">
                              <div className="font-bold text-[#0D4A1F]">{d.label}</div>
                              <div className="text-[11px] text-slate-500 truncate">{d.file.name}</div>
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
                                      setStagedRegDocs((prev) =>
                                        prev.map((item, i) => (i === idx ? { ...item, file: newFile } : item))
                                      );
                                    }
                                    ev.target.value = '';
                                  }}
                                />
                              </label>
                              <button
                                type="button"
                                onClick={() => setStagedRegDocs((prev) => prev.filter((_, i) => i !== idx))}
                                className="p-1 rounded-lg text-rose-600 hover:bg-rose-50 cursor-pointer"
                              >
                                <X className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              )}

              <div className="flex items-center justify-between gap-2 pt-3 border-t border-slate-100">
                <div>
                  {regStep > 1 && (
                    <button
                      type="button"
                      onClick={() => setRegStep((s) => (s - 1) as 1 | 2)}
                      className="px-4 py-2 rounded-xl border border-slate-200 font-semibold text-slate-700 cursor-pointer"
                    >
                      ← Previous Step
                    </button>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setShowAddModal(false);
                      setRegStep(1);
                      setStagedRegDocs([]);
                    }}
                    className="px-4 py-2 rounded-xl border border-slate-200 font-semibold text-slate-600 cursor-pointer"
                  >
                    Cancel
                  </button>
                  {regStep < 3 ? (
                    <button
                      type="button"
                      onClick={() => {
                        if (regStep === 1) {
                          if (
                            !form.full_name.trim() ||
                            !form.nic_or_passport.trim() ||
                            !form.phone.trim() ||
                            !form.residential_address.trim()
                          ) {
                            alert('Please fill Full Legal Name, NIC / ID, Primary Phone, and Residential Address first.');
                            return;
                          }
                          if (duplicateMatch) {
                            alert(duplicateMatch.message);
                            return;
                          }
                        }
                        setRegStep((s) => (s + 1) as 2 | 3);
                      }}
                      className="px-5 py-2 rounded-xl bg-[#0D4A1F] hover:bg-[#083615] text-[#C4E344] font-bold cursor-pointer"
                    >
                      Continue Step {regStep + 1} →
                    </button>
                  ) : (
                    <button
                      type="submit"
                      disabled={savingInvestor}
                      className="px-5 py-2 rounded-xl bg-[#0D4A1F] hover:bg-[#083615] disabled:opacity-50 text-[#C4E344] font-bold cursor-pointer"
                    >
                      {savingInvestor ? 'Saving Investor & WebP KYC...' : 'Save Investor & KYC Docs'}
                    </button>
                  )}
                </div>
              </div>
            </form>
          </div>
        </div>
      )}
      <ReceiptPreviewModal target={previewTarget} onClose={closePreview} />
    </div>
  );
}
