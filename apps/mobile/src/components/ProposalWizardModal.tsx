import React, { useEffect, useMemo, useState } from 'react';
import {
  Alert,
  Image,
  Modal,
  ScrollView,
  Text,
  TextInput,
  TouchableOpacity,
  View,
  useWindowDimensions,
} from 'react-native';
import { AlertTriangle, Camera, RefreshCw, Search, Trash2, X } from 'lucide-react-native';
import { SvgXml } from 'react-native-svg';
import * as ImagePicker from 'expo-image-picker';
import {
  calculateProposalPreview,
  findDuplicateInvestor,
  formatLKR,
  matchesInvestorQuery,
  type Branch,
  type DocType,
  type InvestmentPlan,
  type Investor,
  type InvestorDocument,
  type PayoutFrequency,
  type Proposal,
  type Region,
  type UserProfile,
} from '@novagreen/shared';
import { supabaseMobile } from '../supabase';
import {
  normalizeSvgForNativePreview,
  saveMobileProposalSignatureToCloud,
  uploadMobileVaultFile,
  type MobileSignatureRole,
} from '../vaultStorage';
import { executeMobileDirectDelete } from '../directWorkflow';
import { sendMobileDirectEmail, sendMobileDirectSms } from '../mobileNotifications';
import { NGZ_THEME } from '../theme';
import { SignaturePadModal, type DrawnSignaturesMap } from './SignaturePadModal';

const MOBILE_PROP_KYC_KINDS: Array<{ key: string; label: string; docType: DocType; prefix?: string }> = [
  { key: 'nic_front', label: 'NIC Front', docType: 'nic_front' },
  { key: 'nic_back', label: 'NIC Back', docType: 'nic_back' },
  { key: 'driving_license', label: 'Driving License', docType: 'other', prefix: '[DRIVING_LICENSE] ' },
  { key: 'passport', label: 'Passport', docType: 'passport' },
  { key: 'photo', label: 'Investor Photo', docType: 'photo' },
  { key: 'signature', label: 'Signature Photo', docType: 'other', prefix: '[SIGNATURE] ' },
  { key: 'signed_agreement', label: 'Signed Agreement', docType: 'signed_agreement' },
];

interface ProposalWizardModalProps {
  visible: boolean;
  onClose: () => void;
  currentUser: UserProfile;
  investors: Investor[];
  investorDocuments?: InvestorDocument[];
  plans: InvestmentPlan[];
  proposals?: Proposal[];
  agreementMap?: Record<string, string>;
  branches?: Branch[];
  regions?: Region[];
  users?: UserProfile[];
  initialInvestorId?: string | null;
  sessionToken: string | null;
  maxWidth: number;
  onSubmitted: () => Promise<void>;
}

export function ProposalWizardModal({
  visible,
  onClose,
  currentUser,
  investors,
  investorDocuments = [],
  plans,
  proposals = [],
  agreementMap = {},
  branches = [],
  regions = [],
  users = [],
  initialInvestorId = null,
  sessionToken,
  maxWidth,
  onSubmitted,
}: ProposalWizardModalProps) {
  const { width: winWidth } = useWindowDimensions();
  const isPhone = winWidth < 580;
  const isNarrowPhone = winWidth < 400;

  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [busy, setBusy] = useState(false);
  const [busyLabel, setBusyLabel] = useState('');
  const [smsPrefs, setSmsPrefs] = useState({
    onCreate: true,
    onInitialPayment: true,
    onApproval: true,
    onPayouts: true,
  });
  const [originatorId, setOriginatorId] = useState('');
  const [customProposalNo, setCustomProposalNo] = useState('');
  const [customAgreementNo, setCustomAgreementNo] = useState('');
  const [agreementDistrict, setAgreementDistrict] = useState('');
  const [agreementTown, setAgreementTown] = useState('');

  // Step 1: Investor search / selection / inline creation
  const [investorMode, setInvestorMode] = useState<'existing' | 'new'>(investors.length > 0 ? 'existing' : 'new');
  const [investorSearch, setInvestorSearch] = useState('');
  const [selectedInvestorId, setSelectedInvestorId] = useState<string>(initialInvestorId || investors[0]?.id || '');
  const [newInvName, setNewInvName] = useState('');
  const [newInvNic, setNewInvNic] = useState('');
  const [newInvDob, setNewInvDob] = useState('');
  const [newInvOccupation, setNewInvOccupation] = useState('');
  const [newInvPhone, setNewInvPhone] = useState('');
  const [newInvAddress, setNewInvAddress] = useState('');
  const [newInvNomineeName, setNewInvNomineeName] = useState('');
  const [newInvNomineeNic, setNewInvNomineeNic] = useState('');
  const [newInvNomineeRel, setNewInvNomineeRel] = useState('');
  const [newInvBankHolder, setNewInvBankHolder] = useState('');
  const [newInvBankName, setNewInvBankName] = useState('');
  const [newInvBankBranch, setNewInvBankBranch] = useState('');
  const [newInvBankAccNo, setNewInvBankAccNo] = useState('');

  // Step 2: Plan & Investment Terms
  const [selectedPlanId, setSelectedPlanId] = useState<string>(plans[0]?.id || '');
  const [principal, setPrincipal] = useState('300000');
  const [rate, setRate] = useState(String(plans[0]?.annual_interest_rate || 30));
  const [tenure, setTenure] = useState(String(plans[0]?.default_tenure_months || 12));
  const [frequency, setFrequency] = useState<PayoutFrequency>('monthly');
  const [initPayStatus, setInitPayStatus] = useState<'not_paid' | 'part' | 'full'>('not_paid');
  const [initPayAmount, setInitPayAmount] = useState('');
  const [initPayMethod, setInitPayMethod] = useState<'Cash' | 'Bank Transfer' | 'Cheque' | 'Other'>('Cash');
  const [initPayRef, setInitPayRef] = useState('');

  // Step 3: Multi-Doc KYC Upload, Digital Signatures & Existing KYC Reuse
  const [selectedDocKind, setSelectedDocKind] = useState(MOBILE_PROP_KYC_KINDS[0]);
  const [showRedoExistingKyc, setShowRedoExistingKyc] = useState(false);
  const [kycUploads, setKycUploads] = useState<
    Array<{ uri: string; docType: DocType; label: string; prefix?: string; name: string; customName?: string; replaceDocId?: string }>
  >([]);
  const [wizardSigs, setWizardSigs] = useState<DrawnSignaturesMap>({});
  const [wizSigTarget, setWizSigTarget] = useState<{ role: MobileSignatureRole; title: string } | null>(null);

  useEffect(() => {
    if (visible) {
      if (initialInvestorId) {
        setInvestorMode('existing');
        setSelectedInvestorId(initialInvestorId);
      } else if (!selectedInvestorId && investors.length > 0) {
        setSelectedInvestorId(investors[0].id);
      }
      if (!selectedPlanId && plans.length > 0) {
        setSelectedPlanId(plans[0].id);
        setRate(String(plans[0].annual_interest_rate));
        setTenure(String(plans[0].default_tenure_months));
      }
    }
  }, [visible, initialInvestorId, investors, plans, selectedInvestorId, selectedPlanId]);

  useEffect(() => {
    setShowRedoExistingKyc(false);
    setKycUploads([]);
  }, [selectedInvestorId, investorMode]);

  const existingInvKycDocs = useMemo(() => {
    if (investorMode !== 'existing' || !selectedInvestorId) return [];
    return investorDocuments
      .filter((d) => d.investor_id === selectedInvestorId && !d.file_name.startsWith('[PAYOUT_RECEIPT:'))
      .sort((a, b) => (a.created_at || '').localeCompare(b.created_at || ''));
  }, [investorMode, selectedInvestorId, investorDocuments]);

  const filteredExistingInvestors = useMemo(() => {
    const q = investorSearch.trim();
    if (!q) return investors.slice(0, 60);
    return investors
      .filter((inv) => matchesInvestorQuery(inv, q, { proposals, agreementMap }))
      .slice(0, 60);
  }, [investors, investorSearch, proposals, agreementMap]);

  const duplicateMatch = useMemo(
    () => findDuplicateInvestor(investors, { fullName: newInvName, nicOrPassport: newInvNic }),
    [investors, newInvName, newInvNic]
  );

  const preview = useMemo(() => {
    const pl = plans.find((p) => p.id === selectedPlanId);
    return calculateProposalPreview({
      principalAmount: Number(principal || 0),
      annualInterestRate: Number(rate || 0),
      tenureMonths: Number(tenure || 12),
      payoutFrequency: frequency,
      bdoPct: pl?.bdo_commission_pct ?? 9.0,
      bmPct: pl?.bm_commission_pct ?? 3.5,
      rmPct: pl?.rm_commission_pct ?? 1.5,
      zmPct: pl?.zm_commission_pct ?? 1.0,
    });
  }, [principal, rate, tenure, frequency, plans, selectedPlanId]);

  const resetAndClose = () => {
    setStep(1);
    setBusyLabel('');
    setInvestorSearch('');
    setNewInvName('');
    setNewInvNic('');
    setNewInvDob('');
    setNewInvOccupation('');
    setNewInvPhone('');
    setNewInvAddress('');
    setNewInvNomineeName('');
    setNewInvNomineeNic('');
    setNewInvNomineeRel('');
    setNewInvBankHolder('');
    setNewInvBankName('');
    setNewInvBankBranch('');
    setNewInvBankAccNo('');
    setShowRedoExistingKyc(false);
    setKycUploads([]);
    setWizardSigs({});
    setWizSigTarget(null);
    onClose();
  };

  const captureKycPhoto = async (
    useCamera: boolean,
    opts?: {
      replaceIndex?: number;
      overrideKind?: { label: string; docType: DocType; prefix?: string };
      replaceDocId?: string;
    }
  ) => {
    const perm = useCamera
      ? await ImagePicker.requestCameraPermissionsAsync()
      : await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) {
      Alert.alert('Permission Needed', 'Camera or Gallery permission is required for KYC.');
      return;
    }
    const result = useCamera
      ? await ImagePicker.launchCameraAsync({ quality: 0.78 })
      : await ImagePicker.launchImageLibraryAsync({ quality: 0.78 });
    if (!result.canceled && result.assets[0]) {
      const asset = result.assets[0];
      if (opts?.replaceIndex !== undefined) {
        const idx = opts.replaceIndex;
        setKycUploads((prev) =>
          prev.map((item, i) =>
            i === idx ? { ...item, uri: asset.uri, name: `${item.docType}_${Date.now()}.jpg` } : item
          )
        );
      } else {
        const kind = opts?.overrideKind || selectedDocKind;
        const docItem = {
          uri: asset.uri,
          docType: kind.docType,
          label: kind.label,
          prefix: kind.prefix,
          name: `${kind.docType}_${Date.now()}.jpg`,
          replaceDocId: opts?.replaceDocId,
        };
        setKycUploads((prev) => [
          ...(opts?.replaceDocId ? prev.filter((x) => x.replaceDocId !== opts.replaceDocId) : prev),
          docItem,
        ]);
        if (opts?.replaceDocId) setShowRedoExistingKyc(true);
      }
    }
  };

  const promptPickOrRedo = (
    title: string,
    opts?: {
      replaceIndex?: number;
      overrideKind?: { label: string; docType: DocType; prefix?: string };
      replaceDocId?: string;
    }
  ) => {
    Alert.alert(title, 'Choose Camera or Gallery:', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Gallery', onPress: () => void captureKycPhoto(false, opts) },
      { text: 'Camera', onPress: () => void captureKycPhoto(true, opts) },
    ]);
  };

  const handleSubmit = async (submitMode: 'draft' | 'submit' = 'draft') => {
    setBusy(true);
    try {
      const yy = String(new Date().getFullYear()).slice(-2);
      const defaultPropNo = `NGZ${yy}P${String(Math.floor(101 + Math.random() * 899)).padStart(7, '0')}`;
      const propNo = customProposalNo.trim() || defaultPropNo;
      if (proposals.some((p) => p.proposal_no.trim().toLowerCase() === propNo.toLowerCase())) {
        throw new Error(`Proposal Number "${propNo}" is already in use. Please enter a unique Proposal Number.`);
      }
      const start = new Date();
      const mat = new Date();
      mat.setMonth(mat.getMonth() + Number(tenure || 12));

      let targetInvId = investorMode === 'existing' ? selectedInvestorId : '';
      let targetInvName = newInvName.trim();
      let targetInvPhone = newInvPhone.trim();

      const originator =
        (originatorId ? users.find((u) => u.id === originatorId) : null) || currentUser;

      if (!targetInvId) {
        if (!newInvName.trim() || !newInvNic.trim() || !newInvPhone.trim()) {
          throw new Error('Investor Name, NIC/Passport, and Phone are required.');
        }
        if (duplicateMatch) {
          throw new Error(duplicateMatch.message);
        }
        const { data: existingRows } = await supabaseMobile
          .from('investors')
          .select('id, investor_code, full_name, nic_or_passport, phone, residential_address');
        const liveDup = findDuplicateInvestor((existingRows as Investor[]) || investors, {
          fullName: newInvName,
          nicOrPassport: newInvNic,
        });
        if (liveDup) {
          throw new Error(liveDup.message);
        }

        const invCode = `INV-${Date.now().toString().slice(-5)}`;
        const { data: invRow, error: invErr } = await supabaseMobile
          .from('investors')
          .insert({
            investor_code: invCode,
            full_name: targetInvName,
            nic_or_passport: newInvNic.trim(),
            dob: newInvDob.trim() || null,
            occupation: newInvOccupation.trim() || null,
            phone: targetInvPhone,
            residential_address: newInvAddress.trim() || 'Balangoda, Sri Lanka',
            nominee_name: newInvNomineeName.trim() || null,
            nominee_nic: newInvNomineeNic.trim() || null,
            nominee_relationship: newInvNomineeRel.trim() || null,
            bank_account_holder: newInvBankHolder.trim() || null,
            bank_name: newInvBankName.trim() || null,
            bank_branch: newInvBankBranch.trim() || null,
            bank_account_no: newInvBankAccNo.trim() || null,
            assigned_bdo_id: originator.id,
            branch_id: originator.branch_id || currentUser.branch_id || null,
            created_by: currentUser.id,
          })
          .select()
          .single();
        if (invErr || !invRow) throw new Error(invErr?.message || 'Investor creation failed');
        targetInvId = invRow.id;

        if (smsPrefs.onCreate && targetInvPhone) {
          void sendMobileDirectSms({
            sessionToken,
            triggerEvent: 'client_created',
            templateId: 'client_welcome',
            recipients: [{ phone: targetInvPhone, name: targetInvName }],
            vars: { fullName: targetInvName, investorCode: invCode },
            triggeredBy: currentUser.full_name,
            actorId: currentUser.id,
            actorRole: currentUser.role,
            entityId: invRow.id,
            isAutoTrigger: true,
          });
        }
      } else {
        const existingInv = investors.find((i) => i.id === targetInvId);
        targetInvName = existingInv?.full_name || 'Valued Investor';
        targetInvPhone = existingInv?.phone || '';
      }

      const pl = plans.find((p) => p.id === selectedPlanId);
      const originBranchId = originator.branch_id || null;
      const submitterBranch = branches.find((b) => b.id === originBranchId);
      const resolvedRegionId = originator.region_id || submitterBranch?.region_id || null;
      const submitterRegion = regions.find((r) => r.id === resolvedRegionId);
      const resolvedZoneId = originator.zone_id || submitterRegion?.zone_id || null;

      const sigCandidates: Array<{ role: MobileSignatureRole; label: string; svg?: string }> = [
        { role: 'investorSvg', label: 'Investor Signature', svg: wizardSigs.investorSvg },
        { role: 'bdoSvg', label: 'BDO Signature', svg: wizardSigs.bdoSvg },
        { role: 'managerSvg', label: 'BM/RM/ZM Signature', svg: wizardSigs.managerSvg },
      ];
      const sigEntries = sigCandidates.filter(
        (s): s is { role: MobileSignatureRole; label: string; svg: string } => Boolean(s.svg)
      );

      const hasDeferredUploads = kycUploads.length > 0 || sigEntries.length > 0;
      setBusyLabel(hasDeferredUploads ? 'Creating proposal record...' : 'Saving proposal...');

      const { data: propRow, error: propErr } = await supabaseMobile
        .from('proposals')
        .insert({
          proposal_no: propNo,
          investor_id: targetInvId,
          plan_id: pl?.id || null,
          submitted_by: currentUser.id,
          bdo_id: originator.id,
          branch_id: originBranchId,
          region_id: resolvedRegionId,
          zone_id: resolvedZoneId,
          principal_amount: Number(principal),
          annual_interest_rate: Number(rate),
          tenure_months: Number(tenure),
          payout_frequency: frequency,
          start_date: start.toISOString().slice(0, 10),
          maturity_date: mat.toISOString().slice(0, 10),
          approval_mode: 'direct_to_admin',
          // Wait until compressed KYC & signatures upload cleanly before appearing as pending_admin to Admin
          status: submitMode === 'submit' && !hasDeferredUploads ? 'pending_admin' : 'draft',
          bdo_commission_pct: pl?.bdo_commission_pct ?? 9.0,
          bm_commission_pct: pl?.bm_commission_pct ?? 3.5,
          rm_commission_pct: pl?.rm_commission_pct ?? 1.5,
          zm_commission_pct: pl?.zm_commission_pct ?? 1.0,
        })
        .select()
        .single();

      if (propErr || !propRow) throw new Error(propErr?.message || 'Proposal submission error');

      // Record optional Part or Full Payment received at Proposal creation + send accurate receipt SMS
      const paidNowNum =
        initPayStatus === 'full'
          ? Number(principal || 0)
          : initPayStatus === 'part'
          ? Number(initPayAmount || 0)
          : 0;
      if (initPayStatus !== 'not_paid' && paidNowNum > 0) {
        try {
          const { data: latestRow } = await supabaseMobile
            .from('system_settings')
            .select('value')
            .eq('key', 'proposal_payments_map')
            .maybeSingle();
          const latestMap = ((latestRow?.value as Record<string, unknown[]>) || {}) as Record<string, unknown[]>;
          const totalExistingRcp = Object.values(latestMap).reduce(
            (sum, arr) => sum + (Array.isArray(arr) ? arr.length : 0),
            0
          );
          const receiptNo = `NGZ${yy}R${String(totalExistingRcp + 1).padStart(7, '0')}`;
          const newRec = {
            id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
            receiptNo,
            proposalId: propRow.id,
            proposalNo: propNo,
            investorId: targetInvId,
            investorName: targetInvName,
            amount: paidNowNum,
            paymentKind: 'investment_capital',
            paymentMethod: initPayMethod,
            referenceNo: initPayRef.trim() || null,
            notes: initPayStatus === 'full' ? 'Full investment payment at proposal' : 'Part investment payment at proposal',
            paidAt: new Date().toISOString(),
            receivedBy: currentUser.full_name,
          };
          await supabaseMobile.from('system_settings').upsert({
            key: 'proposal_payments_map',
            value: { ...latestMap, [propRow.id]: [...(latestMap[propRow.id] || []), newRec] },
            updated_by: currentUser.id,
            updated_at: new Date().toISOString(),
          });
          if (smsPrefs.onInitialPayment && targetInvPhone) {
            const balAfter = Math.max(0, Number(principal || 0) - paidNowNum);
            void sendMobileDirectSms({
              sessionToken,
              triggerEvent: 'benefit_paid',
              templateId: 'custom',
              recipients: [{ phone: targetInvPhone, name: targetInvName }],
              customText: `Nova Green Zest: Received ${formatLKR(paidNowNum)} via ${initPayMethod} for Proposal ${propNo} (Receipt: ${receiptNo}). ${balAfter > 0 ? `Balance Due: ${formatLKR(balAfter)}.` : 'Paid in Full.'} Thank you.`,
              messageType: 0,
              triggeredBy: currentUser.full_name,
              actorId: currentUser.id,
              actorRole: currentUser.role,
              entityId: propRow.id,
              isAutoTrigger: true,
            });
          }
        } catch {}
      }

      // Persist per-proposal granular SMS preferences so approval, payments, and payout settlements remember them
      try {
        const { data: smsPrefRow } = await supabaseMobile
          .from('system_settings')
          .select('value')
          .eq('key', 'proposal_sms_prefs_map')
          .maybeSingle();
        const prevPrefs =
          smsPrefRow?.value && typeof smsPrefRow.value === 'object'
            ? (smsPrefRow.value as Record<string, unknown>)
            : {};
        await supabaseMobile.from('system_settings').upsert({
          key: 'proposal_sms_prefs_map',
          value: { ...prevPrefs, [propRow.id]: smsPrefs },
          updated_by: currentUser.id,
          updated_at: new Date().toISOString(),
        });
      } catch {}

      // Persist Agreement District (Clause 20) & Signed Town / Place if entered
      const cleanDistrict = agreementDistrict.trim();
      const cleanTown = agreementTown.trim();
      if (cleanDistrict || cleanTown) {
        try {
          const { data: cfRow } = await supabaseMobile
            .from('system_settings')
            .select('value')
            .eq('key', 'agreement_custom_fields_map')
            .maybeSingle();
          const prevCf =
            cfRow?.value && typeof cfRow.value === 'object'
              ? (cfRow.value as Record<string, Record<string, unknown>>)
              : {};
          await supabaseMobile.from('system_settings').upsert({
            key: 'agreement_custom_fields_map',
            value: {
              ...prevCf,
              [propRow.id]: {
                ...(prevCf[propRow.id] || {}),
                ...(cleanDistrict ? { arbitrationDistrict: cleanDistrict } : {}),
                ...(cleanTown ? { executionTown: cleanTown } : {}),
              },
            },
            updated_by: currentUser.id,
            updated_at: new Date().toISOString(),
          });
        } catch {}
      }

      // Persist custom Agreement Number if entered at creation
      const cleanCustomAgrNo = customAgreementNo.trim();
      if (cleanCustomAgrNo) {
        try {
          const { data: agrRow } = await supabaseMobile
            .from('system_settings')
            .select('value')
            .eq('key', 'agreement_number_map')
            .maybeSingle();
          const prevAgrMap =
            agrRow?.value && typeof agrRow.value === 'object'
              ? (agrRow.value as Record<string, string>)
              : {};
          await supabaseMobile.from('system_settings').upsert({
            key: 'agreement_number_map',
            value: { ...prevAgrMap, [propRow.id]: cleanCustomAgrNo },
            updated_by: currentUser.id,
            updated_at: new Date().toISOString(),
          });
        } catch {}
      }

      if (hasDeferredUploads) {
        setBusyLabel(
          `Uploading ${kycUploads.length} file(s) & ${sigEntries.length} signature(s)...`
        );

        const kycJobs = kycUploads.map(async (item) => {
          const customBase = item.customName?.trim();
          const uploadName = customBase
            ? /\.[a-z0-9]{2,5}$/i.test(customBase)
              ? customBase
              : `${customBase}.jpg`
            : item.name;
          const upJson = await uploadMobileVaultFile({
            uri: item.uri,
            name: uploadName,
            mimeType: 'image/jpeg',
            category: 'kyc',
            entityId: targetInvId,
            docType: item.docType,
            sessionToken,
          });
          const uploadedExt = upJson.mimeType === 'image/webp' ? '.webp' : '.jpg';
          const displayBase = customBase ? uploadName.replace(/\.[^/.]+$/, '') : upJson.originalName;
          const storedName = `${item.prefix || ''}${customBase ? `${displayBase}${uploadedExt}` : upJson.originalName}`;
          const { error: docInsErr } = await supabaseMobile.from('investor_documents').insert({
            investor_id: targetInvId,
            proposal_id: propRow.id,
            doc_type: item.docType,
            file_name: storedName,
            b2_file_id: upJson.fileId,
            b2_file_name: upJson.fileName,
            b2_bucket: upJson.bucketName,
            mime_type: upJson.mimeType,
            file_size: upJson.contentLength,
            uploaded_by: currentUser.id,
          });
          if (docInsErr) {
            throw new Error(`Document save failed (${item.label}): ${docInsErr.message}`);
          }
          if (item.replaceDocId && sessionToken) {
            await executeMobileDirectDelete({
              entityType: 'investor_document',
              id: item.replaceDocId,
              sessionToken,
            }).catch(() => {});
          }
        });

        const sigJobs = sigEntries.map((sig) =>
          saveMobileProposalSignatureToCloud({
            proposalId: propRow.id,
            proposalNo: propNo,
            investorId: targetInvId,
            role: sig.role,
            svgMarkup: sig.svg,
            uploadedBy: currentUser.id,
          })
        );

        await Promise.all([...kycJobs, ...sigJobs]);

        if (submitMode === 'submit') {
          setBusyLabel('Sending to Admin...');
          const { error: promoteErr } = await supabaseMobile
            .from('proposals')
            .update({ status: 'pending_admin' })
            .eq('id', propRow.id);
          if (promoteErr) {
            throw new Error(`Documents saved, but status update failed: ${promoteErr.message}`);
          }
        }
      }

      if (submitMode === 'submit' && sessionToken) {
        const attachmentSummary = [
          ...kycUploads.map((k) => `${k.customName?.trim() || k.label}: ${k.name}`),
          ...sigEntries.map((s) => s.label),
        ].join(', ');
        void sendMobileDirectEmail({
          sessionToken,
          eventType: 'proposal_submitted',
          title: `Mobile Proposal ${propNo}`,
          submittedByName: currentUser.full_name,
          submittedByRole: currentUser.role,
          referenceNo: propNo,
          investorOrVendor: targetInvName,
          amount: Number(principal),
          documentName: attachmentSummary || undefined,
          notes: `Submitted via Android App (${pl?.name || 'Custom Plan'}) • ${kycUploads.length} KYC doc(s), ${sigEntries.length} digital signature(s)`,
          sendSms: smsPrefs.onCreate,
        });
      }

      await onSubmitted();
      Alert.alert(
        submitMode === 'draft' ? 'Saved as Draft' : 'Proposal Submitted',
        submitMode === 'draft'
          ? `Proposal ${propNo} saved as Draft with ${kycUploads.length} document(s) & ${sigEntries.length} signature(s).`
          : `Proposal ${propNo}, ${kycUploads.length} KYC document(s), and ${sigEntries.length} signature(s) uploaded to Admin.`
      );
      resetAndClose();
    } catch (err: unknown) {
      Alert.alert('Submission Failed', err instanceof Error ? err.message : 'Unable to submit proposal');
    } finally {
      setBusy(false);
      setBusyLabel('');
    }
  };

  return (
    <Modal visible={visible} animationType="slide" transparent>
      <View
        style={{
          flex: 1,
          backgroundColor: 'rgba(13,74,31,0.55)',
          justifyContent: 'center',
          alignItems: 'center',
          padding: isPhone ? 8 : 14,
        }}
      >
        <View
          style={{
            width: '100%',
            maxWidth,
            maxHeight: isPhone ? '95%' : '92%',
            backgroundColor: NGZ_THEME.card,
            borderRadius: isPhone ? 18 : 24,
            overflow: 'hidden',
            borderWidth: 1,
            borderColor: NGZ_THEME.border,
          }}
        >
          <View
            style={{
              backgroundColor: NGZ_THEME.forest,
              paddingHorizontal: isPhone ? 14 : 18,
              paddingVertical: isPhone ? 12 : 14,
              flexDirection: 'row',
              justifyContent: 'space-between',
              alignItems: 'center',
              gap: 8,
            }}
          >
            <View style={{ flex: 1 }}>
              <Text style={{ color: NGZ_THEME.lime, fontSize: 10, fontWeight: '800', letterSpacing: 0.8 }}>
                STEP {step} OF 3 • NEW INVESTMENT PROPOSAL (නව ආයෝජන යෝජනාව)
              </Text>
              <Text style={{ color: '#FFFFFF', fontSize: isPhone ? 13.5 : 15, fontWeight: '800', marginTop: 2 }} numberOfLines={2}>
                {step === 1
                  ? 'Select or Register Investor (ආයෝජකයා තෝරන්න / ලියාපදිංචිය)'
                  : step === 2
                    ? 'Plan, Principal & Returns (ආයෝජන සැලසුම සහ ප්‍රතිලාභ)'
                    : 'Attach KYC, Signatures & Submit (ලේඛන, අත්සන සහ ඉදිරිපත් කිරීම)'}
              </Text>
            </View>
            <TouchableOpacity onPress={resetAndClose} style={{ padding: 4 }}>
              <X size={20} color="#FFFFFF" />
            </TouchableOpacity>
          </View>

          <View style={{ flexDirection: 'row', gap: 6, paddingHorizontal: isPhone ? 14 : 18, paddingTop: 10 }}>
            {[1, 2, 3].map((s) => (
              <View key={s} style={{ flex: 1, height: 5, borderRadius: 99, backgroundColor: step >= s ? NGZ_THEME.forest : NGZ_THEME.creamAlt }} />
            ))}
          </View>

          <ScrollView contentContainerStyle={{ padding: isPhone ? 13 : 18, gap: 11 }} keyboardShouldPersistTaps="handled">
            {step === 1 && (
              <>
                <View style={{ flexDirection: 'row', gap: 8 }}>
                  {(['existing', 'new'] as const).map((m) => (
                    <TouchableOpacity
                      key={m}
                      onPress={() => setInvestorMode(m)}
                      style={{
                        flex: 1,
                        paddingVertical: 10,
                        borderRadius: 12,
                        alignItems: 'center',
                        backgroundColor: investorMode === m ? NGZ_THEME.forest : NGZ_THEME.creamAlt,
                      }}
                    >
                      <Text style={{ fontSize: 12, fontWeight: '800', color: investorMode === m ? NGZ_THEME.lime : NGZ_THEME.muted }}>
                        {m === 'new' ? '+ New Investor (නව)' : `Existing (පවතින - ${investors.length})`}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </View>

                {investorMode === 'existing' ? (
                  <View style={{ gap: 8 }}>
                    <View
                      style={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        gap: 8,
                        backgroundColor: NGZ_THEME.cream,
                        borderWidth: 1,
                        borderColor: NGZ_THEME.border,
                        borderRadius: 14,
                        paddingHorizontal: 12,
                        paddingVertical: 8,
                      }}
                    >
                      <Search size={15} color={NGZ_THEME.muted} />
                      <TextInput
                        placeholder="Search by Name, NIC, Phone, Code or Agreement..."
                        placeholderTextColor={NGZ_THEME.subtle}
                        value={investorSearch}
                        onChangeText={setInvestorSearch}
                        style={{ flex: 1, fontSize: 13, color: NGZ_THEME.ink, paddingVertical: 2 }}
                      />
                      {investorSearch.length > 0 && (
                        <TouchableOpacity onPress={() => setInvestorSearch('')}>
                          <X size={15} color={NGZ_THEME.muted} />
                        </TouchableOpacity>
                      )}
                    </View>

                    <ScrollView style={{ maxHeight: 225 }} nestedScrollEnabled>
                      <View style={{ gap: 6 }}>
                        {filteredExistingInvestors.map((inv) => {
                          const sel = selectedInvestorId === inv.id;
                          const invPlanCount = proposals.filter((p) => p.investor_id === inv.id).length;
                          return (
                            <TouchableOpacity
                              key={inv.id}
                              onPress={() => setSelectedInvestorId(inv.id)}
                              style={{
                                padding: 11,
                                borderRadius: 12,
                                borderWidth: sel ? 1.5 : 1,
                                borderColor: sel ? NGZ_THEME.forest : NGZ_THEME.border,
                                backgroundColor: sel ? NGZ_THEME.limeSoft : NGZ_THEME.cream,
                              }}
                            >
                              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                                <Text style={{ fontWeight: '800', fontSize: 13, color: NGZ_THEME.ink, flex: 1 }} numberOfLines={1}>
                                  {inv.full_name}
                                </Text>
                                <Text style={{ fontSize: 10, fontWeight: '800', color: NGZ_THEME.forest, backgroundColor: NGZ_THEME.creamAlt, paddingHorizontal: 7, paddingVertical: 2, borderRadius: 8 }}>
                                  {invPlanCount} Plan{invPlanCount === 1 ? '' : 's'}
                                </Text>
                              </View>
                              <Text style={{ fontSize: 11, color: NGZ_THEME.muted, marginTop: 2 }}>
                                {inv.investor_code} • NIC: {inv.nic_or_passport} • {inv.phone}
                              </Text>
                            </TouchableOpacity>
                          );
                        })}
                        {filteredExistingInvestors.length === 0 && (
                          <View style={{ padding: 14, alignItems: 'center', gap: 6 }}>
                            <Text style={{ fontSize: 12, color: NGZ_THEME.muted }}>
                              No matching investor found for "{investorSearch}".
                            </Text>
                            <TouchableOpacity
                              onPress={() => setInvestorMode('new')}
                              style={{ backgroundColor: NGZ_THEME.forest, paddingHorizontal: 12, paddingVertical: 7, borderRadius: 10 }}
                            >
                              <Text style={{ fontSize: 11.5, fontWeight: '800', color: NGZ_THEME.lime }}>
                                + Register New Investor
                              </Text>
                            </TouchableOpacity>
                          </View>
                        )}
                      </View>
                    </ScrollView>
                  </View>
                ) : (
                  <>
                    <TextInput placeholder="Investor Full Name * (සම්පූර්ණ නම)" placeholderTextColor={NGZ_THEME.subtle} value={newInvName} onChangeText={setNewInvName} style={inpStyle} />
                    <TextInput placeholder="NIC / Passport No * (හැඳුනුම්පත් අංකය)" placeholderTextColor={NGZ_THEME.subtle} value={newInvNic} onChangeText={setNewInvNic} style={inpStyle} />
                    {duplicateMatch && (
                      <View style={{ backgroundColor: NGZ_THEME.roseBg, borderWidth: 1, borderColor: '#FCA5A5', borderRadius: 14, padding: 12, gap: 6 }}>
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                          <AlertTriangle size={15} color={NGZ_THEME.roseInk} />
                          <Text style={{ fontSize: 12, fontWeight: '800', color: NGZ_THEME.roseInk, flex: 1 }}>
                            Existing Investor Found — Duplicate Blocked
                          </Text>
                        </View>
                        <Text style={{ fontSize: 11.5, color: NGZ_THEME.roseInk, lineHeight: 16 }}>
                          {duplicateMatch.message}
                        </Text>
                        <TouchableOpacity
                          onPress={() => {
                            setInvestorMode('existing');
                            setSelectedInvestorId(duplicateMatch.investor.id);
                            setInvestorSearch(duplicateMatch.investor.nic_or_passport);
                          }}
                          style={{ backgroundColor: NGZ_THEME.forest, paddingVertical: 8, paddingHorizontal: 12, borderRadius: 10, alignSelf: 'flex-start' }}
                        >
                          <Text style={{ fontSize: 11.5, fontWeight: '800', color: NGZ_THEME.lime }}>
                            Select Existing: {duplicateMatch.investor.full_name} →
                          </Text>
                        </TouchableOpacity>
                      </View>
                    )}
                    <TextInput placeholder="Mobile Phone * (දුරකථන අංකය)" placeholderTextColor={NGZ_THEME.subtle} keyboardType="phone-pad" value={newInvPhone} onChangeText={setNewInvPhone} style={inpStyle} />
                    <TextInput placeholder="Residential Address * (ස්ථිර පදිංචි ලිපිනය)" placeholderTextColor={NGZ_THEME.subtle} value={newInvAddress} onChangeText={setNewInvAddress} style={inpStyle} />
                    <TextInput placeholder="Date of Birth (උපන් දිනය - YYYY-MM-DD)" placeholderTextColor={NGZ_THEME.subtle} value={newInvDob} onChangeText={setNewInvDob} style={inpStyle} />
                    <TextInput placeholder="Occupation (රැකියාව)" placeholderTextColor={NGZ_THEME.subtle} value={newInvOccupation} onChangeText={setNewInvOccupation} style={inpStyle} />
                    <Text style={{ fontSize: 11, fontWeight: '800', color: NGZ_THEME.forest, marginTop: 4 }}>02. NOMINEE DETAILS (නම්කළ අයගේ විස්තර)</Text>
                    <TextInput placeholder="Nominee Full Name (සම්පූර්ණ නම)" placeholderTextColor={NGZ_THEME.subtle} value={newInvNomineeName} onChangeText={setNewInvNomineeName} style={inpStyle} />
                    <TextInput placeholder="Nominee NIC / DOB (හැඳුනුම්පත් අංකය)" placeholderTextColor={NGZ_THEME.subtle} value={newInvNomineeNic} onChangeText={setNewInvNomineeNic} style={inpStyle} />
                    <TextInput placeholder="Relationship (ඥාතිත්වය - e.g. Spouse)" placeholderTextColor={NGZ_THEME.subtle} value={newInvNomineeRel} onChangeText={setNewInvNomineeRel} style={inpStyle} />
                    <Text style={{ fontSize: 11, fontWeight: '800', color: NGZ_THEME.forest, marginTop: 4 }}>04. BANK DETAILS (බැංකු ගිණුම් විස්තර)</Text>
                    <TextInput placeholder="Account Holder Name (ගිණුම් හිමියා)" placeholderTextColor={NGZ_THEME.subtle} value={newInvBankHolder} onChangeText={setNewInvBankHolder} style={inpStyle} />
                    <TextInput placeholder="Bank Name (බැංකුව)" placeholderTextColor={NGZ_THEME.subtle} value={newInvBankName} onChangeText={setNewInvBankName} style={inpStyle} />
                    <TextInput placeholder="Bank Branch (ශාඛාව)" placeholderTextColor={NGZ_THEME.subtle} value={newInvBankBranch} onChangeText={setNewInvBankBranch} style={inpStyle} />
                    <TextInput placeholder="Bank Account Number (ගිණුම් අංකය)" placeholderTextColor={NGZ_THEME.subtle} value={newInvBankAccNo} onChangeText={setNewInvBankAccNo} style={inpStyle} />
                  </>
                )}
              </>
            )}

            {step === 2 && (
              <>
                {plans.length > 0 && (
                  <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
                    {plans.map((pl) => {
                      const active = selectedPlanId === pl.id;
                      return (
                        <TouchableOpacity
                          key={pl.id}
                          onPress={() => {
                            setSelectedPlanId(pl.id);
                            setRate(String(pl.annual_interest_rate));
                            setTenure(String(pl.default_tenure_months));
                          }}
                          style={{
                            paddingHorizontal: 12,
                            paddingVertical: 8,
                            borderRadius: 12,
                            backgroundColor: active ? NGZ_THEME.forest : NGZ_THEME.creamAlt,
                          }}
                        >
                          <Text style={{ fontSize: 12, fontWeight: '800', color: active ? NGZ_THEME.lime : NGZ_THEME.ink }}>
                            {pl.name}
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                  </ScrollView>
                )}

                <TextInput placeholder="Principal Amount Rs. (ආයෝජන මුදල)" placeholderTextColor={NGZ_THEME.subtle} keyboardType="numeric" value={principal} onChangeText={setPrincipal} style={inpStyle} />
                <View style={{ flexDirection: 'row', gap: 8 }}>
                  <TextInput placeholder="Rate % (පොළිය %)" placeholderTextColor={NGZ_THEME.subtle} keyboardType="numeric" value={rate} onChangeText={setRate} style={[inpStyle, { flex: 1 }]} />
                  <TextInput placeholder="Months (මාස)" placeholderTextColor={NGZ_THEME.subtle} keyboardType="numeric" value={tenure} onChangeText={setTenure} style={[inpStyle, { flex: 1 }]} />
                </View>

                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                  {(['monthly', 'quarterly', 'at_maturity', 'mutual'] as PayoutFrequency[]).map((f) => (
                    <TouchableOpacity
                      key={f}
                      onPress={() => setFrequency(f)}
                      style={{
                        paddingHorizontal: 11,
                        paddingVertical: 7,
                        borderRadius: 10,
                        backgroundColor: frequency === f ? NGZ_THEME.forest : NGZ_THEME.creamAlt,
                      }}
                    >
                      <Text style={{ fontSize: 11, fontWeight: '700', color: frequency === f ? NGZ_THEME.lime : NGZ_THEME.muted, textTransform: 'capitalize' }}>
                        {f.replace('_', ' ')}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </View>

                <View style={{ backgroundColor: NGZ_THEME.forest, borderRadius: 16, padding: 14, gap: 4 }}>
                  <Text style={{ color: NGZ_THEME.lime, fontSize: 10, fontWeight: '800' }}>RETURN &amp; POOL PREVIEW</Text>
                  <Text style={{ color: '#FFFFFF', fontSize: 13, fontWeight: '700' }}>
                    Total Interest: {formatLKR(preview.totalInterest)} • Comm: {formatLKR(preview.bdoCommission)}
                  </Text>
                  <Text style={{ color: NGZ_THEME.lime, fontSize: 13.5, fontWeight: '900' }}>
                    Net Pool Capital: {formatLKR(preview.netCapitalForPool)}
                  </Text>
                </View>

                {/* 05. Optional Investment Payment at Proposal */}
                <View style={{ backgroundColor: '#F0FDF4', borderRadius: 16, padding: 12, borderWidth: 1, borderColor: '#BBF7D0', gap: 8 }}>
                  <Text style={{ fontSize: 11, fontWeight: '900', color: NGZ_THEME.forest }}>
                    05. INVESTMENT PAYMENT AT PROPOSAL (OPTIONAL)
                  </Text>
                  <View style={{ flexDirection: 'row', gap: 6 }}>
                    {(
                      [
                        { id: 'not_paid' as const, label: isNarrowPhone ? 'Not Paid' : 'Not Paid Yet' },
                        { id: 'part' as const, label: isNarrowPhone ? 'Part Pay' : 'Part Payment' },
                        { id: 'full' as const, label: isNarrowPhone ? 'Full Pay' : 'Full Payment' },
                      ]
                    ).map((opt) => (
                      <TouchableOpacity
                        key={opt.id}
                        onPress={() => {
                          setInitPayStatus(opt.id);
                          if (opt.id === 'full') setInitPayAmount(principal);
                          if (opt.id === 'not_paid') setInitPayAmount('');
                        }}
                        style={{
                          flex: 1,
                          paddingVertical: 9,
                          paddingHorizontal: 4,
                          borderRadius: 10,
                          alignItems: 'center',
                          justifyContent: 'center',
                          backgroundColor: initPayStatus === opt.id ? NGZ_THEME.forest : '#FFFFFF',
                          borderWidth: 1,
                          borderColor: initPayStatus === opt.id ? NGZ_THEME.forest : NGZ_THEME.border,
                        }}
                      >
                        <Text
                          numberOfLines={1}
                          style={{ fontSize: isNarrowPhone ? 10.5 : 11, fontWeight: '800', color: initPayStatus === opt.id ? NGZ_THEME.lime : NGZ_THEME.ink }}
                        >
                          {opt.label}
                        </Text>
                      </TouchableOpacity>
                    ))}
                  </View>

                  {initPayStatus !== 'not_paid' && (
                    <View style={{ gap: 8 }}>
                      <TextInput
                        placeholder="Amount Received Now (Rs.)"
                        placeholderTextColor={NGZ_THEME.subtle}
                        keyboardType="numeric"
                        value={initPayStatus === 'full' ? principal : initPayAmount}
                        editable={initPayStatus === 'part'}
                        onChangeText={setInitPayAmount}
                        style={[inpStyle, { backgroundColor: '#FFFFFF' }]}
                      />
                      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                        {(['Cash', 'Bank Transfer', 'Cheque', 'Other'] as const).map((m) => (
                          <TouchableOpacity
                            key={m}
                            onPress={() => setInitPayMethod(m)}
                            style={{
                              paddingHorizontal: 10,
                              paddingVertical: 6,
                              borderRadius: 9,
                              backgroundColor: initPayMethod === m ? NGZ_THEME.forest : '#FFFFFF',
                              borderWidth: 1,
                              borderColor: initPayMethod === m ? NGZ_THEME.forest : NGZ_THEME.border,
                            }}
                          >
                            <Text style={{ fontSize: 11, fontWeight: '700', color: initPayMethod === m ? NGZ_THEME.lime : NGZ_THEME.ink }}>
                              {m}
                            </Text>
                          </TouchableOpacity>
                        ))}
                      </View>
                      <TextInput
                        placeholder="Cheque No / Bank Slip Reference (optional)"
                        placeholderTextColor={NGZ_THEME.subtle}
                        value={initPayRef}
                        onChangeText={setInitPayRef}
                        style={[inpStyle, { backgroundColor: '#FFFFFF' }]}
                      />
                    </View>
                  )}

                  <View style={{ marginTop: 4, gap: 6 }}>
                    <Text style={{ fontSize: 11, fontWeight: '800', color: '#1E3A8A' }}>
                      PROPOSAL &amp; AGREEMENT NUMBER (OPTIONAL CUSTOM)
                    </Text>
                    <TextInput
                      placeholder="Custom Proposal No (leave blank for auto)"
                      placeholderTextColor={NGZ_THEME.subtle}
                      value={customProposalNo}
                      onChangeText={setCustomProposalNo}
                      autoCapitalize="characters"
                      style={[inpStyle, { backgroundColor: '#FFFFFF' }]}
                    />
                    <TextInput
                      placeholder="Custom Agreement No (leave blank for auto-sequence)"
                      placeholderTextColor={NGZ_THEME.subtle}
                      value={customAgreementNo}
                      onChangeText={setCustomAgreementNo}
                      autoCapitalize="characters"
                      style={[inpStyle, { backgroundColor: '#FFFFFF' }]}
                    />
                  </View>

                  {users.length > 1 && (
                    <View style={{ marginTop: 4, gap: 6 }}>
                      <Text style={{ fontSize: 11, fontWeight: '800', color: '#92400E' }}>
                        PROPOSAL INTRODUCED BY (BDO / BM / RM / ZM)
                      </Text>
                      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
                        <TouchableOpacity
                          onPress={() => setOriginatorId('')}
                          style={{
                            paddingHorizontal: 10,
                            paddingVertical: 7,
                            borderRadius: 10,
                            backgroundColor: !originatorId ? NGZ_THEME.forest : '#FFFFFF',
                            borderWidth: 1,
                            borderColor: !originatorId ? NGZ_THEME.forest : NGZ_THEME.border,
                          }}
                        >
                          <Text style={{ fontSize: 11.5, fontWeight: '800', color: !originatorId ? '#FFFFFF' : NGZ_THEME.ink }}>
                            Me ({currentUser.full_name})
                          </Text>
                        </TouchableOpacity>
                        {users
                          .filter((u) => u.is_active !== false && u.id !== currentUser.id)
                          .map((u) => {
                            const active = originatorId === u.id;
                            const rTag =
                              u.role === 'branch_manager'
                                ? 'BM'
                                : u.role === 'regional_manager'
                                ? 'RM'
                                : u.role === 'zonal_manager'
                                ? 'ZM'
                                : u.role === 'bdo'
                                ? 'BDO'
                                : u.role.replace('_', ' ').toUpperCase();
                            return (
                              <TouchableOpacity
                                key={u.id}
                                onPress={() => setOriginatorId(u.id)}
                                style={{
                                  paddingHorizontal: 10,
                                  paddingVertical: 7,
                                  borderRadius: 10,
                                  backgroundColor: active ? NGZ_THEME.forest : '#FFFFFF',
                                  borderWidth: 1,
                                  borderColor: active ? NGZ_THEME.forest : NGZ_THEME.border,
                                }}
                              >
                                <Text style={{ fontSize: 11.5, fontWeight: '700', color: active ? '#FFFFFF' : NGZ_THEME.ink }}>
                                  {u.full_name} ({rTag})
                                </Text>
                              </TouchableOpacity>
                            );
                          })}
                      </ScrollView>
                    </View>
                  )}

                  <View style={{ marginTop: 4, gap: 6 }}>
                    <Text style={{ fontSize: 11, fontWeight: '800', color: NGZ_THEME.forest }}>
                      2ND DISTRICT (CLAUSE 20 — RATNAPURA ALWAYS INCLUDED) &amp; SIGNED TOWN
                    </Text>
                    <TextInput
                      placeholder="2nd District if not Ratnapura (e.g. කොළඹ, මහනුවර, Colombo, Kandy)"
                      placeholderTextColor={NGZ_THEME.subtle}
                      value={agreementDistrict}
                      onChangeText={setAgreementDistrict}
                      style={[inpStyle, { backgroundColor: '#FFFFFF' }]}
                    />
                    <TextInput
                      placeholder="Signed Town / Place (Sinhala or English, e.g. මොරටුව, බලංගොඩ)"
                      placeholderTextColor={NGZ_THEME.subtle}
                      value={agreementTown}
                      onChangeText={setAgreementTown}
                      style={[inpStyle, { backgroundColor: '#FFFFFF' }]}
                    />
                  </View>
                </View>
              </>
            )}

            {step === 3 && (
              <>
                <View style={{ backgroundColor: NGZ_THEME.cream, borderRadius: 16, padding: 14, borderWidth: 1, borderColor: NGZ_THEME.border, gap: 4 }}>
                  <Text style={{ fontSize: 10.5, fontWeight: '800', color: NGZ_THEME.forest }}>READY FOR DIRECT ADMIN APPROVAL</Text>
                  <Text style={{ fontSize: 15, fontWeight: '800', color: NGZ_THEME.ink }}>{formatLKR(Number(principal))}</Text>
                  <Text style={{ fontSize: 12, color: NGZ_THEME.muted }}>
                    {rate}% p.a. • {tenure} Months ({frequency.replace('_', ' ')})
                  </Text>
                </View>

                {investorMode === 'existing' && selectedInvestorId && (
                  <View style={{ backgroundColor: NGZ_THEME.limeSoft, borderRadius: 14, padding: 12, borderWidth: 1, borderColor: NGZ_THEME.border, gap: 8 }}>
                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                      <View style={{ flex: 1 }}>
                        <Text style={{ fontSize: 11, fontWeight: '800', color: NGZ_THEME.forest }}>
                          {existingInvKycDocs.length > 0
                            ? `EXISTING KYC ON FILE (${existingInvKycDocs.length}) ✓`
                            : 'NO KYC ON FILE YET'}
                        </Text>
                        <Text style={{ fontSize: 11, color: NGZ_THEME.muted, marginTop: 1 }}>
                          {existingInvKycDocs.length > 0
                            ? 'Earliest KYC docs are reused automatically. Only re-do if needed.'
                            : 'Add KYC or signed agreement below if available.'}
                        </Text>
                      </View>
                      {existingInvKycDocs.length > 0 && (
                        <TouchableOpacity
                          onPress={() => setShowRedoExistingKyc((v) => !v)}
                          style={{ backgroundColor: '#FFFFFF', paddingHorizontal: 10, paddingVertical: 6, borderRadius: 10, borderWidth: 1, borderColor: NGZ_THEME.border }}
                        >
                          <Text style={{ fontSize: 11, fontWeight: '800', color: NGZ_THEME.forest }}>
                            {showRedoExistingKyc ? 'Use Existing' : 'Re-do / Add KYC'}
                          </Text>
                        </TouchableOpacity>
                      )}
                    </View>

                    {existingInvKycDocs.length > 0 && (
                      <View style={{ gap: 6 }}>
                        {existingInvKycDocs.map((doc) => {
                          const label = doc.file_name.startsWith('[DRIVING_LICENSE]')
                            ? 'Driving License'
                            : doc.file_name.startsWith('[SIGNATURE]')
                            ? 'Signature'
                            : doc.doc_type.replace(/_/g, ' ');
                          const clean = doc.file_name.replace(/^\[(DRIVING_LICENSE|SIGNATURE)\]\s*/i, '');
                          const queued = kycUploads.find((k) => k.replaceDocId === doc.id);
                          const prefix = doc.file_name.startsWith('[DRIVING_LICENSE]')
                            ? '[DRIVING_LICENSE] '
                            : doc.file_name.startsWith('[SIGNATURE]')
                            ? '[SIGNATURE] '
                            : undefined;
                          return (
                            <View
                              key={doc.id}
                              style={{
                                flexDirection: 'row',
                                alignItems: 'center',
                                justifyContent: 'space-between',
                                backgroundColor: '#FFFFFF',
                                borderRadius: 10,
                                paddingHorizontal: 10,
                                paddingVertical: 7,
                                gap: 8,
                              }}
                            >
                              <View style={{ flex: 1 }}>
                                <Text style={{ fontSize: 11.5, fontWeight: '800', color: NGZ_THEME.ink, textTransform: 'capitalize' }}>
                                  {label}
                                </Text>
                                <Text numberOfLines={1} style={{ fontSize: 10.5, color: NGZ_THEME.muted }}>
                                  {clean}
                                </Text>
                              </View>
                              <TouchableOpacity
                                onPress={() =>
                                  promptPickOrRedo(`Re-do ${label}`, {
                                    overrideKind: { label, docType: doc.doc_type, prefix },
                                    replaceDocId: doc.id,
                                  })
                                }
                                style={{
                                  flexDirection: 'row',
                                  alignItems: 'center',
                                  gap: 4,
                                  backgroundColor: queued ? NGZ_THEME.forest : NGZ_THEME.creamAlt,
                                  paddingHorizontal: 9,
                                  paddingVertical: 5,
                                  borderRadius: 8,
                                }}
                              >
                                <RefreshCw size={11} color={queued ? NGZ_THEME.lime : NGZ_THEME.forest} />
                                <Text style={{ fontSize: 10.5, fontWeight: '800', color: queued ? NGZ_THEME.lime : NGZ_THEME.forest }}>
                                  {queued ? 'Queued ✓' : 'Re-do'}
                                </Text>
                              </TouchableOpacity>
                            </View>
                          );
                        })}
                      </View>
                    )}
                  </View>
                )}

                {(investorMode === 'new' || showRedoExistingKyc || existingInvKycDocs.length === 0 || kycUploads.length > 0) && (
                  <>
                    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
                      {MOBILE_PROP_KYC_KINDS.map((kind) => {
                        const active = selectedDocKind.key === kind.key;
                        return (
                          <TouchableOpacity
                            key={kind.key}
                            onPress={() => setSelectedDocKind(kind)}
                            style={{
                              paddingHorizontal: 11,
                              paddingVertical: 6,
                              borderRadius: 10,
                              backgroundColor: active ? NGZ_THEME.forest : NGZ_THEME.creamAlt,
                            }}
                          >
                            <Text style={{ fontSize: 11.5, fontWeight: '800', color: active ? NGZ_THEME.lime : NGZ_THEME.ink }}>
                              {kind.label}
                            </Text>
                          </TouchableOpacity>
                        );
                      })}
                    </ScrollView>

                    <View style={{ flexDirection: isNarrowPhone ? 'column' : 'row', gap: 8 }}>
                      <TouchableOpacity
                        onPress={() => void captureKycPhoto(true)}
                        style={{
                          flex: isNarrowPhone ? undefined : 1.35,
                          flexDirection: 'row',
                          gap: 6,
                          backgroundColor: NGZ_THEME.lime,
                          borderRadius: 14,
                          paddingVertical: 12,
                          paddingHorizontal: 10,
                          alignItems: 'center',
                          justifyContent: 'center',
                        }}
                      >
                        <Camera size={16} color={NGZ_THEME.forest} />
                        <Text numberOfLines={1} style={{ fontSize: 12.5, fontWeight: '800', color: NGZ_THEME.forest }}>
                          Camera ({selectedDocKind.label})
                        </Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        onPress={() => void captureKycPhoto(false)}
                        style={{
                          flex: isNarrowPhone ? undefined : 1,
                          backgroundColor: NGZ_THEME.creamAlt,
                          borderRadius: 14,
                          paddingVertical: 12,
                          paddingHorizontal: 10,
                          alignItems: 'center',
                          justifyContent: 'center',
                        }}
                      >
                        <Text style={{ fontSize: 12.5, fontWeight: '700', color: NGZ_THEME.ink }}>Pick from Gallery</Text>
                      </TouchableOpacity>
                    </View>

                    {kycUploads.length > 0 && (
                      <View style={{ gap: 6 }}>
                        {kycUploads.map((item, idx) => (
                          <View
                            key={`${item.name}-${idx}`}
                            style={{
                              flexDirection: 'row',
                              alignItems: 'center',
                              justifyContent: 'space-between',
                              backgroundColor: NGZ_THEME.limeSoft,
                              padding: 9,
                              borderRadius: 12,
                              gap: 8,
                            }}
                          >
                            <Image
                              source={{ uri: item.uri }}
                              style={{ width: 38, height: 38, borderRadius: 8, backgroundColor: '#FFFFFF' }}
                              resizeMode="cover"
                            />
                            <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
                              <Text numberOfLines={1} style={{ fontSize: 12, fontWeight: '800', color: NGZ_THEME.forest }}>
                                {item.label}{item.replaceDocId ? ' (Replacing)' : ''}
                              </Text>
                              <TextInput
                                value={item.customName ?? ''}
                                onChangeText={(txt) =>
                                  setKycUploads((prev) =>
                                    prev.map((row, i) => (i === idx ? { ...row, customName: txt } : row))
                                  )
                                }
                                placeholder="Custom label (optional)"
                                placeholderTextColor={NGZ_THEME.subtle}
                                style={{
                                  fontSize: 11.5,
                                  color: NGZ_THEME.ink,
                                  backgroundColor: '#FFFFFF',
                                  borderWidth: 1,
                                  borderColor: NGZ_THEME.border,
                                  borderRadius: 7,
                                  paddingHorizontal: 7,
                                  paddingVertical: 4,
                                }}
                              />
                            </View>
                            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                              <TouchableOpacity
                                onPress={() => promptPickOrRedo(`Re-do ${item.label}`, { replaceIndex: idx })}
                                style={{
                                  flexDirection: 'row',
                                  alignItems: 'center',
                                  gap: 3,
                                  backgroundColor: '#FFFFFF',
                                  borderWidth: 1,
                                  borderColor: NGZ_THEME.border,
                                  paddingHorizontal: 7,
                                  paddingVertical: 6,
                                  borderRadius: 8,
                                }}
                              >
                                <RefreshCw size={12} color={NGZ_THEME.forest} />
                                <Text style={{ fontSize: 10.5, fontWeight: '800', color: NGZ_THEME.forest }}>Re-do</Text>
                              </TouchableOpacity>
                              <TouchableOpacity
                                onPress={() => setKycUploads((prev) => prev.filter((_, i) => i !== idx))}
                                style={{ padding: 5 }}
                              >
                                <Trash2 size={15} color={NGZ_THEME.roseInk} />
                              </TouchableOpacity>
                            </View>
                          </View>
                        ))}
                      </View>
                    )}
                  </>
                )}

                {/* Digital Finger Signatures (Synced Directly to Admin & Embedded in PDFs) */}
                <View style={{ backgroundColor: '#F0FDF4', borderRadius: 14, padding: 11, borderWidth: 1, borderColor: '#BBF7D0', gap: 8 }}>
                  <Text style={{ fontSize: 11, fontWeight: '900', color: NGZ_THEME.forest }}>
                    DIGITAL SIGNATURES (OPTIONAL — SYNCED TO ADMIN)
                  </Text>
                  <Text style={{ fontSize: 11, color: NGZ_THEME.muted, lineHeight: 15 }}>
                    Tap below to capture Investor, BDO, or Manager signatures directly on screen. They upload automatically to Admin Approval.
                  </Text>
                  <View style={{ flexDirection: isNarrowPhone ? 'column' : 'row', flexWrap: 'wrap', gap: 6 }}>
                    {(
                      [
                        { role: 'investorSvg' as const, label: 'Sign Investor', title: 'Investor / Proposer Signature' },
                        { role: 'bdoSvg' as const, label: 'Sign BDO', title: 'BDO Signature' },
                        { role: 'managerSvg' as const, label: 'Sign BM/RM/ZM', title: 'Manager (BM / RM / ZM) Signature' },
                      ] as const
                    ).map((s) => {
                      const sigSvg = wizardSigs[s.role];
                      const signed = Boolean(sigSvg);
                      return (
                        <TouchableOpacity
                          key={s.role}
                          onPress={() => setWizSigTarget({ role: s.role, title: s.title })}
                          style={{
                            flex: isNarrowPhone ? undefined : 1,
                            minWidth: isNarrowPhone ? undefined : 100,
                            backgroundColor: signed ? '#DCFCE7' : '#FFFFFF',
                            borderWidth: 1,
                            borderColor: signed ? '#16A34A' : '#86EFAC',
                            borderRadius: 10,
                            paddingVertical: 8,
                            paddingHorizontal: 8,
                            alignItems: 'center',
                            gap: 5,
                          }}
                        >
                          <Text numberOfLines={1} style={{ fontSize: 11.5, fontWeight: '800', color: NGZ_THEME.forest }}>
                            {signed ? `✓ ${s.label} (Ready)` : `✍ ${s.label}`}
                          </Text>
                          {sigSvg && (
                            <View
                              style={{
                                width: '100%',
                                height: 38,
                                backgroundColor: '#FFFFFF',
                                borderRadius: 6,
                                borderWidth: 1,
                                borderColor: '#BBF7D0',
                                overflow: 'hidden',
                                padding: 2,
                              }}
                            >
                              <SvgXml xml={normalizeSvgForNativePreview(sigSvg)} width="100%" height="100%" />
                            </View>
                          )}
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                </View>
              </>
            )}

            {busy && Boolean(busyLabel) && (
              <View style={{ backgroundColor: '#ECFDF5', borderRadius: 10, paddingVertical: 8, paddingHorizontal: 12, borderWidth: 1, borderColor: '#A7F3D0' }}>
                <Text style={{ fontSize: 11.5, fontWeight: '800', color: NGZ_THEME.forest, textAlign: 'center' }}>
                  {busyLabel}
                </Text>
              </View>
            )}

            <View style={{ gap: 8, marginTop: 6 }}>
              {step < 3 ? (
                <View style={{ flexDirection: 'row', gap: 8 }}>
                  {step > 1 && (
                    <TouchableOpacity onPress={() => setStep((s) => (s - 1) as 1 | 2)} style={{ flex: 1, backgroundColor: NGZ_THEME.creamAlt, borderRadius: 14, paddingVertical: 13, alignItems: 'center' }}>
                      <Text style={{ fontWeight: '700', color: NGZ_THEME.ink }}>← Back</Text>
                    </TouchableOpacity>
                  )}
                  <TouchableOpacity
                    onPress={() => {
                      if (step === 1 && investorMode === 'new') {
                        if (!newInvName.trim() || !newInvNic.trim() || !newInvPhone.trim()) {
                          Alert.alert('Missing Investor Info', 'Enter Name, NIC, and Phone or select an existing investor.');
                          return;
                        }
                        if (duplicateMatch) {
                          Alert.alert('Duplicate Investor Blocked', duplicateMatch.message);
                          return;
                        }
                      }
                      if (step === 1 && investorMode === 'existing' && !selectedInvestorId) {
                        Alert.alert('Select Investor', 'Choose an investor from the list.');
                        return;
                      }
                      setStep((s) => (s + 1) as 2 | 3);
                    }}
                    style={{ flex: 1.6, backgroundColor: NGZ_THEME.forest, borderRadius: 14, paddingVertical: 13, alignItems: 'center' }}
                  >
                    <Text style={{ fontWeight: '800', color: NGZ_THEME.lime }}>Continue Step →</Text>
                  </TouchableOpacity>
                </View>
              ) : (
                <View style={{ gap: 8 }}>
                  <View
                    style={{
                      backgroundColor: '#F8FAFC',
                      borderWidth: 1,
                      borderColor: NGZ_THEME.border,
                      borderRadius: 12,
                      padding: 10,
                      gap: 7,
                    }}
                  >
                    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                      <Text style={{ fontSize: 11.5, fontWeight: '800', color: NGZ_THEME.forest }}>
                        SMS NOTIFICATIONS (CHOOSE EACH)
                      </Text>
                      <View style={{ flexDirection: 'row', gap: 6 }}>
                        <TouchableOpacity
                          onPress={() => setSmsPrefs({ onCreate: true, onInitialPayment: true, onApproval: true, onPayouts: true })}
                          style={{ paddingHorizontal: 8, paddingVertical: 3, borderRadius: 6, backgroundColor: '#ECFDF5', borderWidth: 1, borderColor: '#86EFAC' }}
                        >
                          <Text style={{ fontSize: 10, fontWeight: '800', color: NGZ_THEME.forest }}>All On</Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                          onPress={() => setSmsPrefs({ onCreate: false, onInitialPayment: false, onApproval: false, onPayouts: false })}
                          style={{ paddingHorizontal: 8, paddingVertical: 3, borderRadius: 6, backgroundColor: '#FFFBEB', borderWidth: 1, borderColor: '#FDE68A' }}
                        >
                          <Text style={{ fontSize: 10, fontWeight: '800', color: NGZ_THEME.amberInk }}>All Off</Text>
                        </TouchableOpacity>
                      </View>
                    </View>
                    {(
                      [
                        { key: 'onCreate' as const, label: 'Creation & Welcome SMS (Client / Admin)' },
                        { key: 'onInitialPayment' as const, label: 'Initial Payment Receipt SMS' },
                        { key: 'onApproval' as const, label: 'Approval / Return / Reject SMS' },
                        { key: 'onPayouts' as const, label: 'Future Payments & Payouts SMS' },
                      ]
                    ).map((opt) => {
                      const active = smsPrefs[opt.key];
                      return (
                        <TouchableOpacity
                          key={opt.key}
                          onPress={() => setSmsPrefs((prev) => ({ ...prev, [opt.key]: !prev[opt.key] }))}
                          style={{
                            flexDirection: 'row',
                            alignItems: 'center',
                            gap: 8,
                            backgroundColor: active ? '#ECFDF5' : '#FFFFFF',
                            borderWidth: 1,
                            borderColor: active ? '#86EFAC' : NGZ_THEME.border,
                            borderRadius: 9,
                            paddingHorizontal: 10,
                            paddingVertical: 7,
                          }}
                        >
                          <Text style={{ fontSize: 15, fontWeight: '900', color: active ? NGZ_THEME.forest : NGZ_THEME.muted }}>
                            {active ? '☑' : '☐'}
                          </Text>
                          <Text style={{ flex: 1, fontSize: 11.5, fontWeight: '700', color: NGZ_THEME.ink }}>
                            {opt.label}
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>

                  <View style={{ flexDirection: isPhone ? 'column-reverse' : 'row', gap: 8 }}>
                  <TouchableOpacity
                    disabled={busy}
                    onPress={() => setStep(2)}
                    style={{
                      flex: isPhone ? undefined : 0.85,
                      backgroundColor: NGZ_THEME.creamAlt,
                      borderRadius: 14,
                      paddingVertical: 12,
                      alignItems: 'center',
                    }}
                  >
                    <Text style={{ fontWeight: '700', color: NGZ_THEME.ink }}>← Back to Plan</Text>
                  </TouchableOpacity>
                  <View style={{ flex: isPhone ? undefined : 2, flexDirection: 'row', gap: 8 }}>
                    <TouchableOpacity
                      disabled={busy}
                      onPress={() => void handleSubmit('draft')}
                      style={{
                        flex: 1,
                        backgroundColor: NGZ_THEME.amberBg,
                        borderWidth: 1,
                        borderColor: '#F59E0B',
                        borderRadius: 14,
                        paddingVertical: 13,
                        alignItems: 'center',
                      }}
                    >
                      <Text numberOfLines={1} style={{ fontWeight: '800', color: NGZ_THEME.amberInk, fontSize: 12.5 }}>
                        {busy ? 'Saving...' : 'Save as Draft'}
                      </Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      disabled={busy}
                      onPress={() => void handleSubmit('submit')}
                      style={{
                        flex: 1.15,
                        backgroundColor: NGZ_THEME.lime,
                        borderRadius: 14,
                        paddingVertical: 13,
                        alignItems: 'center',
                      }}
                    >
                      <Text numberOfLines={1} style={{ fontWeight: '900', color: NGZ_THEME.forest, fontSize: 12.5 }}>
                        {busy ? 'Uploading...' : 'Submit to Admin'}
                      </Text>
                    </TouchableOpacity>
                  </View>
                </View>
                </View>
              )}
            </View>
          </ScrollView>
        </View>
      </View>
      <SignaturePadModal
        visible={Boolean(wizSigTarget)}
        title={wizSigTarget?.title || 'Draw Signature'}
        onClose={() => setWizSigTarget(null)}
        onSave={(svgMarkup) => {
          if (!wizSigTarget) return;
          setWizardSigs((prev) => ({ ...prev, [wizSigTarget.role]: svgMarkup }));
        }}
      />
    </Modal>
  );
}

const inpStyle = {
  backgroundColor: NGZ_THEME.cream,
  borderWidth: 1,
  borderColor: NGZ_THEME.border,
  borderRadius: 14,
  paddingHorizontal: 14,
  paddingVertical: 11,
  fontSize: 13.5,
  color: NGZ_THEME.ink,
};
