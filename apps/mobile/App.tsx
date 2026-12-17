import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Animated,
  Image,
  Linking,
  Modal,
  NativeEventEmitter,
  NativeModules,
  SafeAreaView,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { StatusBar } from 'expo-status-bar';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Updates from 'expo-updates';
import * as ImagePicker from 'expo-image-picker';
import { SvgXml } from 'react-native-svg';
import {
  Bell,
  Building2,
  Camera,
  CheckCircle2,
  Clock,
  Eye,
  EyeOff,
  FileCheck2,
  FileText,
  Grid,
  Home,
  Lock,
  LogOut,
  MapPin,
  Percent,
  Plus,
  Receipt,
  RefreshCw,
  Search,
  Sprout,
  Trash2,
  TrendingUp,
  Upload,
  UserPlus,
  Users,
  Wallet,
  X,
} from 'lucide-react-native';
import {
  buildNacMonthlyReport,
  buildUserHierarchyScope,
  calculateCapitalPoolAndPnL,
  canPerform,
  filterDatasetByHierarchyScope,
  formatLKR,
  matchesInvestorQuery,
  matchesProposalQuery,
  resolveEffectivePermissions,
  resolveProposalAgreementNo,
  resolveProposalCommissionTiers,
  resolveProposalSmsPref,
  ROLE_LABELS,
  type Branch,
  type Commission,
  type CommissionTierAllocation,
  type CommissionTierKey,
  type Expense,
  type InvestmentPlan,
  type Investor,
  type InvestorDocument,
  type InvestorPayout,
  type Project,
  type ProjectAllocation,
  type ProjectRevenue,
  type Proposal,
  type ProposalSmsPrefValue,
  type Region,
  type RoleTemplate,
  type UserProfile,
  type Zone,
} from '@novagreen/shared';
import { API_BASE_URL, isMobileSupabaseReady, supabaseMobile } from './src/supabase';
import {
  fetchMobileSvgXml,
  hydrateMobileSignaturesFromDocs,
  normalizeSvgForNativePreview,
  resolveMobileDocumentSignedUrl,
  saveMobileProposalSignatureToCloud,
  uploadMobileVaultFile,
} from './src/vaultStorage';
import { executeMobileDirectDelete, executeMobileProposalWorkflow } from './src/directWorkflow';
import { sendMobileAdminReminderDigestSms, sendMobileDirectSms } from './src/mobileNotifications';
import { useResponsiveLayout } from './src/responsive';
import { NGZ_THEME } from './src/theme';
import { SriLankaNativeMap } from './src/components/SriLankaNativeMap';
import { InvestorWizardModal } from './src/components/InvestorWizardModal';
import { ProposalWizardModal } from './src/components/ProposalWizardModal';
import { StepPayoutModal } from './src/components/StepPayoutModal';
import { AddExpenseModal, ProjectActionModal } from './src/components/AdminOpsModals';
import {
  MobileCompanyProfilePanel,
  MobileUsersManagerPanel,
} from './src/components/AdminUsersAndCompanyPanels';
import { SignaturePadModal, type DrawnSignaturesMap } from './src/components/SignaturePadModal';
import {
  buildMobileBenefitPayoutReceiptHtml,
  buildMobileOfficialReceiptHtml,
  buildMobilePreSignAgreementHtml,
  buildMobilePreSignProposalHtml,
  type MobileNomineeRow,
} from './src/preSignDocuments';
import { buildReturnRemarksWithDocs, parseReturnRemarksWithDocs } from './src/returnItems';

type MobileTabId = 'home' | 'map' | 'deals' | 'investors' | 'payments' | 'admin';
type AdminSubId = 'menu' | 'projects' | 'expenses' | 'territories' | 'users' | 'company' | 'password';

export default function App() {
  const layout = useResponsiveLayout();

  // Animated startup splash & tab transitions
  const [splashStage, setSplashStage] = useState<'luna' | 'nova' | 'login'>('luna');
  const fadeAnim = useRef(new Animated.Value(0)).current;
  const tabAnim = useRef(new Animated.Value(1)).current;

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [sessionToken, setSessionToken] = useState<string | null>(null);
  const [currentUser, setCurrentUser] = useState<UserProfile | null>(null);
  const [roleTemplates, setRoleTemplates] = useState<RoleTemplate[]>([]);

  const [zones, setZones] = useState<Zone[]>([]);
  const [regions, setRegions] = useState<Region[]>([]);
  const [branches, setBranches] = useState<Branch[]>([]);
  const [staffUsers, setStaffUsers] = useState<UserProfile[]>([]);
  const [plans, setPlans] = useState<InvestmentPlan[]>([]);
  const [investors, setInvestors] = useState<Investor[]>([]);
  const [investorNominees, setInvestorNominees] = useState<MobileNomineeRow[]>([]);
  const [investorDocuments, setInvestorDocuments] = useState<InvestorDocument[]>([]);
  const [proposals, setProposals] = useState<Proposal[]>([]);
  const [commissions, setCommissions] = useState<Commission[]>([]);
  const [payouts, setPayouts] = useState<InvestorPayout[]>([]);
  const [projects, setProjects] = useState<Project[]>([]);
  const [allocations, setAllocations] = useState<ProjectAllocation[]>([]);
  const [revenues, setRevenues] = useState<ProjectRevenue[]>([]);
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [agreementMap, setAgreementMap] = useState<Record<string, string>>({});
  const [returnDocFlags, setReturnDocFlags] = useState<
    Record<string, { selected: boolean; docName: string; reason: string }>
  >({});
  const [reuploadBusyKey, setReuploadBusyKey] = useState<string | null>(null);
  const [reuploadedKeys, setReuploadedKeys] = useState<Record<string, boolean>>({});
  const [drawnSigsByProposal, setDrawnSigsByProposal] = useState<Record<string, DrawnSignaturesMap>>({});
  const [sigPadTarget, setSigPadTarget] = useState<{
    proposalId: string;
    role: 'investorSvg' | 'bdoSvg' | 'managerSvg';
    title: string;
  } | null>(null);

  // Navigation & Filters
  const [activeTab, setActiveTab] = useState<MobileTabId>('home');
  const [adminSub, setAdminSub] = useState<AdminSubId>('menu');
  const [searchText, setSearchText] = useState('');
  const [homeLookupText, setHomeLookupText] = useState('');
  const [proposalFilter, setProposalFilter] = useState<'all' | 'draft' | 'ongoing' | 'pending' | 'returned' | 'terminated' | 'matured' | 'rejected'>('all');
  const [terminatedMap, setTerminatedMap] = useState<Record<string, { netRefundable?: number; reason?: string }>>({});
  const [paymentsMap, setPaymentsMap] = useState<Record<string, Array<{ id: string; receiptNo: string; amount: number; paymentKind: string; paidAt: string; paymentMethod: string; referenceNo?: string | null; notes?: string | null; receivedBy?: string }>>>({});
  const [smsPrefsMap, setSmsPrefsMap] = useState<Record<string, ProposalSmsPrefValue>>({});
  const [customFieldsMap, setCustomFieldsMap] = useState<Record<string, { arbitrationDistrict?: string; executionTown?: string }>>({});
  const [mobilePayOpen, setMobilePayOpen] = useState(false);
  const [mobilePayKind, setMobilePayKind] = useState<'investment_capital' | 'capital_handover'>('investment_capital');
  const [mobilePayAmount, setMobilePayAmount] = useState('');
  const [mobilePayMethod, setMobilePayMethod] = useState<'Cash' | 'Bank Transfer' | 'Cheque' | 'Other'>('Cash');
  const [mobilePayRef, setMobilePayRef] = useState('');
  const [mobilePayNotes, setMobilePayNotes] = useState('');
  const [mobilePaySendSms, setMobilePaySendSms] = useState(true);
  const [mobileActionSendSms, setMobileActionSendSms] = useState(true);
  const [mobilePayBusy, setMobilePayBusy] = useState(false);
  const [paymentSub, setPaymentSub] = useState<'month' | 'by_investor' | 'due' | 'paid' | 'commissions'>('month');
  const [mobileCalMonth, setMobileCalMonth] = useState<string>(new Date().toISOString().slice(0, 7));
  const [expandedMobileProposalIds, setExpandedMobileProposalIds] = useState<Record<string, boolean>>({});
  const [mobilePayLimit, setMobilePayLimit] = useState<number>(25);
  const [showRemindersSheet, setShowRemindersSheet] = useState(false);

  // Auth inputs
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [authBusy, setAuthBusy] = useState(false);
  const [resetPwBusy, setResetPwBusy] = useState(false);
  const [myNewPw, setMyNewPw] = useState('');
  const [myConfirmPw, setMyConfirmPw] = useState('');
  const [savingMyPw, setSavingMyPw] = useState(false);

  // Modals & Wizards
  const [selectedProposal, setSelectedProposal] = useState<Proposal | null>(null);
  const [reviewRemarks, setReviewRemarks] = useState('');
  const [approvalSignedPhoto, setApprovalSignedPhoto] = useState<{ uri: string; name: string; customName?: string } | null>(null);
  const [detailDocCustomName, setDetailDocCustomName] = useState('');
  const [attachingProposalDoc, setAttachingProposalDoc] = useState(false);
  const [actionBusy, setActionBusy] = useState(false);
  const [mobileCommAllocations, setMobileCommAllocations] = useState<CommissionTierAllocation[]>([]);
  const [expandedCommTierPicker, setExpandedCommTierPicker] = useState<CommissionTierKey | null>(null);

  const mobileCommResolution = useMemo(() => {
    if (!selectedProposal) return null;
    return resolveProposalCommissionTiers({
      proposal: selectedProposal,
      users: staffUsers,
      branches,
      regions,
      zones,
    });
  }, [selectedProposal, staffUsers, branches, regions, zones]);

  useEffect(() => {
    setExpandedCommTierPicker(null);
    if (!mobileCommResolution) {
      setMobileCommAllocations([]);
      return;
    }
    setMobileCommAllocations(mobileCommResolution.tiers);
  }, [selectedProposal?.id, mobileCommResolution]);

  const [previewDocModal, setPreviewDocModal] = useState<{
    title: string;
    subtitle?: string;
    url: string | null;
    isPdf: boolean;
    svgXml?: string;
    loading?: boolean;
    error?: string | null;
  } | null>(null);
  const [previewImageLoading, setPreviewImageLoading] = useState(false);
  const previewSeqRef = useRef(0);
  const [docThumbUrls, setDocThumbUrls] = useState<Record<string, string>>({});
  const [docSvgXmls, setDocSvgXmls] = useState<Record<string, string>>({});

  const [showProposalWizard, setShowProposalWizard] = useState(false);
  const [proposalInitialInvestorId, setProposalInitialInvestorId] = useState<string | null>(null);
  const [showInvestorWizard, setShowInvestorWizard] = useState(false);
  const [selectedInvestor360, setSelectedInvestor360] = useState<Investor | null>(null);
  const [investor360Tab, setInvestor360Tab] = useState<'bio' | 'plans' | 'ledger' | 'docs'>('bio');
  const [investorLedgerScope, setInvestorLedgerScope] = useState<'all' | 'paid' | 'due'>('all');
  const [ledgerProposalFilter, setLedgerProposalFilter] = useState<string>('all');
  const [expandedInvestorPlanIds, setExpandedInvestorPlanIds] = useState<Record<string, boolean>>({});
  const [activePayTarget, setActivePayTarget] = useState<InvestorPayout | null>(null);

  const [showAddExpense, setShowAddExpense] = useState(false);
  const [projModalState, setProjModalState] = useState<{
    project: Project | null;
    mode: 'allocate' | 'revenue' | 'expense';
  }>({ project: null, mode: 'allocate' });

  // Incremental OTA & In-App Update State
  const [updateBanner, setUpdateBanner] = useState<string | null>(null);
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [downloadingUpdate, setDownloadingUpdate] = useState(false);
  const [pendingApkUpdate, setPendingApkUpdate] = useState<{
    version: string;
    downloadUrl: string;
    fileName: string;
  } | null>(null);
  const [updateModal, setUpdateModal] = useState<{
    version: string;
    fileName: string;
    downloadUrl: string;
    stage: 'downloading' | 'installing' | 'permission' | 'error';
    percent: number;
    downloadedMb: string;
    totalMb: string;
    message: string;
  } | null>(null);

  const launchCachedApkInstall = useCallback(async (version: string, fileName: string, downloadUrl: string) => {
    const updater = NativeModules?.AppUpdater;
    if (!updater || typeof updater.installCachedApk !== 'function') return;
    try {
      const res = await updater.installCachedApk(fileName);
      if (res === 'PERMISSION_REQUIRED') {
        setUpdateModal({
          version,
          fileName,
          downloadUrl,
          stage: 'permission',
          percent: 100,
          downloadedMb: '',
          totalMb: '',
          message: 'Please enable "Allow from this source" for Nova Green Zest, then return here and tap Install Now.',
        });
      } else {
        setUpdateModal({
          version,
          fileName,
          downloadUrl,
          stage: 'installing',
          percent: 100,
          downloadedMb: '',
          totalMb: '',
          message: 'Opening Android installer... Tap Install to finish updating.',
        });
      }
    } catch (err) {
      setUpdateModal({
        version,
        fileName,
        downloadUrl,
        stage: 'error',
        percent: 0,
        downloadedMb: '',
        totalMb: '',
        message: err instanceof Error ? err.message : 'Unable to launch installer.',
      });
    }
  }, []);

  const startInAppApkUpdate = useCallback(
    async (downloadUrl: string, version: string, fileName: string) => {
      if (downloadingUpdate) return;
      const updater = NativeModules?.AppUpdater;
      if (!updater || typeof updater.downloadAndInstallApk !== 'function') {
        Alert.alert(
          'Update Ready',
          `Version v${version} is ready. Please contact your administrator to install the updated package.`
        );
        return;
      }
      setDownloadingUpdate(true);
      setUpdateBanner(`Downloading v${version}... 0%`);
      setUpdateModal({
        version,
        fileName,
        downloadUrl,
        stage: 'downloading',
        percent: 0,
        downloadedMb: '0.0',
        totalMb: '',
        message: `Downloading Nova Green Zest v${version} inside the app...`,
      });
      const emitter = new NativeEventEmitter(updater);
      const sub = emitter.addListener(
        'AppUpdaterProgress',
        (ev: { stage?: string; percent?: number; downloadedBytes?: number; totalBytes?: number }) => {
          const pct = ev?.percent ?? 0;
          const dlMb = ev?.downloadedBytes ? (ev.downloadedBytes / (1024 * 1024)).toFixed(1) : '0.0';
          const totMb = ev?.totalBytes ? (ev.totalBytes / (1024 * 1024)).toFixed(1) : '';
          if (ev?.stage === 'downloading') {
            setUpdateBanner(`Downloading v${version}... ${pct}%`);
            setUpdateModal({
              version,
              fileName,
              downloadUrl,
              stage: 'downloading',
              percent: pct,
              downloadedMb: dlMb,
              totalMb: totMb,
              message: `Downloading Nova Green Zest v${version}...`,
            });
          } else if (ev?.stage === 'installing') {
            setUpdateBanner(`Installing v${version}...`);
            setUpdateModal({
              version,
              fileName,
              downloadUrl,
              stage: 'installing',
              percent: 100,
              downloadedMb: dlMb,
              totalMb: totMb,
              message: 'Download complete! Opening Android installer...',
            });
          }
        }
      );
      try {
        const res = await updater.downloadAndInstallApk(downloadUrl, fileName);
        if (res === 'PERMISSION_REQUIRED') {
          setUpdateBanner(`Allow install permission, then tap here to install v${version}`);
          setUpdateModal({
            version,
            fileName,
            downloadUrl,
            stage: 'permission',
            percent: 100,
            downloadedMb: '',
            totalMb: '',
            message: 'Enable "Allow from this source" in Android Settings, then return and tap Install Now (already downloaded).',
          });
        } else {
          setUpdateBanner(`Update v${version} ready — tap Install to apply`);
          setUpdateModal({
            version,
            fileName,
            downloadUrl,
            stage: 'installing',
            percent: 100,
            downloadedMb: '',
            totalMb: '',
            message: 'Update downloaded! Tap Install in the Android prompt (or tap Install Now below).',
          });
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Unable to download the update right now.';
        setUpdateBanner(`Update v${version} Ready — Tap to Retry`);
        setUpdateModal({
          version,
          fileName,
          downloadUrl,
          stage: 'error',
          percent: 0,
          downloadedMb: '',
          totalMb: '',
          message: msg,
        });
      } finally {
        sub.remove();
        setDownloadingUpdate(false);
      }
    },
    [downloadingUpdate]
  );

  const permissions = useMemo(
    () => resolveEffectivePermissions(currentUser, roleTemplates),
    [currentUser, roleTemplates]
  );

  const switchTab = (next: MobileTabId) => {
    setActiveTab(next);
    if (next === 'admin') setAdminSub('menu');
    tabAnim.setValue(0.35);
    Animated.spring(tabAnim, {
      toValue: 1,
      friction: 8,
      tension: 65,
      useNativeDriver: true,
    }).start();
  };

  const checkMobileDeltaUpdate = useCallback(async (manual = false) => {
    setCheckingUpdate(true);
    try {
      if (!__DEV__ && Updates.isEnabled) {
        try {
          const res = await Updates.checkForUpdateAsync();
          if (res.isAvailable) {
            setUpdateBanner('Downloading incremental OTA bundle...');
            await Updates.fetchUpdateAsync();
            Alert.alert('Update Ready', 'Incremental update downloaded. Restarting cleanly.', [
              { text: 'Restart Now', onPress: () => void Updates.reloadAsync() },
            ]);
            return;
          }
        } catch {
          // Non-fatal: continue to GitHub & cloud delta check
        }
      }

      const nativeAppVer = '1.2.19';
      const storedDeltaVer = (await AsyncStorage.getItem('ng_mobile_delta_ver')) || nativeAppVer;
      const cmpVer = (a: string, b: string) => {
        const pa = a.split('.').map((n) => parseInt(n, 10) || 0);
        const pb = b.split('.').map((n) => parseInt(n, 10) || 0);
        for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
          if ((pa[i] || 0) > (pb[i] || 0)) return 1;
          if ((pa[i] || 0) < (pb[i] || 0)) return -1;
        }
        return 0;
      };
      const installedVer = cmpVer(nativeAppVer, storedDeltaVer) >= 0 ? nativeAppVer : storedDeltaVer;

      // Primary: GitHub Releases for https://github.com/saadromez/novagreen
      try {
        const ghRes = await fetch('https://api.github.com/repos/saadromez/novagreen/releases/latest', {
          headers: { Accept: 'application/vnd.github+json' },
        });
        if (ghRes.ok) {
          const rel = (await ghRes.json()) as {
            tag_name?: string;
            body?: string;
            html_url?: string;
            assets?: Array<{ name: string; browser_download_url: string }>;
          };
          const ghVer = String(rel.tag_name || '1.0.0').replace(/^v/i, '').trim();
          const curParts = installedVer.split('.').map((n) => parseInt(n, 10) || 0);
          const ghParts = ghVer.split('.').map((n) => parseInt(n, 10) || 0);
          let isNewerGh = false;
          for (let i = 0; i < Math.max(curParts.length, ghParts.length); i++) {
            const g = ghParts[i] || 0;
            const c = curParts[i] || 0;
            if (g > c) {
              isNewerGh = true;
              break;
            }
            if (g < c) break;
          }

          if (isNewerGh) {
            const apkAsset = (rel.assets || []).find((a) => a.name.toLowerCase().endsWith('.apk'));
            const dlUrl = apkAsset?.browser_download_url || '';
            const apkName = apkAsset?.name || `Nova-Green-Zest-${ghVer}.apk`;
            if (dlUrl) {
              setPendingApkUpdate({ version: ghVer, downloadUrl: dlUrl, fileName: apkName });
            }
            setUpdateBanner(`Update v${ghVer} Ready — Tap to Download & Install`);
            Alert.alert(
              `Nova Green Zest v${ghVer} Available`,
              `${rel.body ? `${rel.body.slice(0, 220)}\n\n` : ''}A newer version of Nova Green Zest is available to download and install inside the app.`,
              [
                { text: 'Later', style: 'cancel' },
                {
                  text: 'Download & Install Now',
                  onPress: () => {
                    if (dlUrl) {
                      void startInAppApkUpdate(dlUrl, ghVer, apkName);
                    } else {
                      Alert.alert(
                        'Update Preparing',
                        'The Android update package is being prepared. Please try again in a few minutes.'
                      );
                    }
                  },
                },
              ]
            );
            return;
          }
        }
      } catch {
        // Offline or release feed unreachable: fall back cleanly
      }

      if (!API_BASE_URL) {
        if (manual) {
          Alert.alert('Up to Date', `Nova Green Zest v${installedVer} is already on the latest version.`);
        }
        return;
      }

      const stored = await AsyncStorage.getItem('ng_mobile_delta_hashes');
      const knownHashes = stored ? JSON.parse(stored) : {};
      const checkRes = await fetch(`${API_BASE_URL}/api/updates/check`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ platform: 'mobile', currentVersion: installedVer, knownHashes }),
      });
      if (checkRes.ok) {
        const info = await checkRes.json();
        if (info.updateAvailable) {
          const deltaKb = ((info.deltaBytes || 0) / 1024).toFixed(1);
          const nextHashes = { ...knownHashes };
          for (const f of info.deltaFiles || []) nextHashes[f.path] = f.sha256;
          await AsyncStorage.setItem('ng_mobile_delta_hashes', JSON.stringify(nextHashes));
          await AsyncStorage.setItem('ng_mobile_delta_ver', info.latestVersion || installedVer);
          setUpdateBanner(`v${info.latestVersion} synced (${info.deltaFiles?.length || 0} updated)`);
          if (manual) Alert.alert(`Updated to v${info.latestVersion}`, `Synced ${deltaKb} KB module updates.`);
        } else if (manual) {
          Alert.alert('Up to Date', `Nova Green Zest v${installedVer} is already on the latest version.`);
        }
      } else if (manual) {
        Alert.alert('Up to Date', `Nova Green Zest v${installedVer} is already on the latest version.`);
      }
    } catch {
      if (manual) Alert.alert('Update Check', 'Unable to check for updates right now. Please try again later.');
    } finally {
      setCheckingUpdate(false);
    }
  }, [startInAppApkUpdate]);

  useEffect(() => {
    const activeInvId = selectedProposal?.investor_id || selectedInvestor360?.id;
    const activePropId = selectedProposal?.id;
    if (!activeInvId) return;
    const relevant = investorDocuments.filter(
      (d) =>
        (d.investor_id === activeInvId || (activePropId && d.proposal_id === activePropId)) &&
        !d.file_name.startsWith('[PAYOUT_RECEIPT:')
    );
    relevant.forEach((doc) => {
      const isPdf = doc.mime_type === 'application/pdf' || /\.pdf(\?|$)/i.test(doc.file_name);
      const isSvg = doc.mime_type === 'image/svg+xml' || /\.svg(\?|$)/i.test(doc.file_name);
      if (!docThumbUrls[doc.b2_file_name]) {
        void resolveMobileDocumentSignedUrl(doc.b2_file_name, sessionToken).then((url) => {
          if (url) {
            setDocThumbUrls((prev) => ({ ...prev, [doc.b2_file_name]: url }));
            if (isSvg && !docSvgXmls[doc.b2_file_name]) {
              void fetchMobileSvgXml(doc.b2_file_name, sessionToken, url).then((xml) => {
                if (xml) setDocSvgXmls((prev) => ({ ...prev, [doc.b2_file_name]: xml }));
              });
            } else if (!isPdf && !isSvg) {
              void Image.prefetch(url).catch(() => {});
            }
          }
        });
      } else if (isSvg && !docSvgXmls[doc.b2_file_name]) {
        void fetchMobileSvgXml(doc.b2_file_name, sessionToken, docThumbUrls[doc.b2_file_name]).then((xml) => {
          if (xml) setDocSvgXmls((prev) => ({ ...prev, [doc.b2_file_name]: xml }));
        });
      }
    });
  }, [selectedProposal, selectedInvestor360, investorDocuments, docThumbUrls, docSvgXmls, sessionToken]);

  const loadLiveCloud = useCallback(async (userId: string) => {
    const [
      profRes,
      rolesRes,
      zRes,
      rRes,
      bRes,
      uRes,
      plRes,
      invRes,
      propRes,
      comRes,
      payRes,
      prjRes,
      allocRes,
      revRes,
      expRes,
      docRes,
      nomRes,
      agrSetRes,
    ] = await Promise.all([
      supabaseMobile.from('user_profiles').select('*').eq('id', userId).single(),
      supabaseMobile.from('role_templates').select('*'),
      supabaseMobile.from('zones').select('*'),
      supabaseMobile.from('regions').select('*'),
      supabaseMobile.from('branches').select('*'),
      supabaseMobile.from('user_profiles').select('*').order('full_name'),
      supabaseMobile.from('investment_plans').select('*'),
      supabaseMobile.from('investors').select('*').order('created_at', { ascending: false }),
      supabaseMobile.from('proposals').select('*').order('created_at', { ascending: false }),
      supabaseMobile.from('commissions').select('*').order('created_at', { ascending: false }),
      supabaseMobile.from('investor_payouts').select('*').order('due_date'),
      supabaseMobile.from('projects').select('*').order('created_at', { ascending: false }),
      supabaseMobile.from('project_allocations').select('*'),
      supabaseMobile.from('project_revenues').select('*'),
      supabaseMobile.from('expenses').select('*').order('expense_date', { ascending: false }),
      supabaseMobile.from('investor_documents').select('*').order('created_at', { ascending: false }),
      supabaseMobile.from('investor_nominees').select('*'),
      supabaseMobile
        .from('system_settings')
        .select('key, value')
        .in('key', ['agreement_number_map', 'terminated_agreements_map', 'proposal_payments_map', 'proposal_sms_prefs_map', 'agreement_custom_fields_map']),
    ]);

    const currentProfile = (profRes.data as UserProfile) || null;
    if (currentProfile) setCurrentUser(currentProfile);
    if (rolesRes.data) setRoleTemplates(rolesRes.data as RoleTemplate[]);
    if (nomRes.data) setInvestorNominees(nomRes.data as MobileNomineeRow[]);

    const rawZones = (zRes.data as Zone[]) || [];
    const rawRegions = (rRes.data as Region[]) || [];
    const rawBranches = (bRes.data as Branch[]) || [];
    const rawUsers = (uRes.data as UserProfile[]) || [];
    const rawInvestors = (invRes.data as Investor[]) || [];
    const rawProposals = (propRes.data as Proposal[]) || [];
    const rawCommissions = (comRes.data as Commission[]) || [];
    const rawPayouts = (payRes.data as InvestorPayout[]) || [];
    const rawProjects = (prjRes.data as Project[]) || [];
    const rawAllocations = (allocRes.data as ProjectAllocation[]) || [];
    const rawRevenues = (revRes.data as ProjectRevenue[]) || [];
    const rawExpenses = (expRes.data as Expense[]) || [];
    const rawDocs = (docRes.data as InvestorDocument[]) || [];

    const activePerms = resolveEffectivePermissions(
      currentProfile,
      (rolesRes.data as RoleTemplate[] | null) || []
    );
    const scope = buildUserHierarchyScope({
      currentUser: currentProfile,
      zones: rawZones,
      regions: rawRegions,
      branches: rawBranches,
      users: rawUsers,
    });
    const scopedData = filterDatasetByHierarchyScope(scope, {
      zones: rawZones,
      regions: rawRegions,
      branches: rawBranches,
      users: rawUsers,
      investors: rawInvestors,
      investorDocuments: rawDocs,
      proposals: rawProposals,
      commissions: rawCommissions,
      payouts: rawPayouts,
      expenses: rawExpenses,
      projects: rawProjects,
      allocations: rawAllocations,
      revenues: rawRevenues,
    });

    const canSeeAllTerritories =
      scope.hasGlobalScope ||
      activePerms.admin.manage_hierarchy ||
      activePerms.admin.manage_users ||
      activePerms.salary_sheets.view ||
      activePerms.accounting.view_pnl ||
      activePerms.accounting.view_cashflow ||
      activePerms.proposals.approve_admin ||
      activePerms.expenses.approve;
    const canSeeAllUsers =
      canSeeAllTerritories ||
      activePerms.admin.manage_permissions ||
      activePerms.commissions.view_all;
    const canSeeAllFinanceLedger =
      scope.hasGlobalScope ||
      activePerms.accounting.view_pnl ||
      activePerms.accounting.view_cashflow;
    const canSeeAllProposals = canSeeAllFinanceLedger || activePerms.proposals.approve_admin;
    const canSeeCompanyProjects = canSeeAllFinanceLedger || activePerms.projects.view;

    setZones(canSeeAllTerritories ? rawZones : scopedData.zones);
    setRegions(canSeeAllTerritories ? rawRegions : scopedData.regions);
    setBranches(canSeeAllTerritories ? rawBranches : scopedData.branches);
    setStaffUsers(canSeeAllUsers ? rawUsers : scopedData.users);
    if (plRes.data) setPlans(plRes.data as InvestmentPlan[]);
    setInvestors(canSeeAllProposals ? rawInvestors : scopedData.investors);
    setProposals(canSeeAllProposals ? rawProposals : scopedData.proposals);
    setCommissions(
      canSeeAllFinanceLedger || activePerms.commissions.view_all || activePerms.salary_sheets.view
        ? rawCommissions
        : scopedData.commissions
    );
    setPayouts(canSeeAllFinanceLedger || activePerms.payouts.mark_paid ? rawPayouts : scopedData.payouts);
    setProjects(canSeeCompanyProjects ? rawProjects : []);
    setAllocations(canSeeCompanyProjects ? rawAllocations : []);
    setRevenues(canSeeCompanyProjects ? rawRevenues : []);
    setExpenses(
      canSeeAllFinanceLedger || activePerms.expenses.approve || activePerms.expenses.create_general
        ? rawExpenses
        : scopedData.expenses
    );
    setInvestorDocuments(canSeeAllProposals ? rawDocs : scopedData.investorDocuments);
    void hydrateMobileSignaturesFromDocs(scopedData.investorDocuments, sessionToken).then((cloudSigs) => {
      if (Object.keys(cloudSigs).length > 0) {
        setDrawnSigsByProposal((prev) => {
          const merged: Record<string, DrawnSignaturesMap> = { ...prev };
          for (const [propId, roles] of Object.entries(cloudSigs)) {
            merged[propId] = { ...(prev[propId] || {}), ...roles };
          }
          return merged;
        });
      }
    });
    if (Array.isArray(agrSetRes.data)) {
      for (const row of agrSetRes.data as Array<{ key: string; value: unknown }>) {
        if (row.key === 'agreement_number_map' && row.value && typeof row.value === 'object') {
          setAgreementMap(row.value as Record<string, string>);
        } else if (row.key === 'terminated_agreements_map' && row.value && typeof row.value === 'object') {
          setTerminatedMap(row.value as Record<string, { netRefundable?: number; reason?: string }>);
        } else if (row.key === 'proposal_payments_map' && row.value && typeof row.value === 'object') {
          setPaymentsMap(row.value as Record<string, Array<{ id: string; receiptNo: string; amount: number; paymentKind: string; paidAt: string; paymentMethod: string }>>);
        } else if (row.key === 'proposal_sms_prefs_map' && row.value && typeof row.value === 'object') {
          setSmsPrefsMap(row.value as Record<string, ProposalSmsPrefValue>);
        } else if (row.key === 'agreement_custom_fields_map' && row.value && typeof row.value === 'object') {
          setCustomFieldsMap(row.value as Record<string, { arbitrationDistrict?: string; executionTown?: string }>);
        }
      }
    }
  }, []);

  useEffect(() => {
    if (!selectedProposal) return;
    const pref = smsPrefsMap[selectedProposal.id];
    setMobileActionSendSms(
      resolveProposalSmsPref(
        pref,
        selectedProposal.status === 'draft' || selectedProposal.status === 'returned' ? 'onCreate' : 'onApproval'
      )
    );
    setMobilePaySendSms(resolveProposalSmsPref(pref, 'onPayouts'));
  }, [selectedProposal?.id, selectedProposal?.status, smsPrefsMap]);

  useEffect(() => {
    Animated.timing(fadeAnim, { toValue: 1, duration: 650, useNativeDriver: true }).start();
    const t1 = setTimeout(() => {
      fadeAnim.setValue(0);
      setSplashStage('nova');
      Animated.timing(fadeAnim, { toValue: 1, duration: 650, useNativeDriver: true }).start();
    }, 2600);
    const t2 = setTimeout(() => setSplashStage('login'), 4800);

    async function init() {
      if (isMobileSupabaseReady()) {
        try {
          await supabaseMobile.auth.signOut();
        } catch {}
      }
      setLoading(false);
    }
    void init();

    return () => {
      clearTimeout(t1);
      clearTimeout(t2);
    };
  }, [fadeAnim]);

  const handleManualSync = async () => {
    if (!currentUser) return;
    setRefreshing(true);
    try {
      await loadLiveCloud(currentUser.id);
    } finally {
      setRefreshing(false);
    }
  };

  const handleLogin = async () => {
    if (!isMobileSupabaseReady()) {
      Alert.alert('Service Unavailable', 'Online service configuration missing.');
      return;
    }
    setAuthBusy(true);
    const { data, error } = await supabaseMobile.auth.signInWithPassword({ email: email.trim(), password });
    setAuthBusy(false);
    if (error || !data.session) {
      Alert.alert('Sign In Failed', error?.message || 'Invalid credentials');
      return;
    }
    setSessionToken(data.session.access_token);
    await loadLiveCloud(data.session.user.id);
  };

  const openMobileDocumentUrl = async (
    b2FileName: string,
    title = 'Document Preview',
    subtitle?: string,
    mimeType?: string
  ) => {
    if (!sessionToken) {
      Alert.alert('Session Required', 'Please sign in again to open saved files.');
      return;
    }
    const isPdf = mimeType === 'application/pdf' || /\.pdf(\?|$)/i.test(b2FileName);
    const isSvg = mimeType === 'image/svg+xml' || /\.svg(\?|$)/i.test(b2FileName);
    const cachedUrl = docThumbUrls[b2FileName];
    const cachedSvg = isSvg ? docSvgXmls[b2FileName] : undefined;
    const seq = ++previewSeqRef.current;

    if (cachedUrl && (!isSvg || cachedSvg)) {
      setPreviewImageLoading(false);
      setPreviewDocModal({
        title,
        subtitle,
        url: cachedUrl,
        isPdf,
        svgXml: cachedSvg,
        loading: false,
        error: null,
      });
      return;
    }

    setPreviewImageLoading(!isPdf && !isSvg);
    setPreviewDocModal({
      title,
      subtitle,
      url: null,
      isPdf,
      loading: true,
      error: null,
    });

    try {
      const signedUrl = cachedUrl || (await resolveMobileDocumentSignedUrl(b2FileName, sessionToken));
      if (previewSeqRef.current !== seq) return;
      if (!signedUrl) {
        setPreviewImageLoading(false);
        setPreviewDocModal({
          title,
          subtitle,
          url: null,
          isPdf,
          loading: false,
          error: 'Could not load document image. Verify your internet connection or Cloud Vault permissions.',
        });
        return;
      }
      setDocThumbUrls((prev) => ({ ...prev, [b2FileName]: signedUrl }));
      let resolvedSvg: string | undefined = cachedSvg;
      if (isSvg && !resolvedSvg) {
        const fetched = await fetchMobileSvgXml(b2FileName, sessionToken, signedUrl);
        if (previewSeqRef.current !== seq) return;
        if (fetched) {
          resolvedSvg = fetched;
          setDocSvgXmls((prev) => ({ ...prev, [b2FileName]: fetched }));
        } else {
          setPreviewImageLoading(false);
          setPreviewDocModal({
            title,
            subtitle,
            url: signedUrl,
            isPdf: false,
            loading: false,
            error: 'Signature SVG could not be parsed cleanly. Tap Open Externally below.',
          });
          return;
        }
      }
      setPreviewDocModal({
        title,
        subtitle,
        url: signedUrl,
        isPdf,
        svgXml: resolvedSvg,
        loading: false,
        error: null,
      });
    } catch {
      if (previewSeqRef.current !== seq) return;
      setPreviewImageLoading(false);
      setPreviewDocModal({
        title,
        subtitle,
        url: null,
        isPdf,
        loading: false,
        error: 'Unable to open document preview.',
      });
    }
  };

  const shareInvestor360Statement = async (
    inv: Investor,
    scope: 'all' | 'investments' | 'paid' | 'due'
  ) => {
    const invProps = scopedProposals.filter((p) => p.investor_id === inv.id);
    const invPays = scopedPayouts
      .filter((pay) => pay.investor_id === inv.id)
      .sort((a, b) => a.due_date.localeCompare(b.due_date));
    const principal = invProps
      .filter((p) => p.status === 'approved')
      .reduce((s, p) => s + Number(p.principal_amount || 0), 0);
    const paid = invPays
      .filter((p) => p.status === 'paid')
      .reduce((s, p) => s + Number(p.amount || 0), 0);
    const due = invPays
      .filter((p) => p.status !== 'paid')
      .reduce((s, p) => s + Number(p.amount || 0), 0);

    const lines: string[] = [
      'NOVA GREEN ZEST (PVT) LTD — INVESTOR STATEMENT',
      `Investor: ${inv.full_name} (${inv.investor_code})`,
      `NIC / License / Passport: ${inv.nic_or_passport}`,
      `Phone: ${inv.phone} | Email: ${inv.email || '—'}`,
      `Address: ${inv.residential_address}`,
      `Total Invested: ${formatLKR(principal)} | Paid: ${formatLKR(paid)} | Left To Pay: ${formatLKR(due)}`,
      '',
    ];

    if (scope === 'all' || scope === 'investments') {
      lines.push('--- INVESTMENT PLANS ---');
      invProps.forEach((p) => {
        const pl = plans.find((x) => x.id === p.plan_id);
        lines.push(
          `${p.proposal_no} | ${pl?.name || 'Custom Plan'} | ${formatLKR(p.principal_amount)} | ${p.annual_interest_rate}% (${p.tenure_months}M) | ${p.status.toUpperCase()}`
        );
      });
      lines.push('');
    }

    if (scope !== 'investments') {
      const scopedPays =
        scope === 'paid'
          ? invPays.filter((p) => p.status === 'paid')
          : scope === 'due'
          ? invPays.filter((p) => p.status !== 'paid')
          : invPays;
      lines.push(
        scope === 'paid'
          ? '--- BENEFITS PAID ---'
          : scope === 'due'
          ? '--- REMAINING LEFT TO PAY ---'
          : '--- TRANSACTION LEDGER ---'
      );
      scopedPays.slice(0, 40).forEach((pay) => {
        lines.push(
          `${pay.due_date} | #${pay.installment_no} | ${formatLKR(pay.amount)} | ${pay.status.toUpperCase()}${pay.bank_reference ? ` (${pay.bank_reference})` : ''}`
        );
      });
    }

    await Share.share({
      title: `NGZ Statement - ${inv.full_name}`,
      message: lines.join('\n'),
    });
  };

  const hierarchyScope = useMemo(
    () =>
      buildUserHierarchyScope({
        currentUser,
        zones,
        regions,
        branches,
        users: staffUsers.length > 0 ? staffUsers : currentUser ? [currentUser] : [],
      }),
    [currentUser, zones, regions, branches, staffUsers]
  );

  const isMobileAdmin = hierarchyScope.isAdmin;
  const isMobileNational = hierarchyScope.hasGlobalScope || canPerform(permissions, 'dashboard', 'view_national');

  const scopedProposals = useMemo(
    () => proposals.filter((p) => hierarchyScope.canSeeProposal(p)),
    [proposals, hierarchyScope]
  );
  const scopedPropIds = useMemo(() => new Set(scopedProposals.map((p) => p.id)), [scopedProposals]);
  const scopedInvestors = useMemo(
    () => investors.filter((inv) => hierarchyScope.canSeeInvestor(inv, scopedProposals)),
    [investors, hierarchyScope, scopedProposals]
  );
  const scopedInvIds = useMemo(() => new Set(scopedInvestors.map((i) => i.id)), [scopedInvestors]);
  const scopedCommissions = useMemo(
    () => commissions.filter((c) => hierarchyScope.canSeeCommission(c)),
    [commissions, hierarchyScope]
  );
  const scopedExpenses = useMemo(
    () => expenses.filter((e) => hierarchyScope.canSeeExpense(e)),
    [expenses, hierarchyScope]
  );
  const scopedPayouts = useMemo(
    () => payouts.filter((pay) => hierarchyScope.canSeePayout(pay, scopedPropIds, scopedInvIds)),
    [payouts, hierarchyScope, scopedPropIds, scopedInvIds]
  );

  const summary = useMemo(
    () =>
      calculateCapitalPoolAndPnL({
        proposals: scopedProposals,
        commissions: scopedCommissions,
        projects: isMobileNational ? projects : [],
        allocations: isMobileNational ? allocations : [],
        revenues: isMobileNational ? revenues : [],
        expenses: scopedExpenses,
        payouts: scopedPayouts,
      }),
    [scopedProposals, scopedCommissions, isMobileNational, projects, allocations, revenues, scopedExpenses, scopedPayouts]
  );

  const nacSummary = useMemo(
    () =>
      isMobileNational
        ? buildNacMonthlyReport({
            selectedMonth: 'ALL',
            zones,
            regions,
            branches,
            users: staffUsers.length > 0 ? staffUsers : currentUser ? [currentUser] : [],
            plans,
            proposals,
            commissions,
            expenses,
          })
        : null,
    [isMobileNational, zones, regions, branches, staffUsers, currentUser, plans, proposals, commissions, expenses]
  );

  const reminders = useMemo(() => {
    const today = new Date().toISOString().slice(0, 10);
    const plus7 = new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10);
    const recentCutoff = new Date(Date.now() - 14 * 86400000).toISOString();
    const unpaid = scopedPayouts.filter((p) => p.status !== 'paid');
    const overdue = unpaid.filter((p) => p.due_date < today);
    const dueSoon = unpaid.filter((p) => p.due_date >= today && p.due_date <= plus7);
    const isAdminApprover = isMobileAdmin || canPerform(permissions, 'proposals', 'approve_admin');
    const pendingProposals = isAdminApprover ? scopedProposals.filter((p) => p.status.startsWith('pending')) : [];
    const pendingExpenses = isAdminApprover ? scopedExpenses.filter((e) => e.status === 'pending') : [];
    const returnedForMe = scopedProposals.filter(
      (p) => p.status === 'returned' && (!currentUser || p.bdo_id === currentUser.id || isAdminApprover)
    );
    const recentRejectedForMe = scopedProposals.filter(
      (p) =>
        p.status === 'rejected' &&
        Boolean(currentUser && p.bdo_id === currentUser.id) &&
        (p.updated_at || p.created_at || '') >= recentCutoff
    );
    const totalCount =
      overdue.length +
      dueSoon.length +
      returnedForMe.length +
      recentRejectedForMe.length +
      (isAdminApprover ? pendingProposals.length + pendingExpenses.length : 0);

    return {
      isAdminApprover,
      overdue,
      overdueTotal: overdue.reduce((s, p) => s + Number(p.amount || 0), 0),
      dueSoon,
      dueSoonTotal: dueSoon.reduce((s, p) => s + Number(p.amount || 0), 0),
      pendingProposals,
      pendingExpenses,
      returnedForMe,
      recentRejectedForMe,
      totalCount,
    };
  }, [scopedPayouts, scopedProposals, scopedExpenses, isMobileAdmin, currentUser]);

  const canApproveProposal = useCallback(
    (p: Proposal) => {
      if (isMobileAdmin || canPerform(permissions, 'proposals', 'approve_admin')) {
        return p.status.startsWith('pending');
      }
      return false;
    },
    [isMobileAdmin, permissions]
  );

  const uploadSignedAgreementForProposal = async (
    prop: Proposal,
    asset: { uri: string; name: string; customName?: string }
  ) => {
    if (!sessionToken || !currentUser) return;
    const customBase = asset.customName?.trim();
    const uploadName = customBase
      ? /\.[a-z0-9]{2,5}$/i.test(customBase)
        ? customBase
        : `${customBase}.jpg`
      : asset.name;
    const up = await uploadMobileVaultFile({
      uri: asset.uri,
      name: uploadName,
      mimeType: 'image/jpeg',
      category: 'kyc',
      entityId: prop.investor_id,
      docType: 'signed_agreement',
      sessionToken,
    });

    const displayName = customBase
      ? `${uploadName.replace(/\.[^/.]+$/, '')}.webp`
      : up.originalName;

    const { error } = await supabaseMobile.from('investor_documents').insert({
      investor_id: prop.investor_id,
      proposal_id: prop.id,
      doc_type: 'signed_agreement',
      file_name: displayName,
      b2_file_id: up.fileId,
      b2_file_name: up.fileName,
      b2_bucket: up.bucketName,
      mime_type: up.mimeType,
      file_size: up.contentLength,
      uploaded_by: currentUser.id,
    });
    if (error) throw new Error(error.message);
  };

  const pickProposalAgreementPhoto = async (
    camera: boolean,
    immediateFor?: Proposal,
    prefixOverride?: string
  ) => {
    const perm = camera
      ? await ImagePicker.requestCameraPermissionsAsync()
      : await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) {
      Alert.alert('Permission Needed', 'Allow Camera or Gallery access to upload scanned agreements.');
      return;
    }
    const res = camera
      ? await ImagePicker.launchCameraAsync({ quality: 0.8 })
      : await ImagePicker.launchImageLibraryAsync({ quality: 0.8 });
    if (res.canceled || !res.assets[0]) return;
    const baseCustom = immediateFor ? detailDocCustomName.trim() : '';
    const effectiveCustom = prefixOverride
      ? `${prefixOverride} ${baseCustom || 'Signed_Proposal'}`.trim()
      : baseCustom;
    const asset = {
      uri: res.assets[0].uri,
      name: `${prefixOverride ? 'signed_proposal' : 'signed_agreement'}_${Date.now()}.jpg`,
      customName: effectiveCustom,
    };
    if (immediateFor && currentUser) {
      setAttachingProposalDoc(true);
      try {
        await uploadSignedAgreementForProposal(immediateFor, asset);
        setDetailDocCustomName('');
        await loadLiveCloud(currentUser.id);
        Alert.alert('Document Saved', 'Document saved safely.');
      } catch (err) {
        Alert.alert('Upload Failed', err instanceof Error ? err.message : 'Unable to save file');
      } finally {
        setAttachingProposalDoc(false);
      }
    } else {
      setApprovalSignedPhoto(asset);
    }
  };

  const printPreSignDocument = async (kind: 'proposal' | 'agreement', prop: Proposal) => {
    const printer = NativeModules?.DocumentPrinter;
    if (!printer || typeof printer.printHtmlDocument !== 'function') {
      Alert.alert('Print Unavailable', 'Native document printer is not available on this device.');
      return;
    }
    const inv = investors.find((i) => i.id === prop.investor_id);
    const noms = investorNominees.filter((n) => n.investor_id === prop.investor_id);
    const pl = plans.find((p) => p.id === prop.plan_id);
    const br = branches.find((b) => b.id === prop.branch_id);
    const reg = regions.find((r) => r.id === br?.region_id);
    const bdoUser = staffUsers.find((u) => u.id === prop.bdo_id);
    const zmUser = staffUsers.find(
      (u) =>
        (u.role === 'zonal_manager' || u.role === 'regional_manager') &&
        ((br?.region_id && u.region_id === br.region_id) || (reg?.zone_id && u.zone_id === reg.zone_id))
    );
    const agrNo = agreementMap[prop.id];
    const drawnSigs = drawnSigsByProposal[prop.id];
    const html =
      kind === 'proposal'
        ? buildMobilePreSignProposalHtml({
            proposal: prop,
            investor: inv,
            nominees: noms,
            plan: pl,
            branch: br,
            bdo: bdoUser,
            zmOrRm: zmUser,
            agreementNo: agrNo,
            signatures: drawnSigs,
            paymentRecords: paymentsMap[prop.id] || [],
          })
        : await buildMobilePreSignAgreementHtml({
            proposal: prop,
            investor: inv,
            nominees: noms,
            plan: pl,
            branch: br,
            bdo: bdoUser,
            agreementNo: agrNo,
            arbitrationDistrict: customFieldsMap[prop.id]?.arbitrationDistrict,
            executionTown: customFieldsMap[prop.id]?.executionTown,
            signatures: drawnSigs,
          });
    const jobName =
      kind === 'proposal'
        ? `NGZ_PreSign_Proposal_${prop.proposal_no}`
        : `NGZ_Legal_Agreement_${agrNo || prop.proposal_no}`;
    try {
      await printer.printHtmlDocument(jobName, html);
    } catch (err) {
      Alert.alert('Document Error', err instanceof Error ? err.message : 'Unable to open print / PDF preview.');
    }
  };

  const printOfficialReceipt = async (
    rec: { id: string; receiptNo: string; amount: number; paymentKind: string; paidAt: string; paymentMethod: string; referenceNo?: string | null },
    idx: number,
    allRecs: Array<{ id: string; receiptNo: string; amount: number; paymentKind: string; paidAt: string; paymentMethod: string; referenceNo?: string | null }>,
    prop: Proposal
  ) => {
    const printer = NativeModules?.DocumentPrinter;
    if (!printer || typeof printer.printHtmlDocument !== 'function') {
      Alert.alert('Print Unavailable', 'Native document printer is not available on this device.');
      return;
    }
    const inv = investors.find((i) => i.id === prop.investor_id);
    const pl = plans.find((p) => p.id === prop.plan_id);
    const agrNo = agreementMap[prop.id] || prop.proposal_no;
    const prevPaid = allRecs
      .slice(0, idx)
      .filter((x) => !x.paymentKind || x.paymentKind === 'investment_capital')
      .reduce((s, x) => s + Number(x.amount || 0), 0);
    const isHandover = rec.paymentKind === 'capital_handover';
    const afterBalance = Math.max(
      0,
      Number(prop.principal_amount) - (prevPaid + (isHandover ? 0 : Number(rec.amount || 0)))
    );
    try {
      const html = await buildMobileOfficialReceiptHtml({
        receiptNo: rec.receiptNo,
        receiptKind: isHandover ? 'capital_handover' : 'investment_capital',
        agreementNo: agrNo,
        proposalNo: prop.proposal_no,
        planName: pl?.name || 'Short Term Crop Cultivation',
        investorName: inv?.full_name || 'Investor',
        nicOrPassport: inv?.nic_or_passport || 'N/A',
        address: inv?.residential_address || 'N/A',
        phone: inv?.phone || 'N/A',
        purposeOfPayment: isHandover
          ? 'Cultivation Investment Capital Handover / Settlement'
          : 'Short Term Crop Harvest',
        businessAmount: Number(prop.principal_amount),
        previouslyPaid: prevPaid,
        currentAmount: Number(rec.amount),
        balanceDue: afterBalance,
        paymentMethod: rec.paymentMethod || 'Cash',
        referenceNo: rec.referenceNo,
        paidAt: rec.paidAt,
      });
      await printer.printHtmlDocument(`NGZ_Official_Receipt_${rec.receiptNo}`, html);
    } catch (err) {
      Alert.alert('Receipt Error', err instanceof Error ? err.message : 'Unable to generate receipt PDF.');
    }
  };

  const printBenefitPayoutReceipt = async (pay: InvestorPayout) => {
    const printer = NativeModules?.DocumentPrinter;
    if (!printer || typeof printer.printHtmlDocument !== 'function') {
      Alert.alert('Print Unavailable', 'Native document printer is not available on this device.');
      return;
    }
    const prop = proposals.find((pr) => pr.id === pay.proposal_id);
    const inv = investors.find((i) => i.id === pay.investor_id);
    const pl = plans.find((p) => p.id === prop?.plan_id);
    const agrNo = (prop && agreementMap[prop.id]) || prop?.proposal_no || '—';
    const propNo = prop?.proposal_no || '—';
    const receiptNo = `NGZ-BPV-${propNo}-${String(pay.installment_no).padStart(2, '0')}`;
    try {
      const html = await buildMobileBenefitPayoutReceiptHtml({
        receiptNo,
        agreementNo: agrNo,
        proposalNo: propNo,
        planName: pl?.name || 'Privilege Plan',
        investorName: inv?.full_name || 'Investor',
        nicOrPassport: inv?.nic_or_passport || 'N/A',
        address: inv?.residential_address || 'N/A',
        phone: inv?.phone || 'N/A',
        installmentNo: pay.installment_no,
        payoutType: pay.payout_type,
        dueDate: pay.due_date,
        paidAt: pay.paid_at,
        status: pay.status,
        bankReference: pay.bank_reference,
        bankName: inv?.bank_name,
        bankBranch: inv?.bank_branch,
        bankAccountNo: inv?.bank_account_no,
        grossAmount: Number(pay.amount || 0),
        whtDeducted: 0,
        netPaidAmount: Number(pay.amount || 0),
        businessAmount: prop ? Number(prop.principal_amount || 0) : undefined,
        paymentMethod: 'Bank Transfer',
      });
      await printer.printHtmlDocument(`NGZ_Benefit_Receipt_${receiptNo}`, html);
    } catch (err) {
      Alert.alert('Benefit Receipt Error', err instanceof Error ? err.message : 'Unable to generate benefit receipt PDF.');
    }
  };

  const reuploadFlaggedDocument = async (prop: Proposal, docName: string, useCamera: boolean) => {
    if (!sessionToken || !currentUser) return;
    const perm = useCamera
      ? await ImagePicker.requestCameraPermissionsAsync()
      : await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) {
      Alert.alert('Permission Needed', 'Please allow Camera / Gallery permission to re-upload the document.');
      return;
    }
    const res = useCamera
      ? await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 0.8 })
      : await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.8 });
    if (res.canceled || !res.assets?.[0]) return;

    const asset = res.assets[0];
    setReuploadBusyKey(docName);
    try {
      const safeClean = docName.replace(/[^a-zA-Z0-9._ -]/g, '').trim() || 'Document';
      const uploadName = `[REUPLOAD] ${safeClean} (${new Date().toISOString().slice(0, 10)}).jpg`;
      const up = await uploadMobileVaultFile({
        uri: asset.uri,
        name: uploadName,
        mimeType: asset.mimeType || 'image/jpeg',
        category: 'kyc',
        entityId: prop.investor_id,
        docType: /agreement|proposal/i.test(docName) ? 'signed_agreement' : 'other',
        sessionToken,
      });

      const { error: dbErr } = await supabaseMobile.from('investor_documents').insert({
        investor_id: prop.investor_id,
        proposal_id: prop.id,
        doc_type: /agreement|proposal/i.test(docName) ? 'signed_agreement' : 'other',
        file_name: uploadName,
        b2_file_id: up.fileId,
        b2_file_name: up.fileName,
        mime_type: asset.mimeType || 'image/jpeg',
        file_size: asset.fileSize || 0,
        uploaded_by: currentUser.id,
      });
      if (dbErr) throw new Error(dbErr.message);

      setReuploadedKeys((prev) => ({ ...prev, [`${prop.id}:${docName}`]: true }));
      await loadLiveCloud(currentUser.id);
      Alert.alert('Replacement Uploaded', `Re-uploaded replacement for "${docName}".`);
    } catch (err) {
      Alert.alert('Upload Failed', err instanceof Error ? err.message : 'Unable to upload replacement.');
    } finally {
      setReuploadBusyKey(null);
    }
  };

  const handleProposalAction = async (
    prop: Proposal,
    action: 'submit' | 'approve' | 'return' | 'reject'
  ) => {
    if (!sessionToken || !currentUser) return;
    const selectedFlags = Object.values(returnDocFlags)
      .filter((f) => f.selected)
      .map((f) => ({ docName: f.docName, reason: f.reason }));

    const effectiveRemarks =
      action === 'return'
        ? buildReturnRemarksWithDocs(selectedFlags, reviewRemarks.trim())
        : reviewRemarks.trim();

    if ((action === 'return' || action === 'reject') && !effectiveRemarks.trim()) {
      Alert.alert(
        'Remarks Required',
        action === 'return'
          ? 'Please select at least one document to re-do or enter return remarks.'
          : 'Please enter remarks before rejecting.'
      );
      return;
    }
    setActionBusy(true);
    try {
      if ((action === 'approve' || action === 'submit') && approvalSignedPhoto) {
        await uploadSignedAgreementForProposal(prop, approvalSignedPhoto);
      }
      const isAdminApprove =
        action === 'approve' && canPerform(permissions, 'proposals', 'approve_admin');
      const wfRes = await executeMobileProposalWorkflow({
        proposal: prop,
        action,
        remarks: effectiveRemarks,
        currentUser,
        sessionToken,
        isAdminApprove,
        commissionAllocations: mobileCommAllocations,
        staffUsers,
        branches,
        regions,
        zones,
        sendSms: mobileActionSendSms,
      });
      if (!wfRes.ok) {
        Alert.alert('Action Failed', wfRes.error || 'Unable to process workflow step');
        return;
      }
      await loadLiveCloud(currentUser.id);
      setSelectedProposal(null);
      setReviewRemarks('');
      setReturnDocFlags({});
      setApprovalSignedPhoto(null);
      setExpandedCommTierPicker(null);
      Alert.alert('Updated', `Proposal ${prop.proposal_no} -> ${wfRes.status || action}.`);
    } catch (err) {
      Alert.alert('Error', err instanceof Error ? err.message : 'Unable to process workflow step.');
    } finally {
      setActionBusy(false);
    }
  };

  const handleApproveExpense = async (expId: string) => {
    if (!currentUser) return;
    const { error } = await supabaseMobile
      .from('expenses')
      .update({ status: 'approved', approved_by: currentUser.id })
      .eq('id', expId);
    if (error) {
      Alert.alert('Error', error.message);
      return;
    }
    await loadLiveCloud(currentUser.id);
    Alert.alert('Expense Approved', 'Voucher approved and posted to accounting.');
  };

  const isAdminDelete = isMobileAdmin;

  const handleAdminDelete = (
    entityType: 'employee' | 'investor' | 'proposal' | 'plan' | 'project',
    id: string,
    title: string,
    warningText: string
  ) => {
    if (!sessionToken || !currentUser || !isAdminDelete) return;
    Alert.alert(
      `Delete ${title}?`,
      `${warningText}\n\nThis action cannot be undone.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete Permanently',
          style: 'destructive',
          onPress: () => {
            void (async () => {
              setActionBusy(true);
              try {
                const delRes = await executeMobileDirectDelete({
                  entityType,
                  id,
                  sessionToken,
                });
                if (!delRes.ok) {
                  Alert.alert('Delete Failed', delRes.error || 'Unable to delete record.');
                  return;
                }
                if (entityType === 'proposal' && selectedProposal?.id === id) setSelectedProposal(null);
                if (entityType === 'investor' && selectedInvestor360?.id === id) setSelectedInvestor360(null);
                await loadLiveCloud(currentUser.id);
                Alert.alert('Deleted', `${delRes.deletedLabel || title} has been permanently removed.`);
              } catch (err) {
                Alert.alert('Error', err instanceof Error ? err.message : 'Unable to delete record.');
              } finally {
                setActionBusy(false);
              }
            })();
          },
        },
      ]
    );
  };

  const handleMobileRedoOrUploadInvestorDoc = (params: {
    investorId: string;
    docType: InvestorDocument['doc_type'];
    label: string;
    prefix?: string;
    proposalId?: string | null;
    replaceDocId?: string;
  }) => {
    if (!sessionToken || !currentUser) return;
    const runPick = async (useCamera: boolean) => {
      const perm = useCamera
        ? await ImagePicker.requestCameraPermissionsAsync()
        : await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!perm.granted) {
        Alert.alert('Permission Needed', 'Camera or Gallery access is required.');
        return;
      }
      const res = useCamera
        ? await ImagePicker.launchCameraAsync({ quality: 0.78 })
        : await ImagePicker.launchImageLibraryAsync({ quality: 0.78 });
      if (res.canceled || !res.assets[0]) return;
      const asset = res.assets[0];
      setActionBusy(true);
      try {
        const up = await uploadMobileVaultFile({
          uri: asset.uri,
          name: `${params.docType}_${Date.now()}.jpg`,
          mimeType: asset.mimeType || 'image/jpeg',
          category: 'kyc',
          entityId: params.investorId,
          docType: params.docType,
          sessionToken,
        });
        const storedName = `${params.prefix || ''}${up.originalName}`;
        const { error } = await supabaseMobile.from('investor_documents').insert({
          investor_id: params.investorId,
          proposal_id: params.proposalId ?? null,
          doc_type: params.docType,
          file_name: storedName,
          b2_file_id: up.fileId,
          b2_file_name: up.fileName,
          b2_bucket: up.bucketName,
          mime_type: up.mimeType,
          file_size: up.contentLength,
          uploaded_by: currentUser.id,
        });
        if (error) throw new Error(error.message);

        if (params.replaceDocId) {
          await executeMobileDirectDelete({
            entityType: 'investor_document',
            id: params.replaceDocId,
            sessionToken,
          }).catch(() => {});
        }
        await loadLiveCloud(currentUser.id);
        Alert.alert(
          params.replaceDocId ? 'Document Replaced' : 'Document Saved',
          `${params.label} updated cleanly.`
        );
      } catch (err) {
        Alert.alert('Upload Failed', err instanceof Error ? err.message : 'Unable to save document.');
      } finally {
        setActionBusy(false);
      }
    };

    Alert.alert(
      params.replaceDocId ? `Re-do ${params.label}` : `Upload ${params.label}`,
      'Select source for this document:',
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Gallery', onPress: () => void runPick(false) },
        { text: 'Camera', onPress: () => void runPick(true) },
      ]
    );
  };

  const handlePayCommission = async (comId: string) => {
    if (!currentUser) return;
    const { error } = await supabaseMobile
      .from('commissions')
      .update({
        status: 'paid',
        paid_at: new Date().toISOString(),
        paid_by: currentUser.id,
        payment_reference: `MOB-COM-${Date.now().toString().slice(-5)}`,
      })
      .eq('id', comId);
    if (error) {
      Alert.alert('Error', error.message);
      return;
    }
    await loadLiveCloud(currentUser.id);
    Alert.alert('Paid', 'Staff commission marked settled.');
  };

  const openInvestorProfile = (inv: Investor, initialTab: 'bio' | 'plans' | 'ledger' | 'docs' = 'bio') => {
    setInvestor360Tab(initialTab);
    setInvestorLedgerScope('all');
    setLedgerProposalFilter('all');
    setSelectedInvestor360(inv);
  };

  const qLower = searchText.trim().toLowerCase();
  const todayIso = new Date().toISOString().slice(0, 10);
  const filteredProposals = useMemo(() => {
    return scopedProposals.filter((p) => {
      const isTerminated = Boolean(terminatedMap[p.id]);
      const isOngoing = p.status === 'approved' && !isTerminated && p.maturity_date >= todayIso;
      const isMatured = p.status === 'approved' && !isTerminated && p.maturity_date < todayIso;

      if (proposalFilter === 'draft' && p.status !== 'draft') return false;
      if (proposalFilter === 'ongoing' && !isOngoing) return false;
      if (proposalFilter === 'pending' && !p.status.startsWith('pending')) return false;
      if (proposalFilter === 'returned' && p.status !== 'returned') return false;
      if (proposalFilter === 'terminated' && !isTerminated) return false;
      if (proposalFilter === 'matured' && !isMatured) return false;
      if (proposalFilter === 'rejected' && p.status !== 'rejected') return false;
      if (!qLower) return true;
      const inv = scopedInvestors.find((i) => i.id === p.investor_id);
      const pl = plans.find((x) => x.id === p.plan_id);
      return matchesProposalQuery(p, qLower, { investor: inv, agreementMap, planName: pl?.name });
    });
  }, [scopedProposals, terminatedMap, todayIso, proposalFilter, qLower, scopedInvestors, plans, agreementMap]);

  const filteredInvestors = useMemo(() => {
    if (!qLower) return scopedInvestors;
    return scopedInvestors.filter((i) => matchesInvestorQuery(i, qLower, { proposals: scopedProposals, agreementMap }));
  }, [scopedInvestors, qLower, scopedProposals, agreementMap]);

  const homeLookupResults = useMemo(() => {
    const q = homeLookupText.trim();
    if (!q) return { investors: [] as Investor[], proposals: [] as Proposal[], payouts: [] as InvestorPayout[] };
    const matchedInvestors = scopedInvestors
      .filter((i) => matchesInvestorQuery(i, q, { proposals: scopedProposals, agreementMap }))
      .slice(0, 6);
    const matchedProposals = scopedProposals
      .filter((p) => {
        const inv = scopedInvestors.find((i) => i.id === p.investor_id);
        const pl = plans.find((x) => x.id === p.plan_id);
        return matchesProposalQuery(p, q, { investor: inv, agreementMap, planName: pl?.name });
      })
      .slice(0, 6);
    const matchedInvIds = new Set(matchedInvestors.map((i) => i.id));
    const matchedPropIds = new Set(matchedProposals.map((p) => p.id));
    const matchedPayouts = scopedPayouts
      .filter((pay) => matchedInvIds.has(pay.investor_id) || matchedPropIds.has(pay.proposal_id) || pay.due_date.includes(q))
      .sort((a, b) => (a.status === b.status ? a.due_date.localeCompare(b.due_date) : a.status === 'paid' ? 1 : -1))
      .slice(0, 6);
    return { investors: matchedInvestors, proposals: matchedProposals, payouts: matchedPayouts };
  }, [homeLookupText, scopedInvestors, scopedProposals, plans, scopedPayouts, agreementMap]);

  // STAGE 1: Lunatech Creations Intro
  if (splashStage === 'luna') {
    return (
      <SafeAreaView style={{ flex: 1, backgroundColor: NGZ_THEME.cream, alignItems: 'center', justifyContent: 'center', padding: 24 }}>
        <StatusBar style="dark" />
        <Animated.View style={{ opacity: fadeAnim, alignItems: 'center' }}>
          <View style={styles.lunaLogoCard}>
            <Image source={require('./assets/lunatech-logo.png')} style={{ width: '100%', height: '100%', resizeMode: 'contain' }} />
          </View>
          <Text style={{ fontSize: 22, fontWeight: '900', color: '#0F172A', letterSpacing: -0.3, textAlign: 'center' }}>
            Lunatech Creations (Pvt) Ltd.
          </Text>
          <Text style={{ fontSize: 11, fontWeight: '800', color: '#64748B', letterSpacing: 2.2, textTransform: 'uppercase', marginTop: 6 }}>
            TECHNOLOGY &amp; SOFTWARE SOLUTIONS
          </Text>
          <ActivityIndicator size="small" color="#16A34A" style={{ marginTop: 24 }} />
        </Animated.View>
      </SafeAreaView>
    );
  }

  // STAGE 2: Nova Green Zest Showcase
  if (splashStage === 'nova' || loading) {
    return (
      <SafeAreaView style={[styles.centerForest, { backgroundColor: NGZ_THEME.forest }]}>
        <StatusBar style="light" />
        <Animated.View style={{ opacity: fadeAnim, alignItems: 'center' }}>
          <View style={styles.ngzLogoCard}>
            <Image source={require('./assets/ngz-logo.png')} style={{ width: '100%', height: '100%', resizeMode: 'contain' }} />
          </View>
          <Text style={{ fontSize: 25, fontWeight: '900', color: '#FFFFFF', textAlign: 'center' }}>
            Nova Green Zest (Pvt) Ltd.
          </Text>
          <Text style={{ fontSize: 11.5, fontWeight: '800', color: NGZ_THEME.lime, letterSpacing: 1.5, textTransform: 'uppercase', marginTop: 6 }}>
            Sustainable Agro &amp; Investments • PV 00349123
          </Text>
          <ActivityIndicator size="large" color={NGZ_THEME.lime} style={{ marginTop: 24 }} />
        </Animated.View>
      </SafeAreaView>
    );
  }

  // STAGE 3: LOGIN SCREEN (Matches novagreenzest.com Luxury Cream + Forest + Zest Lime)
  if (!currentUser) {
    const splitAuth = layout.isLandscape || layout.isTablet;
    return (
      <SafeAreaView style={styles.authContainer}>
        <StatusBar style="dark" />
        <ScrollView contentContainerStyle={styles.authScrollInner} keyboardShouldPersistTaps="handled">
          <View
            style={[
              styles.authShell,
              splitAuth ? styles.authShellRow : styles.authShellCol,
              { maxWidth: splitAuth ? 800 : 420 },
            ]}
          >
            <View style={[styles.authBrandPanel, splitAuth && { flex: 1, alignItems: 'flex-start', paddingRight: 18 }]}>
              <View style={[styles.logoBadge, { width: splitAuth ? 68 : 76, height: splitAuth ? 68 : 76 }]}>
                <Image source={require('./assets/ngz-logo.png')} style={{ width: '100%', height: '100%', resizeMode: 'contain' }} />
              </View>
              <Text style={[styles.brandTitle, { fontSize: splitAuth ? 23 : 24, textAlign: splitAuth ? 'left' : 'center' }]}>
                Nova Green Zest (Pvt) Ltd.
              </Text>
              <Text style={[styles.brandSub, { textAlign: splitAuth ? 'left' : 'center' }]}>
                Sustainable Agro Investment Platform • Balangoda
              </Text>
              <View style={styles.authPillBadge}>
                <Text style={styles.authPillText}>Reg: PV 00349123 • +94 45 228 9814</Text>
              </View>
            </View>

            <View style={[styles.authCard, splitAuth && { flex: 1.05 }]}>
              <Text style={styles.authHeader}>Staff Sign In</Text>
              <Text style={styles.authSub}>Enter your administrator-assigned credentials</Text>

              <TextInput
                placeholder="Work Email"
                placeholderTextColor={NGZ_THEME.subtle}
                autoCapitalize="none"
                keyboardType="email-address"
                value={email}
                onChangeText={setEmail}
                style={[styles.input, { paddingVertical: 12 }]}
              />

              <View style={styles.passwordWrap}>
                <TextInput
                  placeholder="Password"
                  placeholderTextColor={NGZ_THEME.subtle}
                  secureTextEntry={!showPassword}
                  value={password}
                  onChangeText={setPassword}
                  style={{ flex: 1, paddingHorizontal: 13, paddingVertical: 12, fontSize: 13.5, color: NGZ_THEME.ink }}
                />
                <TouchableOpacity onPress={() => setShowPassword(!showPassword)} style={{ paddingHorizontal: 12 }}>
                  {showPassword ? <EyeOff size={18} color={NGZ_THEME.muted} /> : <Eye size={18} color={NGZ_THEME.muted} />}
                </TouchableOpacity>
              </View>

              <TouchableOpacity
                onPress={() => void handleLogin()}
                disabled={authBusy}
                style={[styles.primaryBtn, { paddingVertical: 14 }]}
              >
                <Text style={[styles.primaryBtnText, { fontSize: 14 }]}>
                  {authBusy ? 'Authenticating...' : 'Sign In to Platform'}
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                disabled={resetPwBusy}
                onPress={async () => {
                  const targetEmail = email.trim();
                  if (!targetEmail) {
                    Alert.alert('Enter Work Email', 'Type your Work Email above first, then tap Forgot / Reset Password.');
                    return;
                  }
                  setResetPwBusy(true);
                  try {
                    const { error } = await supabaseMobile.auth.resetPasswordForEmail(targetEmail);
                    if (error) throw new Error(error.message);
                    Alert.alert(
                      'Reset Email Sent',
                      `Password reset instructions have been sent to ${targetEmail}. If you don't receive an email, contact your Super Admin to reset your password.`
                    );
                  } catch (err) {
                    Alert.alert('Reset Error', err instanceof Error ? err.message : 'Unable to send password reset email');
                  } finally {
                    setResetPwBusy(false);
                  }
                }}
                style={{ alignSelf: 'center', paddingVertical: 6 }}
              >
                <Text style={{ fontSize: 12, fontWeight: '700', color: NGZ_THEME.forest }}>
                  {resetPwBusy ? 'Sending password reset email...' : 'Forgot / Reset Password?'}
                </Text>
              </TouchableOpacity>

              <View style={styles.supportFooter}>
                <Text style={styles.supportTitle}>TECHNICAL SUPPORT • LUNATECH CREATIONS</Text>
                <Text style={styles.supportLine}>+94 740 181 200 • 072 019 1200 • lunatech.lk</Text>
              </View>
            </View>
          </View>
        </ScrollView>
      </SafeAreaView>
    );
  }

  // Responsive card sizing
  const cardWidthStyle =
    layout.columns === 3
      ? { width: '32.1%' as const }
      : layout.columns === 2
      ? { width: '48.8%' as const }
      : { width: '100%' as const };

  const kpiWidthStyle = layout.kpiColumns === 4 ? { width: '23.8%' as const } : { width: '48.5%' as const };

  const showMobileMap =
    isMobileNational ||
    currentUser.role === 'zonal_manager' ||
    currentUser.role === 'regional_manager' ||
    currentUser.role === 'branch_manager';
  const showMobileDeals = isMobileAdmin || canPerform(permissions, 'proposals', 'view');
  const showMobileInvestors = isMobileAdmin || canPerform(permissions, 'investors', 'view');
  const showMobilePayouts = isMobileAdmin || canPerform(permissions, 'payouts', 'view');
  const showMobileComms =
    isMobileAdmin ||
    canPerform(permissions, 'commissions', 'view_own') ||
    canPerform(permissions, 'commissions', 'view_team');
  const showMobilePayments = showMobilePayouts || showMobileComms;

  const navItems: Array<{ id: MobileTabId; label: string; Icon: typeof Home; badge?: number }> = [
    { id: 'home', label: 'Home', Icon: Home },
    ...(showMobileMap ? [{ id: 'map' as const, label: 'Map', Icon: MapPin }] : []),
    ...(showMobileDeals
      ? [{ id: 'deals' as const, label: 'Deals', Icon: FileCheck2, badge: scopedProposals.filter((p) => p.status.startsWith('pending')).length }]
      : []),
    ...(showMobileInvestors ? [{ id: 'investors' as const, label: 'Clients', Icon: Users }] : []),
    ...(showMobilePayments
      ? [{ id: 'payments' as const, label: 'Pay', Icon: Wallet, badge: showMobilePayouts ? reminders.overdue.length + reminders.dueSoon.length : 0 }]
      : []),
    { id: 'admin', label: 'More', Icon: Grid, badge: reminders.pendingExpenses.length },
  ];

  const isTabletSplit = layout.isTablet && layout.isLandscape;

  return (
    <SafeAreaView style={styles.appContainer}>
      <StatusBar style="dark" />

      {/* Subtle Ambient Sheen for Translucent Glass Depth */}
      <View pointerEvents="none" style={styles.ambientBlobTop} />
      <View pointerEvents="none" style={styles.ambientBlobBottom} />

      {/* Minimalist Frosted Glass App Header */}
      <View
        style={[
          styles.topHeader,
          { paddingHorizontal: layout.pagePad, paddingVertical: layout.isCompactPhone ? 10 : 12 },
        ]}
      >
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1 }}>
          <View style={styles.headerLogoPill}>
            <Image source={require('./assets/ngz-logo.png')} style={{ width: 24, height: 24, resizeMode: 'contain' }} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={[styles.greeting, { fontSize: layout.isCompactPhone ? 14 : 15.5 }]} numberOfLines={1}>
              {currentUser.full_name}
            </Text>
            <Text style={[styles.roleTag, { fontSize: 10.5 }]} numberOfLines={1}>
              {ROLE_LABELS[currentUser.role]} • Nova Green Zest
            </Text>
          </View>
        </View>

        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <TouchableOpacity onPress={() => setShowRemindersSheet(true)} style={styles.iconActionBtn}>
            <Bell size={layout.iconSm} color={reminders.totalCount > 0 ? NGZ_THEME.forest : NGZ_THEME.muted} />
            {reminders.totalCount > 0 && (
              <View style={styles.headerBadgeDot}>
                <Text style={styles.headerBadgeText}>{reminders.totalCount}</Text>
              </View>
            )}
          </TouchableOpacity>
          <TouchableOpacity onPress={() => void handleManualSync()} style={styles.iconActionBtn}>
            <RefreshCw size={layout.iconSm} color={refreshing ? NGZ_THEME.forest : NGZ_THEME.muted} />
          </TouchableOpacity>
          <TouchableOpacity
            onPress={() => {
              setActiveTab('home');
              setAdminSub('menu');
              setCurrentUser(null);
              void supabaseMobile.auth.signOut();
            }}
            style={[styles.iconActionBtn, { backgroundColor: NGZ_THEME.roseBg, borderColor: '#FECDD3' }]}
          >
            <LogOut size={layout.iconSm} color={NGZ_THEME.roseInk} />
          </TouchableOpacity>
        </View>
      </View>

      {/* Main Content Canvas — Full-screen edge-to-edge for Map tab, padded ScrollView for other tabs */}
      {activeTab === 'map' && showMobileMap ? (
        <View style={{ flex: 1 }}>
          <SriLankaNativeMap
            zones={hierarchyScope.scopedZones}
            regions={hierarchyScope.scopedRegions}
            branches={hierarchyScope.scopedBranches}
            proposals={scopedProposals}
            expenses={scopedExpenses}
            investors={scopedInvestors}
            compact={!layout.isTablet}
            fullScreen
            scopedOnly={!isMobileAdmin}
            initialZoneId={
              !isMobileAdmin && currentUser.role === 'zonal_manager'
                ? hierarchyScope.scopedZones[0]?.id || currentUser.zone_id || null
                : null
            }
            initialRegionId={
              !isMobileAdmin && currentUser.role === 'regional_manager'
                ? hierarchyScope.scopedRegions[0]?.id || currentUser.region_id || null
                : null
            }
            initialBranchId={
              !isMobileAdmin && currentUser.role === 'branch_manager'
                ? hierarchyScope.scopedBranches[0]?.id || currentUser.branch_id || null
                : null
            }
          />
        </View>
      ) : (
      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={{
          padding: layout.pagePad,
          paddingBottom: 92,
          maxWidth: 1220,
          width: '100%',
          alignSelf: 'center',
          gap: layout.gridGap,
        }}
      >
        <Animated.View
          style={{
            opacity: tabAnim,
            transform: [
              {
                translateY: tabAnim.interpolate({
                  inputRange: [0.35, 1],
                  outputRange: [12, 0],
                }),
              },
            ],
            gap: layout.gridGap,
          }}
        >
          {updateBanner && (
            <TouchableOpacity
              activeOpacity={0.8}
              disabled={!pendingApkUpdate || downloadingUpdate}
              onPress={() => {
                if (pendingApkUpdate) {
                  void startInAppApkUpdate(
                    pendingApkUpdate.downloadUrl,
                    pendingApkUpdate.version,
                    pendingApkUpdate.fileName
                  );
                }
              }}
              style={styles.updateBanner}
            >
              <Text style={styles.updateBannerText}>{updateBanner}</Text>
            </TouchableOpacity>
          )}

          {(activeTab === 'deals' || activeTab === 'investors' || activeTab === 'payments') && (
            <View style={styles.searchBarRow}>
              <Search size={15} color={NGZ_THEME.muted} />
              <TextInput
                placeholder={
                  activeTab === 'deals'
                    ? 'Search Agreement No, Proposal No, NIC, Name, Phone...'
                    : activeTab === 'payments'
                    ? 'Search Investor, NIC, Phone, Agreement No, Due Date...'
                    : 'Search Investor Name, NIC, Phone, Agreement No...'
                }
                placeholderTextColor={NGZ_THEME.subtle}
                value={searchText}
                onChangeText={setSearchText}
                style={styles.searchInput}
              />
              {searchText.length > 0 && (
                <TouchableOpacity onPress={() => setSearchText('')}>
                  <X size={15} color={NGZ_THEME.muted} />
                </TouchableOpacity>
              )}
            </View>
          )}

          {/* TAB 1: HOME (Quick Lookup + Reminders + Interactive Sri Lanka Map + KPIs + NAC) */}
          {activeTab === 'home' && (
            <View style={{ gap: layout.gridGap }}>
              {/* Universal Quick Client / Agreement / Upcoming Payment Lookup */}
              <View style={{ gap: 8 }}>
                <View style={styles.searchBarRow}>
                  <Search size={15} color={NGZ_THEME.forest} />
                  <TextInput
                    placeholder="Quick Lookup: Agreement No, NIC, Phone, Name..."
                    placeholderTextColor={NGZ_THEME.subtle}
                    value={homeLookupText}
                    onChangeText={setHomeLookupText}
                    style={styles.searchInput}
                  />
                  {homeLookupText.length > 0 && (
                    <TouchableOpacity onPress={() => setHomeLookupText('')}>
                      <X size={15} color={NGZ_THEME.muted} />
                    </TouchableOpacity>
                  )}
                </View>

                {homeLookupText.trim().length > 0 && (
                  <View style={[styles.gridCard, { padding: 12, gap: 10, borderColor: NGZ_THEME.forest }]}>
                    <View style={styles.rowBetween}>
                      <Text style={{ fontSize: 11, fontWeight: '800', color: NGZ_THEME.forest, textTransform: 'uppercase' }}>
                        Live Lookup Results
                      </Text>
                      <Text style={{ fontSize: 10.5, color: NGZ_THEME.muted, fontWeight: '700' }}>
                        {homeLookupResults.investors.length} Investor(s) • {homeLookupResults.proposals.length} Plan(s)
                      </Text>
                    </View>

                    {homeLookupResults.investors.map((inv) => {
                      const invProps = scopedProposals.filter((p) => p.investor_id === inv.id);
                      const activeVol = invProps
                        .filter((p) => p.status === 'approved')
                        .reduce((s, p) => s + Number(p.principal_amount || 0), 0);
                      const nextPay = scopedPayouts
                        .filter((pay) => pay.investor_id === inv.id && pay.status !== 'paid')
                        .sort((a, b) => a.due_date.localeCompare(b.due_date))[0];
                      return (
                        <TouchableOpacity
                          key={inv.id}
                          onPress={() => openInvestorProfile(inv, 'plans')}
                          style={{
                            backgroundColor: NGZ_THEME.cream,
                            borderRadius: 12,
                            padding: 10,
                            borderWidth: 1,
                            borderColor: NGZ_THEME.border,
                            gap: 3,
                          }}
                        >
                          <View style={styles.rowBetween}>
                            <Text style={{ fontWeight: '800', fontSize: 13, color: NGZ_THEME.ink, flex: 1 }} numberOfLines={1}>
                              {inv.full_name}
                            </Text>
                            <View style={{ backgroundColor: NGZ_THEME.forest, paddingHorizontal: 8, paddingVertical: 2, borderRadius: 8 }}>
                              <Text style={{ fontSize: 10, fontWeight: '800', color: NGZ_THEME.lime }}>
                                {invProps.length} Plan{invProps.length === 1 ? '' : 's'}
                              </Text>
                            </View>
                          </View>
                          <Text style={{ fontSize: 11, color: NGZ_THEME.muted }}>
                            {inv.investor_code} • NIC: {inv.nic_or_passport} • {inv.phone}
                          </Text>
                          <Text style={{ fontSize: 11, fontWeight: '700', color: NGZ_THEME.forest }}>
                            Active Capital: {formatLKR(activeVol, true)}
                            {nextPay ? ` • Next Due: ${nextPay.due_date} (${formatLKR(nextPay.amount, true)})` : ' • No pending dues'}
                          </Text>
                        </TouchableOpacity>
                      );
                    })}

                    {homeLookupResults.proposals.map((p) => {
                      const inv = investors.find((i) => i.id === p.investor_id);
                      const pl = plans.find((x) => x.id === p.plan_id);
                      const agrNo = resolveProposalAgreementNo(p, agreementMap);
                      return (
                        <TouchableOpacity
                          key={p.id}
                          onPress={() => {
                            if (inv) openInvestorProfile(inv, 'plans');
                            else setSelectedProposal(p);
                          }}
                          style={{
                            backgroundColor: NGZ_THEME.limeSoft,
                            borderRadius: 12,
                            padding: 10,
                            borderWidth: 1,
                            borderColor: NGZ_THEME.border,
                            gap: 2,
                          }}
                        >
                          <View style={styles.rowBetween}>
                            <Text style={{ fontWeight: '800', fontSize: 12, color: NGZ_THEME.forest }}>
                              {agrNo} ({p.proposal_no})
                            </Text>
                            <Text style={{ fontWeight: '800', fontSize: 12, color: NGZ_THEME.ink }}>
                              {formatLKR(p.principal_amount, true)}
                            </Text>
                          </View>
                          <Text style={{ fontSize: 11, color: NGZ_THEME.muted }}>
                            {inv?.full_name || 'Investor'} • {pl?.name || 'Custom Plan'} • {p.status.replace(/_/g, ' ').toUpperCase()}
                          </Text>
                        </TouchableOpacity>
                      );
                    })}

                    {homeLookupResults.payouts.slice(0, 3).map((pay) => {
                      const inv = investors.find((i) => i.id === pay.investor_id);
                      const prop = proposals.find((pr) => pr.id === pay.proposal_id);
                      const agrNo = prop ? resolveProposalAgreementNo(prop, agreementMap) : '—';
                      return (
                        <View
                          key={pay.id}
                          style={{
                            backgroundColor: '#FFFBEB',
                            borderRadius: 12,
                            padding: 10,
                            borderWidth: 1,
                            borderColor: '#FDE68A',
                            flexDirection: 'row',
                            justifyContent: 'space-between',
                            alignItems: 'center',
                            gap: 8,
                          }}
                        >
                          <View style={{ flex: 1 }}>
                            <Text style={{ fontWeight: '800', fontSize: 12, color: NGZ_THEME.ink }} numberOfLines={1}>
                              Payout #{pay.installment_no}: {formatLKR(pay.amount)} ({pay.status.toUpperCase()})
                            </Text>
                            <Text style={{ fontSize: 10.5, color: NGZ_THEME.muted }} numberOfLines={1}>
                              {inv?.full_name || 'Investor'} • {agrNo} • Due {pay.due_date}
                            </Text>
                          </View>
                          {pay.status !== 'paid' && canPerform(permissions, 'payouts', 'mark_paid') && (
                            <TouchableOpacity
                              onPress={() => setActivePayTarget(pay)}
                              style={{ backgroundColor: NGZ_THEME.forest, paddingHorizontal: 10, paddingVertical: 6, borderRadius: 9 }}
                            >
                              <Text style={{ fontSize: 10.5, fontWeight: '800', color: NGZ_THEME.lime }}>Pay</Text>
                            </TouchableOpacity>
                          )}
                        </View>
                      );
                    })}

                    {homeLookupResults.investors.length === 0 &&
                      homeLookupResults.proposals.length === 0 &&
                      homeLookupResults.payouts.length === 0 && (
                        <Text style={{ fontSize: 12, color: NGZ_THEME.muted, textAlign: 'center', paddingVertical: 6 }}>
                          No investors, agreements, or payments matched "{homeLookupText}".
                        </Text>
                      )}
                  </View>
                )}
              </View>

              {/* Step-by-Step Live Reminders Strip */}
              <View style={styles.reminderCard}>
                <View style={styles.rowBetween}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                    <Bell size={14} color={NGZ_THEME.forest} />
                    <Text style={{ fontSize: 12, fontWeight: '800', color: NGZ_THEME.forest }}>
                      PAYMENT &amp; ADMIN REMINDERS
                    </Text>
                  </View>
                  <TouchableOpacity onPress={() => setShowRemindersSheet(true)}>
                    <Text style={{ fontSize: 11, fontWeight: '800', color: NGZ_THEME.forestMid }}>View All ({reminders.totalCount}) →</Text>
                  </TouchableOpacity>
                </View>

                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, marginTop: 8 }}>
                  {reminders.overdue.length > 0 && (
                    <TouchableOpacity
                      onPress={() => switchTab('payments')}
                      style={[styles.remChip, { backgroundColor: NGZ_THEME.roseBg }]}
                    >
                      <Text style={{ fontSize: 11.5, fontWeight: '800', color: NGZ_THEME.roseInk }}>
                        ⚠ {reminders.overdue.length} Overdue: {formatLKR(reminders.overdueTotal, true)}
                      </Text>
                    </TouchableOpacity>
                  )}
                  {reminders.dueSoon.length > 0 && (
                    <TouchableOpacity
                      onPress={() => switchTab('payments')}
                      style={[styles.remChip, { backgroundColor: NGZ_THEME.amberBg }]}
                    >
                      <Text style={{ fontSize: 11.5, fontWeight: '800', color: NGZ_THEME.amberInk }}>
                        ⏰ {reminders.dueSoon.length} Due 7d: {formatLKR(reminders.dueSoonTotal, true)}
                      </Text>
                    </TouchableOpacity>
                  )}
                  {reminders.returnedForMe.length > 0 && (
                    <TouchableOpacity
                      onPress={() => {
                        setProposalFilter('returned');
                        switchTab('deals');
                      }}
                      style={[styles.remChip, { backgroundColor: NGZ_THEME.amberBg }]}
                    >
                      <Text style={{ fontSize: 11.5, fontWeight: '800', color: NGZ_THEME.amberInk }}>
                        ↩ {reminders.returnedForMe.length} Proposal(s) Returned (Re-do)
                      </Text>
                    </TouchableOpacity>
                  )}
                  {reminders.recentRejectedForMe.length > 0 && (
                    <TouchableOpacity
                      onPress={() => {
                        setProposalFilter('returned');
                        switchTab('deals');
                      }}
                      style={[styles.remChip, { backgroundColor: NGZ_THEME.roseBg }]}
                    >
                      <Text style={{ fontSize: 11.5, fontWeight: '800', color: NGZ_THEME.roseInk }}>
                        ✕ {reminders.recentRejectedForMe.length} Rejected / Refunded
                      </Text>
                    </TouchableOpacity>
                  )}
                  {reminders.isAdminApprover && reminders.pendingProposals.length > 0 && (
                    <TouchableOpacity
                      onPress={() => {
                        setProposalFilter('pending');
                        switchTab('deals');
                      }}
                      style={[styles.remChip, { backgroundColor: NGZ_THEME.lime }]}
                    >
                      <Text style={{ fontSize: 11.5, fontWeight: '800', color: NGZ_THEME.forest }}>
                        ✓ {reminders.pendingProposals.length} Deal(s) Need Admin Approval
                      </Text>
                    </TouchableOpacity>
                  )}
                  {reminders.isAdminApprover && reminders.pendingExpenses.length > 0 && (
                    <TouchableOpacity
                      onPress={() => {
                        switchTab('admin');
                        setAdminSub('expenses');
                      }}
                      style={[styles.remChip, { backgroundColor: NGZ_THEME.creamAlt }]}
                    >
                      <Text style={{ fontSize: 11.5, fontWeight: '800', color: NGZ_THEME.ink }}>
                        🧾 {reminders.pendingExpenses.length} Expense(s) Pending
                      </Text>
                    </TouchableOpacity>
                  )}
                  {reminders.totalCount === 0 && (
                    <View style={[styles.remChip, { backgroundColor: NGZ_THEME.emeraldBg }]}>
                      <Text style={{ fontSize: 11.5, fontWeight: '800', color: NGZ_THEME.emeraldInk }}>
                        ✓ All payments &amp; approvals are up to date
                      </Text>
                    </View>
                  )}
                </ScrollView>
              </View>

              {/* Portfolio Hero Glass Card + Quick Actions */}
              <View style={[styles.heroCard, { padding: layout.cardPad + 5 }]}>
                <View style={styles.rowBetween}>
                  <Text style={styles.heroLabel}>TOTAL INVESTED PORTFOLIO</Text>
                  <View style={styles.liveChip}>
                    <View style={styles.liveDot} />
                    <Text style={styles.liveChipText}>LIVE SYNC</Text>
                  </View>
                </View>
                <Text style={[styles.heroValue, { fontSize: layout.heroValueFont + 2 }]}>
                  {formatLKR(summary.grossCapitalCollected)}
                </Text>
                <Text style={styles.heroSub}>
                  Pool: {formatLKR(summary.netInvestableCapitalPool, true)} • Deployed: {formatLKR(summary.capitalDeployedToProjects, true)}
                </Text>

                <View style={{ flexDirection: 'row', gap: 8, marginTop: 14 }}>
                  {canPerform(permissions, 'proposals', 'create') && (
                    <TouchableOpacity
                      onPress={() => {
                        setProposalInitialInvestorId(null);
                        setShowProposalWizard(true);
                      }}
                      style={[styles.limePillBtn, { flex: 1 }]}
                    >
                      <Plus size={14} color={NGZ_THEME.forest} />
                      <Text style={styles.limePillText}>New Deal</Text>
                    </TouchableOpacity>
                  )}
                  {canPerform(permissions, 'investors', 'create') && (
                    <TouchableOpacity
                      onPress={() => setShowInvestorWizard(true)}
                      style={[
                        styles.limePillBtn,
                        {
                          flex: 1,
                          backgroundColor: 'rgba(255,255,255,0.14)',
                          borderWidth: 1,
                          borderColor: 'rgba(255,255,255,0.22)',
                        },
                      ]}
                    >
                      <UserPlus size={14} color="#FFFFFF" />
                      <Text style={[styles.limePillText, { color: '#FFFFFF' }]}>Add Investor</Text>
                    </TouchableOpacity>
                  )}
                </View>
              </View>

              {/* 4 Minimalist Frosted Glass Financial KPIs */}
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: layout.gridGap }}>
                {(isMobileNational
                  ? [
                      { label: 'Cash Liquidity', val: formatLKR(summary.cashBalanceEstimate, true), Icon: Wallet, color: NGZ_THEME.forest, tab: 'payments' as MobileTabId },
                      { label: 'Net P&L', val: formatLKR(summary.netCompanyProfit, true), Icon: TrendingUp, color: '#15803D', tab: 'deals' as MobileTabId },
                      { label: 'Payouts Due', val: formatLKR(summary.upcomingPayoutLiability, true), Icon: Percent, color: '#B45309', tab: 'payments' as MobileTabId },
                      { label: 'Territory Map', val: `${branches.length} Branches`, Icon: MapPin, color: NGZ_THEME.forestMid, tab: 'map' as MobileTabId },
                    ]
                  : [
                      { label: 'Scoped Capital', val: formatLKR(summary.grossCapitalCollected, true), Icon: Wallet, color: NGZ_THEME.forest, tab: 'deals' as MobileTabId },
                      { label: 'My Commissions', val: formatLKR(scopedCommissions.filter((c) => c.staff_id === currentUser.id).reduce((s, c) => s + Number(c.commission_amount || 0), 0), true), Icon: TrendingUp, color: '#15803D', tab: 'payments' as MobileTabId },
                      { label: 'Payouts Due', val: formatLKR(summary.upcomingPayoutLiability, true), Icon: Percent, color: '#B45309', tab: 'payments' as MobileTabId },
                      { label: showMobileMap ? 'My Territory' : 'My Clients', val: showMobileMap ? `${hierarchyScope.scopedBranches.length} Branches` : `${scopedInvestors.length} Clients`, Icon: showMobileMap ? MapPin : Users, color: NGZ_THEME.forestMid, tab: (showMobileMap ? 'map' : 'investors') as MobileTabId },
                    ]
                ).map((k) => {
                  const KIcon = k.Icon;
                  return (
                    <TouchableOpacity
                      key={k.label}
                      activeOpacity={0.82}
                      onPress={() => switchTab(k.tab)}
                      style={[styles.kpiCard, isTabletSplit ? { width: '23.8%' } : kpiWidthStyle, { padding: layout.cardPad + 1 }]}
                    >
                      <View style={styles.rowBetween}>
                        <Text style={styles.kpiLabel}>{k.label}</Text>
                        <KIcon size={layout.iconSm} color={k.color} />
                      </View>
                      <Text style={[styles.kpiVal, { fontSize: layout.isTablet ? 16 : 16.5 }]}>{k.val}</Text>
                    </TouchableOpacity>
                  );
                })}
              </View>

              {/* NAC Territory Leaders Frosted Dark Glass Card (National Scope / Admin) */}
              {isMobileNational && nacSummary && (
                <View style={[styles.gridCard, { padding: layout.cardPad + 2, backgroundColor: NGZ_THEME.glassDark, borderColor: NGZ_THEME.glassDarkBorder }]}>
                  <View style={styles.rowBetween}>
                    <Text style={{ color: NGZ_THEME.lime, fontSize: 10.5, fontWeight: '800', letterSpacing: 0.6 }}>
                      NAC TERRITORY LEADERS
                    </Text>
                    <TouchableOpacity
                      onPress={() => switchTab('map')}
                      style={{
                        backgroundColor: 'rgba(255,255,255,0.12)',
                        paddingHorizontal: 10,
                        paddingVertical: 4,
                        borderRadius: 99,
                        borderWidth: 1,
                        borderColor: 'rgba(255,255,255,0.2)',
                      }}
                    >
                      <Text style={{ color: NGZ_THEME.lime, fontSize: 10.5, fontWeight: '800' }}>Open Live Map →</Text>
                    </TouchableOpacity>
                  </View>
                  <View style={{ flexDirection: 'row', gap: 8, marginTop: 10 }}>
                    <View style={{ flex: 1, backgroundColor: 'rgba(255,255,255,0.1)', borderRadius: 14, padding: 10, borderWidth: 1, borderColor: 'rgba(255,255,255,0.12)' }}>
                      <Text style={{ color: '#B7D9BE', fontSize: 9.5, fontWeight: '700' }}>LEADING ZONE</Text>
                      <Text style={{ color: '#FFFFFF', fontSize: 13, fontWeight: '800', marginTop: 2 }} numberOfLines={1}>
                        {nacSummary.leadingZone?.name || 'N/A'}
                      </Text>
                      <Text style={{ color: NGZ_THEME.lime, fontSize: 12, fontWeight: '800' }}>
                        {formatLKR(nacSummary.leadingZone?.investmentBrought || 0, true)}
                      </Text>
                    </View>
                    <View style={{ flex: 1, backgroundColor: 'rgba(255,255,255,0.1)', borderRadius: 14, padding: 10, borderWidth: 1, borderColor: 'rgba(255,255,255,0.12)' }}>
                      <Text style={{ color: '#B7D9BE', fontSize: 9.5, fontWeight: '700' }}>TOP PROFIT BRANCH</Text>
                      <Text style={{ color: '#FFFFFF', fontSize: 13, fontWeight: '800', marginTop: 2 }} numberOfLines={1}>
                        {nacSummary.mostProfitableBranch?.name || 'N/A'}
                      </Text>
                      <Text style={{ color: NGZ_THEME.lime, fontSize: 12, fontWeight: '800' }}>
                        {formatLKR(nacSummary.mostProfitableBranch?.netProfitability || 0, true)}
                      </Text>
                    </View>
                  </View>
                  <View style={{ flexDirection: 'row', gap: 6, marginTop: 8 }}>
                    {[
                      { label: 'TOP ZM', item: nacSummary.mostProfitableZm },
                      { label: 'TOP RM', item: nacSummary.mostProfitableRm },
                      { label: 'TOP BDM', item: nacSummary.mostProfitableBdm },
                    ].map((tile) => (
                      <View
                        key={tile.label}
                        style={{
                          flex: 1,
                          backgroundColor: 'rgba(255,255,255,0.08)',
                          borderRadius: 10,
                          padding: 8,
                          borderWidth: 1,
                          borderColor: 'rgba(255,255,255,0.1)',
                        }}
                      >
                        <Text style={{ color: '#B7D9BE', fontSize: 8.5, fontWeight: '700' }}>{tile.label}</Text>
                        <Text style={{ color: '#FFFFFF', fontSize: 11, fontWeight: '800' }} numberOfLines={1}>
                          {tile.item?.bdmName || 'N/A'}
                        </Text>
                        <Text style={{ color: NGZ_THEME.lime, fontSize: 10, fontWeight: '700' }}>
                          {tile.item ? formatLKR(tile.item.netProfit, true) : '—'}
                        </Text>
                      </View>
                    ))}
                  </View>
                </View>
              )}
            </View>
          )}

          {/* TAB 2: DEALS & ADMIN APPROVALS */}
          {activeTab === 'deals' && (
            <View style={{ gap: layout.gridGap }}>
              <View style={styles.rowBetween}>
                <Text style={[styles.sectionTitle, { fontSize: layout.titleFont }]}>
                  Deals ({filteredProposals.length})
                </Text>
                {canPerform(permissions, 'proposals', 'create') && (
                  <TouchableOpacity
                    onPress={() => {
                      setProposalInitialInvestorId(null);
                      setShowProposalWizard(true);
                    }}
                    style={styles.limePillBtn}
                  >
                    <Plus size={14} color={NGZ_THEME.forest} />
                    <Text style={styles.limePillText}>New Deal</Text>
                  </TouchableOpacity>
                )}
              </View>

              <ScrollView
                horizontal={!layout.isTablet}
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={{
                  flexDirection: 'row',
                  flexWrap: layout.isTablet ? 'wrap' : 'nowrap',
                  gap: 6,
                  paddingVertical: 2,
                }}
              >
                {(
                  [
                    { id: 'all', label: 'ALL' },
                    { id: 'draft', label: 'DRAFT' },
                    { id: 'ongoing', label: 'ONGOING' },
                    { id: 'pending', label: 'PENDING' },
                    { id: 'returned', label: 'RETURNED' },
                    { id: 'terminated', label: 'TERMINATED' },
                    { id: 'matured', label: 'MATURED' },
                    { id: 'rejected', label: 'REJECTED' },
                  ] as const
                ).map((st) => (
                  <TouchableOpacity
                    key={st.id}
                    onPress={() => setProposalFilter(st.id)}
                    style={[styles.filterChip, proposalFilter === st.id && styles.filterChipActive]}
                  >
                    <Text style={[styles.filterChipText, proposalFilter === st.id && { color: NGZ_THEME.lime }]}>
                      {st.label}
                    </Text>
                  </TouchableOpacity>
                ))}
              </ScrollView>

              <View style={styles.gridWrap}>
                {filteredProposals.map((p) => {
                  const inv = investors.find((i) => i.id === p.investor_id);
                  const isTerminated = Boolean(terminatedMap[p.id]);
                  const isApproved = p.status === 'approved' && !isTerminated;
                  const agrNo = resolveProposalAgreementNo(p, agreementMap);
                  const capPaid = (paymentsMap[p.id] || [])
                    .filter((x) => x.paymentKind === 'investment_capital')
                    .reduce((s, x) => s + Number(x.amount || 0), 0);
                  const due = Math.max(0, Number(p.principal_amount || 0) - capPaid);
                  return (
                    <TouchableOpacity
                      key={p.id}
                      onPress={() => setSelectedProposal(p)}
                      style={[styles.gridCard, cardWidthStyle, { padding: layout.cardPad }]}
                    >
                      <View style={styles.rowBetween}>
                        <View style={{ flex: 1 }}>
                          <Text style={styles.cardTitle}>{p.proposal_no}</Text>
                          <Text style={{ fontSize: 10.5, fontWeight: '700', color: NGZ_THEME.forestMid }}>{agrNo}</Text>
                        </View>
                        <View
                          style={[
                            styles.statusPill,
                            {
                              backgroundColor: isTerminated
                                ? NGZ_THEME.roseBg
                                : isApproved
                                ? NGZ_THEME.emeraldBg
                                : NGZ_THEME.amberBg,
                            },
                          ]}
                        >
                          <Text
                            style={{
                              fontSize: 10,
                              fontWeight: '800',
                              color: isTerminated
                                ? NGZ_THEME.roseInk
                                : isApproved
                                ? NGZ_THEME.emeraldInk
                                : NGZ_THEME.amberInk,
                              textTransform: 'uppercase',
                            }}
                          >
                            {isTerminated ? 'TERMINATED' : p.status.replace('_', ' ')}
                          </Text>
                        </View>
                      </View>
                      <View style={[styles.rowBetween, { marginTop: 6 }]}>
                        <Text style={[styles.cardSub, { flex: 1 }]} numberOfLines={1}>
                          {inv?.full_name || 'Investor'} • {p.annual_interest_rate}% • {p.tenure_months}M
                        </Text>
                        <Text style={styles.cardValue}>{formatLKR(p.principal_amount, true)}</Text>
                      </View>
                      {p.status === 'approved' && (
                        <Text
                          style={{
                            fontSize: 10,
                            fontWeight: '700',
                            color: due <= 0.01 ? NGZ_THEME.emeraldInk : NGZ_THEME.amberInk,
                            marginTop: 4,
                          }}
                        >
                          {due <= 0.01
                            ? 'Capital Paid 100%'
                            : capPaid > 0
                            ? `Paid ${formatLKR(capPaid, true)} • Due ${formatLKR(due, true)}`
                            : 'Payment Pending'}
                        </Text>
                      )}
                      {canApproveProposal(p) && (
                        <Text style={{ fontSize: 10.5, fontWeight: '800', color: NGZ_THEME.forest, marginTop: 5 }}>
                          Tap to Approve / Review →
                        </Text>
                      )}
                    </TouchableOpacity>
                  );
                })}
              </View>
            </View>
          )}

          {/* TAB 3: INVESTORS (Step-by-Step Registration + 360 Portfolio View) */}
          {activeTab === 'investors' && (
            <View style={{ gap: layout.gridGap }}>
              <View style={styles.rowBetween}>
                <Text style={[styles.sectionTitle, { fontSize: layout.titleFont }]}>
                  Investors ({filteredInvestors.length})
                </Text>
                {canPerform(permissions, 'investors', 'create') && (
                  <TouchableOpacity onPress={() => setShowInvestorWizard(true)} style={styles.limePillBtn}>
                    <UserPlus size={14} color={NGZ_THEME.forest} />
                    <Text style={styles.limePillText}>Add Investor</Text>
                  </TouchableOpacity>
                )}
              </View>

              <View style={styles.gridWrap}>
                {filteredInvestors.map((inv) => {
                  const invProps = scopedProposals.filter((p) => p.investor_id === inv.id);
                  const activePropsCount = invProps.filter((p) => p.status === 'approved').length;
                  const invVol = invProps
                    .filter((p) => p.status === 'approved')
                    .reduce((s, p) => s + Number(p.principal_amount || 0), 0);
                  const invPays = scopedPayouts.filter((pay) => pay.investor_id === inv.id);
                  const invPaid = invPays.filter((pay) => pay.status === 'paid').reduce((s, pay) => s + Number(pay.amount || 0), 0);
                  const invDue = invPays.filter((pay) => pay.status !== 'paid').reduce((s, pay) => s + Number(pay.amount || 0), 0);
                  const nextPay = invPays
                    .filter((pay) => pay.status !== 'paid')
                    .sort((a, b) => a.due_date.localeCompare(b.due_date))[0];
                  const docsCount = investorDocuments.filter((d) => d.investor_id === inv.id && !d.file_name.startsWith('[PAYOUT_RECEIPT:')).length;

                  return (
                    <TouchableOpacity
                      key={inv.id}
                      onPress={() => openInvestorProfile(inv, invProps.length > 0 ? 'plans' : 'bio')}
                      style={[styles.gridCard, cardWidthStyle, { padding: layout.cardPad, gap: 6 }]}
                    >
                      <View style={styles.rowBetween}>
                        <Text style={[styles.cardTitle, { flex: 1 }]} numberOfLines={1}>{inv.full_name}</Text>
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                          <View style={{ backgroundColor: NGZ_THEME.forest, paddingHorizontal: 7, paddingVertical: 2, borderRadius: 8 }}>
                            <Text style={{ fontSize: 10, fontWeight: '800', color: NGZ_THEME.lime }}>
                              {invProps.length} Plan{invProps.length === 1 ? '' : 's'}
                              {activePropsCount > 0 ? ` (${activePropsCount})` : ''}
                            </Text>
                          </View>
                          <Text style={{ fontSize: 10.5, fontWeight: '800', color: NGZ_THEME.forest }}>{docsCount} Docs</Text>
                        </View>
                      </View>
                      <Text style={styles.cardSub}>
                        {inv.investor_code} • ID: {inv.nic_or_passport} • {inv.phone}
                      </Text>
                      <Text style={styles.cardSub} numberOfLines={1}>
                        {nextPay
                          ? `Next Due: ${nextPay.due_date} (${formatLKR(nextPay.amount)})`
                          : inv.email
                          ? `${inv.email} • ${inv.residential_address}`
                          : inv.residential_address}
                      </Text>
                      <View style={{ flexDirection: 'row', gap: 6, marginTop: 2, paddingTop: 6, borderTopWidth: 1, borderTopColor: NGZ_THEME.border }}>
                        <View style={{ flex: 1 }}>
                          <Text style={{ fontSize: 9.5, color: NGZ_THEME.muted }}>Invested</Text>
                          <Text style={{ fontSize: 11.5, fontWeight: '800', color: NGZ_THEME.forest }}>{formatLKR(invVol, true)}</Text>
                        </View>
                        <View style={{ flex: 1 }}>
                          <Text style={{ fontSize: 9.5, color: NGZ_THEME.muted }}>Paid Out</Text>
                          <Text style={{ fontSize: 11.5, fontWeight: '800', color: NGZ_THEME.emeraldInk }}>{formatLKR(invPaid, true)}</Text>
                        </View>
                        <View style={{ flex: 1 }}>
                          <Text style={{ fontSize: 9.5, color: NGZ_THEME.muted }}>Left Due</Text>
                          <Text style={{ fontSize: 11.5, fontWeight: '800', color: NGZ_THEME.amberInk }}>{formatLKR(invDue, true)}</Text>
                        </View>
                      </View>
                    </TouchableOpacity>
                  );
                })}
              </View>
            </View>
          )}

          {/* TAB 4: PAYMENTS & COMMISSIONS (Scalable Month / By-Investor / Due Queue) */}
          {activeTab === 'payments' && (() => {
            const todayIso = new Date().toISOString().slice(0, 10);
            const q = searchText.trim().toLowerCase();
            const matchingPayouts = scopedPayouts
              .filter((p) => {
                if (!q) return true;
                const inv = scopedInvestors.find((i) => i.id === p.investor_id);
                const prop = scopedProposals.find((pr) => pr.id === p.proposal_id);
                if (p.due_date.includes(q)) return true;
                if (prop && matchesProposalQuery(prop, q, { investor: inv, agreementMap })) return true;
                if (inv && matchesInvestorQuery(inv, q)) return true;
                return false;
              })
              .sort((a, b) => a.due_date.localeCompare(b.due_date) || a.installment_no - b.installment_no);

            const overdueTotal = matchingPayouts
              .filter((p) => p.status !== 'paid' && p.due_date <= todayIso)
              .reduce((s, p) => s + Number(p.amount || 0), 0);
            const monthDueList = matchingPayouts.filter(
              (p) => p.status !== 'paid' && p.due_date.startsWith(mobileCalMonth)
            );
            const allDueList = matchingPayouts.filter((p) => p.status !== 'paid');
            const paidList = matchingPayouts.filter((p) => p.status === 'paid');

            const shiftMobileMonth = (delta: number) => {
              const [yr, mo] = mobileCalMonth.split('-').map(Number);
              const d = new Date(yr || 2026, (mo || 1) - 1 + delta, 1);
              setMobileCalMonth(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`);
              setMobilePayLimit(25);
            };

            const renderMobilePayoutCard = (pay: InvestorPayout) => {
              const inv = investors.find((i) => i.id === pay.investor_id);
              const prop = proposals.find((pr) => pr.id === pay.proposal_id);
              const isOverdue = pay.status !== 'paid' && pay.due_date < todayIso;
              const slipDoc = investorDocuments.find((d) =>
                d.file_name.startsWith(`[PAYOUT_RECEIPT:${pay.id}]`)
              );
              return (
                <View key={pay.id} style={[styles.gridCard, cardWidthStyle, { padding: layout.cardPad }]}>
                  <View style={styles.rowBetween}>
                    <Text style={styles.cardTitle}>{inv?.full_name || 'Investor'}</Text>
                    <Text style={[styles.cardValue, { color: isOverdue ? NGZ_THEME.roseInk : NGZ_THEME.forest }]}>
                      {formatLKR(pay.amount)}
                    </Text>
                  </View>
                  <Text style={[styles.cardSub, { marginTop: 2 }]}>
                    {prop?.proposal_no || '—'} • Inst #{pay.installment_no} ({pay.payout_type})
                  </Text>
                  <View style={[styles.rowBetween, { marginTop: 4, flexWrap: 'wrap', gap: 6 }]}>
                    <Text style={styles.cardSub}>
                      Due: {pay.due_date}{isOverdue ? ' (OVERDUE)' : ''}{pay.bank_reference ? ` • ${pay.bank_reference}` : ''}
                    </Text>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                      <TouchableOpacity
                        onPress={() => void printBenefitPayoutReceipt(pay)}
                        style={{ backgroundColor: '#143627', paddingHorizontal: 9, paddingVertical: 5, borderRadius: 10 }}
                      >
                        <Text style={{ fontSize: 10.5, fontWeight: '800', color: '#F3E5C0' }}>Receipt</Text>
                      </TouchableOpacity>
                      {slipDoc && (
                        <TouchableOpacity
                          onPress={() =>
                            void openMobileDocumentUrl(
                              slipDoc.b2_file_name,
                              `Payment Slip • ${inv?.full_name || 'Investor'}`,
                              `${prop?.proposal_no || ''} • #${pay.installment_no}`,
                              slipDoc.mime_type || undefined
                            )
                          }
                          style={{ backgroundColor: NGZ_THEME.creamAlt, paddingHorizontal: 9, paddingVertical: 5, borderRadius: 10 }}
                        >
                          <Text style={{ fontSize: 10.5, fontWeight: '800', color: NGZ_THEME.forest }}>View Slip</Text>
                        </TouchableOpacity>
                      )}
                      {pay.status !== 'paid' && canPerform(permissions, 'payouts', 'mark_paid') ? (
                        <TouchableOpacity
                          onPress={() => setActivePayTarget(pay)}
                          style={{ backgroundColor: NGZ_THEME.lime, paddingHorizontal: 10, paddingVertical: 5, borderRadius: 10 }}
                        >
                          <Text style={{ fontSize: 11, fontWeight: '800', color: NGZ_THEME.forest }}>Pay</Text>
                        </TouchableOpacity>
                      ) : (
                        <Text style={{ fontSize: 10.5, fontWeight: '800', color: NGZ_THEME.emeraldInk, textTransform: 'uppercase' }}>
                          {pay.status}
                        </Text>
                      )}
                    </View>
                  </View>
                </View>
              );
            };

            const investorMap = new Map<
              string,
              {
                key: string;
                investorName: string;
                proposalNo: string;
                paidCount: number;
                leftTotal: number;
                nextDue?: InvestorPayout;
                items: InvestorPayout[];
              }
            >();
            for (const p of matchingPayouts) {
              const inv = investors.find((i) => i.id === p.investor_id);
              const prop = proposals.find((pr) => pr.id === p.proposal_id);
              const key = p.proposal_id || p.investor_id;
              if (!investorMap.has(key)) {
                investorMap.set(key, {
                  key,
                  investorName: inv?.full_name || 'Investor',
                  proposalNo: prop?.proposal_no || '—',
                  paidCount: 0,
                  leftTotal: 0,
                  items: [],
                });
              }
              const grp = investorMap.get(key)!;
              grp.items.push(p);
              if (p.status === 'paid') grp.paidCount += 1;
              else {
                grp.leftTotal += Number(p.amount || 0);
                if (!grp.nextDue || p.due_date < grp.nextDue.due_date) grp.nextDue = p;
              }
            }
            const groupedInvestors = Array.from(investorMap.values()).sort((a, b) =>
              (a.nextDue?.due_date || '9999-12-31').localeCompare(b.nextDue?.due_date || '9999-12-31')
            );

            const activeFlatList =
              paymentSub === 'month'
                ? monthDueList
                : paymentSub === 'due'
                ? allDueList
                : paidList;

            return (
              <View style={{ gap: layout.gridGap }}>
                {/* Compact Action Summary Strip */}
                {showMobilePayouts && (
                  <View style={{ flexDirection: 'row', gap: 8 }}>
                    <View style={[styles.detailBox, { flex: 1, paddingVertical: 10 }]}>
                      <Text style={{ fontSize: 10, fontWeight: '800', color: NGZ_THEME.roseInk }}>OVERDUE / DUE NOW</Text>
                      <Text style={{ fontSize: 14, fontWeight: '900', color: NGZ_THEME.ink }}>{formatLKR(overdueTotal, true)}</Text>
                    </View>
                    <View style={[styles.detailBox, { flex: 1, paddingVertical: 10 }]}>
                      <Text style={{ fontSize: 10, fontWeight: '800', color: NGZ_THEME.forest }}>{mobileCalMonth} DUE</Text>
                      <Text style={{ fontSize: 14, fontWeight: '900', color: NGZ_THEME.forest }}>
                        {monthDueList.length} ({formatLKR(monthDueList.reduce((s, p) => s + Number(p.amount || 0), 0), true)})
                      </Text>
                    </View>
                  </View>
                )}

                <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap' }}>
                  {([
                    ...(showMobilePayouts
                      ? [
                          { id: 'month' as const, label: `Month (${monthDueList.length})` },
                          { id: 'by_investor' as const, label: `By Investor (${groupedInvestors.length})` },
                          { id: 'due' as const, label: `All Due (${allDueList.length})` },
                          { id: 'paid' as const, label: `Paid (${paidList.length})` },
                        ]
                      : []),
                    ...(showMobileComms ? [{ id: 'commissions' as const, label: 'Commissions' }] : []),
                  ]).map((sub) => (
                    <TouchableOpacity
                      key={sub.id}
                      onPress={() => {
                        setPaymentSub(sub.id);
                        setMobilePayLimit(25);
                      }}
                      style={[styles.filterChip, paymentSub === sub.id && styles.filterChipActive]}
                    >
                      <Text style={[styles.filterChipText, paymentSub === sub.id && { color: NGZ_THEME.lime }]}>
                        {sub.label}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </View>

                {showMobilePayouts && paymentSub === 'month' && (
                  <View style={[styles.detailBox, styles.rowBetween, { paddingVertical: 8 }]}>
                    <TouchableOpacity
                      onPress={() => shiftMobileMonth(-1)}
                      style={{ paddingHorizontal: 12, paddingVertical: 6, borderRadius: 10, backgroundColor: NGZ_THEME.creamAlt }}
                    >
                      <Text style={{ fontWeight: '800', color: NGZ_THEME.ink }}>← Prev</Text>
                    </TouchableOpacity>
                    <Text style={{ fontWeight: '900', fontSize: 13.5, color: NGZ_THEME.forest }}>
                      {mobileCalMonth} Schedule
                    </Text>
                    <TouchableOpacity
                      onPress={() => shiftMobileMonth(1)}
                      style={{ paddingHorizontal: 12, paddingVertical: 6, borderRadius: 10, backgroundColor: NGZ_THEME.creamAlt }}
                    >
                      <Text style={{ fontWeight: '800', color: NGZ_THEME.ink }}>Next →</Text>
                    </TouchableOpacity>
                  </View>
                )}

                {showMobilePayouts && paymentSub === 'by_investor' ? (
                  <View style={{ gap: 10 }}>
                    {groupedInvestors.slice(0, mobilePayLimit).map((grp) => {
                      const isOpen = Boolean(expandedMobileProposalIds[grp.key]);
                      return (
                        <View key={grp.key} style={[styles.gridCard, { width: '100%', padding: layout.cardPad }]}>
                          <TouchableOpacity
                            onPress={() =>
                              setExpandedMobileProposalIds((prev) => ({ ...prev, [grp.key]: !prev[grp.key] }))
                            }
                            style={{ gap: 4 }}
                          >
                            <View style={styles.rowBetween}>
                              <Text style={styles.cardTitle}>{grp.investorName}</Text>
                              <Text style={{ fontSize: 11, fontWeight: '800', color: NGZ_THEME.forest }}>
                                {grp.paidCount}/{grp.items.length} Paid {isOpen ? '▲' : '▼'}
                              </Text>
                            </View>
                            <View style={styles.rowBetween}>
                              <Text style={styles.cardSub}>
                                {grp.proposalNo} • Next: {grp.nextDue ? `${grp.nextDue.due_date}` : 'Settled'}
                              </Text>
                              <Text style={{ fontSize: 12, fontWeight: '800', color: NGZ_THEME.amberInk }}>
                                Left: {formatLKR(grp.leftTotal, true)}
                              </Text>
                            </View>
                          </TouchableOpacity>
                          {isOpen && (
                            <View style={{ marginTop: 10, paddingTop: 10, borderTopWidth: 1, borderTopColor: NGZ_THEME.border, gap: 8 }}>
                              {grp.items.map((pay) => renderMobilePayoutCard(pay))}
                            </View>
                          )}
                        </View>
                      );
                    })}
                    {groupedInvestors.length > mobilePayLimit && (
                      <TouchableOpacity
                        onPress={() => setMobilePayLimit((n) => n + 25)}
                        style={[styles.filterChip, { alignSelf: 'center', paddingHorizontal: 20 }]}
                      >
                        <Text style={styles.filterChipText}>
                          Show More Investors ({groupedInvestors.length - mobilePayLimit} remaining)
                        </Text>
                      </TouchableOpacity>
                    )}
                    {groupedInvestors.length === 0 && (
                      <Text style={styles.cardSub}>No investor payout schedules match.</Text>
                    )}
                  </View>
                ) : showMobilePayouts && paymentSub !== 'commissions' ? (
                  <View style={{ gap: 10 }}>
                    <View style={styles.gridWrap}>
                      {activeFlatList.slice(0, mobilePayLimit).map((pay) => renderMobilePayoutCard(pay))}
                    </View>
                    {activeFlatList.length > mobilePayLimit && (
                      <TouchableOpacity
                        onPress={() => setMobilePayLimit((n) => n + 25)}
                        style={[styles.filterChip, { alignSelf: 'center', paddingHorizontal: 20 }]}
                      >
                        <Text style={styles.filterChipText}>
                          Load More ({activeFlatList.length - mobilePayLimit} remaining)
                        </Text>
                      </TouchableOpacity>
                    )}
                    {activeFlatList.length === 0 && (
                      <View style={styles.detailBox}>
                        <Text style={styles.cardSub}>
                          {paymentSub === 'month'
                            ? `No pending payouts due in ${mobileCalMonth}. Use Next → to browse upcoming months.`
                            : 'No matching payouts found.'}
                        </Text>
                      </View>
                    )}
                  </View>
                ) : (
                  <View style={styles.gridWrap}>
                    {scopedCommissions
                      .filter((c) => isMobileAdmin || canPerform(permissions, 'commissions', 'view_all') || canPerform(permissions, 'commissions', 'view_team') || c.staff_id === currentUser.id)
                      .map((c) => {
                        const staff = staffUsers.find((u) => u.id === c.staff_id);
                        return (
                          <View key={c.id} style={[styles.gridCard, cardWidthStyle, { padding: layout.cardPad }]}>
                            <View style={styles.rowBetween}>
                              <Text style={styles.cardTitle}>{staff?.full_name || c.tier_label}</Text>
                              <Text style={[styles.cardValue, { color: NGZ_THEME.forest }]}>{formatLKR(c.commission_amount)}</Text>
                            </View>
                            <View style={[styles.rowBetween, { marginTop: 4 }]}>
                              <Text style={styles.cardSub}>{c.tier_label} ({c.rate_pct}%)</Text>
                              {c.status !== 'paid' && canPerform(permissions, 'commissions', 'mark_paid') ? (
                                <TouchableOpacity
                                  onPress={() => void handlePayCommission(c.id)}
                                  style={{ backgroundColor: NGZ_THEME.forest, paddingHorizontal: 10, paddingVertical: 5, borderRadius: 10 }}
                                >
                                  <Text style={{ fontSize: 10.5, fontWeight: '800', color: NGZ_THEME.lime }}>Mark Paid</Text>
                                </TouchableOpacity>
                              ) : (
                                <Text style={{ fontSize: 10.5, fontWeight: '800', color: NGZ_THEME.emeraldInk, textTransform: 'uppercase' }}>
                                  {c.status}
                                </Text>
                              )}
                            </View>
                          </View>
                        );
                      })}
                  </View>
                )}
              </View>
            );
          })()}

          {/* TAB 5: ADMIN HUB */}
          {activeTab === 'admin' && (
            <View style={{ gap: layout.gridGap }}>
              {adminSub !== 'menu' && (
                <TouchableOpacity onPress={() => setAdminSub('menu')} style={[styles.filterChip, { alignSelf: 'flex-start' }]}>
                  <Text style={styles.filterChipText}>← Back to {isMobileAdmin ? 'Admin Hub' : 'Menu'}</Text>
                </TouchableOpacity>
              )}

              {adminSub === 'menu' && (
                <View style={styles.gridWrap}>
                  {[
                    ...(isMobileAdmin || canPerform(permissions, 'admin', 'manage_users') || canPerform(permissions, 'admin', 'manage_permissions')
                      ? [{ id: 'users' as const, title: 'Staff & User Accounts', sub: `${staffUsers.length} Staff • Create, Edit & Reset Passwords`, Icon: Users }]
                      : []),
                    ...(isMobileAdmin || canPerform(permissions, 'admin', 'manage_hierarchy')
                      ? [{ id: 'company' as const, title: 'Company Profile & Contacts', sub: 'Edit Company Mobile Numbers, Address & Email', Icon: Building2 }]
                      : []),
                    ...(isMobileNational || canPerform(permissions, 'projects', 'view')
                      ? [{ id: 'projects' as const, title: 'Projects & Plantations', sub: `${projects.length} Ventures • Allocate & Harvest`, Icon: Sprout }]
                      : []),
                    ...(isMobileNational || canPerform(permissions, 'expenses', 'view')
                      ? [{ id: 'expenses' as const, title: 'Expenses & Vouchers', sub: `${scopedExpenses.length} Vouchers • ${canPerform(permissions, 'expenses', 'approve') ? 'Record & Approve' : 'View / Submit'}`, Icon: Receipt }]
                      : []),
                    ...(isMobileAdmin || canPerform(permissions, 'admin', 'manage_hierarchy')
                      ? [{ id: 'territories' as const, title: 'Branches, Team & Plans', sub: `${branches.length} Branches • ${staffUsers.length} Staff • ${plans.length} Plans`, Icon: MapPin }]
                      : []),
                    { id: 'password' as const, title: 'Change My Password', sub: 'Update your login password securely', Icon: Lock },
                  ].map((item) => {
                    const MIcon = item.Icon;
                    return (
                      <TouchableOpacity
                        key={item.id}
                        onPress={() => setAdminSub(item.id)}
                        style={[styles.gridCard, cardWidthStyle, { padding: 16, gap: 8 }]}
                      >
                        <View style={{ width: 40, height: 40, borderRadius: 14, backgroundColor: NGZ_THEME.forest, alignItems: 'center', justifyContent: 'center' }}>
                          <MIcon size={20} color={NGZ_THEME.lime} />
                        </View>
                        <Text style={{ fontSize: 15, fontWeight: '800', color: NGZ_THEME.ink }}>{item.title}</Text>
                        <Text style={{ fontSize: 12, color: NGZ_THEME.muted }}>{item.sub}</Text>
                      </TouchableOpacity>
                    );
                  })}

                  <TouchableOpacity
                    onPress={() => void checkMobileDeltaUpdate(true)}
                    disabled={checkingUpdate}
                    style={[styles.gridCard, cardWidthStyle, { padding: 16, gap: 8, backgroundColor: NGZ_THEME.forest, borderColor: NGZ_THEME.canopy }]}
                  >
                    <View style={{ width: 40, height: 40, borderRadius: 14, backgroundColor: NGZ_THEME.lime, alignItems: 'center', justifyContent: 'center' }}>
                      <RefreshCw size={20} color={NGZ_THEME.forest} />
                    </View>
                    <Text style={{ fontSize: 15, fontWeight: '800', color: '#FFFFFF' }}>
                      {checkingUpdate ? 'Checking Updates...' : 'App Updates & Sync'}
                    </Text>
                    <Text style={{ fontSize: 12, color: '#D1E7D6' }}>
                      Check for latest Nova Green Zest app releases &amp; sync cloud records
                    </Text>
                  </TouchableOpacity>
                </View>
              )}

              {adminSub === 'password' && currentUser && (
                <View style={[styles.gridCard, { padding: 16, gap: 10 }]}>
                  <Text style={styles.sectionTitle}>Change My Password</Text>
                  <Text style={styles.cardSub}>
                    Signed in as {currentUser.full_name} ({currentUser.email})
                  </Text>
                  <TextInput
                    placeholder="New Password (min 6 characters)"
                    placeholderTextColor={NGZ_THEME.subtle}
                    secureTextEntry
                    value={myNewPw}
                    onChangeText={setMyNewPw}
                    style={styles.input}
                  />
                  <TextInput
                    placeholder="Confirm New Password"
                    placeholderTextColor={NGZ_THEME.subtle}
                    secureTextEntry
                    value={myConfirmPw}
                    onChangeText={setMyConfirmPw}
                    style={styles.input}
                  />
                  <TouchableOpacity
                    disabled={savingMyPw}
                    onPress={async () => {
                      const pw = myNewPw.trim();
                      if (pw.length < 6) {
                        Alert.alert('Weak Password', 'New password must be at least 6 characters.');
                        return;
                      }
                      if (pw !== myConfirmPw.trim()) {
                        Alert.alert('Mismatch', 'New password and confirmation do not match.');
                        return;
                      }
                      setSavingMyPw(true);
                      try {
                        const { error } = await supabaseMobile.auth.updateUser({ password: pw });
                        if (error) throw new Error(error.message);
                        setMyNewPw('');
                        setMyConfirmPw('');
                        Alert.alert('Password Updated', 'Your login password has been changed successfully.');
                        setAdminSub('menu');
                      } catch (err) {
                        Alert.alert('Update Failed', err instanceof Error ? err.message : 'Unable to update password');
                      } finally {
                        setSavingMyPw(false);
                      }
                    }}
                    style={[styles.primaryBtn, { paddingVertical: 13 }, savingMyPw && { opacity: 0.6 }]}
                  >
                    <Text style={styles.primaryBtnText}>
                      {savingMyPw ? 'Updating Password...' : 'Update My Password'}
                    </Text>
                  </TouchableOpacity>
                </View>
              )}

              {adminSub === 'users' && (isMobileAdmin || canPerform(permissions, 'admin', 'manage_users') || canPerform(permissions, 'admin', 'manage_permissions')) && currentUser && (
                <MobileUsersManagerPanel
                  currentUser={currentUser}
                  staffUsers={staffUsers}
                  branches={branches}
                  onRefresh={async () => {
                    await loadLiveCloud(currentUser.id);
                  }}
                  onDeleteUser={(u) =>
                    handleAdminDelete(
                      'employee',
                      u.id,
                      `${u.full_name} (${u.email})`,
                      'This staff account will be deactivated/removed from active access.'
                    )
                  }
                />
              )}

              {adminSub === 'company' && (isMobileAdmin || canPerform(permissions, 'admin', 'manage_hierarchy')) && currentUser && (
                <MobileCompanyProfilePanel currentUser={currentUser} />
              )}

              {adminSub === 'projects' && (isMobileNational || canPerform(permissions, 'projects', 'view')) && (
                <View style={styles.gridWrap}>
                  {projects.map((prj) => {
                    const funded = allocations.filter((a) => a.project_id === prj.id).reduce((s, a) => s + Number(a.amount || 0), 0);
                    const rev = revenues.filter((r) => r.project_id === prj.id).reduce((s, r) => s + Number(r.amount || 0), 0);
                    const pExp = expenses.filter((e) => e.project_id === prj.id && e.status === 'approved').reduce((s, e) => s + Number(e.amount || 0), 0);
                    return (
                      <View key={prj.id} style={[styles.gridCard, cardWidthStyle, { padding: layout.cardPad, gap: 6 }]}>
                        <View style={styles.rowBetween}>
                          <Text style={{ fontSize: 10.5, fontWeight: '800', color: NGZ_THEME.forest }}>{prj.project_code} • {prj.category}</Text>
                          <Text style={{ fontSize: 10.5, fontWeight: '800', color: NGZ_THEME.muted, textTransform: 'uppercase' }}>{prj.status}</Text>
                        </View>
                        <Text style={styles.cardTitle}>{prj.name}</Text>
                        <Text style={styles.cardSub}>
                          Funded: {formatLKR(funded, true)} / {formatLKR(prj.target_capital, true)} • Rev: {formatLKR(rev, true)} • Cost: {formatLKR(pExp, true)}
                        </Text>
                        <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap', marginTop: 4 }}>
                          {canPerform(permissions, 'projects', 'allocate_capital') && (
                            <TouchableOpacity
                              onPress={() => setProjModalState({ project: prj, mode: 'allocate' })}
                              style={{ backgroundColor: NGZ_THEME.forest, paddingHorizontal: 10, paddingVertical: 6, borderRadius: 10 }}
                            >
                              <Text style={{ fontSize: 11, fontWeight: '800', color: NGZ_THEME.lime }}>+ Allocate</Text>
                            </TouchableOpacity>
                          )}
                          {canPerform(permissions, 'projects', 'record_income') && (
                            <TouchableOpacity
                              onPress={() => setProjModalState({ project: prj, mode: 'revenue' })}
                              style={{ backgroundColor: NGZ_THEME.lime, paddingHorizontal: 10, paddingVertical: 6, borderRadius: 10 }}
                            >
                              <Text style={{ fontSize: 11, fontWeight: '800', color: NGZ_THEME.forest }}>+ Harvest</Text>
                            </TouchableOpacity>
                          )}
                          {canPerform(permissions, 'expenses', 'create_project') && (
                            <TouchableOpacity
                              onPress={() => setProjModalState({ project: prj, mode: 'expense' })}
                              style={{ backgroundColor: NGZ_THEME.creamAlt, paddingHorizontal: 10, paddingVertical: 6, borderRadius: 10 }}
                            >
                              <Text style={{ fontSize: 11, fontWeight: '800', color: NGZ_THEME.ink }}>+ Cost</Text>
                            </TouchableOpacity>
                          )}
                          {isAdminDelete && (
                            <TouchableOpacity
                              disabled={actionBusy}
                              onPress={() =>
                                handleAdminDelete(
                                  'project',
                                  prj.id,
                                  `Project ${prj.name}`,
                                  'Allocations and harvest revenues logged to this project will be removed.'
                                )
                              }
                              style={{
                                flexDirection: 'row',
                                alignItems: 'center',
                                gap: 4,
                                backgroundColor: NGZ_THEME.roseBg,
                                paddingHorizontal: 10,
                                paddingVertical: 6,
                                borderRadius: 10,
                              }}
                            >
                              <Trash2 size={12} color={NGZ_THEME.roseInk} />
                              <Text style={{ fontSize: 11, fontWeight: '800', color: NGZ_THEME.roseInk }}>Delete</Text>
                            </TouchableOpacity>
                          )}
                        </View>
                      </View>
                    );
                  })}
                </View>
              )}

              {adminSub === 'expenses' && (
                <View style={{ gap: layout.gridGap }}>
                  <View style={styles.rowBetween}>
                    <Text style={[styles.sectionTitle, { fontSize: layout.titleFont }]}>Expenses ({scopedExpenses.length})</Text>
                    {(isMobileAdmin ||
                      canPerform(permissions, 'expenses', 'create_general') ||
                      canPerform(permissions, 'expenses', 'create_project') ||
                      (hierarchyScope.scopedBranches.length > 0 && canPerform(permissions, 'expenses', 'create_branch'))) && (
                      <TouchableOpacity onPress={() => setShowAddExpense(true)} style={styles.limePillBtn}>
                        <Plus size={14} color={NGZ_THEME.forest} />
                        <Text style={styles.limePillText}>Add Expense</Text>
                      </TouchableOpacity>
                    )}
                  </View>
                  <View style={styles.gridWrap}>
                    {scopedExpenses.slice(0, 50).map((e) => (
                      <View key={e.id} style={[styles.gridCard, cardWidthStyle, { padding: layout.cardPad }]}>
                        <View style={styles.rowBetween}>
                          <Text style={styles.cardTitle}>{e.title}</Text>
                          <Text style={[styles.cardValue, { color: NGZ_THEME.roseInk }]}>{formatLKR(e.amount)}</Text>
                        </View>
                        <View style={[styles.rowBetween, { marginTop: 4, flexWrap: 'wrap', gap: 6 }]}>
                          <Text style={styles.cardSub}>{e.scope.toUpperCase()} • {e.expense_date}</Text>
                          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                            {e.receipt_b2_file_name && (
                              <TouchableOpacity
                                onPress={() => void openMobileDocumentUrl(e.receipt_b2_file_name!)}
                                style={{ backgroundColor: NGZ_THEME.creamAlt, paddingHorizontal: 9, paddingVertical: 5, borderRadius: 10 }}
                              >
                                <Text style={{ fontSize: 10.5, fontWeight: '800', color: NGZ_THEME.forest }}>View Receipt</Text>
                              </TouchableOpacity>
                            )}
                            {e.status === 'pending' && canPerform(permissions, 'expenses', 'approve') ? (
                              <TouchableOpacity
                                onPress={() => void handleApproveExpense(e.id)}
                                style={{ backgroundColor: NGZ_THEME.forest, paddingHorizontal: 10, paddingVertical: 5, borderRadius: 10 }}
                              >
                                <Text style={{ fontSize: 10.5, fontWeight: '800', color: NGZ_THEME.lime }}>Approve</Text>
                              </TouchableOpacity>
                            ) : (
                              <Text style={{ fontSize: 10.5, fontWeight: '800', color: e.status === 'approved' ? NGZ_THEME.emeraldInk : NGZ_THEME.amberInk, textTransform: 'uppercase' }}>
                                {e.status}
                              </Text>
                            )}
                          </View>
                        </View>
                      </View>
                    ))}
                  </View>
                </View>
              )}

              {adminSub === 'territories' && (isMobileAdmin || canPerform(permissions, 'admin', 'manage_hierarchy')) && (
                <View style={{ gap: 14 }}>
                  <Text style={[styles.sectionTitle, { fontSize: layout.titleFont }]}>Branches ({branches.length})</Text>
                  <View style={styles.gridWrap}>
                    {branches.map((b) => (
                      <View key={b.id} style={[styles.gridCard, cardWidthStyle, { padding: layout.cardPad }]}>
                        <View style={styles.rowBetween}>
                          <Text style={styles.cardTitle}>{b.name}</Text>
                          <Text style={{ fontSize: 11, fontWeight: '800', color: NGZ_THEME.forest }}>{b.code}</Text>
                        </View>
                        <Text style={styles.cardSub}>{b.address || b.district_code || 'Sri Lanka'} • Target {formatLKR(b.monthly_target, true)}</Text>
                      </View>
                    ))}
                  </View>

                  <Text style={[styles.sectionTitle, { fontSize: layout.titleFont, marginTop: 4 }]}>Employees / Team ({staffUsers.length})</Text>
                  <View style={styles.gridWrap}>
                    {staffUsers.map((u) => {
                      const ub = branches.find((b) => b.id === u.branch_id);
                      const ur = regions.find((r) => r.id === u.region_id);
                      const uz = zones.find((z) => z.id === u.zone_id);
                      return (
                        <View key={u.id} style={[styles.gridCard, cardWidthStyle, { padding: layout.cardPad, gap: 6 }]}>
                          <View style={styles.rowBetween}>
                            <View style={{ flex: 1, paddingRight: 8 }}>
                              <Text style={styles.cardTitle}>{u.full_name}</Text>
                              <Text style={styles.cardSub}>{ROLE_LABELS[u.role]} • {u.employee_code || u.email}</Text>
                              <Text style={styles.cardSub}>{ub?.name || ur?.name || uz?.name || 'Head Office'}</Text>
                            </View>
                            {isAdminDelete && u.id !== currentUser?.id && (
                              <TouchableOpacity
                                disabled={actionBusy}
                                onPress={() =>
                                  handleAdminDelete(
                                    'employee',
                                    u.id,
                                    `Employee ${u.full_name}`,
                                    'Their login account and commission ledger entries will be removed. Proposals created by them are preserved under Head Office.'
                                  )
                                }
                                style={{
                                  flexDirection: 'row',
                                  alignItems: 'center',
                                  gap: 4,
                                  backgroundColor: NGZ_THEME.roseBg,
                                  paddingHorizontal: 10,
                                  paddingVertical: 6,
                                  borderRadius: 10,
                                }}
                              >
                                <Trash2 size={12} color={NGZ_THEME.roseInk} />
                                <Text style={{ fontSize: 11, fontWeight: '800', color: NGZ_THEME.roseInk }}>Delete</Text>
                              </TouchableOpacity>
                            )}
                          </View>
                        </View>
                      );
                    })}
                  </View>

                  <Text style={[styles.sectionTitle, { fontSize: layout.titleFont, marginTop: 4 }]}>Investment Plans ({plans.length})</Text>
                  <View style={styles.gridWrap}>
                    {plans.map((pl) => (
                      <View key={pl.id} style={[styles.gridCard, cardWidthStyle, { padding: layout.cardPad, gap: 6 }]}>
                        <View style={styles.rowBetween}>
                          <View style={{ flex: 1, paddingRight: 8 }}>
                            <Text style={styles.cardTitle}>{pl.name}</Text>
                            <Text style={styles.cardSub}>
                              {pl.code} • {pl.annual_interest_rate}% p.a. • {pl.default_tenure_months}M
                            </Text>
                            <Text style={styles.cardSub}>
                              Commissions: BDO {pl.bdo_commission_pct}% • BM {pl.bm_commission_pct}% • RM {pl.rm_commission_pct}% • ZM {pl.zm_commission_pct}%
                            </Text>
                          </View>
                          {isAdminDelete && (
                            <TouchableOpacity
                              disabled={actionBusy}
                              onPress={() =>
                                handleAdminDelete(
                                  'plan',
                                  pl.id,
                                  `Plan ${pl.name}`,
                                  'Existing deals using this plan will remain intact as Custom Mutually Agreed terms.'
                                )
                              }
                              style={{
                                flexDirection: 'row',
                                alignItems: 'center',
                                gap: 4,
                                backgroundColor: NGZ_THEME.roseBg,
                                paddingHorizontal: 10,
                                paddingVertical: 6,
                                borderRadius: 10,
                              }}
                            >
                              <Trash2 size={12} color={NGZ_THEME.roseInk} />
                              <Text style={{ fontSize: 11, fontWeight: '800', color: NGZ_THEME.roseInk }}>Delete</Text>
                            </TouchableOpacity>
                          )}
                        </View>
                      </View>
                    ))}
                  </View>
                </View>
              )}
            </View>
          )}
        </Animated.View>
      </ScrollView>
      )}

      {/* Modern Floating Native Android Bottom Navigation Dock (Phones & Tablets Portrait/Landscape!) */}
      <View style={styles.dockOuter}>
        <View style={[styles.dockBar, { maxWidth: layout.isTablet ? 640 : 540 }]}>
          {navItems.map(({ id, label, Icon, badge }) => {
            const active = activeTab === id;
            return (
              <TouchableOpacity
                key={id}
                onPress={() => switchTab(id)}
                style={[styles.dockBtn, active && styles.dockBtnActive]}
              >
                <Icon size={layout.iconNav} color={active ? NGZ_THEME.forest : '#D1E7D6'} />
                <Text style={[styles.dockLabel, active && { color: NGZ_THEME.forest, fontWeight: '800' }]} numberOfLines={1}>
                  {label}
                </Text>
                {Boolean(badge && badge > 0) && (
                  <View style={styles.dockBadge}>
                    <Text style={{ fontSize: 9, color: '#FFFFFF', fontWeight: '800' }}>{badge}</Text>
                  </View>
                )}
              </TouchableOpacity>
            );
          })}
        </View>
      </View>

      {/* REMINDERS SHEET MODAL */}
      <Modal visible={showRemindersSheet} animationType="fade" transparent>
        <View style={styles.modalBackdrop}>
          <View style={[styles.modalCard, { maxWidth: layout.modalMaxWidth, maxHeight: '82%' }]}>
            <View style={styles.modalHead}>
              <Text style={{ color: '#FFFFFF', fontWeight: '800', fontSize: 15 }}>Reminders &amp; Admin Notifications</Text>
              <TouchableOpacity onPress={() => setShowRemindersSheet(false)}>
                <X size={20} color="#FFFFFF" />
              </TouchableOpacity>
            </View>
            <ScrollView contentContainerStyle={{ padding: 16, gap: 10 }}>
              {reminders.overdue.map((pay) => {
                const inv = investors.find((i) => i.id === pay.investor_id);
                return (
                  <TouchableOpacity
                    key={pay.id}
                    onPress={() => {
                      setShowRemindersSheet(false);
                      switchTab('payments');
                      setActivePayTarget(pay);
                    }}
                    style={[styles.detailBox, { borderColor: '#FECDD3', backgroundColor: NGZ_THEME.roseBg }]}
                  >
                    <Text style={{ fontWeight: '800', color: NGZ_THEME.roseInk }}>OVERDUE PAYOUT • {formatLKR(pay.amount)}</Text>
                    <Text style={{ fontSize: 12, color: NGZ_THEME.ink }}>{inv?.full_name || 'Investor'} • Due {pay.due_date}</Text>
                  </TouchableOpacity>
                );
              })}
              {reminders.dueSoon.map((pay) => {
                const inv = investors.find((i) => i.id === pay.investor_id);
                return (
                  <TouchableOpacity
                    key={pay.id}
                    onPress={() => {
                      setShowRemindersSheet(false);
                      switchTab('payments');
                      setActivePayTarget(pay);
                    }}
                    style={[styles.detailBox, { borderColor: '#FDE68A', backgroundColor: NGZ_THEME.amberBg }]}
                  >
                    <Text style={{ fontWeight: '800', color: NGZ_THEME.amberInk }}>DUE SOON • {formatLKR(pay.amount)}</Text>
                    <Text style={{ fontSize: 12, color: NGZ_THEME.ink }}>{inv?.full_name || 'Investor'} • Due {pay.due_date}</Text>
                  </TouchableOpacity>
                );
              })}
              {reminders.returnedForMe.map((p) => (
                <TouchableOpacity
                  key={`ret-${p.id}`}
                  onPress={() => {
                    setShowRemindersSheet(false);
                    setSelectedProposal(p);
                  }}
                  style={[styles.detailBox, { borderColor: '#FDE68A', backgroundColor: NGZ_THEME.amberBg }]}
                >
                  <Text style={{ fontWeight: '800', color: NGZ_THEME.amberInk }}>RE-DO NEEDED • {p.proposal_no}</Text>
                  <Text style={{ fontSize: 12, color: NGZ_THEME.ink }}>
                    {p.return_remarks || 'Returned for correction — tap to fix & resubmit'}
                  </Text>
                </TouchableOpacity>
              ))}
              {reminders.recentRejectedForMe.map((p) => {
                const isTerm = (p.return_remarks || '').startsWith('[TERMINATED]');
                return (
                  <TouchableOpacity
                    key={`rej-${p.id}`}
                    onPress={() => {
                      setShowRemindersSheet(false);
                      setSelectedProposal(p);
                    }}
                    style={[styles.detailBox, { borderColor: '#FECDD3', backgroundColor: NGZ_THEME.roseBg }]}
                  >
                    <Text style={{ fontWeight: '800', color: NGZ_THEME.roseInk }}>
                      {isTerm ? 'REFUNDED / TERMINATED' : 'REJECTED'} • {p.proposal_no}
                    </Text>
                    <Text style={{ fontSize: 12, color: NGZ_THEME.ink }}>
                      {p.return_remarks || 'Tap to view details'}
                    </Text>
                  </TouchableOpacity>
                );
              })}
              {reminders.isAdminApprover &&
                reminders.pendingProposals.map((p) => (
                  <TouchableOpacity
                    key={p.id}
                    onPress={() => {
                      setShowRemindersSheet(false);
                      setSelectedProposal(p);
                    }}
                    style={[styles.detailBox, { backgroundColor: NGZ_THEME.limeSoft }]}
                  >
                    <Text style={{ fontWeight: '800', color: NGZ_THEME.forest }}>APPROVAL NEEDED • {p.proposal_no}</Text>
                    <Text style={{ fontSize: 12, color: NGZ_THEME.ink }}>{formatLKR(p.principal_amount)} • Tap to approve</Text>
                  </TouchableOpacity>
                ))}
              {reminders.totalCount === 0 && (
                <View style={{ padding: 24, alignItems: 'center' }}>
                  <CheckCircle2 size={28} color={NGZ_THEME.forest} />
                  <Text style={{ marginTop: 8, fontWeight: '700', color: NGZ_THEME.muted }}>All caught up!</Text>
                </View>
              )}
            </ScrollView>
          </View>
        </View>
      </Modal>

      {/* PROPOSAL REVIEW & ADMIN APPROVAL MODAL */}
      <Modal visible={Boolean(selectedProposal)} animationType="fade" transparent>
        <View style={[styles.modalBackdrop, { padding: layout.isTablet ? 16 : 8 }]}>
          <View
            style={[
              styles.modalCard,
              {
                maxWidth: layout.modalMaxWidth,
                maxHeight: layout.isTablet ? '92%' : '95%',
                borderRadius: layout.isTablet ? 26 : 18,
              },
            ]}
          >
            {selectedProposal && (
              <>
                <View
                  style={[
                    styles.modalHead,
                    { paddingHorizontal: layout.isTablet ? 18 : 14, paddingVertical: layout.isTablet ? 15 : 12 },
                  ]}
                >
                  <View style={{ flex: 1 }}>
                    <Text style={{ color: '#FFFFFF', fontWeight: '800', fontSize: 15 }}>{selectedProposal.proposal_no}</Text>
                    <Text style={{ color: NGZ_THEME.lime, fontSize: 11, fontWeight: '800', textTransform: 'uppercase' }}>
                      {selectedProposal.status.replace('_', ' ')}
                    </Text>
                  </View>
                  <TouchableOpacity
                    onPress={() => {
                      setSelectedProposal(null);
                      setApprovalSignedPhoto(null);
                    }}
                    style={{ padding: 4 }}
                  >
                    <X size={20} color="#FFFFFF" />
                  </TouchableOpacity>
                </View>

                <ScrollView contentContainerStyle={{ padding: layout.isTablet ? 16 : 12, gap: 10 }}>
                  {(() => {
                    const inv = investors.find((i) => i.id === selectedProposal.investor_id);
                    const isAdminUser = canPerform(permissions, 'proposals', 'approve_admin');
                    const isApprovedDeal = selectedProposal.status === 'approved';
                    const isSealedMobileDoc = (name: string) =>
                      name.startsWith('[ADMIN_SEALED_PROPOSAL]') || name.startsWith('[ADMIN_SEALED_AGREEMENT]');
                    const isPropOrAgrMobileDoc = (docType: string, name: string) =>
                      docType === 'signed_agreement' ||
                      name.startsWith('[SIGNED_PROPOSAL]') ||
                      name.startsWith('[ZM_RM_SIGNED_PROPOSAL]') ||
                      name.startsWith('[INVESTOR_SIGNED_PROPOSAL]') ||
                      name.startsWith('[INVESTOR_SIGNED_AGREEMENT]') ||
                      isSealedMobileDoc(name);

                    const propDocs = investorDocuments.filter((d) => {
                      if (
                        !(d.investor_id === selectedProposal.investor_id || d.proposal_id === selectedProposal.id) ||
                        d.file_name.startsWith('[PAYOUT_RECEIPT:')
                      ) {
                        return false;
                      }
                      if (isApprovedDeal && !isAdminUser && isPropOrAgrMobileDoc(d.doc_type, d.file_name)) {
                        return isSealedMobileDoc(d.file_name);
                      }
                      return true;
                    });
                    const docLabelFor = (rawType: string, rawName: string) => {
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
                      const map: Record<string, string> = {
                        nic_front: 'NIC Front',
                        nic_back: 'NIC Back',
                        passport: 'Passport',
                        photo: 'Investor Photo',
                        billing_proof: 'Billing Proof',
                        signed_agreement: 'Signed Agreement',
                        other: 'Supporting Document',
                      };
                      return map[rawType] || rawType.replace(/_/g, ' ');
                    };
                    const canAct = canApproveProposal(selectedProposal);
                    const canReject =
                      (isMobileAdmin || canPerform(permissions, 'proposals', 'approve_admin')) &&
                      canAct &&
                      selectedProposal.status !== 'approved' &&
                      selectedProposal.status !== 'rejected' &&
                      canPerform(permissions, 'proposals', 'reject');
                    const chosenPlan = plans.find((pl) => pl.id === selectedProposal.plan_id);
                    const propBranch = branches.find((b) => b.id === selectedProposal.branch_id);
                    const propBdo = staffUsers.find((u) => u.id === selectedProposal.bdo_id);
                    const invNominees = investorNominees.filter((n) => n.investor_id === selectedProposal.investor_id);
                    const displayNominees: MobileNomineeRow[] =
                      invNominees.length > 0
                        ? invNominees
                        : inv?.nominee_name
                        ? [
                            {
                              full_name: inv.nominee_name,
                              nic_or_dob: (inv as unknown as { nominee_nic?: string | null }).nominee_nic || null,
                              relationship: inv.nominee_relationship || null,
                              phone: inv.nominee_phone || null,
                            },
                          ]
                        : [];
                    const invExt = inv as unknown as {
                      dob?: string | null;
                      occupation?: string | null;
                      bank_account_holder?: string | null;
                    };
                    const parsedReturn = parseReturnRemarksWithDocs(selectedProposal.return_remarks);
                    return (
                      <>
                        {selectedProposal.return_remarks ? (
                          <View
                            style={[
                              styles.detailBox,
                              {
                                backgroundColor:
                                  selectedProposal.status === 'returned' ? NGZ_THEME.amberBg : NGZ_THEME.roseBg,
                                borderColor:
                                  selectedProposal.status === 'returned' ? '#FDE68A' : '#FECDD3',
                                gap: 6,
                              },
                            ]}
                          >
                            <Text
                              style={{
                                fontWeight: '800',
                                fontSize: 12,
                                color:
                                  selectedProposal.status === 'returned' ? NGZ_THEME.amberInk : NGZ_THEME.roseInk,
                              }}
                            >
                              {selectedProposal.status === 'returned'
                                ? 'RETURNED FOR RE-DO'
                                : (selectedProposal.return_remarks || '').startsWith('[TERMINATED]')
                                ? 'AGREEMENT TERMINATED / REFUNDED'
                                : 'PROPOSAL REJECTED'}
                            </Text>
                            {parsedReturn.flaggedDocs.length > 0 && (
                              <View style={{ gap: 4 }}>
                                <Text style={{ fontSize: 11.5, fontWeight: '800', color: NGZ_THEME.amberInk }}>
                                  Flagged Documents ({parsedReturn.flaggedDocs.length}):
                                </Text>
                                {parsedReturn.flaggedDocs.map((fd, idx) => (
                                  <Text key={`${fd.docName}-${idx}`} style={{ fontSize: 12, color: NGZ_THEME.ink }}>
                                    • <Text style={{ fontWeight: '800' }}>{fd.docName}</Text> — {fd.reason}
                                  </Text>
                                ))}
                              </View>
                            )}
                            {Boolean(parsedReturn.generalRemarks) && (
                              <Text style={{ fontSize: 12.5, color: NGZ_THEME.ink }}>
                                {parsedReturn.generalRemarks}
                              </Text>
                            )}
                          </View>
                        ) : null}

                        {/* Complete Investor, Nominee, Bank & Chosen Plan Summary (Visible to Admin, ZM/RM & BDO) */}
                        <View style={[styles.detailBox, { gap: 6 }]}>
                          <Text style={styles.detailHeading}>01. Proposer &amp; Chosen Plan</Text>
                          <Text style={{ fontWeight: '900', fontSize: 15, color: NGZ_THEME.ink }}>
                            {inv?.full_name || 'Investor'} ({inv?.nic_or_passport || 'N/A'})
                          </Text>
                          <Text style={styles.cardSub}>
                            DOB: {invExt?.dob || '—'} • Occupation: {invExt?.occupation || '—'}
                          </Text>
                          <Text style={styles.cardSub}>
                            Phone: {inv?.phone || '—'}{inv?.email ? ` • ${inv.email}` : ''}
                          </Text>
                          <Text style={styles.cardSub}>Address: {inv?.residential_address || '—'}</Text>

                          <View style={{ height: 1, backgroundColor: NGZ_THEME.border, marginVertical: 4 }} />
                          <Text style={{ fontWeight: '800', fontSize: 11.5, color: NGZ_THEME.forest }}>
                            CHOSEN PLAN: {chosenPlan?.name || 'Short Term Crop Cultivation'}
                          </Text>
                          <Text style={{ fontWeight: '900', fontSize: 20, color: NGZ_THEME.forest }}>
                            {formatLKR(selectedProposal.principal_amount)}
                          </Text>
                          <Text style={styles.cardSub}>
                            {selectedProposal.annual_interest_rate}% p.a. • {selectedProposal.tenure_months} Months • Payout: {selectedProposal.payout_frequency.replace(/_/g, ' ').toUpperCase()}
                          </Text>
                          <Text style={styles.cardSub}>
                            Branch: {propBranch?.name || 'Head Office'} • BDO: {propBdo?.full_name || '—'}
                          </Text>

                          <View style={{ height: 1, backgroundColor: NGZ_THEME.border, marginVertical: 4 }} />
                          <Text style={{ fontWeight: '800', fontSize: 11.5, color: NGZ_THEME.forest }}>
                            02. NOMINEE DETAILS ({displayNominees.length})
                          </Text>
                          {displayNominees.length === 0 ? (
                            <Text style={styles.cardSub}>No nominee recorded.</Text>
                          ) : (
                            displayNominees.map((nm, idx) => (
                              <Text key={`${nm.full_name}-${idx}`} style={styles.cardSub}>
                                • <Text style={{ fontWeight: '700', color: NGZ_THEME.ink }}>{nm.full_name}</Text> ({nm.relationship || 'Nominee'}) • NIC/DOB: {nm.nic_or_dob || '—'}{nm.phone ? ` • ${nm.phone}` : ''}
                              </Text>
                            ))
                          )}

                          <View style={{ height: 1, backgroundColor: NGZ_THEME.border, marginVertical: 4 }} />
                          <Text style={{ fontWeight: '800', fontSize: 11.5, color: NGZ_THEME.forest }}>
                            04. BANK DETAILS
                          </Text>
                          <Text style={styles.cardSub}>
                            Holder: <Text style={{ fontWeight: '700', color: NGZ_THEME.ink }}>{invExt?.bank_account_holder || inv?.full_name || '—'}</Text>
                          </Text>
                          <Text style={styles.cardSub}>
                            Bank: {inv?.bank_name || '—'} ({inv?.bank_branch || '—'}) • A/C: <Text style={{ fontWeight: '800', color: NGZ_THEME.ink }}>{inv?.bank_account_no || '—'}</Text>
                          </Text>
                        </View>

                        {/* Pre-Sign Proposal & Agreement Print / Save as PDF (For BDO, ZM/RM & Admin) */}
                        <View style={[styles.detailBox, { backgroundColor: '#F0FDF4', borderColor: '#BBF7D0', gap: 8 }]}>
                          <Text style={[styles.detailHeading, { color: NGZ_THEME.forest }]}>
                            Pre-Sign Documents &amp; Digital Signatures
                          </Text>
                          <Text style={{ fontSize: 11.5, color: NGZ_THEME.muted, lineHeight: 16 }}>
                            Tap to draw signatures (auto-uploaded straight to Admin &amp; embedded on Pre-Sign PDFs), or print blank &amp; sign on paper.
                          </Text>
                          <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap' }}>
                            {(
                              [
                                { role: 'investorSvg' as const, label: 'Sign Investor', title: 'Investor / Proposer Signature' },
                                { role: 'bdoSvg' as const, label: 'Sign BDO', title: 'BDO Signature' },
                                { role: 'managerSvg' as const, label: 'Sign Manager', title: 'Manager (BM / RM / ZM) Signature' },
                              ]
                            ).map((s) => {
                              const sigXml = drawnSigsByProposal[selectedProposal.id]?.[s.role];
                              const hasSig = Boolean(sigXml);
                              return (
                                <TouchableOpacity
                                  key={s.role}
                                  onPress={() =>
                                    setSigPadTarget({
                                      proposalId: selectedProposal.id,
                                      role: s.role,
                                      title: s.title,
                                    })
                                  }
                                  style={{
                                    flexGrow: 1,
                                    minWidth: layout.isTablet ? 110 : '30%',
                                    backgroundColor: hasSig ? '#DCFCE7' : '#FFFFFF',
                                    borderWidth: 1,
                                    borderColor: hasSig ? '#16A34A' : '#86EFAC',
                                    borderRadius: 10,
                                    paddingVertical: 8,
                                    paddingHorizontal: 8,
                                    alignItems: 'center',
                                    gap: 5,
                                  }}
                                >
                                  <Text numberOfLines={1} style={{ fontSize: 11, fontWeight: '800', color: NGZ_THEME.forest }}>
                                    {hasSig ? `✓ ${s.label}` : `✍ ${s.label}`}
                                  </Text>
                                  {sigXml && (
                                    <View
                                      style={{
                                        width: '100%',
                                        height: 36,
                                        backgroundColor: '#FFFFFF',
                                        borderRadius: 6,
                                        borderWidth: 1,
                                        borderColor: '#BBF7D0',
                                        padding: 2,
                                        overflow: 'hidden',
                                      }}
                                    >
                                      <SvgXml xml={normalizeSvgForNativePreview(sigXml)} width="100%" height="100%" />
                                    </View>
                                  )}
                                </TouchableOpacity>
                              );
                            })}
                          </View>
                          <View style={{ flexDirection: layout.width < 410 ? 'column' : 'row', gap: 8 }}>
                            <TouchableOpacity
                              onPress={() => void printPreSignDocument('proposal', selectedProposal)}
                              style={{
                                flex: layout.width < 410 ? undefined : 1,
                                backgroundColor: NGZ_THEME.forest,
                                borderRadius: 12,
                                paddingVertical: 11,
                                paddingHorizontal: 10,
                                alignItems: 'center',
                              }}
                            >
                              <Text numberOfLines={1} style={{ color: NGZ_THEME.lime, fontWeight: '900', fontSize: 12 }}>
                                Pre-Sign Proposal (PDF)
                              </Text>
                            </TouchableOpacity>
                            <TouchableOpacity
                              onPress={() => void printPreSignDocument('agreement', selectedProposal)}
                              style={{
                                flex: layout.width < 410 ? undefined : 1,
                                backgroundColor: '#FFFFFF',
                                borderWidth: 1.5,
                                borderColor: NGZ_THEME.forest,
                                borderRadius: 12,
                                paddingVertical: 11,
                                paddingHorizontal: 10,
                                alignItems: 'center',
                              }}
                            >
                              <Text numberOfLines={1} style={{ color: NGZ_THEME.forest, fontWeight: '900', fontSize: 12 }}>
                                Pre-Sign Agreement (PDF)
                              </Text>
                            </TouchableOpacity>
                          </View>
                        </View>

                        {/* Uploaded KYC & Scanned Agreements List */}
                        <View style={styles.detailBox}>
                          <Text style={styles.detailHeading}>KYC, Signatures &amp; Agreement Vault ({propDocs.length})</Text>
                          {propDocs.length === 0 ? (
                            <Text style={styles.cardSub}>No KYC or agreement files uploaded yet.</Text>
                          ) : (
                            <View style={{ gap: 8, marginTop: 4 }}>
                              {propDocs.map((d) => {
                                const label = docLabelFor(d.doc_type, d.file_name);
                                const cleanFile = d.file_name.replace(
                                  /^\[(ADMIN_SEALED_PROPOSAL|ADMIN_SEALED_AGREEMENT|ZM_RM_SIGNED_PROPOSAL|INVESTOR_SIGNED_PROPOSAL|INVESTOR_SIGNED_AGREEMENT|SIGNED_PROPOSAL|SIGNATURE_INVESTOR|SIGNATURE_BDO|SIGNATURE_MANAGER|DRIVING_LICENSE|SIGNATURE)\]\s*/i,
                                  ''
                                );
                                const isPdf = d.mime_type === 'application/pdf' || /\.pdf$/i.test(d.file_name);
                                const isSvg = d.mime_type === 'image/svg+xml' || /\.svg(\?|$)/i.test(d.file_name);
                                const thumbUrl = docThumbUrls[d.b2_file_name];
                                const svgXml = docSvgXmls[d.b2_file_name];
                                return (
                                  <TouchableOpacity
                                    key={d.id}
                                    onPress={() =>
                                      void openMobileDocumentUrl(
                                        d.b2_file_name,
                                        `${label} — ${selectedProposal.proposal_no}`,
                                        cleanFile,
                                        d.mime_type || undefined
                                      )
                                    }
                                    style={{
                                      flexDirection: 'row',
                                      alignItems: 'center',
                                      justifyContent: 'space-between',
                                      backgroundColor: '#FFFFFF',
                                      borderWidth: 1,
                                      borderColor: NGZ_THEME.border,
                                      borderRadius: 12,
                                      paddingHorizontal: 10,
                                      paddingVertical: 8,
                                      gap: 8,
                                    }}
                                  >
                                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1, minWidth: 0 }}>
                                      {isSvg && svgXml ? (
                                        <View
                                          style={{
                                            width: 60,
                                            height: 44,
                                            borderRadius: 8,
                                            backgroundColor: '#FFFFFF',
                                            borderWidth: 1,
                                            borderColor: '#BBF7D0',
                                            padding: 2,
                                            overflow: 'hidden',
                                          }}
                                        >
                                          <SvgXml xml={normalizeSvgForNativePreview(svgXml)} width="100%" height="100%" />
                                        </View>
                                      ) : !isPdf && !isSvg && thumbUrl ? (
                                        <Image
                                          source={{ uri: thumbUrl }}
                                          style={{ width: 44, height: 44, borderRadius: 8, backgroundColor: NGZ_THEME.creamAlt }}
                                          resizeMode="cover"
                                        />
                                      ) : (
                                        <View
                                          style={{
                                            width: 44,
                                            height: 44,
                                            borderRadius: 8,
                                            backgroundColor: isPdf ? NGZ_THEME.roseBg : isSvg ? '#ECFDF5' : NGZ_THEME.creamAlt,
                                            alignItems: 'center',
                                            justifyContent: 'center',
                                          }}
                                        >
                                          {isSvg ? (
                                            <CheckCircle2 size={20} color="#16A34A" />
                                          ) : (
                                            <FileText size={20} color={isPdf ? NGZ_THEME.roseInk : NGZ_THEME.forest} />
                                          )}
                                        </View>
                                      )}
                                      <View style={{ flex: 1, minWidth: 0 }}>
                                        <Text numberOfLines={1} style={{ fontSize: 12.5, fontWeight: '800', color: NGZ_THEME.forest }}>
                                          {label}
                                        </Text>
                                        <Text numberOfLines={1} style={{ fontSize: 11, color: NGZ_THEME.muted }}>
                                          {cleanFile}
                                        </Text>
                                      </View>
                                    </View>
                                    <Text style={{ fontSize: 11, fontWeight: '800', color: NGZ_THEME.forest }}>VIEW →</Text>
                                  </TouchableOpacity>
                                );
                              })}
                            </View>
                          )}

                          {isApprovedDeal && !isAdminUser && !propDocs.some((d) => isSealedMobileDoc(d.file_name)) && (
                            <Text style={{ fontSize: 11, fontWeight: '700', color: NGZ_THEME.amberInk, marginTop: 6 }}>
                              Awaiting Admin Approved &amp; Sealed Proposal / Agreement copy.
                            </Text>
                          )}

                          {(isAdminUser || !isApprovedDeal) && (
                            <View style={{ gap: 8, marginTop: 8 }}>
                              <TextInput
                                placeholder="Custom document name (optional, e.g. Signed Page 1)"
                                placeholderTextColor={NGZ_THEME.subtle}
                                value={detailDocCustomName}
                                onChangeText={setDetailDocCustomName}
                                style={[styles.input, { paddingVertical: 8, fontSize: 12 }]}
                              />

                              <View style={{ gap: 4 }}>
                                <Text style={{ fontSize: 10.5, fontWeight: '800', color: NGZ_THEME.forest }}>
                                  {isAdminUser ? 'ADMIN SEALED AGREEMENT' : 'INVESTOR-SIGNED AGREEMENT'}
                                </Text>
                                <View style={{ flexDirection: 'row', gap: 8 }}>
                                  <TouchableOpacity
                                    disabled={attachingProposalDoc}
                                    onPress={() =>
                                      void pickProposalAgreementPhoto(
                                        true,
                                        selectedProposal,
                                        isAdminUser ? '[ADMIN_SEALED_AGREEMENT]' : '[INVESTOR_SIGNED_AGREEMENT]'
                                      )
                                    }
                                    style={{
                                      flex: 1,
                                      flexDirection: 'row',
                                      alignItems: 'center',
                                      justifyContent: 'center',
                                      gap: 6,
                                      backgroundColor: NGZ_THEME.forest,
                                      borderRadius: 10,
                                      paddingVertical: 10,
                                    }}
                                  >
                                    <Camera size={14} color={NGZ_THEME.lime} />
                                    <Text style={{ fontSize: 11.5, fontWeight: '800', color: NGZ_THEME.lime }}>
                                      {attachingProposalDoc ? 'Uploading...' : 'Camera'}
                                    </Text>
                                  </TouchableOpacity>
                                  <TouchableOpacity
                                    disabled={attachingProposalDoc}
                                    onPress={() =>
                                      void pickProposalAgreementPhoto(
                                        false,
                                        selectedProposal,
                                        isAdminUser ? '[ADMIN_SEALED_AGREEMENT]' : '[INVESTOR_SIGNED_AGREEMENT]'
                                      )
                                    }
                                    style={{
                                      flex: 1,
                                      flexDirection: 'row',
                                      alignItems: 'center',
                                      justifyContent: 'center',
                                      gap: 6,
                                      backgroundColor: NGZ_THEME.creamAlt,
                                      borderWidth: 1,
                                      borderColor: NGZ_THEME.border,
                                      borderRadius: 10,
                                      paddingVertical: 10,
                                    }}
                                  >
                                    <Upload size={14} color={NGZ_THEME.forest} />
                                    <Text style={{ fontSize: 11.5, fontWeight: '700', color: NGZ_THEME.ink }}>Gallery</Text>
                                  </TouchableOpacity>
                                </View>
                              </View>

                              <View style={{ gap: 4 }}>
                                <Text style={{ fontSize: 10.5, fontWeight: '800', color: '#15803D' }}>
                                  {isAdminUser ? 'ADMIN SEALED PROPOSAL' : 'INVESTOR-SIGNED PROPOSAL'}
                                </Text>
                                <View style={{ flexDirection: 'row', gap: 8 }}>
                                  <TouchableOpacity
                                    disabled={attachingProposalDoc}
                                    onPress={() =>
                                      void pickProposalAgreementPhoto(
                                        true,
                                        selectedProposal,
                                        isAdminUser ? '[ADMIN_SEALED_PROPOSAL]' : '[INVESTOR_SIGNED_PROPOSAL]'
                                      )
                                    }
                                    style={{
                                      flex: 1,
                                      flexDirection: 'row',
                                      alignItems: 'center',
                                      justifyContent: 'center',
                                      gap: 6,
                                      backgroundColor: '#15803D',
                                      borderRadius: 10,
                                      paddingVertical: 10,
                                    }}
                                  >
                                    <Camera size={14} color="#FFFFFF" />
                                    <Text style={{ fontSize: 11.5, fontWeight: '800', color: '#FFFFFF' }}>
                                      {attachingProposalDoc ? 'Uploading...' : 'Camera'}
                                    </Text>
                                  </TouchableOpacity>
                                  <TouchableOpacity
                                    disabled={attachingProposalDoc}
                                    onPress={() =>
                                      void pickProposalAgreementPhoto(
                                        false,
                                        selectedProposal,
                                        isAdminUser ? '[ADMIN_SEALED_PROPOSAL]' : '[INVESTOR_SIGNED_PROPOSAL]'
                                      )
                                    }
                                    style={{
                                      flex: 1,
                                      flexDirection: 'row',
                                      alignItems: 'center',
                                      justifyContent: 'center',
                                      gap: 6,
                                      backgroundColor: '#ECFDF5',
                                      borderWidth: 1,
                                      borderColor: '#86EFAC',
                                      borderRadius: 10,
                                      paddingVertical: 10,
                                    }}
                                  >
                                    <Upload size={14} color="#15803D" />
                                    <Text style={{ fontSize: 11.5, fontWeight: '700', color: '#14532D' }}>Gallery</Text>
                                  </TouchableOpacity>
                                </View>
                              </View>

                              {!isAdminUser && (
                                <View style={{ gap: 4 }}>
                                  <Text style={{ fontSize: 10.5, fontWeight: '800', color: '#B45309' }}>
                                    ZM / RM SIGNED PROPOSAL
                                  </Text>
                                  <View style={{ flexDirection: 'row', gap: 8 }}>
                                    <TouchableOpacity
                                      disabled={attachingProposalDoc}
                                      onPress={() =>
                                        void pickProposalAgreementPhoto(true, selectedProposal, '[ZM_RM_SIGNED_PROPOSAL]')
                                      }
                                      style={{
                                        flex: 1,
                                        flexDirection: 'row',
                                        alignItems: 'center',
                                        justifyContent: 'center',
                                        gap: 6,
                                        backgroundColor: '#D97706',
                                        borderRadius: 10,
                                        paddingVertical: 10,
                                      }}
                                    >
                                      <Camera size={14} color="#FFFFFF" />
                                      <Text style={{ fontSize: 11.5, fontWeight: '800', color: '#FFFFFF' }}>
                                        {attachingProposalDoc ? 'Uploading...' : 'Camera'}
                                      </Text>
                                    </TouchableOpacity>
                                    <TouchableOpacity
                                      disabled={attachingProposalDoc}
                                      onPress={() =>
                                        void pickProposalAgreementPhoto(false, selectedProposal, '[ZM_RM_SIGNED_PROPOSAL]')
                                      }
                                      style={{
                                        flex: 1,
                                        flexDirection: 'row',
                                        alignItems: 'center',
                                        justifyContent: 'center',
                                        gap: 6,
                                        backgroundColor: '#FEF3C7',
                                        borderWidth: 1,
                                        borderColor: '#FDE68A',
                                        borderRadius: 10,
                                        paddingVertical: 10,
                                      }}
                                    >
                                      <Upload size={14} color="#92400E" />
                                      <Text style={{ fontSize: 11.5, fontWeight: '700', color: '#92400E' }}>Gallery</Text>
                                    </TouchableOpacity>
                                  </View>
                                </View>
                              )}
                            </View>
                          )}
                        </View>

                        {selectedProposal.status === 'approved' && (() => {
                          const recs = paymentsMap[selectedProposal.id] || [];
                          const capPaid = recs
                            .filter((x) => x.paymentKind === 'investment_capital')
                            .reduce((s, x) => s + Number(x.amount || 0), 0);
                          const handoverTotal = recs
                            .filter((x) => x.paymentKind === 'capital_handover')
                            .reduce((s, x) => s + Number(x.amount || 0), 0);
                          const due = Math.max(0, Number(selectedProposal.principal_amount || 0) - capPaid);
                          const canRecordMobPay =
                            isAdminUser || canPerform(permissions, 'payouts', 'mark_paid');
                          const agrNo = resolveProposalAgreementNo(selectedProposal, agreementMap);

                          const handleSaveMobileCapitalPay = async () => {
                            const amt = Number(mobilePayAmount);
                            if (!Number.isFinite(amt) || amt <= 0) {
                              Alert.alert('Invalid Amount', 'Please enter a valid positive payment amount.');
                              return;
                            }
                            if (!currentUser) return;
                            setMobilePayBusy(true);
                            try {
                              const { data: latestRow } = await supabaseMobile
                                .from('system_settings')
                                .select('value')
                                .eq('key', 'proposal_payments_map')
                                .maybeSingle();
                              const liveMap =
                                latestRow?.value && typeof latestRow.value === 'object'
                                  ? ({ ...(latestRow.value as Record<string, typeof recs>) })
                                  : { ...paymentsMap };
                              const existing = Array.isArray(liveMap[selectedProposal.id]) ? liveMap[selectedProposal.id] : [];
                              const totalCount = Object.values(liveMap).reduce(
                                (s, arr) => s + (Array.isArray(arr) ? arr.length : 0),
                                0
                              );
                              const yy = String(new Date().getFullYear()).slice(-2);
                              const kindCode = mobilePayKind === 'capital_handover' ? 'H' : 'R';
                              const receiptNo = `NGZ${yy}${kindCode}${String(totalCount + 1).padStart(7, '0')}`;
                              const newRec = {
                                id: `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
                                receiptNo,
                                proposalId: selectedProposal.id,
                                agreementNo: agrNo,
                                amount: amt,
                                paymentMethod: mobilePayMethod,
                                referenceNo: mobilePayRef.trim() || null,
                                paidAt: new Date().toISOString(),
                                receivedBy: currentUser.full_name,
                                receivedById: currentUser.id,
                                notes: mobilePayNotes.trim() || null,
                                paymentKind: mobilePayKind,
                              };
                              const nextList = [...existing, newRec];
                              const nextMap = { ...liveMap, [selectedProposal.id]: nextList };
                              const { error: upErr } = await supabaseMobile
                                .from('system_settings')
                                .upsert({ key: 'proposal_payments_map', value: nextMap });
                              if (upErr) throw new Error(upErr.message);

                              setPaymentsMap(nextMap);
                              setMobilePayOpen(false);
                              setMobilePayRef('');
                              setMobilePayNotes('');

                              if (mobilePaySendSms && inv?.phone) {
                                const newPaid = capPaid + (mobilePayKind === 'investment_capital' ? amt : 0);
                                const newDue = Math.max(0, Number(selectedProposal.principal_amount || 0) - newPaid);
                                const smsText =
                                  mobilePayKind === 'capital_handover'
                                    ? `Nova Green Zest: Capital Handover of ${formatLKR(amt)} for Agreement ${agrNo} (Receipt ${receiptNo}) has been disbursed. Thank you.`
                                    : `Nova Green Zest: Received ${formatLKR(amt)} for Agreement ${agrNo} (Receipt ${receiptNo}). Total Paid: ${formatLKR(newPaid)}. Balance Due: ${formatLKR(newDue)}. Thank you.`;
                                void sendMobileDirectSms({
                                  sessionToken,
                                  triggerEvent: 'benefit_paid',
                                  templateId: 'custom',
                                  recipients: [{ phone: inv.phone, name: inv.full_name }],
                                  customText: smsText,
                                  triggeredBy: currentUser.full_name,
                                  actorId: currentUser.id,
                                  actorRole: currentUser.role,
                                  entityId: selectedProposal.id,
                                  isAutoTrigger: false,
                                });
                              }
                              Alert.alert(
                                'Receipt Saved',
                                `Recorded ${receiptNo}${mobilePaySendSms ? ' and notified investor.' : ' (SMS skipped).'}`
                              );
                            } catch (err) {
                              Alert.alert('Error', err instanceof Error ? err.message : 'Unable to save payment');
                            } finally {
                              setMobilePayBusy(false);
                            }
                          };

                          return (
                            <View style={styles.detailBox}>
                              <Text style={styles.detailHeading}>Capital Payments &amp; Handover ({recs.length})</Text>
                              <Text style={{ fontSize: 12, fontWeight: '700', color: NGZ_THEME.ink }}>
                                Paid: {formatLKR(capPaid)} / {formatLKR(selectedProposal.principal_amount)} • Balance Due:{' '}
                                <Text style={{ color: due > 0.01 ? NGZ_THEME.roseInk : NGZ_THEME.emeraldInk }}>
                                  {formatLKR(due)}
                                </Text>
                              </Text>
                              {handoverTotal > 0 && (
                                <Text style={{ fontSize: 11.5, fontWeight: '700', color: NGZ_THEME.emeraldInk }}>
                                  Capital Handed Over: {formatLKR(handoverTotal)}
                                </Text>
                              )}

                              {canRecordMobPay && (
                                <View style={{ flexDirection: 'row', gap: 8, marginTop: 8 }}>
                                  <TouchableOpacity
                                    onPress={() => {
                                      setMobilePayKind('investment_capital');
                                      setMobilePayAmount(String(due > 0 ? due : selectedProposal.principal_amount));
                                      setMobilePayOpen((v) => !v || mobilePayKind !== 'investment_capital');
                                    }}
                                    style={{ flex: 1, backgroundColor: NGZ_THEME.forest, borderRadius: 10, paddingVertical: 8, alignItems: 'center' }}
                                  >
                                    <Text style={{ color: NGZ_THEME.lime, fontWeight: '800', fontSize: 11 }}>+ Record Payment</Text>
                                  </TouchableOpacity>
                                  <TouchableOpacity
                                    onPress={() => {
                                      setMobilePayKind('capital_handover');
                                      setMobilePayAmount(String(capPaid || selectedProposal.principal_amount));
                                      setMobilePayOpen((v) => !v || mobilePayKind !== 'capital_handover');
                                    }}
                                    style={{ flex: 1, backgroundColor: NGZ_THEME.creamAlt, borderWidth: 1, borderColor: NGZ_THEME.border, borderRadius: 10, paddingVertical: 8, alignItems: 'center' }}
                                  >
                                    <Text style={{ color: NGZ_THEME.forest, fontWeight: '800', fontSize: 11 }}>+ Capital Handover</Text>
                                  </TouchableOpacity>
                                </View>
                              )}

                              {mobilePayOpen && canRecordMobPay && (
                                <View style={{ marginTop: 8, padding: 10, borderRadius: 10, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: NGZ_THEME.border, gap: 6 }}>
                                  <Text style={{ fontSize: 11, fontWeight: '800', color: NGZ_THEME.forest }}>
                                    {mobilePayKind === 'capital_handover' ? 'Record Capital Handover' : 'Record Investment Payment (Full / Partial)'}
                                  </Text>
                                  <TextInput
                                    placeholder="Amount (LKR) *"
                                    placeholderTextColor={NGZ_THEME.subtle}
                                    keyboardType="numeric"
                                    value={mobilePayAmount}
                                    onChangeText={setMobilePayAmount}
                                    style={[styles.input, { paddingVertical: 7, fontSize: 12 }]}
                                  />
                                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                                    {(['Cash', 'Bank Transfer', 'Cheque', 'Other'] as const).map((m) => (
                                      <TouchableOpacity
                                        key={m}
                                        onPress={() => setMobilePayMethod(m)}
                                        style={[styles.filterChip, mobilePayMethod === m && styles.filterChipActive]}
                                      >
                                        <Text style={[styles.filterChipText, mobilePayMethod === m && { color: NGZ_THEME.lime }]}>{m}</Text>
                                      </TouchableOpacity>
                                    ))}
                                  </View>
                                  <TextInput
                                    placeholder="Bank / Cheque Ref (Optional)"
                                    placeholderTextColor={NGZ_THEME.subtle}
                                    value={mobilePayRef}
                                    onChangeText={setMobilePayRef}
                                    style={[styles.input, { paddingVertical: 7, fontSize: 12 }]}
                                  />
                                  <TextInput
                                    placeholder="Notes (e.g. Half Payment / Final Balance)"
                                    placeholderTextColor={NGZ_THEME.subtle}
                                    value={mobilePayNotes}
                                    onChangeText={setMobilePayNotes}
                                    style={[styles.input, { paddingVertical: 7, fontSize: 12 }]}
                                  />
                                  <TouchableOpacity
                                    onPress={() => setMobilePaySendSms((v) => !v)}
                                    style={{
                                      flexDirection: 'row',
                                      alignItems: 'center',
                                      gap: 8,
                                      backgroundColor: mobilePaySendSms ? '#ECFDF5' : '#FFFBEB',
                                      borderWidth: 1,
                                      borderColor: mobilePaySendSms ? '#86EFAC' : '#FDE68A',
                                      borderRadius: 10,
                                      paddingHorizontal: 10,
                                      paddingVertical: 7,
                                    }}
                                  >
                                    <Text style={{ fontSize: 14, fontWeight: '900', color: mobilePaySendSms ? NGZ_THEME.forest : NGZ_THEME.amberInk }}>
                                      {mobilePaySendSms ? '☑' : '☐'}
                                    </Text>
                                    <Text style={{ flex: 1, fontSize: 11.5, fontWeight: '700', color: NGZ_THEME.ink }}>
                                      Send SMS Receipt to Investor (uncheck for historical deals)
                                    </Text>
                                  </TouchableOpacity>
                                  <TouchableOpacity
                                    disabled={mobilePayBusy}
                                    onPress={() => void handleSaveMobileCapitalPay()}
                                    style={{ backgroundColor: NGZ_THEME.forest, borderRadius: 10, paddingVertical: 9, alignItems: 'center' }}
                                  >
                                    <Text style={{ color: NGZ_THEME.lime, fontWeight: '800', fontSize: 12 }}>
                                      {mobilePayBusy
                                        ? mobilePaySendSms
                                          ? 'Saving & Sending SMS...'
                                          : 'Saving...'
                                        : mobilePaySendSms
                                        ? 'Save Payment & Send SMS'
                                        : 'Save Payment (No SMS)'}
                                    </Text>
                                  </TouchableOpacity>
                                </View>
                              )}

                              {recs.map((r, rIdx) => (
                                <View
                                  key={r.id}
                                  style={{
                                    marginTop: 6,
                                    padding: 8,
                                    borderRadius: 8,
                                    backgroundColor: '#FFFFFF',
                                    borderWidth: 1,
                                    borderColor: NGZ_THEME.border,
                                    flexDirection: 'row',
                                    alignItems: 'center',
                                    justifyContent: 'space-between',
                                    gap: 8,
                                  }}
                                >
                                  <View style={{ flex: 1 }}>
                                    <Text style={{ fontSize: 11.5, fontWeight: '800', color: NGZ_THEME.forest }}>
                                      {r.receiptNo} • {r.paymentKind === 'capital_handover' ? 'Capital Handover' : 'Investment Payment'} — {formatLKR(r.amount)}
                                    </Text>
                                    <Text style={{ fontSize: 10.5, color: NGZ_THEME.muted }}>
                                      {r.paidAt.slice(0, 10)} • Paid via {r.paymentMethod}
                                      {r.referenceNo ? ` (${r.referenceNo})` : ''}
                                    </Text>
                                  </View>
                                  <TouchableOpacity
                                    onPress={() => void printOfficialReceipt(r, rIdx, recs, selectedProposal)}
                                    style={{
                                      backgroundColor: NGZ_THEME.forest,
                                      paddingHorizontal: 10,
                                      paddingVertical: 6,
                                      borderRadius: 8,
                                    }}
                                  >
                                    <Text style={{ fontSize: 10.5, fontWeight: '800', color: NGZ_THEME.lime }}>
                                      Receipt PDF
                                    </Text>
                                  </TouchableOpacity>
                                </View>
                              ))}
                            </View>
                          );
                        })()}

                        {/* Submitted By & Commission Eligibility (Admin customizable on approval) */}
                        {mobileCommResolution && (() => {
                          const isAdminApprovingNow =
                            canAct &&
                            selectedProposal.status !== 'approved' &&
                            canPerform(permissions, 'proposals', 'approve_admin');
                          const principal = Number(selectedProposal.principal_amount || 0);
                          const awardedRows = commissions.filter((c) => c.proposal_id === selectedProposal.id);
                          const totalSelectedPct = mobileCommAllocations
                            .filter((c) => c.include && c.staffId && Number(c.ratePct) > 0)
                            .reduce((s, c) => s + Number(c.ratePct || 0), 0);
                          const totalSelectedAmt = mobileCommAllocations
                            .filter((c) => c.include && c.staffId && Number(c.ratePct) > 0)
                            .reduce((s, c) => s + Math.round(((principal * Number(c.ratePct || 0)) / 100) * 100) / 100, 0);
                          const activeStaff = staffUsers.filter((u) => u.is_active !== false);
                          const expectedRoleForTier = (tier: CommissionTierKey) =>
                            tier === 'bdo'
                              ? 'bdo'
                              : tier === 'bm'
                              ? 'branch_manager'
                              : tier === 'rm'
                              ? 'regional_manager'
                              : 'zonal_manager';

                          return (
                            <View style={styles.detailBox}>
                              <View style={styles.rowBetween}>
                                <Text style={styles.detailHeading}>Submitted By &amp; Commissions</Text>
                                {isAdminApprovingNow && (
                                  <TouchableOpacity
                                    onPress={() => {
                                      setExpandedCommTierPicker(null);
                                      setMobileCommAllocations(mobileCommResolution.tiers);
                                    }}
                                    style={{
                                      backgroundColor: NGZ_THEME.creamAlt,
                                      paddingHorizontal: 8,
                                      paddingVertical: 4,
                                      borderRadius: 8,
                                      borderWidth: 1,
                                      borderColor: NGZ_THEME.border,
                                    }}
                                  >
                                    <Text style={{ fontSize: 10.5, fontWeight: '800', color: NGZ_THEME.forest }}>Reset</Text>
                                  </TouchableOpacity>
                                )}
                              </View>

                              <Text style={{ fontSize: 12.5, fontWeight: '700', color: NGZ_THEME.ink }}>
                                Originated by:{' '}
                                {mobileCommResolution.submitter
                                  ? `${mobileCommResolution.submitter.full_name} (${ROLE_LABELS[mobileCommResolution.submitter.role]})`
                                  : 'Unknown Submitter'}
                              </Text>
                              <Text style={styles.cardSub}>
                                Branch: {mobileCommResolution.branch?.name || 'Unassigned'} • Region: {mobileCommResolution.region?.name || 'Unassigned'} • Zone: {mobileCommResolution.zone?.name || 'Unassigned'}
                              </Text>

                              {selectedProposal.status === 'approved' ? (
                                awardedRows.length === 0 ? (
                                  <Text style={[styles.cardSub, { marginTop: 4, fontStyle: 'italic' }]}>
                                    Approved with 0% commissions awarded (excluded by Admin).
                                  </Text>
                                ) : (
                                  <View style={{ gap: 6, marginTop: 6 }}>
                                    {awardedRows.map((c) => {
                                      const rec = staffUsers.find((u) => u.id === c.staff_id);
                                      return (
                                        <View
                                          key={c.id}
                                          style={{
                                            flexDirection: 'row',
                                            justifyContent: 'space-between',
                                            alignItems: 'center',
                                            backgroundColor: '#FFFFFF',
                                            borderRadius: 10,
                                            borderWidth: 1,
                                            borderColor: NGZ_THEME.border,
                                            paddingHorizontal: 10,
                                            paddingVertical: 7,
                                          }}
                                        >
                                          <View style={{ flex: 1 }}>
                                            <Text style={{ fontSize: 12, fontWeight: '800', color: NGZ_THEME.ink }}>
                                              {rec?.full_name || 'Staff Member'}
                                            </Text>
                                            <Text style={{ fontSize: 10.5, color: NGZ_THEME.muted }}>
                                              {ROLE_LABELS[c.staff_role as keyof typeof ROLE_LABELS] || c.staff_role} • {c.rate_pct}%
                                            </Text>
                                          </View>
                                          <Text style={{ fontSize: 12, fontWeight: '900', color: NGZ_THEME.forest }}>
                                            {formatLKR(c.commission_amount)}
                                          </Text>
                                        </View>
                                      );
                                    })}
                                  </View>
                                )
                              ) : isAdminApprovingNow ? (
                                <View style={{ gap: 8, marginTop: 6 }}>
                                  <Text style={{ fontSize: 11, color: NGZ_THEME.muted }}>
                                    Defaults match the submitter role (e.g. BM proposals skip BDO). Tap Include/Skip, change staff, or edit % before approving.
                                  </Text>
                                  {mobileCommAllocations.map((row, idx) => {
                                    const rowAmt =
                                      row.include && row.staffId && Number(row.ratePct) > 0
                                        ? Math.round(((principal * Number(row.ratePct)) / 100) * 100) / 100
                                        : 0;
                                    const preferredRole = expectedRoleForTier(row.tier);
                                    const sortedCandidates = [
                                      ...activeStaff.filter((u) => u.role === preferredRole),
                                      ...activeStaff.filter((u) => u.role !== preferredRole),
                                    ];
                                    const pickerOpen = expandedCommTierPicker === row.tier;

                                    return (
                                      <View
                                        key={row.tier}
                                        style={{
                                          backgroundColor: row.include ? '#FFFFFF' : NGZ_THEME.creamAlt,
                                          borderWidth: 1,
                                          borderColor: row.include ? NGZ_THEME.forest : NGZ_THEME.border,
                                          borderRadius: 12,
                                          padding: 10,
                                          gap: 6,
                                          opacity: row.include ? 1 : 0.82,
                                        }}
                                      >
                                        <View style={styles.rowBetween}>
                                          <View style={{ flex: 1, paddingRight: 8 }}>
                                            <Text style={{ fontSize: 12, fontWeight: '800', color: NGZ_THEME.ink }}>
                                              {row.tierLabel}
                                            </Text>
                                            <Text style={{ fontSize: 10.5, color: NGZ_THEME.muted }}>{row.note}</Text>
                                          </View>
                                          <TouchableOpacity
                                            onPress={() =>
                                              setMobileCommAllocations((prev) =>
                                                prev.map((item, i) =>
                                                  i === idx ? { ...item, include: !item.include } : item
                                                )
                                              )
                                            }
                                            style={{
                                              backgroundColor: row.include ? NGZ_THEME.forest : NGZ_THEME.roseBg,
                                              paddingHorizontal: 10,
                                              paddingVertical: 5,
                                              borderRadius: 99,
                                            }}
                                          >
                                            <Text
                                              style={{
                                                fontSize: 10.5,
                                                fontWeight: '800',
                                                color: row.include ? NGZ_THEME.lime : NGZ_THEME.roseInk,
                                              }}
                                            >
                                              {row.include ? 'INCLUDED ✓' : 'EXCLUDED ✕'}
                                            </Text>
                                          </TouchableOpacity>
                                        </View>

                                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                                          <TouchableOpacity
                                            onPress={() =>
                                              setExpandedCommTierPicker((prev) => (prev === row.tier ? null : row.tier))
                                            }
                                            style={{
                                              flex: 1,
                                              backgroundColor: NGZ_THEME.cream,
                                              borderWidth: 1,
                                              borderColor: NGZ_THEME.border,
                                              borderRadius: 9,
                                              paddingHorizontal: 9,
                                              paddingVertical: 7,
                                            }}
                                          >
                                            <Text numberOfLines={1} style={{ fontSize: 11.5, fontWeight: '700', color: NGZ_THEME.ink }}>
                                              {row.staffName} {pickerOpen ? '▲' : '▼'}
                                            </Text>
                                          </TouchableOpacity>
                                          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                                            <TextInput
                                              keyboardType="decimal-pad"
                                              editable={row.include}
                                              value={String(row.ratePct)}
                                              onChangeText={(txt) => {
                                                const parsed = Math.max(0, Number(txt.replace(/[^0-9.]/g, '') || 0));
                                                setMobileCommAllocations((prev) =>
                                                  prev.map((item, i) =>
                                                    i === idx ? { ...item, ratePct: parsed } : item
                                                  )
                                                );
                                              }}
                                              style={{
                                                width: 54,
                                                backgroundColor: '#FFFFFF',
                                                borderWidth: 1,
                                                borderColor: NGZ_THEME.border,
                                                borderRadius: 9,
                                                paddingHorizontal: 8,
                                                paddingVertical: 5,
                                                fontSize: 12,
                                                fontWeight: '800',
                                                textAlign: 'right',
                                                color: NGZ_THEME.ink,
                                              }}
                                            />
                                            <Text style={{ fontSize: 11.5, fontWeight: '800', color: NGZ_THEME.muted }}>%</Text>
                                          </View>
                                          <Text style={{ fontSize: 11.5, fontWeight: '900', color: NGZ_THEME.forest, minWidth: 74, textAlign: 'right' }}>
                                            {row.include && row.staffId ? formatLKR(rowAmt) : 'Rs. 0'}
                                          </Text>
                                        </View>

                                        {pickerOpen && (
                                          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 4 }}>
                                            <TouchableOpacity
                                              onPress={() => {
                                                setMobileCommAllocations((prev) =>
                                                  prev.map((item, i) =>
                                                    i === idx
                                                      ? { ...item, staffId: null, staffName: 'Unassigned', staffRole: null, include: false }
                                                      : item
                                                  )
                                                );
                                                setExpandedCommTierPicker(null);
                                              }}
                                              style={{
                                                paddingHorizontal: 9,
                                                paddingVertical: 5,
                                                borderRadius: 8,
                                                backgroundColor: NGZ_THEME.roseBg,
                                              }}
                                            >
                                              <Text style={{ fontSize: 10.5, fontWeight: '800', color: NGZ_THEME.roseInk }}>
                                                Unassigned (Skip)
                                              </Text>
                                            </TouchableOpacity>
                                            {sortedCandidates.slice(0, 12).map((u) => (
                                              <TouchableOpacity
                                                key={u.id}
                                                onPress={() => {
                                                  setMobileCommAllocations((prev) =>
                                                    prev.map((item, i) =>
                                                      i === idx
                                                        ? {
                                                            ...item,
                                                            staffId: u.id,
                                                            staffName: u.full_name,
                                                            staffRole: u.role,
                                                            include: true,
                                                          }
                                                        : item
                                                    )
                                                  );
                                                  setExpandedCommTierPicker(null);
                                                }}
                                                style={{
                                                  paddingHorizontal: 9,
                                                  paddingVertical: 5,
                                                  borderRadius: 8,
                                                  backgroundColor:
                                                    row.staffId === u.id ? NGZ_THEME.forest : NGZ_THEME.creamAlt,
                                                  borderWidth: 1,
                                                  borderColor: NGZ_THEME.border,
                                                }}
                                              >
                                                <Text
                                                  style={{
                                                    fontSize: 10.5,
                                                    fontWeight: '700',
                                                    color: row.staffId === u.id ? NGZ_THEME.lime : NGZ_THEME.ink,
                                                  }}
                                                >
                                                  {u.full_name} ({ROLE_LABELS[u.role].split(' ')[0]})
                                                </Text>
                                              </TouchableOpacity>
                                            ))}
                                          </View>
                                        )}
                                      </View>
                                    );
                                  })}
                                  <View
                                    style={{
                                      flexDirection: 'row',
                                      justifyContent: 'space-between',
                                      paddingTop: 6,
                                      borderTopWidth: 1,
                                      borderTopColor: NGZ_THEME.border,
                                    }}
                                  >
                                    <Text style={{ fontSize: 11.5, fontWeight: '800', color: NGZ_THEME.forest }}>
                                      Total Comm: {totalSelectedPct.toFixed(1)}% ({formatLKR(totalSelectedAmt)})
                                    </Text>
                                    <Text style={{ fontSize: 11.5, fontWeight: '700', color: NGZ_THEME.ink }}>
                                      Pool: {formatLKR(Math.max(0, principal - totalSelectedAmt))}
                                    </Text>
                                  </View>
                                </View>
                              ) : (
                                <View style={{ gap: 5, marginTop: 6 }}>
                                  {mobileCommResolution.tiers.map((row) => (
                                    <View key={row.tier} style={styles.rowBetween}>
                                      <Text style={{ fontSize: 11.5, color: row.include ? NGZ_THEME.ink : NGZ_THEME.muted, flex: 1 }}>
                                        {row.tierLabel}: {row.staffName}
                                      </Text>
                                      <Text style={{ fontSize: 11.5, fontWeight: '800', color: row.include ? NGZ_THEME.forest : NGZ_THEME.muted }}>
                                        {row.include ? `${row.ratePct}% (${formatLKR(row.amount)})` : 'Excluded'}
                                      </Text>
                                    </View>
                                  ))}
                                </View>
                              )}
                            </View>
                          );
                        })()}

                        {(canAct || canReject) && (
                          <View style={{ gap: 10 }}>
                            {canAct && (
                              <View
                                style={{
                                  backgroundColor: NGZ_THEME.cream,
                                  borderWidth: 1,
                                  borderColor: NGZ_THEME.border,
                                  borderRadius: 12,
                                  padding: 10,
                                  gap: 8,
                                }}
                              >
                                <Text style={{ fontSize: 11, fontWeight: '800', color: NGZ_THEME.forest }}>
                                  ATTACH SCANNED AGREEMENT ON APPROVAL (OPTIONAL)
                                </Text>
                                <View style={{ flexDirection: 'row', gap: 8 }}>
                                  <TouchableOpacity
                                    onPress={() => void pickProposalAgreementPhoto(true)}
                                    style={{
                                      flex: 1,
                                      backgroundColor: NGZ_THEME.limeSoft,
                                      borderRadius: 10,
                                      paddingVertical: 8,
                                      alignItems: 'center',
                                    }}
                                  >
                                    <Text style={{ fontSize: 11.5, fontWeight: '800', color: NGZ_THEME.forest }}>Camera</Text>
                                  </TouchableOpacity>
                                  <TouchableOpacity
                                    onPress={() => void pickProposalAgreementPhoto(false)}
                                    style={{
                                      flex: 1,
                                      backgroundColor: NGZ_THEME.creamAlt,
                                      borderRadius: 10,
                                      paddingVertical: 8,
                                      alignItems: 'center',
                                    }}
                                  >
                                    <Text style={{ fontSize: 11.5, fontWeight: '700', color: NGZ_THEME.ink }}>Gallery</Text>
                                  </TouchableOpacity>
                                </View>
                                {approvalSignedPhoto && (
                                  <View style={{ gap: 6 }}>
                                    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                                      <Text style={{ fontSize: 11.5, fontWeight: '700', color: NGZ_THEME.forest }}>
                                        Staged: {approvalSignedPhoto.name}
                                      </Text>
                                      <TouchableOpacity onPress={() => setApprovalSignedPhoto(null)}>
                                        <Text style={{ fontSize: 11, fontWeight: '800', color: NGZ_THEME.roseInk }}>Remove</Text>
                                      </TouchableOpacity>
                                    </View>
                                    <TextInput
                                      placeholder="Custom document name (optional)"
                                      placeholderTextColor={NGZ_THEME.subtle}
                                      value={approvalSignedPhoto.customName ?? ''}
                                      onChangeText={(txt) =>
                                        setApprovalSignedPhoto((prev) =>
                                          prev ? { ...prev, customName: txt } : prev
                                        )
                                      }
                                      style={[styles.input, { paddingVertical: 8, fontSize: 12 }]}
                                    />
                                  </View>
                                )}
                              </View>
                            )}

                            {canAct && propDocs.length > 0 && (
                              <View
                                style={{
                                  backgroundColor: '#FFFBEB',
                                  borderWidth: 1,
                                  borderColor: '#FDE68A',
                                  borderRadius: 12,
                                  padding: 10,
                                  gap: 8,
                                }}
                              >
                                <Text style={{ fontSize: 11.5, fontWeight: '800', color: NGZ_THEME.amberInk }}>
                                  Returning? Select Specific Documents to Re-do (Optional)
                                </Text>
                                {propDocs.map((d) => {
                                  const dLabel = docLabelFor(d.doc_type, d.file_name);
                                  const cleanN = d.file_name.replace(
                                    /^\[(ADMIN_SEALED_PROPOSAL|ADMIN_SEALED_AGREEMENT|ZM_RM_SIGNED_PROPOSAL|INVESTOR_SIGNED_PROPOSAL|INVESTOR_SIGNED_AGREEMENT|SIGNED_PROPOSAL|REUPLOAD|DRIVING_LICENSE|SIGNATURE)\]\s*/i,
                                    ''
                                  );
                                  const displayKey = `${dLabel}: ${cleanN}`;
                                  const flagState = returnDocFlags[d.id];
                                  const isSel = Boolean(flagState?.selected);
                                  return (
                                    <View key={d.id} style={{ gap: 5 }}>
                                      <TouchableOpacity
                                        onPress={() =>
                                          setReturnDocFlags((prev) => ({
                                            ...prev,
                                            [d.id]: {
                                              selected: !prev[d.id]?.selected,
                                              docName: displayKey,
                                              reason: prev[d.id]?.reason || '',
                                            },
                                          }))
                                        }
                                        style={{
                                          flexDirection: 'row',
                                          alignItems: 'center',
                                          gap: 8,
                                          backgroundColor: isSel ? '#FEF3C7' : '#FFFFFF',
                                          borderWidth: 1,
                                          borderColor: isSel ? '#F59E0B' : NGZ_THEME.border,
                                          borderRadius: 10,
                                          paddingHorizontal: 10,
                                          paddingVertical: 8,
                                        }}
                                      >
                                        <Text style={{ fontSize: 14, fontWeight: '900', color: isSel ? NGZ_THEME.amberInk : NGZ_THEME.muted }}>
                                          {isSel ? '☑' : '☐'}
                                        </Text>
                                        <Text style={{ flex: 1, fontSize: 11.5, fontWeight: '700', color: NGZ_THEME.ink }} numberOfLines={2}>
                                          {displayKey}
                                        </Text>
                                      </TouchableOpacity>
                                      {isSel && (
                                        <TextInput
                                          placeholder={`Why re-do "${dLabel}"? (e.g. blurry, missing signature)...`}
                                          placeholderTextColor={NGZ_THEME.subtle}
                                          value={flagState?.reason || ''}
                                          onChangeText={(txt) =>
                                            setReturnDocFlags((prev) => ({
                                              ...prev,
                                              [d.id]: {
                                                selected: true,
                                                docName: displayKey,
                                                reason: txt,
                                              },
                                            }))
                                          }
                                          style={[styles.input, { paddingVertical: 8, fontSize: 12, backgroundColor: '#FFFFFF' }]}
                                        />
                                      )}
                                    </View>
                                  );
                                })}
                              </View>
                            )}

                            <TextInput
                              placeholder="General remarks (mandatory if returning without flagged docs, or rejecting)..."
                              placeholderTextColor={NGZ_THEME.subtle}
                              value={reviewRemarks}
                              onChangeText={setReviewRemarks}
                              style={[styles.input, { paddingVertical: 11 }]}
                            />
                            <TouchableOpacity
                              onPress={() => setMobileActionSendSms((v) => !v)}
                              style={{
                                flexDirection: 'row',
                                alignItems: 'center',
                                gap: 8,
                                backgroundColor: mobileActionSendSms ? '#ECFDF5' : '#FFFBEB',
                                borderWidth: 1,
                                borderColor: mobileActionSendSms ? '#86EFAC' : '#FDE68A',
                                borderRadius: 10,
                                paddingHorizontal: 10,
                                paddingVertical: 8,
                              }}
                            >
                              <Text style={{ fontSize: 15, fontWeight: '900', color: mobileActionSendSms ? NGZ_THEME.forest : NGZ_THEME.amberInk }}>
                                {mobileActionSendSms ? '☑' : '☐'}
                              </Text>
                              <Text style={{ flex: 1, fontSize: 11.5, fontWeight: '700', color: NGZ_THEME.ink }}>
                                Send SMS Notification (Customer / Staff)
                              </Text>
                            </TouchableOpacity>
                            <View style={{ flexDirection: 'row', gap: 8 }}>
                              {canAct && (
                                <TouchableOpacity
                                  disabled={actionBusy}
                                  onPress={() => void handleProposalAction(selectedProposal, 'return')}
                                  style={{ flex: 1, backgroundColor: NGZ_THEME.amberBg, borderRadius: 12, paddingVertical: 12, alignItems: 'center' }}
                                >
                                  <Text style={{ color: NGZ_THEME.amberInk, fontWeight: '800', fontSize: 12.5 }}>Return</Text>
                                </TouchableOpacity>
                              )}
                              {canReject && (
                                <TouchableOpacity
                                  disabled={actionBusy}
                                  onPress={() => void handleProposalAction(selectedProposal, 'reject')}
                                  style={{ flex: 1, backgroundColor: NGZ_THEME.roseBg, borderRadius: 12, paddingVertical: 12, alignItems: 'center' }}
                                >
                                  <Text style={{ color: NGZ_THEME.roseInk, fontWeight: '800', fontSize: 12.5 }}>Reject</Text>
                                </TouchableOpacity>
                              )}
                              {canAct && (
                                <TouchableOpacity
                                  disabled={actionBusy}
                                  onPress={() => void handleProposalAction(selectedProposal, 'approve')}
                                  style={{ flex: 1.5, backgroundColor: NGZ_THEME.lime, borderRadius: 12, paddingVertical: 12, alignItems: 'center' }}
                                >
                                  <Text style={{ color: NGZ_THEME.forest, fontWeight: '900', fontSize: 12.5 }}>
                                    {actionBusy ? 'Saving...' : 'Approve'}
                                  </Text>
                                </TouchableOpacity>
                              )}
                            </View>
                          </View>
                        )}

                        {selectedProposal.status === 'draft' && (
                          <View
                            style={[
                              styles.detailBox,
                              { backgroundColor: '#F0FDF4', borderColor: '#86EFAC', gap: 10 },
                            ]}
                          >
                            <Text style={{ fontWeight: '900', fontSize: 13, color: NGZ_THEME.forest }}>
                              DRAFT PROPOSAL — Print, Sign, Upload &amp; Submit to Admin
                            </Text>
                            <Text style={{ fontSize: 11.5, color: NGZ_THEME.muted }}>
                              1. Tap &quot;Pre-Sign Proposal (PDF)&quot; above to print/save &amp; collect Investor / BDO / BM / RM / ZM signatures.{'\n'}
                              2. Snap or pick the signed copy below, then submit to Admin for approval.
                            </Text>
                            <View style={{ flexDirection: 'row', gap: 8 }}>
                              <TouchableOpacity
                                onPress={() => void pickProposalAgreementPhoto(true)}
                                style={{
                                  flex: 1,
                                  backgroundColor: NGZ_THEME.limeSoft,
                                  borderRadius: 10,
                                  paddingVertical: 9,
                                  alignItems: 'center',
                                }}
                              >
                                <Text style={{ fontSize: 12, fontWeight: '800', color: NGZ_THEME.forest }}>
                                  Snap Signed Copy
                                </Text>
                              </TouchableOpacity>
                              <TouchableOpacity
                                onPress={() => void pickProposalAgreementPhoto(false)}
                                style={{
                                  flex: 1,
                                  backgroundColor: '#FFFFFF',
                                  borderWidth: 1,
                                  borderColor: NGZ_THEME.border,
                                  borderRadius: 10,
                                  paddingVertical: 9,
                                  alignItems: 'center',
                                }}
                              >
                                <Text style={{ fontSize: 12, fontWeight: '700', color: NGZ_THEME.ink }}>
                                  Pick from Gallery
                                </Text>
                              </TouchableOpacity>
                            </View>
                            {approvalSignedPhoto && (
                              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', backgroundColor: '#FFFFFF', padding: 8, borderRadius: 10, borderWidth: 1, borderColor: '#BBF7D0' }}>
                                <Text style={{ fontSize: 11.5, fontWeight: '700', color: NGZ_THEME.forest, flex: 1 }} numberOfLines={1}>
                                  Attached: {approvalSignedPhoto.name}
                                </Text>
                                <TouchableOpacity onPress={() => setApprovalSignedPhoto(null)}>
                                  <Text style={{ fontSize: 11, fontWeight: '800', color: NGZ_THEME.roseInk }}>Remove</Text>
                                </TouchableOpacity>
                              </View>
                            )}
                            <TextInput
                              placeholder="Submission notes for Admin (optional)..."
                              placeholderTextColor={NGZ_THEME.subtle}
                              value={reviewRemarks}
                              onChangeText={setReviewRemarks}
                              style={[styles.input, { paddingVertical: 10, backgroundColor: '#FFFFFF' }]}
                            />
                            <TouchableOpacity
                              onPress={() => setMobileActionSendSms((v) => !v)}
                              style={{
                                flexDirection: 'row',
                                alignItems: 'center',
                                gap: 8,
                                backgroundColor: '#FFFFFF',
                                borderWidth: 1,
                                borderColor: mobileActionSendSms ? '#86EFAC' : '#FDE68A',
                                borderRadius: 10,
                                paddingHorizontal: 10,
                                paddingVertical: 8,
                              }}
                            >
                              <Text style={{ fontSize: 15, fontWeight: '900', color: mobileActionSendSms ? NGZ_THEME.forest : NGZ_THEME.amberInk }}>
                                {mobileActionSendSms ? '☑' : '☐'}
                              </Text>
                              <Text style={{ flex: 1, fontSize: 11.5, fontWeight: '700', color: NGZ_THEME.ink }}>
                                Send Admin SMS Alert on Submit (uncheck for historical deals)
                              </Text>
                            </TouchableOpacity>
                            <TouchableOpacity
                              disabled={actionBusy}
                              onPress={() => void handleProposalAction(selectedProposal, 'submit')}
                              style={{
                                backgroundColor: NGZ_THEME.forest,
                                borderRadius: 12,
                                paddingVertical: 13,
                                alignItems: 'center',
                              }}
                            >
                              <Text style={{ color: NGZ_THEME.lime, fontWeight: '900', fontSize: 13 }}>
                                {actionBusy ? 'Submitting to Admin...' : 'Submit Draft to Admin for Approval'}
                              </Text>
                            </TouchableOpacity>
                          </View>
                        )}

                        {selectedProposal.status === 'returned' &&
                          (currentUser.id === selectedProposal.bdo_id ||
                            canPerform(permissions, 'proposals', 'create')) && (
                            <View
                              style={[
                                styles.detailBox,
                                { backgroundColor: NGZ_THEME.amberBg, borderColor: '#FDE68A', gap: 10 },
                              ]}
                            >
                              <Text style={{ fontWeight: '900', fontSize: 12.5, color: NGZ_THEME.amberInk }}>
                                Returned for Re-do — Re-upload Flagged Items &amp; Resubmit
                              </Text>

                              {parsedReturn.flaggedDocs.length > 0 && (
                                <View style={{ gap: 8 }}>
                                  {parsedReturn.flaggedDocs.map((fd, idx) => {
                                    const doneKey = `${selectedProposal.id}:${fd.docName}`;
                                    const isDone = Boolean(reuploadedKeys[doneKey]);
                                    const isBusy = reuploadBusyKey === fd.docName;
                                    return (
                                      <View
                                        key={`${fd.docName}-${idx}`}
                                        style={{
                                          backgroundColor: '#FFFFFF',
                                          borderWidth: 1,
                                          borderColor: isDone ? '#86EFAC' : '#F59E0B',
                                          borderRadius: 12,
                                          padding: 10,
                                          gap: 6,
                                        }}
                                      >
                                        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                                          <Text style={{ flex: 1, fontSize: 12, fontWeight: '800', color: NGZ_THEME.ink }}>
                                            {fd.docName}
                                          </Text>
                                          {isDone && (
                                            <Text style={{ fontSize: 11, fontWeight: '900', color: NGZ_THEME.emeraldInk }}>
                                              ✓ Re-uploaded
                                            </Text>
                                          )}
                                        </View>
                                        <Text style={{ fontSize: 11.5, color: NGZ_THEME.amberInk }}>
                                          Reason: {fd.reason}
                                        </Text>
                                        <View style={{ flexDirection: 'row', gap: 8, marginTop: 2 }}>
                                          <TouchableOpacity
                                            disabled={isBusy}
                                            onPress={() => void reuploadFlaggedDocument(selectedProposal, fd.docName, true)}
                                            style={{
                                              flex: 1,
                                              backgroundColor: NGZ_THEME.forest,
                                              borderRadius: 10,
                                              paddingVertical: 8,
                                              alignItems: 'center',
                                            }}
                                          >
                                            <Text style={{ color: NGZ_THEME.lime, fontWeight: '800', fontSize: 11.5 }}>
                                              {isBusy ? 'Uploading...' : 'Snap Replacement'}
                                            </Text>
                                          </TouchableOpacity>
                                          <TouchableOpacity
                                            disabled={isBusy}
                                            onPress={() => void reuploadFlaggedDocument(selectedProposal, fd.docName, false)}
                                            style={{
                                              flex: 1,
                                              backgroundColor: NGZ_THEME.creamAlt,
                                              borderRadius: 10,
                                              paddingVertical: 8,
                                              alignItems: 'center',
                                            }}
                                          >
                                            <Text style={{ color: NGZ_THEME.ink, fontWeight: '700', fontSize: 11.5 }}>
                                              Pick from Gallery
                                            </Text>
                                          </TouchableOpacity>
                                        </View>
                                      </View>
                                    );
                                  })}
                                </View>
                              )}

                              <TextInput
                                placeholder="Correction notes (optional)..."
                                placeholderTextColor={NGZ_THEME.subtle}
                                value={reviewRemarks}
                                onChangeText={setReviewRemarks}
                                style={[styles.input, { paddingVertical: 10, backgroundColor: '#FFFFFF' }]}
                              />
                              <TouchableOpacity
                                disabled={actionBusy}
                                onPress={() => void handleProposalAction(selectedProposal, 'submit')}
                                style={{
                                  backgroundColor: NGZ_THEME.forest,
                                  borderRadius: 12,
                                  paddingVertical: 12,
                                  alignItems: 'center',
                                }}
                              >
                                <Text style={{ color: NGZ_THEME.lime, fontWeight: '900', fontSize: 13 }}>
                                  {actionBusy ? 'Resubmitting...' : 'Resubmit for Approval'}
                                </Text>
                              </TouchableOpacity>
                            </View>
                          )}

                        {isAdminDelete && (
                          <TouchableOpacity
                            disabled={actionBusy}
                            onPress={() =>
                              handleAdminDelete(
                                'proposal',
                                selectedProposal.id,
                                `Deal ${selectedProposal.proposal_no}`,
                                'Any generated payout schedule, commissions, and approval history for this deal will also be permanently deleted.'
                              )
                            }
                            style={{
                              flexDirection: 'row',
                              alignItems: 'center',
                              justifyContent: 'center',
                              gap: 6,
                              backgroundColor: NGZ_THEME.roseBg,
                              borderWidth: 1,
                              borderColor: '#FECDD3',
                              borderRadius: 12,
                              paddingVertical: 11,
                              marginTop: 4,
                            }}
                          >
                            <Trash2 size={14} color={NGZ_THEME.roseInk} />
                            <Text style={{ color: NGZ_THEME.roseInk, fontWeight: '800', fontSize: 12.5 }}>
                              Delete Deal / Proposal
                            </Text>
                          </TouchableOpacity>
                        )}
                      </>
                    );
                  })()}
                </ScrollView>
              </>
            )}
          </View>
        </View>
      </Modal>

      {/* INVESTOR 360 DETAIL MODAL */}
      <Modal visible={Boolean(selectedInvestor360)} animationType="fade" transparent>
        <View style={styles.modalBackdrop}>
          <View style={[styles.modalCard, { maxWidth: layout.modalMaxWidth, maxHeight: '90%' }]}>
            {selectedInvestor360 && (() => {
              const invProps = scopedProposals.filter((p) => p.investor_id === selectedInvestor360.id);
              const invPays = scopedPayouts
                .filter((pay) => pay.investor_id === selectedInvestor360.id)
                .sort((a, b) => a.due_date.localeCompare(b.due_date) || a.installment_no - b.installment_no);
              const activePrincipal = invProps
                .filter((p) => p.status === 'approved')
                .reduce((s, p) => s + Number(p.principal_amount || 0), 0);
              const paid = invPays
                .filter((p) => p.status === 'paid')
                .reduce((s, p) => s + Number(p.amount || 0), 0);
              const due = invPays
                .filter((p) => p.status !== 'paid')
                .reduce((s, p) => s + Number(p.amount || 0), 0);
              const canViewKyc = isMobileAdmin || canPerform(permissions, 'investors', 'view_kyc');
              const allDocs = canViewKyc ? investorDocuments.filter((d) => d.investor_id === selectedInvestor360.id) : [];
              const kycDocs = allDocs.filter((d) => !d.file_name.startsWith('[PAYOUT_RECEIPT:'));
              const ledgerByPlan =
                ledgerProposalFilter === 'all'
                  ? invPays
                  : invPays.filter((p) => p.proposal_id === ledgerProposalFilter);
              const scopedPays =
                investorLedgerScope === 'paid'
                  ? ledgerByPlan.filter((p) => p.status === 'paid')
                  : investorLedgerScope === 'due'
                  ? ledgerByPlan.filter((p) => p.status !== 'paid')
                  : ledgerByPlan;
              const nextOverallDue = invPays.find((p) => p.status !== 'paid');

              return (
                <>
                  <View style={styles.modalHead}>
                    <View style={{ flex: 1 }}>
                      <Text style={{ color: '#FFFFFF', fontWeight: '800', fontSize: 15.5 }}>{selectedInvestor360.full_name}</Text>
                      <Text style={{ color: NGZ_THEME.lime, fontSize: 11, fontWeight: '700' }}>
                        {selectedInvestor360.investor_code} • ID: {selectedInvestor360.nic_or_passport} • {invProps.length} Plan(s)
                      </Text>
                    </View>
                    <TouchableOpacity onPress={() => setSelectedInvestor360(null)}>
                      <X size={20} color="#FFFFFF" />
                    </TouchableOpacity>
                  </View>

                  <View style={{ flexDirection: 'row', gap: 6, paddingHorizontal: 14, paddingTop: 10, paddingBottom: 6, flexWrap: 'wrap', backgroundColor: NGZ_THEME.cream }}>
                    {(
                      [
                        { id: 'bio' as const, label: 'Bio & IDs' },
                        { id: 'plans' as const, label: `Plans (${invProps.length})` },
                        ...(showMobilePayouts ? [{ id: 'ledger' as const, label: `Ledger (${invPays.length})` }] : []),
                        ...(canViewKyc ? [{ id: 'docs' as const, label: `Docs & Sign (${kycDocs.length})` }] : []),
                      ]
                    ).map((t) => (
                      <TouchableOpacity
                        key={t.id}
                        onPress={() => setInvestor360Tab(t.id)}
                        style={[styles.filterChip, investor360Tab === t.id && styles.filterChipActive]}
                      >
                        <Text style={[styles.filterChipText, investor360Tab === t.id && { color: NGZ_THEME.lime }]}>
                          {t.label}
                        </Text>
                      </TouchableOpacity>
                    ))}
                  </View>

                  <ScrollView contentContainerStyle={{ padding: 14, gap: 10 }}>
                    {/* KPI Row + Scoped Share Bar */}
                    <View style={{ flexDirection: 'row', gap: 6 }}>
                      <View style={[styles.detailBox, { flex: 1 }]}>
                        <Text style={styles.detailHeading}>Invested</Text>
                        <Text style={{ fontWeight: '900', color: NGZ_THEME.forest, fontSize: 12.5 }}>{formatLKR(activePrincipal, true)}</Text>
                      </View>
                      <View style={[styles.detailBox, { flex: 1 }]}>
                        <Text style={styles.detailHeading}>Paid Out</Text>
                        <Text style={{ fontWeight: '900', color: NGZ_THEME.emeraldInk, fontSize: 12.5 }}>{formatLKR(paid, true)}</Text>
                      </View>
                      <View style={[styles.detailBox, { flex: 1 }]}>
                        <Text style={styles.detailHeading}>Left Due</Text>
                        <Text style={{ fontWeight: '900', color: NGZ_THEME.amberInk, fontSize: 12.5 }}>{formatLKR(due, true)}</Text>
                      </View>
                    </View>

                    <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap' }}>
                      {canPerform(permissions, 'proposals', 'create') && (
                        <TouchableOpacity
                          onPress={() => {
                            const invId = selectedInvestor360.id;
                            setSelectedInvestor360(null);
                            setProposalInitialInvestorId(invId);
                            setShowProposalWizard(true);
                          }}
                          style={{ backgroundColor: NGZ_THEME.lime, paddingHorizontal: 10, paddingVertical: 6, borderRadius: 10 }}
                        >
                          <Text style={{ fontSize: 10.5, fontWeight: '800', color: NGZ_THEME.forest }}>+ Add Investment Plan</Text>
                        </TouchableOpacity>
                      )}
                      {(
                        [
                          { id: 'all' as const, label: 'Share Full Statement' },
                          { id: 'investments' as const, label: 'Investments Only' },
                          { id: 'paid' as const, label: 'Benefits Paid' },
                          { id: 'due' as const, label: 'Remaining Due' },
                        ]
                      ).map((sc) => (
                        <TouchableOpacity
                          key={sc.id}
                          onPress={() => void shareInvestor360Statement(selectedInvestor360, sc.id)}
                          style={{ backgroundColor: NGZ_THEME.forest, paddingHorizontal: 10, paddingVertical: 6, borderRadius: 10 }}
                        >
                          <Text style={{ fontSize: 10.5, fontWeight: '800', color: NGZ_THEME.lime }}>{sc.label}</Text>
                        </TouchableOpacity>
                      ))}
                      {isAdminDelete && (
                        <TouchableOpacity
                          disabled={actionBusy}
                          onPress={() =>
                            handleAdminDelete(
                              'investor',
                              selectedInvestor360.id,
                              `Investor ${selectedInvestor360.full_name}`,
                              invProps.length > 0
                                ? `This investor has ${invProps.length} investment plan(s)/proposal(s). Deleting them will ALSO permanently delete their proposals, payout schedules, commissions, and KYC files.`
                                : 'All KYC files attached to this investor will be permanently removed.'
                            )
                          }
                          style={{
                            flexDirection: 'row',
                            alignItems: 'center',
                            gap: 4,
                            backgroundColor: NGZ_THEME.roseBg,
                            paddingHorizontal: 10,
                            paddingVertical: 6,
                            borderRadius: 10,
                          }}
                        >
                          <Trash2 size={12} color={NGZ_THEME.roseInk} />
                          <Text style={{ fontSize: 10.5, fontWeight: '800', color: NGZ_THEME.roseInk }}>
                            Delete Investor
                          </Text>
                        </TouchableOpacity>
                      )}
                    </View>

                    {investor360Tab === 'bio' && (
                      <View style={{ gap: 8 }}>
                        <View style={styles.detailBox}>
                          <Text style={styles.detailHeading}>Identity &amp; Contact Bio-Data</Text>
                          <Text style={styles.cardSub}>NIC / DL / Passport: {selectedInvestor360.nic_or_passport}</Text>
                          <Text style={styles.cardSub}>Phone: {selectedInvestor360.phone}{selectedInvestor360.alt_phone ? ` / ${selectedInvestor360.alt_phone}` : ''}</Text>
                          <Text style={styles.cardSub}>Email: {selectedInvestor360.email || '—'}</Text>
                          <Text style={styles.cardSub}>DOB / Gender: {selectedInvestor360.dob || '—'} • {selectedInvestor360.gender || '—'}</Text>
                          <Text style={styles.cardSub}>Occupation: {selectedInvestor360.occupation || '—'}</Text>
                          <Text style={styles.cardSub}>Address: {selectedInvestor360.residential_address}</Text>
                        </View>
                        <View style={styles.detailBox}>
                          <Text style={styles.detailHeading}>Bank &amp; Nominee</Text>
                          <Text style={styles.cardSub}>Bank: {selectedInvestor360.bank_name || '—'} ({selectedInvestor360.bank_branch || '—'})</Text>
                          <Text style={styles.cardSub}>Account: {selectedInvestor360.bank_account_no || '—'} • {selectedInvestor360.bank_account_holder || '—'}</Text>
                          <Text style={styles.cardSub}>Nominee: {selectedInvestor360.nominee_name || '—'} ({selectedInvestor360.nominee_relationship || '—'})</Text>
                          <Text style={styles.cardSub}>Nominee ID / Ph: {selectedInvestor360.nominee_nic || '—'} • {selectedInvestor360.nominee_phone || '—'}</Text>
                        </View>
                      </View>
                    )}

                    {investor360Tab === 'plans' && (
                      <View style={{ gap: 10 }}>
                        {invProps.length > 0 && (
                          <View style={{ backgroundColor: NGZ_THEME.limeSoft, borderRadius: 12, padding: 10, borderWidth: 1, borderColor: NGZ_THEME.border }}>
                            <Text style={{ fontSize: 11, fontWeight: '800', color: NGZ_THEME.forest }}>
                              {invProps.length} Investment Plan{invProps.length === 1 ? '' : 's'} • Active Capital {formatLKR(activePrincipal)}
                            </Text>
                            <Text style={{ fontSize: 11, color: NGZ_THEME.muted, marginTop: 2 }}>
                              {nextOverallDue
                                ? `Next Upcoming Payout: ${nextOverallDue.due_date} (${formatLKR(nextOverallDue.amount)})`
                                : 'All scheduled payouts across plans are settled.'}
                            </Text>
                          </View>
                        )}
                        {invProps.map((p, idx) => {
                          const pl = plans.find((x) => x.id === p.plan_id);
                          const agrNo = resolveProposalAgreementNo(p, agreementMap);
                          const pPays = invPays.filter((pay) => pay.proposal_id === p.id);
                          const pPaidAmt = pPays.filter((x) => x.status === 'paid').reduce((s, x) => s + Number(x.amount || 0), 0);
                          const pDueAmt = pPays.filter((x) => x.status !== 'paid').reduce((s, x) => s + Number(x.amount || 0), 0);
                          const pPaidCnt = pPays.filter((x) => x.status === 'paid').length;
                          const pct = pPays.length > 0 ? Math.round((pPaidCnt / pPays.length) * 100) : 0;
                          const pNextDue = pPays.find((x) => x.status !== 'paid');
                          const isExpanded = Boolean(expandedInvestorPlanIds[p.id]);
                          return (
                            <View key={p.id} style={[styles.detailBox, { gap: 5 }]}>
                              <View style={styles.rowBetween}>
                                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flex: 1, flexWrap: 'wrap' }}>
                                  <View style={{ backgroundColor: NGZ_THEME.forest, paddingHorizontal: 7, paddingVertical: 2, borderRadius: 7 }}>
                                    <Text style={{ fontSize: 10, fontWeight: '800', color: NGZ_THEME.lime }}>
                                      Plan {idx + 1} of {invProps.length}
                                    </Text>
                                  </View>
                                  <Text style={{ fontWeight: '800', color: NGZ_THEME.forest, fontSize: 12.5 }}>{agrNo}</Text>
                                </View>
                                <Text style={{ fontSize: 10, fontWeight: '800', color: NGZ_THEME.muted, textTransform: 'uppercase' }}>{p.status.replace(/_/g, ' ')}</Text>
                              </View>
                              <Text style={{ fontWeight: '800', color: NGZ_THEME.ink, fontSize: 13.5 }}>{pl?.name || 'Custom Mutually Agreed Plan'}</Text>
                              <Text style={styles.cardSub}>
                                {p.proposal_no} • Principal: {formatLKR(p.principal_amount)} • {p.annual_interest_rate}% p.a. ({p.tenure_months}M {p.payout_frequency})
                              </Text>
                              <Text style={styles.cardSub}>Term: {p.start_date} → {p.maturity_date}</Text>
                              <View style={{ height: 6, borderRadius: 99, backgroundColor: NGZ_THEME.creamAlt, overflow: 'hidden', marginVertical: 2 }}>
                                <View style={{ width: `${pct}%`, height: '100%', backgroundColor: NGZ_THEME.forest }} />
                              </View>
                              <Text style={styles.cardSub}>
                                Paid: {formatLKR(pPaidAmt)} • Left Due: {formatLKR(pDueAmt)} ({pPaidCnt}/{pPays.length} • {pct}%)
                              </Text>
                              {pNextDue && (
                                <Text style={{ fontSize: 11, fontWeight: '800', color: NGZ_THEME.amberInk }}>
                                  Next Due: #{pNextDue.installment_no} on {pNextDue.due_date} ({formatLKR(pNextDue.amount)})
                                </Text>
                              )}
                              <View style={{ flexDirection: 'row', gap: 6, marginTop: 4, flexWrap: 'wrap' }}>
                                <TouchableOpacity
                                  onPress={() =>
                                    setExpandedInvestorPlanIds((prev) => ({ ...prev, [p.id]: !prev[p.id] }))
                                  }
                                  style={{ backgroundColor: NGZ_THEME.creamAlt, paddingHorizontal: 10, paddingVertical: 6, borderRadius: 9 }}
                                >
                                  <Text style={{ fontSize: 10.5, fontWeight: '800', color: NGZ_THEME.forest }}>
                                    {isExpanded ? 'Hide Schedule ▲' : `Schedule & Payments (${pPays.length}) ▼`}
                                  </Text>
                                </TouchableOpacity>
                                <TouchableOpacity
                                  onPress={() => {
                                    setSelectedInvestor360(null);
                                    setSelectedProposal(p);
                                  }}
                                  style={{ backgroundColor: NGZ_THEME.forest, paddingHorizontal: 10, paddingVertical: 6, borderRadius: 9 }}
                                >
                                  <Text style={{ fontSize: 10.5, fontWeight: '800', color: NGZ_THEME.lime }}>Open Deal</Text>
                                </TouchableOpacity>
                              </View>
                              {isExpanded && (
                                <View style={{ marginTop: 6, paddingTop: 6, borderTopWidth: 1, borderTopColor: NGZ_THEME.border, gap: 5 }}>
                                  {pPays.slice(0, 36).map((pay) => (
                                    <View
                                      key={pay.id}
                                      style={{
                                        flexDirection: 'row',
                                        justifyContent: 'space-between',
                                        alignItems: 'center',
                                        backgroundColor: '#FFFFFF',
                                        borderRadius: 9,
                                        padding: 8,
                                        borderWidth: 1,
                                        borderColor: NGZ_THEME.borderSoft,
                                      }}
                                    >
                                      <View style={{ flex: 1 }}>
                                        <Text style={{ fontSize: 11.5, fontWeight: '800', color: NGZ_THEME.ink }}>
                                          #{pay.installment_no} • {pay.due_date}
                                        </Text>
                                        <Text style={{ fontSize: 10, color: NGZ_THEME.muted }}>
                                          {pay.payout_type.replace(/_/g, ' ')} • {pay.status.toUpperCase()}
                                        </Text>
                                      </View>
                                      <Text style={{ fontSize: 11.5, fontWeight: '900', color: pay.status === 'paid' ? NGZ_THEME.emeraldInk : NGZ_THEME.amberInk, marginRight: 8 }}>
                                        {formatLKR(pay.amount)}
                                      </Text>
                                      {pay.status !== 'paid' && canPerform(permissions, 'payouts', 'mark_paid') && (
                                        <TouchableOpacity
                                          onPress={() => {
                                            setSelectedInvestor360(null);
                                            setActivePayTarget(pay);
                                          }}
                                          style={{ backgroundColor: NGZ_THEME.lime, paddingHorizontal: 8, paddingVertical: 4, borderRadius: 8 }}
                                        >
                                          <Text style={{ fontSize: 10, fontWeight: '800', color: NGZ_THEME.forest }}>Pay</Text>
                                        </TouchableOpacity>
                                      )}
                                    </View>
                                  ))}
                                  {pPays.length === 0 && (
                                    <Text style={{ fontSize: 11, color: NGZ_THEME.muted }}>
                                      Schedule is generated once approved.
                                    </Text>
                                  )}
                                </View>
                              )}
                            </View>
                          );
                        })}
                        {invProps.length === 0 && <Text style={styles.cardSub}>No investment plans recorded.</Text>}
                      </View>
                    )}

                    {investor360Tab === 'ledger' && (
                      <View style={{ gap: 8 }}>
                        {invProps.length > 1 && (
                          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
                            <TouchableOpacity
                              onPress={() => setLedgerProposalFilter('all')}
                              style={[styles.filterChip, ledgerProposalFilter === 'all' && styles.filterChipActive]}
                            >
                              <Text style={[styles.filterChipText, ledgerProposalFilter === 'all' && { color: NGZ_THEME.lime }]}>
                                All Plans ({invProps.length})
                              </Text>
                            </TouchableOpacity>
                            {invProps.map((pr, idx) => (
                              <TouchableOpacity
                                key={pr.id}
                                onPress={() => setLedgerProposalFilter(pr.id)}
                                style={[styles.filterChip, ledgerProposalFilter === pr.id && styles.filterChipActive]}
                              >
                                <Text style={[styles.filterChipText, ledgerProposalFilter === pr.id && { color: NGZ_THEME.lime }]}>
                                  Plan {idx + 1}: {resolveProposalAgreementNo(pr, agreementMap)}
                                </Text>
                              </TouchableOpacity>
                            ))}
                          </ScrollView>
                        )}
                        <View style={{ flexDirection: 'row', gap: 6 }}>
                          {(['all', 'paid', 'due'] as const).map((sc) => (
                            <TouchableOpacity
                              key={sc}
                              onPress={() => setInvestorLedgerScope(sc)}
                              style={[styles.filterChip, investorLedgerScope === sc && styles.filterChipActive]}
                            >
                              <Text style={[styles.filterChipText, investorLedgerScope === sc && { color: NGZ_THEME.lime }]}>
                                {sc === 'all' ? 'All' : sc === 'paid' ? 'Paid Only' : 'Left To Pay'}
                              </Text>
                            </TouchableOpacity>
                          ))}
                        </View>
                        {scopedPays.slice(0, 80).map((pay) => {
                          const slip = allDocs.find((d) => d.file_name.startsWith(`[PAYOUT_RECEIPT:${pay.id}]`));
                          const parentProp = invProps.find((p) => p.id === pay.proposal_id);
                          return (
                            <View key={pay.id} style={styles.detailBox}>
                              <View style={styles.rowBetween}>
                                <Text style={{ fontWeight: '800', color: NGZ_THEME.ink, fontSize: 12.5 }}>
                                  #{pay.installment_no} ({pay.payout_type}) • {pay.due_date}
                                </Text>
                                <Text style={{ fontWeight: '900', color: pay.status === 'paid' ? NGZ_THEME.emeraldInk : NGZ_THEME.amberInk }}>
                                  {formatLKR(pay.amount)}
                                </Text>
                              </View>
                              <View style={[styles.rowBetween, { marginTop: 2 }]}>
                                <Text style={styles.cardSub}>
                                  {parentProp ? `${resolveProposalAgreementNo(parentProp, agreementMap)} • ` : ''}
                                  {pay.status.toUpperCase()}{pay.paid_at ? ` • ${pay.paid_at.slice(0, 10)}` : ''}{pay.bank_reference ? ` • ${pay.bank_reference}` : ''}
                                </Text>
                                {slip && (
                                  <TouchableOpacity
                                    onPress={() => void openMobileDocumentUrl(slip.b2_file_name)}
                                    style={{ backgroundColor: NGZ_THEME.forest, paddingHorizontal: 8, paddingVertical: 4, borderRadius: 8 }}
                                  >
                                    <Text style={{ fontSize: 10, fontWeight: '800', color: NGZ_THEME.lime }}>View Slip</Text>
                                  </TouchableOpacity>
                                )}
                              </View>
                            </View>
                          );
                        })}
                        {scopedPays.length === 0 && <Text style={styles.cardSub}>No transactions match this filter.</Text>}
                      </View>
                    )}

                    {investor360Tab === 'docs' && (
                      <View style={{ gap: 8 }}>
                        {canPerform(permissions, 'investors', 'upload_kyc') && (
                          <View style={[styles.detailBox, { gap: 6 }]}>
                            <Text style={styles.detailHeading}>Add / Attach KYC or Plan Document</Text>
                            <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap' }}>
                              {(
                                [
                                  { label: '+ NIC Front', docType: 'nic_front' as const, proposalId: null },
                                  { label: '+ NIC Back', docType: 'nic_back' as const, proposalId: null },
                                  { label: '+ Signature', docType: 'other' as const, prefix: '[SIGNATURE] ', proposalId: null },
                                  ...(invProps.length > 0
                                    ? invProps.map((p, idx) => ({
                                        label: `+ Signed Agr (Plan ${idx + 1}: ${resolveProposalAgreementNo(p, agreementMap)})`,
                                        docType: 'signed_agreement' as const,
                                        proposalId: p.id,
                                      }))
                                    : [{ label: '+ Signed Agreement', docType: 'signed_agreement' as const, proposalId: null }]),
                                ]
                              ).map((btn) => (
                                <TouchableOpacity
                                  key={btn.label}
                                  disabled={actionBusy}
                                  onPress={() =>
                                    handleMobileRedoOrUploadInvestorDoc({
                                      investorId: selectedInvestor360.id,
                                      docType: btn.docType,
                                      label: btn.label.replace(/^\+\s*/, ''),
                                      prefix: 'prefix' in btn ? btn.prefix : undefined,
                                      proposalId: btn.proposalId,
                                    })
                                  }
                                  style={{
                                    backgroundColor: NGZ_THEME.creamAlt,
                                    borderWidth: 1,
                                    borderColor: NGZ_THEME.border,
                                    paddingHorizontal: 9,
                                    paddingVertical: 6,
                                    borderRadius: 9,
                                  }}
                                >
                                  <Text style={{ fontSize: 10.5, fontWeight: '800', color: NGZ_THEME.forest }}>{btn.label}</Text>
                                </TouchableOpacity>
                              ))}
                            </View>
                          </View>
                        )}

                        {kycDocs
                          .filter((doc) => {
                            const isAdminUser = canPerform(permissions, 'proposals', 'approve_admin');
                            if (isAdminUser) return true;
                            const linkedProp = doc.proposal_id ? invProps.find((p) => p.id === doc.proposal_id) : null;
                            const isSealed =
                              doc.file_name.startsWith('[ADMIN_SEALED_PROPOSAL]') ||
                              doc.file_name.startsWith('[ADMIN_SEALED_AGREEMENT]');
                            const isPropOrAgr =
                              doc.doc_type === 'signed_agreement' ||
                              doc.file_name.startsWith('[SIGNED_PROPOSAL]') ||
                              doc.file_name.startsWith('[INVESTOR_SIGNED_PROPOSAL]') ||
                              doc.file_name.startsWith('[INVESTOR_SIGNED_AGREEMENT]') ||
                              isSealed;
                            if (linkedProp?.status === 'approved' && isPropOrAgr) return isSealed;
                            return true;
                          })
                          .map((doc) => {
                          const docLabel = doc.file_name.startsWith('[ADMIN_SEALED_PROPOSAL]')
                            ? 'Admin Sealed Proposal'
                            : doc.file_name.startsWith('[ADMIN_SEALED_AGREEMENT]')
                            ? 'Admin Sealed Agreement'
                            : doc.file_name.startsWith('[INVESTOR_SIGNED_PROPOSAL]') || doc.file_name.startsWith('[SIGNED_PROPOSAL]')
                            ? 'Investor-Signed Proposal'
                            : doc.file_name.startsWith('[INVESTOR_SIGNED_AGREEMENT]')
                            ? 'Investor-Signed Agreement'
                            : doc.file_name.startsWith('[SIGNATURE_INVESTOR]')
                            ? 'Investor Digital Signature'
                            : doc.file_name.startsWith('[SIGNATURE_BDO]')
                            ? 'BDO Digital Signature'
                            : doc.file_name.startsWith('[SIGNATURE_MANAGER]')
                            ? 'BM / RM / ZM Signature'
                            : doc.file_name.startsWith('[DRIVING_LICENSE]')
                            ? 'Driving License'
                            : doc.file_name.startsWith('[SIGNATURE]')
                            ? 'Investor Signature'
                            : doc.doc_type.replace(/_/g, ' ');
                          const cleanFile = doc.file_name.replace(/^\[(ADMIN_SEALED_PROPOSAL|ADMIN_SEALED_AGREEMENT|INVESTOR_SIGNED_PROPOSAL|INVESTOR_SIGNED_AGREEMENT|SIGNED_PROPOSAL|SIGNATURE_INVESTOR|SIGNATURE_BDO|SIGNATURE_MANAGER|DRIVING_LICENSE|SIGNATURE)\]\s*/i, '');
                          const docPrefix = doc.file_name.startsWith('[ADMIN_SEALED_PROPOSAL]')
                            ? '[ADMIN_SEALED_PROPOSAL] '
                            : doc.file_name.startsWith('[ADMIN_SEALED_AGREEMENT]')
                            ? '[ADMIN_SEALED_AGREEMENT] '
                            : doc.file_name.startsWith('[INVESTOR_SIGNED_PROPOSAL]')
                            ? '[INVESTOR_SIGNED_PROPOSAL] '
                            : doc.file_name.startsWith('[INVESTOR_SIGNED_AGREEMENT]')
                            ? '[INVESTOR_SIGNED_AGREEMENT] '
                            : doc.file_name.startsWith('[SIGNED_PROPOSAL]')
                            ? '[SIGNED_PROPOSAL] '
                            : doc.file_name.startsWith('[DRIVING_LICENSE]')
                            ? '[DRIVING_LICENSE] '
                            : doc.file_name.startsWith('[SIGNATURE]')
                            ? '[SIGNATURE] '
                            : undefined;
                          const isPdf = doc.mime_type === 'application/pdf' || /\.pdf$/i.test(doc.file_name);
                          const isSvg = doc.mime_type === 'image/svg+xml' || /\.svg(\?|$)/i.test(doc.file_name);
                          const thumbUrl = docThumbUrls[doc.b2_file_name];
                          const svgXml = docSvgXmls[doc.b2_file_name];
                          const linkedProp = doc.proposal_id ? invProps.find((p) => p.id === doc.proposal_id) : null;
                          const linkedPlan = linkedProp ? plans.find((x) => x.id === linkedProp.plan_id) : null;
                          const planTag = linkedProp
                            ? `${resolveProposalAgreementNo(linkedProp, agreementMap)} • ${linkedPlan?.name || linkedProp.proposal_no}`
                            : 'Master Investor KYC';

                          return (
                            <View key={doc.id} style={[styles.detailBox, { gap: 6 }]}>
                              <View style={styles.rowBetween}>
                                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1, paddingRight: 8 }}>
                                  {isSvg && svgXml ? (
                                    <View
                                      style={{
                                        width: 58,
                                        height: 42,
                                        borderRadius: 8,
                                        backgroundColor: '#FFFFFF',
                                        borderWidth: 1,
                                        borderColor: '#BBF7D0',
                                        padding: 2,
                                        overflow: 'hidden',
                                      }}
                                    >
                                      <SvgXml xml={normalizeSvgForNativePreview(svgXml)} width="100%" height="100%" />
                                    </View>
                                  ) : !isPdf && !isSvg && thumbUrl ? (
                                    <Image
                                      source={{ uri: thumbUrl }}
                                      style={{ width: 42, height: 42, borderRadius: 8, backgroundColor: NGZ_THEME.creamAlt }}
                                      resizeMode="cover"
                                    />
                                  ) : (
                                    <View
                                      style={{
                                        width: 42,
                                        height: 42,
                                        borderRadius: 8,
                                        backgroundColor: isPdf ? NGZ_THEME.roseBg : isSvg ? '#ECFDF5' : NGZ_THEME.creamAlt,
                                        alignItems: 'center',
                                        justifyContent: 'center',
                                      }}
                                    >
                                      <FileText size={18} color={isPdf ? NGZ_THEME.roseInk : NGZ_THEME.forest} />
                                    </View>
                                  )}
                                  <View style={{ flex: 1 }}>
                                    <Text style={{ fontWeight: '800', color: NGZ_THEME.forest, fontSize: 11.5, textTransform: 'uppercase' }}>
                                      {docLabel}
                                    </Text>
                                    <Text style={{ fontSize: 10.5, fontWeight: '700', color: linkedProp ? NGZ_THEME.emeraldInk : NGZ_THEME.muted }}>
                                      {planTag}
                                    </Text>
                                    <Text style={styles.cardSub} numberOfLines={1}>
                                      {cleanFile}
                                    </Text>
                                  </View>
                                </View>
                                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                                  <TouchableOpacity
                                    onPress={() =>
                                      void openMobileDocumentUrl(
                                        doc.b2_file_name,
                                        `${docLabel} — ${selectedInvestor360.full_name}`,
                                        `${planTag} • ${cleanFile}`,
                                        doc.mime_type || undefined
                                      )
                                    }
                                    style={{ backgroundColor: NGZ_THEME.forest, paddingHorizontal: 10, paddingVertical: 6, borderRadius: 8 }}
                                  >
                                    <Text style={{ fontSize: 10.5, fontWeight: '800', color: NGZ_THEME.lime }}>Open</Text>
                                  </TouchableOpacity>
                                  {canPerform(permissions, 'investors', 'upload_kyc') && (
                                    <TouchableOpacity
                                      disabled={actionBusy}
                                      onPress={() =>
                                        handleMobileRedoOrUploadInvestorDoc({
                                          investorId: selectedInvestor360.id,
                                          docType: doc.doc_type,
                                          label: docLabel,
                                          prefix: docPrefix,
                                          proposalId: doc.proposal_id,
                                          replaceDocId: doc.id,
                                        })
                                      }
                                      style={{
                                        backgroundColor: NGZ_THEME.creamAlt,
                                        borderWidth: 1,
                                        borderColor: NGZ_THEME.border,
                                        paddingHorizontal: 9,
                                        paddingVertical: 6,
                                        borderRadius: 8,
                                      }}
                                    >
                                      <Text style={{ fontSize: 10.5, fontWeight: '800', color: NGZ_THEME.forest }}>Re-do</Text>
                                    </TouchableOpacity>
                                  )}
                                </View>
                              </View>
                            </View>
                          );
                        })}
                        {kycDocs.length === 0 && <Text style={styles.cardSub}>No KYC or signature documents saved yet.</Text>}

                        <View style={styles.detailBox}>
                          <Text style={styles.detailHeading}>Signature &amp; Approval Sign-Off History</Text>
                          {invProps.map((p) => {
                            const sub = staffUsers.find((u) => u.id === p.submitted_by);
                            const app = staffUsers.find((u) => u.id === p.approved_by);
                            return (
                              <Text key={p.id} style={styles.cardSub}>
                                {p.proposal_no}: Advisor {sub?.full_name || 'Staff'} • Approved: {app?.full_name || 'Pending'} {p.approved_at ? `(${p.approved_at.slice(0, 10)})` : ''}
                              </Text>
                            );
                          })}
                          {invProps.length === 0 && <Text style={styles.cardSub}>No execution records yet.</Text>}
                        </View>
                      </View>
                    )}
                  </ScrollView>
                </>
              );
            })()}
          </View>
        </View>
      </Modal>

      {/* STEP-BY-STEP WIZARD MODALS */}
      <ProposalWizardModal
        visible={showProposalWizard}
        onClose={() => {
          setShowProposalWizard(false);
          setProposalInitialInvestorId(null);
        }}
        currentUser={currentUser}
        investors={scopedInvestors}
        investorDocuments={investorDocuments}
        plans={plans}
        proposals={scopedProposals}
        agreementMap={agreementMap}
        branches={hierarchyScope.scopedBranches.length > 0 ? hierarchyScope.scopedBranches : branches.filter((b) => b.id === currentUser.branch_id)}
        regions={hierarchyScope.scopedRegions.length > 0 ? hierarchyScope.scopedRegions : regions.filter((r) => r.id === currentUser.region_id)}
        users={staffUsers}
        initialInvestorId={proposalInitialInvestorId}
        sessionToken={sessionToken}
        maxWidth={layout.modalMaxWidth}
        onSubmitted={() => loadLiveCloud(currentUser.id)}
      />

      <InvestorWizardModal
        visible={showInvestorWizard}
        onClose={() => setShowInvestorWizard(false)}
        userId={currentUser.id}
        userName={currentUser.full_name}
        userRole={currentUser.role}
        branchId={currentUser.branch_id}
        sessionToken={sessionToken}
        maxWidth={layout.modalMaxWidth}
        investors={scopedInvestors}
        onSelectExistingInvestor={(existing) => openInvestorProfile(existing, 'plans')}
        onCreated={() => loadLiveCloud(currentUser.id)}
      />

      <StepPayoutModal
        payout={activePayTarget}
        investor={activePayTarget ? scopedInvestors.find((i) => i.id === activePayTarget.investor_id) : undefined}
        userId={currentUser.id}
        userName={currentUser.full_name}
        userRole={currentUser.role}
        sessionToken={sessionToken}
        maxWidth={layout.modalMaxWidth}
        defaultSendSms={activePayTarget ? resolveProposalSmsPref(smsPrefsMap[activePayTarget.proposal_id], 'onPayouts') : true}
        onClose={() => setActivePayTarget(null)}
        onSettled={() => loadLiveCloud(currentUser.id)}
      />

      <ProjectActionModal
        project={projModalState.project}
        mode={projModalState.mode}
        userId={currentUser.id}
        canApproveExpense={canPerform(permissions, 'expenses', 'approve')}
        maxWidth={layout.modalMaxWidth}
        onClose={() => setProjModalState({ project: null, mode: 'allocate' })}
        onSaved={() => loadLiveCloud(currentUser.id)}
      />

      <AddExpenseModal
        visible={showAddExpense}
        onClose={() => setShowAddExpense(false)}
        userId={currentUser.id}
        userName={currentUser.full_name}
        userRole={currentUser.role}
        userZoneId={currentUser.zone_id}
        userRegionId={currentUser.region_id}
        userBranchId={currentUser.branch_id}
        canApprove={canPerform(permissions, 'expenses', 'approve')}
        canCreateGeneral={canPerform(permissions, 'expenses', 'create_general')}
        canCreateProject={canPerform(permissions, 'expenses', 'create_project')}
        canCreateBranch={isMobileAdmin || canPerform(permissions, 'expenses', 'create_branch')}
        zones={isMobileNational ? zones : hierarchyScope.scopedZones}
        regions={isMobileNational ? regions : hierarchyScope.scopedRegions}
        branches={isMobileNational ? branches : hierarchyScope.scopedBranches}
        projects={isMobileNational || canPerform(permissions, 'projects', 'view') ? projects : []}
        sessionToken={sessionToken}
        maxWidth={layout.modalMaxWidth}
        onSaved={() => loadLiveCloud(currentUser.id)}
      />

      {/* IN-APP FULL SCREEN DOCUMENT & RECEIPT PREVIEW MODAL */}
      <Modal visible={Boolean(previewDocModal)} animationType="fade" transparent presentationStyle="overFullScreen" statusBarTranslucent>
        <View style={[styles.modalBackdrop, { backgroundColor: 'rgba(6, 20, 12, 0.92)' }]}>
          <View style={[styles.modalCard, { maxWidth: layout.modalMaxWidth, maxHeight: '92%', backgroundColor: '#FFFFFF' }]}>
            {previewDocModal && (
              <>
                <View style={styles.modalHead}>
                  <View style={{ flex: 1, paddingRight: 10 }}>
                    <Text numberOfLines={1} style={{ color: '#FFFFFF', fontWeight: '800', fontSize: 14 }}>
                      {previewDocModal.title}
                    </Text>
                    {previewDocModal.subtitle ? (
                      <Text numberOfLines={1} style={{ color: NGZ_THEME.lime, fontSize: 11 }}>
                        {previewDocModal.subtitle}
                      </Text>
                    ) : null}
                  </View>
                  <TouchableOpacity
                    onPress={() => {
                      previewSeqRef.current += 1;
                      setPreviewDocModal(null);
                    }}
                  >
                    <X size={20} color="#FFFFFF" />
                  </TouchableOpacity>
                </View>

                <View style={{ padding: 14, alignItems: 'center', justifyContent: 'center', minHeight: 360, backgroundColor: '#F8FAFC' }}>
                  {previewDocModal.error ? (
                    <View style={{ alignItems: 'center', gap: 10, paddingVertical: 28, paddingHorizontal: 16 }}>
                      <Text style={{ fontWeight: '800', fontSize: 14, color: NGZ_THEME.roseInk }}>Document Unavailable</Text>
                      <Text style={{ fontSize: 12, color: NGZ_THEME.muted, textAlign: 'center' }}>{previewDocModal.error}</Text>
                    </View>
                  ) : previewDocModal.loading || !previewDocModal.url ? (
                    <View style={{ alignItems: 'center', gap: 12, paddingVertical: 40 }}>
                      <ActivityIndicator size="large" color={NGZ_THEME.forest} />
                      <Text style={{ fontSize: 12.5, fontWeight: '600', color: NGZ_THEME.muted }}>Opening document...</Text>
                    </View>
                  ) : previewDocModal.isPdf ? (
                    <View style={{ alignItems: 'center', gap: 12, paddingVertical: 28 }}>
                      <FileText size={54} color={NGZ_THEME.forest} />
                      <Text style={{ fontWeight: '800', fontSize: 14, color: NGZ_THEME.ink }}>PDF Document Ready</Text>
                      <TouchableOpacity
                        onPress={() => previewDocModal.url && void Linking.openURL(previewDocModal.url)}
                        style={{ backgroundColor: NGZ_THEME.forest, paddingHorizontal: 18, paddingVertical: 11, borderRadius: 12 }}
                      >
                        <Text style={{ color: NGZ_THEME.lime, fontWeight: '800', fontSize: 13 }}>Open PDF Document</Text>
                      </TouchableOpacity>
                    </View>
                  ) : previewDocModal.svgXml ? (
                    <View
                      style={{
                        width: '100%',
                        height: 260,
                        backgroundColor: '#FFFFFF',
                        borderRadius: 12,
                        borderWidth: 1,
                        borderColor: NGZ_THEME.border,
                        padding: 16,
                        alignItems: 'center',
                        justifyContent: 'center',
                      }}
                    >
                      <SvgXml xml={normalizeSvgForNativePreview(previewDocModal.svgXml)} width="100%" height="100%" />
                    </View>
                  ) : (
                    <View style={{ width: '100%', height: 420, alignItems: 'center', justifyContent: 'center', position: 'relative' }}>
                      <Image
                        key={previewDocModal.url}
                        source={{ uri: previewDocModal.url }}
                        onLoad={() => setPreviewImageLoading(false)}
                        onLoadEnd={() => setPreviewImageLoading(false)}
                        onError={(e) => {
                          setPreviewImageLoading(false);
                          const detail = e?.nativeEvent?.error ? ` (${e.nativeEvent.error})` : '';
                          setPreviewDocModal((prev) =>
                            prev ? { ...prev, error: `Image failed to load cleanly${detail}. Tap Open Externally below.` } : prev
                          );
                        }}
                        style={{ width: '100%', height: 420, borderRadius: 12, backgroundColor: '#FFFFFF' }}
                        resizeMode="contain"
                      />
                      {previewImageLoading && (
                        <View
                          pointerEvents="none"
                          style={{
                            position: 'absolute',
                            top: 0,
                            right: 0,
                            bottom: 0,
                            left: 0,
                            alignItems: 'center',
                            justifyContent: 'center',
                            backgroundColor: 'rgba(248, 250, 252, 0.85)',
                            borderRadius: 12,
                            gap: 10,
                          }}
                        >
                          <ActivityIndicator size="large" color={NGZ_THEME.forest} />
                          <Text style={{ fontSize: 12, fontWeight: '600', color: NGZ_THEME.muted }}>Loading image...</Text>
                        </View>
                      )}
                    </View>
                  )}
                </View>

                <View style={{ padding: 12, borderTopWidth: 1, borderTopColor: NGZ_THEME.border, flexDirection: 'row', gap: 10 }}>
                  <TouchableOpacity
                    disabled={!previewDocModal.url}
                    onPress={() => previewDocModal.url && void Linking.openURL(previewDocModal.url)}
                    style={{
                      flex: 1,
                      backgroundColor: NGZ_THEME.creamAlt,
                      borderRadius: 12,
                      paddingVertical: 10,
                      alignItems: 'center',
                      opacity: previewDocModal.url ? 1 : 0.5,
                    }}
                  >
                    <Text style={{ fontWeight: '700', color: NGZ_THEME.ink, fontSize: 12.5 }}>Open Externally</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    onPress={() => {
                      previewSeqRef.current += 1;
                      setPreviewDocModal(null);
                    }}
                    style={{ flex: 1, backgroundColor: NGZ_THEME.forest, borderRadius: 12, paddingVertical: 10, alignItems: 'center' }}
                  >
                    <Text style={{ fontWeight: '800', color: NGZ_THEME.lime, fontSize: 12.5 }}>Close Preview</Text>
                  </TouchableOpacity>
                </View>
              </>
            )}
          </View>
        </View>
      </Modal>

      <Modal
        visible={Boolean(updateModal)}
        transparent
        animationType="fade"
        onRequestClose={() => {
          if (updateModal?.stage !== 'downloading') setUpdateModal(null);
        }}
      >
        <View
          style={{
            flex: 1,
            backgroundColor: 'rgba(6, 27, 18, 0.72)',
            alignItems: 'center',
            justifyContent: 'center',
            padding: 22,
          }}
        >
          {updateModal && (
            <View
              style={{
                width: '100%',
                maxWidth: 380,
                backgroundColor: '#FFFFFF',
                borderRadius: 20,
                padding: 20,
                gap: 14,
                borderWidth: 1,
                borderColor: NGZ_THEME.border,
              }}
            >
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                <Text style={{ fontSize: 16, fontWeight: '900', color: NGZ_THEME.forest }}>
                  Nova Green Zest v{updateModal.version}
                </Text>
                <Text style={{ fontSize: 12, fontWeight: '800', color: NGZ_THEME.forest }}>
                  {updateModal.stage === 'downloading' ? `${updateModal.percent}%` : updateModal.stage === 'error' ? 'Retry' : 'Ready'}
                </Text>
              </View>

              <Text style={{ fontSize: 12.5, color: NGZ_THEME.ink, lineHeight: 18 }}>
                {updateModal.message}
              </Text>

              {updateModal.stage !== 'error' && (
                <View style={{ gap: 6 }}>
                  <View
                    style={{
                      width: '100%',
                      height: 10,
                      borderRadius: 999,
                      backgroundColor: '#E2E8F0',
                      overflow: 'hidden',
                    }}
                  >
                    <View
                      style={{
                        width: `${Math.max(4, Math.min(100, updateModal.percent))}%`,
                        height: '100%',
                        backgroundColor: NGZ_THEME.forest,
                        borderRadius: 999,
                      }}
                    />
                  </View>
                  {Boolean(updateModal.downloadedMb) && (
                    <Text style={{ fontSize: 11, color: NGZ_THEME.muted, fontWeight: '600' }}>
                      {updateModal.totalMb
                        ? `${updateModal.downloadedMb} MB / ${updateModal.totalMb} MB`
                        : `${updateModal.downloadedMb} MB downloaded`}
                    </Text>
                  )}
                </View>
              )}

              <View style={{ flexDirection: 'row', gap: 10, marginTop: 4 }}>
                {updateModal.stage !== 'downloading' && (
                  <TouchableOpacity
                    onPress={() => setUpdateModal(null)}
                    style={{
                      flex: 1,
                      backgroundColor: NGZ_THEME.creamAlt,
                      borderRadius: 12,
                      paddingVertical: 11,
                      alignItems: 'center',
                    }}
                  >
                    <Text style={{ fontWeight: '700', color: NGZ_THEME.ink, fontSize: 12.5 }}>Close</Text>
                  </TouchableOpacity>
                )}

                {(updateModal.stage === 'permission' || updateModal.stage === 'installing') && (
                  <TouchableOpacity
                    onPress={() =>
                      void launchCachedApkInstall(
                        updateModal.version,
                        updateModal.fileName,
                        updateModal.downloadUrl
                      )
                    }
                    style={{
                      flex: 1.4,
                      backgroundColor: NGZ_THEME.forest,
                      borderRadius: 12,
                      paddingVertical: 11,
                      alignItems: 'center',
                    }}
                  >
                    <Text style={{ fontWeight: '800', color: NGZ_THEME.lime, fontSize: 12.5 }}>
                      Install Now
                    </Text>
                  </TouchableOpacity>
                )}

                {updateModal.stage === 'error' && (
                  <TouchableOpacity
                    onPress={() =>
                      void startInAppApkUpdate(
                        updateModal.downloadUrl,
                        updateModal.version,
                        updateModal.fileName
                      )
                    }
                    style={{
                      flex: 1.4,
                      backgroundColor: NGZ_THEME.forest,
                      borderRadius: 12,
                      paddingVertical: 11,
                      alignItems: 'center',
                    }}
                  >
                    <Text style={{ fontWeight: '800', color: NGZ_THEME.lime, fontSize: 12.5 }}>
                      Retry Download
                    </Text>
                  </TouchableOpacity>
                )}
              </View>
            </View>
          )}
        </View>
      </Modal>

      <SignaturePadModal
        visible={Boolean(sigPadTarget)}
        title={sigPadTarget?.title || 'Draw Signature'}
        onClose={() => setSigPadTarget(null)}
        onSave={(svgMarkup) => {
          if (!sigPadTarget) return;
          const { proposalId, role, title } = sigPadTarget;
          setDrawnSigsByProposal((prev) => ({
            ...prev,
            [proposalId]: {
              ...(prev[proposalId] || {}),
              [role]: svgMarkup,
            },
          }));
          const propObj = proposals.find((pr) => pr.id === proposalId);
          if (propObj && currentUser) {
            void saveMobileProposalSignatureToCloud({
              proposalId: propObj.id,
              proposalNo: propObj.proposal_no,
              investorId: propObj.investor_id,
              role,
              svgMarkup,
              uploadedBy: currentUser.id,
              existingDocs: investorDocuments,
            })
              .then((savedDoc) => {
                setInvestorDocuments((prev) => [
                  savedDoc,
                  ...prev.filter((d) => d.id !== savedDoc.id),
                ]);
                void loadLiveCloud(currentUser.id);
              })
              .catch((err) => {
                Alert.alert(
                  'Signature Cloud Sync Warning',
                  `Signature saved locally for ${title}, but cloud upload to Admin failed: ${
                    err instanceof Error ? err.message : 'Network error'
                  }`
                );
              });
          }
        }}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  lunaLogoCard: {
    width: 120,
    height: 120,
    borderRadius: 30,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 14,
    borderWidth: 1,
    borderColor: NGZ_THEME.border,
    elevation: 8,
    marginBottom: 20,
  },
  ngzLogoCard: {
    width: 108,
    height: 108,
    borderRadius: 26,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 12,
    marginBottom: 18,
  },
  centerForest: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
  authContainer: { flex: 1, backgroundColor: NGZ_THEME.cream },
  authScrollInner: { flexGrow: 1, justifyContent: 'center', alignItems: 'center', padding: 18 },
  authShell: { width: '100%', gap: 20 },
  authShellRow: { flexDirection: 'row', alignItems: 'center' },
  authShellCol: { flexDirection: 'column', alignItems: 'stretch' },
  authBrandPanel: { alignItems: 'center', paddingVertical: 8 },
  logoBadge: {
    borderRadius: 20,
    backgroundColor: '#FFFFFF',
    padding: 9,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 12,
    borderWidth: 1,
    borderColor: NGZ_THEME.border,
  },
  brandTitle: { fontWeight: '900', color: NGZ_THEME.forest },
  brandSub: { fontSize: 12, color: NGZ_THEME.muted, marginTop: 4 },
  authPillBadge: {
    marginTop: 12,
    backgroundColor: NGZ_THEME.lime,
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 99,
  },
  authPillText: { color: NGZ_THEME.forest, fontSize: 11, fontWeight: '800' },
  authCard: {
    backgroundColor: NGZ_THEME.card,
    borderRadius: 24,
    padding: 22,
    gap: 11,
    borderWidth: 1,
    borderColor: NGZ_THEME.border,
    elevation: 4,
  },
  authHeader: { fontSize: 19, fontWeight: '900', color: NGZ_THEME.forest },
  authSub: { fontSize: 12, color: NGZ_THEME.muted, marginBottom: 4 },
  passwordWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: NGZ_THEME.cream,
    borderWidth: 1,
    borderColor: NGZ_THEME.border,
    borderRadius: 14,
  },
  input: {
    backgroundColor: NGZ_THEME.cream,
    borderWidth: 1,
    borderColor: NGZ_THEME.border,
    borderRadius: 14,
    paddingHorizontal: 13,
    fontSize: 13.5,
    color: NGZ_THEME.ink,
  },
  primaryBtn: { backgroundColor: NGZ_THEME.forest, borderRadius: 14, alignItems: 'center', marginTop: 4 },
  primaryBtnText: { color: NGZ_THEME.lime, fontWeight: '900' },
  supportFooter: { marginTop: 8, paddingTop: 10, borderTopWidth: 1, borderTopColor: NGZ_THEME.borderSoft, alignItems: 'center' },
  supportTitle: { fontSize: 9.5, fontWeight: '800', color: NGZ_THEME.subtle, letterSpacing: 1 },
  supportLine: { fontSize: 11, fontWeight: '600', color: NGZ_THEME.muted, marginTop: 2 },
  appContainer: { flex: 1, backgroundColor: NGZ_THEME.cream, position: 'relative' },
  ambientBlobTop: {
    position: 'absolute',
    top: -90,
    right: -70,
    width: 280,
    height: 280,
    borderRadius: 140,
    backgroundColor: 'rgba(196, 227, 68, 0.22)',
  },
  ambientBlobBottom: {
    position: 'absolute',
    bottom: -110,
    left: -90,
    width: 300,
    height: 300,
    borderRadius: 150,
    backgroundColor: 'rgba(13, 74, 31, 0.08)',
  },
  topHeader: {
    backgroundColor: NGZ_THEME.glassStrong,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    borderBottomWidth: 1,
    borderBottomColor: NGZ_THEME.borderSoft,
  },
  headerLogoPill: {
    width: 38,
    height: 38,
    borderRadius: 13,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: NGZ_THEME.borderSoft,
  },
  greeting: { color: NGZ_THEME.ink, fontWeight: '800' },
  roleTag: { color: NGZ_THEME.forestMid, fontWeight: '700', marginTop: 1 },
  iconActionBtn: {
    paddingHorizontal: 9,
    paddingVertical: 8,
    borderRadius: 12,
    backgroundColor: NGZ_THEME.glass,
    borderWidth: 1,
    borderColor: NGZ_THEME.borderSoft,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  headerBadgeDot: {
    position: 'absolute',
    top: 2,
    right: 2,
    minWidth: 15,
    height: 15,
    borderRadius: 99,
    backgroundColor: '#EF4444',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 3,
  },
  headerBadgeText: { color: '#FFFFFF', fontSize: 8.5, fontWeight: '900' },
  updateBanner: {
    backgroundColor: NGZ_THEME.limeSoft,
    borderColor: NGZ_THEME.lime,
    borderWidth: 1,
    borderRadius: 16,
    padding: 11,
  },
  updateBannerText: { fontSize: 11.5, fontWeight: '800', color: NGZ_THEME.forest },
  reminderCard: {
    backgroundColor: NGZ_THEME.glass,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: NGZ_THEME.glassBorder,
    padding: 13,
  },
  remChip: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 13,
  },
  searchBarRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: NGZ_THEME.glassStrong,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: NGZ_THEME.glassBorder,
    paddingHorizontal: 14,
    paddingVertical: 9,
  },
  searchInput: { flex: 1, fontSize: 13, color: NGZ_THEME.ink, paddingVertical: 2 },
  sectionTitle: { fontWeight: '900', color: NGZ_THEME.forest, letterSpacing: -0.2 },
  heroCard: {
    backgroundColor: NGZ_THEME.glassDarkStrong,
    borderRadius: 24,
    padding: 16,
    borderWidth: 1,
    borderColor: NGZ_THEME.glassDarkBorder,
    elevation: 6,
  },
  heroLabel: { color: '#C9DFCE', fontSize: 10.5, fontWeight: '800', letterSpacing: 0.7 },
  heroValue: { color: NGZ_THEME.lime, fontWeight: '900', marginTop: 4 },
  heroSub: { color: '#E2EFE5', fontSize: 11.5, marginTop: 6 },
  liveChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: 'rgba(196,227,68,0.18)',
    borderWidth: 1,
    borderColor: 'rgba(196,227,68,0.28)',
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: 99,
  },
  liveDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: NGZ_THEME.lime },
  liveChipText: { color: NGZ_THEME.lime, fontSize: 9.5, fontWeight: '800' },
  limePillBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    backgroundColor: NGZ_THEME.lime,
    paddingHorizontal: 13,
    paddingVertical: 10,
    borderRadius: 14,
  },
  limePillText: { color: NGZ_THEME.forest, fontSize: 12, fontWeight: '800' },
  kpiCard: {
    backgroundColor: NGZ_THEME.glass,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: NGZ_THEME.glassBorder,
    gap: 5,
  },
  kpiLabel: { fontSize: 11, fontWeight: '700', color: NGZ_THEME.muted },
  kpiVal: { fontWeight: '900', color: NGZ_THEME.forest },
  gridWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  gridCard: {
    backgroundColor: NGZ_THEME.glass,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: NGZ_THEME.glassBorder,
  },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  cardTitle: { fontWeight: '800', fontSize: 14, color: NGZ_THEME.ink },
  cardSub: { fontSize: 12, color: NGZ_THEME.muted },
  cardValue: { fontWeight: '900', fontSize: 14, color: NGZ_THEME.forest },
  statusPill: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 99 },
  filterChip: {
    backgroundColor: NGZ_THEME.glass,
    borderRadius: 13,
    borderWidth: 1,
    borderColor: NGZ_THEME.glassBorder,
    paddingHorizontal: 12,
    paddingVertical: 7,
  },
  filterChipActive: { backgroundColor: NGZ_THEME.forest, borderColor: NGZ_THEME.forest },
  filterChipText: { fontSize: 11, fontWeight: '800', color: NGZ_THEME.muted },
  dockOuter: {
    position: 'absolute',
    bottom: 12,
    left: 12,
    right: 12,
    alignItems: 'center',
  },
  dockBar: {
    width: '100%',
    backgroundColor: NGZ_THEME.glassDarkStrong,
    borderRadius: 26,
    flexDirection: 'row',
    justifyContent: 'space-around',
    paddingVertical: 7,
    paddingHorizontal: 6,
    elevation: 14,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.22)',
  },
  dockBtn: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 6,
    borderRadius: 18,
    gap: 2,
    position: 'relative',
  },
  dockBtnActive: { backgroundColor: NGZ_THEME.lime },
  dockLabel: { fontSize: 9.5, fontWeight: '700', color: '#D1E7D6' },
  dockBadge: {
    position: 'absolute',
    top: 2,
    right: '16%',
    backgroundColor: '#EF4444',
    borderRadius: 99,
    minWidth: 14,
    height: 14,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 3,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(8, 36, 16, 0.48)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 16,
  },
  modalCard: {
    width: '100%',
    backgroundColor: NGZ_THEME.glassStrong,
    borderRadius: 26,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: NGZ_THEME.glassBorder,
    elevation: 16,
  },
  modalHead: {
    backgroundColor: NGZ_THEME.glassDarkStrong,
    paddingHorizontal: 18,
    paddingVertical: 15,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(255,255,255,0.14)',
  },
  detailBox: {
    backgroundColor: NGZ_THEME.glass,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: NGZ_THEME.borderSoft,
    padding: 12,
    gap: 4,
  },
  detailHeading: { fontSize: 10, fontWeight: '800', color: NGZ_THEME.muted, textTransform: 'uppercase' },
});
