'use client';

import React, { useEffect, useState } from 'react';
import {
  DEFAULT_CHART_OF_ACCOUNTS,
  DEFAULT_AGREEMENT_NUMBER_CONFIG,
  DEFAULT_TERMINATION_POLICY,
  canPerform,
  formatAgreementNumber,
  parsePhoneList,
  type AgreementNumberConfig,
  type ChartOfAccountItem,
  type TerminationPolicyConfig,
} from '@novagreen/shared';
import { useApp } from '@/components/AppProvider';
import { getSupabaseBrowser } from '@/lib/supabase';
import {
  DEFAULT_PRINTER_CONFIG,
  exportBrandedPdf,
  exportMultiSheetExcel,
  loadPrinterConfig,
  printFormattedHtml,
  savePrinterConfig,
  triggerBlobDownload,
  type SavedPrinterConfig,
} from '@/lib/exports';
import {
  Database,
  Globe,
  Printer,
  RefreshCw,
  BookOpen,
  Download,
  Upload,
  FileArchive,
  FileText,
  CheckCircle2,
  AlertTriangle,
  HardDrive,
  Smartphone,
  Monitor,
  ScanLine,
  ArrowUpCircle,
  Save,
  Mail,
  MessageSquare,
  Phone,
  Bell,
  Plus,
  Send,
  KeyRound,
} from 'lucide-react';
import { InfoTip } from '@/components/InfoTip';

interface GitHubReleaseAssetSummary {
  name: string;
  size: number;
  downloadUrl: string;
}

interface GitHubReleaseSummary {
  version: string;
  tagName: string;
  name?: string;
  notes?: string;
  publishedAt?: string;
  htmlUrl: string;
  desktopInstaller?: GitHubReleaseAssetSummary | null;
  androidApk?: GitHubReleaseAssetSummary | null;
}

interface DesktopBridge {
  platform?: string;
  appVersion?: string;
  getAppVersion?: () => Promise<string>;
  getUpdateStatus?: () => Promise<{ stage: string; percent?: number; message?: string } | null>;
  getPrinters?: () => Promise<Array<{ name: string; displayName: string; isDefault: boolean }>>;
  openExternal?: (url: string) => Promise<{ ok: boolean }>;
  checkDeltaUpdates?: (p: { apiOrigin: string }) => Promise<{
    updateAvailable?: boolean;
    currentVersion?: string;
    latestVersion?: string;
    feedStatus?: 'connected' | 'no_releases' | 'offline';
    releaseNotes?: string;
    fullPackageBytes?: number;
    deltaBytes?: number;
    skippedUnchangedCount?: number;
    deltaFiles?: Array<{ path: string; sha256: string; size: number; downloadUrl: string }>;
    blockmapAvailable?: boolean;
    source?: string;
    githubRelease?: GitHubReleaseSummary | null;
    error?: string;
  }>;
  downloadDeltaUpdate?: (p: {
    apiOrigin: string;
    deltaFiles: Array<{ path: string; sha256: string; size: number; downloadUrl: string }>;
    latestVersion: string;
    releaseNotes?: string;
    blockmapAvailable?: boolean;
    installerUrl?: string;
  }) => Promise<{ ok: boolean; error?: string }>;
  applyAndRestart?: () => Promise<{ ok: boolean }>;
  onUpdateStatus?: (cb: (status: { stage: string; percent?: number; message?: string }) => void) => () => void;
}

export function SettingsView() {
  const { currentUser, permissions, apiFetch, refreshAll } = useApp();
  const isAdmin =
    currentUser?.role === 'super_admin' ||
    canPerform(permissions, 'admin', 'manage_hierarchy') ||
    canPerform(permissions, 'admin', 'manage_users');

  const [tab, setTab] = useState<'company' | 'backup' | 'printer' | 'updates' | 'fiscal' | 'emails' | 'security'>(
    isAdmin ? 'company' : 'printer'
  );
  const [notice, setNotice] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [newAccountPassword, setNewAccountPassword] = useState('');
  const [confirmAccountPassword, setConfirmAccountPassword] = useState('');
  const [savingPassword, setSavingPassword] = useState(false);

  // 0. COMPANY PROFILE & CONTACTS STATE
  const [companyForm, setCompanyForm] = useState<{
    company_name: string;
    registration_no: string;
    primary_phone: string;
    mobile_numbers: string[];
    email: string;
    website: string;
    address: string;
    branch_notes: string;
  }>({
    company_name: 'Nova Green Zest (Pvt) Ltd.',
    registration_no: '',
    primary_phone: '',
    mobile_numbers: [],
    email: '',
    website: '',
    address: '',
    branch_notes: '',
  });
  const [newCompanyMobile, setNewCompanyMobile] = useState('');
  const [companyRawSettings, setCompanyRawSettings] = useState<Record<string, unknown>>({});
  const [savingCompany, setSavingCompany] = useState(false);

  // 1. BACKUP & RESTORE STATE
  const [backupBusy, setBackupBusy] = useState<string | null>(null);
  const [lastBackupMeta, setLastBackupMeta] = useState<Record<string, unknown> | null>(null);
  const [restoreFile, setRestoreFile] = useState<File | null>(null);
  const [restorePreview, setRestorePreview] = useState<{
    filename: string;
    exportedAt?: string;
    counts?: Record<string, number>;
    isZip: boolean;
  } | null>(null);
  const [restoreBusy, setRestoreBusy] = useState(false);

  // 2. PRINTER & DEVICES STATE
  const [printerCfg, setPrinterCfg] = useState<SavedPrinterConfig>(DEFAULT_PRINTER_CONFIG);
  const [installedPrinters, setInstalledPrinters] = useState<
    Array<{ name: string; displayName: string; isDefault: boolean }>
  >([]);
  const [isDesktopApp, setIsDesktopApp] = useState(false);
  const [desktopVersion, setDesktopVersion] = useState('1.2.4');
  const [scannerTestValue, setScannerTestValue] = useState('');

  // 3. GITHUB & DIFFERENTIAL OTA UPDATES STATE
  const [checkingUpdates, setCheckingUpdates] = useState(false);
  const [updateCheckInfo, setUpdateCheckInfo] = useState<{
    checked?: boolean;
    updateAvailable?: boolean;
    currentVersion?: string;
    latestVersion?: string;
    feedStatus?: 'connected' | 'no_releases' | 'offline';
    releaseNotes?: string;
    fullPackageBytes?: number;
    deltaBytes?: number;
    skippedUnchangedCount?: number;
    deltaFiles?: Array<{ path: string; sha256: string; size: number; downloadUrl: string }>;
    blockmapAvailable?: boolean;
    source?: string;
    githubRelease?: GitHubReleaseSummary | null;
    error?: string;
  } | null>(null);
  const [githubLatest, setGithubLatest] = useState<GitHubReleaseSummary | null>(null);
  const [mobileReleaseInfo, setMobileReleaseInfo] = useState<{
    latestVersion?: string;
    releaseNotes?: string;
    publishedAt?: string;
    fileCount?: number;
  } | null>(null);
  const [updateProgress, setUpdateProgress] = useState<{
    stage?: string;
    percent?: number;
    message?: string;
  } | null>(null);

  const [pubPlatform, setPubPlatform] = useState<'desktop' | 'mobile'>('desktop');
  const [pubVersion, setPubVersion] = useState('1.0.1');
  const [pubNotes, setPubNotes] = useState('Performance optimization and incremental module patches');
  const [pubMandatory, setPubMandatory] = useState(false);
  const [pubFeedUrl, setPubFeedUrl] = useState('');
  const [pubFile, setPubFile] = useState<File | null>(null);
  const [pubBusy, setPubBusy] = useState(false);

  // 4. FISCAL, NUMBERING, TERMINATION & COA STATE
  const [whtRatePct, setWhtRatePct] = useState(5);
  const [citRatePct, setCitRatePct] = useState(30);
  const [coaList, setCoaList] = useState<ChartOfAccountItem[]>(DEFAULT_CHART_OF_ACCOUNTS);
  const [agrConfig, setAgrConfig] = useState<AgreementNumberConfig>(DEFAULT_AGREEMENT_NUMBER_CONFIG);
  const [termPolicy, setTermPolicy] = useState<TerminationPolicyConfig>(DEFAULT_TERMINATION_POLICY);

  // 5. ADMIN EMAIL NOTIFICATION SETTINGS (BREVO SMTP + API)
  const [emailCfg, setEmailCfg] = useState({
    enabled: true,
    smtpHost: 'smtp-relay.brevo.com',
    smtpPort: 587,
    smtpUser: 'c6d346001@smtp-brevo.com',
    smtpPass: '',
    senderName: 'Nova Green Zest',
    senderEmail: 'lunapos.novafresh@gmail.com',
    recipientEmails: [] as string[],
    notifyOnProposal: true,
    notifyOnExpense: true,
    notifyOnDocument: true,
    notifyOnTermination: true,
  });
  const [emailInput, setEmailInput] = useState('');
  const [emailBusy, setEmailBusy] = useState(false);

  // 5B. ADMIN APPROVAL & REMINDER SMS SETTINGS
  const [adminSmsCfg, setAdminSmsCfg] = useState({
    enabled: true,
    adminAlertPhones: [] as string[],
    autoAdminOnApprovalNeeded: true,
    autoAdminOnApproved: true,
    autoAdminOnReminders: true,
    forceNonPromotional: true,
  });
  const [smsPhoneInput, setSmsPhoneInput] = useState('');
  const [smsBusy, setSmsBusy] = useState(false);

  const getDesktopBridge = (): DesktopBridge | undefined =>
    typeof window !== 'undefined'
      ? (window as unknown as { novagreenDesktop?: DesktopBridge }).novagreenDesktop
      : undefined;

  const loadPrinters = async () => {
    const bridge = getDesktopBridge();
    if (bridge?.getPrinters) {
      setIsDesktopApp(true);
      const list = await bridge.getPrinters();
      setInstalledPrinters(list || []);
      if (!printerCfg.printerName && list?.length) {
        const def = list.find((p) => p.isDefault) || list[0];
        if (def) setPrinterCfg((prev) => ({ ...prev, printerName: def.name }));
      }
    }
  };

  useEffect(() => {
    setPrinterCfg(loadPrinterConfig());
    void loadPrinters();

    const bridge = getDesktopBridge();
    if (bridge?.getAppVersion) {
      void bridge.getAppVersion().then((v) => {
        if (v) setDesktopVersion(v);
      }).catch(() => {});
    } else if (bridge?.appVersion) {
      setDesktopVersion(bridge.appVersion);
    }
    if (bridge?.getUpdateStatus) {
      void bridge.getUpdateStatus().then((st) => {
        if (st) setUpdateProgress(st);
      }).catch(() => {});
    }
    const unsub = bridge?.onUpdateStatus?.((st) => {
      setUpdateProgress(st);
    });

    const loadSettings = async () => {
      const sb = getSupabaseBrowser();
      const { data } = await sb
        .from('system_settings')
        .select('key, value')
        .in('key', [
          'company_profile',
          'last_backup_meta',
          'fiscal_rates',
          'chart_of_accounts',
          'release_manifest_mobile',
          'agreement_numbering_config',
          'termination_policy_config',
          'email_notification_config',
          'sms_gateway_config',
        ]);
      if (!data) return;
      for (const row of data) {
        if (row.key === 'company_profile' && row.value && typeof row.value === 'object') {
          const cv = row.value as Record<string, unknown>;
          setCompanyRawSettings(cv);
          setCompanyForm({
            company_name: String(cv.company_name || 'Nova Green Zest (Pvt) Ltd.'),
            registration_no: String(cv.registration_no || ''),
            primary_phone: String(cv.primary_phone || ''),
            mobile_numbers: Array.isArray(cv.mobile_numbers)
              ? cv.mobile_numbers.map((x) => String(x)).filter(Boolean)
              : [],
            email: String(cv.email || ''),
            website: String(cv.website || ''),
            address: String(cv.address || ''),
            branch_notes: String(cv.branch_notes || ''),
          });
        } else if (row.key === 'last_backup_meta' && row.value) {
          setLastBackupMeta(row.value as Record<string, unknown>);
        } else if (row.key === 'fiscal_rates' && row.value) {
          const v = row.value as { whtRatePct?: number; citRatePct?: number };
          if (v.whtRatePct !== undefined) setWhtRatePct(Number(v.whtRatePct));
          if (v.citRatePct !== undefined) setCitRatePct(Number(v.citRatePct));
        } else if (row.key === 'chart_of_accounts' && Array.isArray(row.value)) {
          setCoaList(row.value as ChartOfAccountItem[]);
        } else if (row.key === 'agreement_numbering_config' && row.value) {
          setAgrConfig({
            ...DEFAULT_AGREEMENT_NUMBER_CONFIG,
            ...(row.value as Partial<AgreementNumberConfig>),
          });
        } else if (row.key === 'termination_policy_config' && row.value) {
          setTermPolicy({
            ...DEFAULT_TERMINATION_POLICY,
            ...(row.value as Partial<TerminationPolicyConfig>),
          });
        } else if (row.key === 'email_notification_config' && row.value) {
          const ev = row.value as Partial<typeof emailCfg>;
          const loadedSender =
            ev.senderEmail && !ev.senderEmail.trim().toLowerCase().endsWith('@smtp-brevo.com')
              ? ev.senderEmail
              : 'lunapos.novafresh@gmail.com';
          setEmailCfg((prev) => ({
            ...prev,
            ...ev,
            senderEmail: loadedSender,
            recipientEmails: Array.isArray(ev.recipientEmails) ? ev.recipientEmails : prev.recipientEmails,
          }));
        } else if (row.key === 'sms_gateway_config' && row.value) {
          const sv = row.value as {
            enabled?: boolean;
            adminAlertPhones?: string[];
            autoAdminOnApprovalNeeded?: boolean;
            autoAdminOnApproved?: boolean;
            autoAdminOnReminders?: boolean;
            forceNonPromotional?: boolean;
          };
          setAdminSmsCfg({
            enabled: sv.enabled ?? true,
            adminAlertPhones: parsePhoneList(Array.isArray(sv.adminAlertPhones) ? sv.adminAlertPhones.join(',') : ''),
            autoAdminOnApprovalNeeded: sv.autoAdminOnApprovalNeeded ?? true,
            autoAdminOnApproved: sv.autoAdminOnApproved ?? true,
            autoAdminOnReminders: sv.autoAdminOnReminders ?? true,
            forceNonPromotional: sv.forceNonPromotional ?? true,
          });
        } else if (row.key === 'release_manifest_mobile' && row.value) {
          const m = row.value as {
            version?: string;
            releaseNotes?: string;
            publishedAt?: string;
            files?: unknown[];
          };
          setMobileReleaseInfo({
            latestVersion: m.version,
            releaseNotes: m.releaseNotes,
            publishedAt: m.publishedAt,
            fileCount: m.files?.length || 0,
          });
        }
      }
    };
    void loadSettings();

    return () => {
      if (unsub) unsub();
    };
  }, []);

  // HANDLERS: BACKUP & RESTORE
  const handleDownloadBackup = async (mode: 'db' | 'media' | 'full') => {
    setBackupBusy(mode);
    setNotice(null);
    try {
      const res = await apiFetch(`/api/admin/backup?mode=${mode}`);
      if (!res.ok) {
        const err = await res.json().catch(() => ({ error: 'Backup export failed' }));
        setNotice({ kind: 'err', text: err.error || 'Backup export failed' });
        return;
      }
      const blob = await res.blob();
      const stamp = new Date().toISOString().slice(0, 10);
      const name =
        mode === 'db'
          ? `novagreen-db-backup-${stamp}.json`
          : mode === 'media'
          ? `novagreen-image-vault-backup-${stamp}.zip`
          : `novagreen-complete-backup-${stamp}.zip`;
      triggerBlobDownload(blob, name);
      setNotice({ kind: 'ok', text: `Downloaded ${name}` });
    } finally {
      setBackupBusy(null);
    }
  };

  const handleRestoreFilePick = async (file: File | null) => {
    setRestoreFile(file);
    setRestorePreview(null);
    if (!file) return;
    const lower = file.name.toLowerCase();
    if (lower.endsWith('.json')) {
      try {
        const parsed = JSON.parse(await file.text());
        setRestorePreview({
          filename: file.name,
          exportedAt: parsed.exportedAt,
          counts: parsed.counts,
          isZip: false,
        });
      } catch {
        setNotice({ kind: 'err', text: 'Invalid JSON backup file selected.' });
      }
    } else if (lower.endsWith('.zip')) {
      setRestorePreview({
        filename: file.name,
        isZip: true,
      });
    }
  };

  const handleRunRestore = async () => {
    if (!restoreFile) return;
    setRestoreBusy(true);
    setNotice(null);
    try {
      const fd = new FormData();
      fd.append('file', restoreFile);
      const res = await apiFetch('/api/admin/restore', { method: 'POST', body: fd });
      const data = await res.json();
      if (!res.ok) {
        setNotice({ kind: 'err', text: data.error || 'Restore failed' });
        return;
      }
      await refreshAll();
      const totalRows = Object.values((data.restoredCounts || {}) as Record<string, number>).reduce(
        (s, n) => s + n,
        0
      );
      setNotice({
        kind: 'ok',
        text: `Restore complete: ${totalRows} database records synced, ${data.mediaRestored || 0} vault images restored.`,
      });
      setRestoreFile(null);
      setRestorePreview(null);
    } finally {
      setRestoreBusy(false);
    }
  };

  // HANDLERS: PRINTER & DEVICES
  const handleSavePrinter = async () => {
    savePrinterConfig(printerCfg);
    if (isAdmin) {
      await getSupabaseBrowser()
        .from('system_settings')
        .upsert({ key: 'printer_defaults', value: printerCfg });
    }
    setNotice({ kind: 'ok', text: 'Printer & workstation peripheral profile saved.' });
  };

  const handleTestPrint = async () => {
    const is80 = printerCfg.mode !== 'a4';
    const w = printerCfg.mode === 'thermal_58' ? '54mm' : printerCfg.mode === 'thermal_80' ? '74mm' : '190mm';
    const html = `<!doctype html><html><body style="font-family:Arial,sans-serif;width:${w};margin:0 auto;padding:8px;color:#111;font-size:${is80 ? '11px' : '13px'};">
      <div style="text-align:center;border-bottom:1px dashed #333;padding-bottom:6px;margin-bottom:8px;">
        <div style="font-weight:800;font-size:${is80 ? '14px' : '18px'};">${printerCfg.headerTitle}</div>
        <div style="font-size:10px;color:#555;">${printerCfg.headerSub}</div>
        <div style="font-size:10px;">Reg: ${printerCfg.regNumber}</div>
      </div>
      <div style="font-weight:700;margin-bottom:4px;">PRINTER DIAGNOSTIC RECEIPT</div>
      <div>Mode: ${printerCfg.mode.toUpperCase()}</div>
      <div>Target Device: ${printerCfg.printerName || 'System Default'}</div>
      <div>Date: ${new Date().toLocaleString('en-LK')}</div>
      <div style="border-top:1px dashed #333;margin-top:10px;padding-top:6px;text-align:center;font-size:10px;color:#444;">
        ${printerCfg.footerNote}
      </div>
    </body></html>`;

    const res = await printFormattedHtml({ html, title: 'Test Print', config: printerCfg });
    if (res.ok) setNotice({ kind: 'ok', text: 'Test voucher dispatched to printer.' });
    else setNotice({ kind: 'err', text: res.error || 'Unable to print test voucher.' });
  };

  // HANDLERS: GITHUB RELEASES & DIFFERENTIAL OTA UPDATES
  const fetchGithubLatestRelease = async (): Promise<{
    feedStatus: 'connected' | 'no_releases' | 'offline';
    release: GitHubReleaseSummary | null;
  }> => {
    try {
      const ghRes = await fetch('https://api.github.com/repos/saadromez/novagreen/releases/latest', {
        headers: { Accept: 'application/vnd.github+json' },
      });
      if (!ghRes.ok) {
        return {
          feedStatus: ghRes.status === 404 ? 'no_releases' : 'offline',
          release: null,
        };
      }
      const rel = (await ghRes.json()) as {
        tag_name?: string;
        name?: string;
        body?: string;
        published_at?: string;
        html_url?: string;
        assets?: Array<{ name: string; size: number; browser_download_url: string }>;
      };
      const assets = rel.assets || [];
      const exeAsset = assets.find((a) => /\.exe$/i.test(a.name));
      const apkAsset = assets.find((a) => /\.apk$/i.test(a.name));
      const cleanVer = String(rel.tag_name || rel.name || '1.0.0').replace(/^v/i, '').trim();
      const summary: GitHubReleaseSummary = {
        version: cleanVer,
        tagName: rel.tag_name || `v${cleanVer}`,
        name: rel.name,
        notes: rel.body || '',
        publishedAt: rel.published_at,
        htmlUrl: rel.html_url || 'https://github.com/saadromez/novagreen/releases',
        desktopInstaller: exeAsset
          ? { name: exeAsset.name, size: exeAsset.size, downloadUrl: exeAsset.browser_download_url }
          : null,
        androidApk: apkAsset
          ? { name: apkAsset.name, size: apkAsset.size, downloadUrl: apkAsset.browser_download_url }
          : null,
      };
      setGithubLatest(summary);
      return { feedStatus: 'connected', release: summary };
    } catch {
      return { feedStatus: 'offline', release: null };
    }
  };

  const handleCheckUpdates = async () => {
    setNotice(null);
    setCheckingUpdates(true);
    try {
      const bridge = getDesktopBridge();
      const origin = window.location.origin;

      if (bridge?.checkDeltaUpdates) {
        const info = await bridge.checkDeltaUpdates({ apiOrigin: origin });
        const fallbackGh = !info.githubRelease ? await fetchGithubLatestRelease() : null;
        const resolvedRelease = info.githubRelease || fallbackGh?.release || null;
        const resolvedStatus =
          info.feedStatus || fallbackGh?.feedStatus || (resolvedRelease ? 'connected' : 'offline');
        if (info.currentVersion) setDesktopVersion(info.currentVersion);
        if (resolvedRelease) setGithubLatest(resolvedRelease);
        setUpdateCheckInfo({
          checked: true,
          ...info,
          feedStatus: resolvedStatus,
          githubRelease: resolvedRelease,
        });
        if (info.error) setNotice({ kind: 'err', text: info.error });
      } else {
        const ghCheck = await fetchGithubLatestRelease();
        const res = await fetch(`${origin}/api/updates/check`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ platform: 'desktop', currentVersion: desktopVersion, knownHashes: {} }),
        });
        const data = await res.json().catch(() => ({}));
        setUpdateCheckInfo({
          checked: true,
          ...data,
          currentVersion: desktopVersion,
          feedStatus: ghCheck.feedStatus,
          updateAvailable: Boolean(
            data.updateAvailable || (ghCheck.release && ghCheck.release.version !== desktopVersion)
          ),
          latestVersion: ghCheck.release?.version || data.latestVersion || desktopVersion,
          releaseNotes: ghCheck.release?.notes || data.releaseNotes,
          source: ghCheck.release ? 'github' : 'delta',
          githubRelease: ghCheck.release,
        });
      }
    } finally {
      setCheckingUpdates(false);
    }
  };

  const handleInstallDeltaUpdate = async () => {
    const bridge = getDesktopBridge();
    if (!bridge?.downloadDeltaUpdate || !updateCheckInfo) return;
    const res = await bridge.downloadDeltaUpdate({
      apiOrigin: window.location.origin,
      deltaFiles: updateCheckInfo.deltaFiles || [],
      latestVersion: updateCheckInfo.latestVersion || desktopVersion,
      releaseNotes: updateCheckInfo.releaseNotes,
      blockmapAvailable: updateCheckInfo.blockmapAvailable,
      installerUrl:
        updateCheckInfo.githubRelease?.desktopInstaller?.downloadUrl ||
        githubLatest?.desktopInstaller?.downloadUrl,
    });
    if (!res.ok) {
      setNotice({ kind: 'err', text: res.error || 'Update download failed.' });
    }
  };

  const handlePublishUpdate = async (e: React.FormEvent) => {
    e.preventDefault();
    setPubBusy(true);
    setNotice(null);
    try {
      const fd = new FormData();
      fd.append('platform', pubPlatform);
      fd.append('version', pubVersion);
      fd.append('releaseNotes', pubNotes);
      fd.append('mandatory', String(pubMandatory));
      if (pubFeedUrl) fd.append('feedUrl', pubFeedUrl);
      if (pubFile) fd.append('patchFile', pubFile);

      const res = await apiFetch('/api/updates/publish', { method: 'POST', body: fd });
      const data = await res.json();
      if (!res.ok) {
        setNotice({ kind: 'err', text: data.error || 'Failed to publish update.' });
        return;
      }
      setNotice({
        kind: 'ok',
        text: `Published ${pubPlatform.toUpperCase()} delta release v${pubVersion} (${data.uploadedChangedCount} new/changed file(s) stored; identical files skipped).`,
      });
      setPubFile(null);
    } finally {
      setPubBusy(false);
    }
  };

  const handleSaveFiscal = async () => {
    const sb = getSupabaseBrowser();
    await sb.from('system_settings').upsert([
      { key: 'fiscal_rates', value: { whtRatePct, citRatePct } },
      { key: 'chart_of_accounts', value: coaList },
      { key: 'agreement_numbering_config', value: agrConfig },
      { key: 'termination_policy_config', value: termPolicy },
    ]);
    setNotice({ kind: 'ok', text: 'Agreement Numbering, Termination Policy, Fiscal Rates & Chart of Accounts saved.' });
  };

  const extractValidEmails = (rawText: string) =>
    rawText
      .split(/[\s,;]+/)
      .map((s) => s.trim().toLowerCase())
      .filter((s) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s));

  const persistEmailConfig = async (nextCfg: typeof emailCfg) => {
    const res = await apiFetch('/api/settings/email-config', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(nextCfg),
    });
    const data = await res.json();
    if (!res.ok || !data.ok) {
      throw new Error(data.error || 'Unable to save email configuration');
    }
    return data.config as typeof emailCfg;
  };

  const buildEmailCfgWithPendingInput = () => {
    const pending = extractValidEmails(emailInput);
    const mergedRecipients = Array.from(new Set([...emailCfg.recipientEmails, ...pending]));
    const cleanSender =
      emailCfg.senderEmail.trim() && !emailCfg.senderEmail.trim().toLowerCase().endsWith('@smtp-brevo.com')
        ? emailCfg.senderEmail.trim()
        : 'lunapos.novafresh@gmail.com';
    return {
      cfg: {
        ...emailCfg,
        senderEmail: cleanSender,
        recipientEmails: mergedRecipients,
      },
      addedPending: pending.length > 0,
    };
  };

  const handleAddRecipientEmail = async () => {
    const raw = emailInput.trim();
    if (!raw) return;
    const parts = extractValidEmails(raw);
    if (parts.length === 0) {
      setNotice({ kind: 'err', text: 'Enter a valid email address (e.g. director@novagreenzest.com).' });
      return;
    }
    const nextCfg = {
      ...emailCfg,
      recipientEmails: Array.from(new Set([...emailCfg.recipientEmails, ...parts])),
    };
    setEmailCfg(nextCfg);
    setEmailInput('');
    setEmailBusy(true);
    setNotice(null);
    try {
      const saved = await persistEmailConfig(nextCfg);
      setEmailCfg((prev) => ({ ...prev, ...saved, smtpPass: '' }));
      setNotice({
        kind: 'ok',
        text: `Added & saved Admin email: ${parts.join(', ')} (${saved.recipientEmails.length} active total).`,
      });
    } catch (err) {
      setNotice({ kind: 'err', text: err instanceof Error ? err.message : 'Unable to save recipient email' });
    } finally {
      setEmailBusy(false);
    }
  };

  const handleRemoveRecipientEmail = async (targetEmail: string) => {
    const nextCfg = {
      ...emailCfg,
      recipientEmails: emailCfg.recipientEmails.filter((e) => e !== targetEmail),
    };
    setEmailCfg(nextCfg);
    try {
      await persistEmailConfig(nextCfg);
      setNotice({ kind: 'ok', text: `Removed ${targetEmail} from Admin approval alerts.` });
    } catch {
      // Keep local update visible; Save button can retry
    }
  };

  const handleSaveEmailSettings = async () => {
    setEmailBusy(true);
    setNotice(null);
    try {
      const { cfg, addedPending } = buildEmailCfgWithPendingInput();
      if (addedPending) setEmailInput('');
      const saved = await persistEmailConfig(cfg);
      setEmailCfg((prev) => ({ ...prev, ...saved, smtpPass: '' }));
      setNotice({
        kind: 'ok',
        text: `Admin approval email settings saved (${saved.recipientEmails.length} recipient${
          saved.recipientEmails.length === 1 ? '' : 's'
        }: ${saved.recipientEmails.length > 0 ? saved.recipientEmails.join(', ') : 'Super Admin fallback'}).`,
      });
    } catch (err) {
      setNotice({ kind: 'err', text: err instanceof Error ? err.message : 'Unable to save email settings' });
    } finally {
      setEmailBusy(false);
    }
  };

  const handleSendTestEmail = async () => {
    setEmailBusy(true);
    setNotice(null);
    try {
      const { cfg, addedPending } = buildEmailCfgWithPendingInput();
      if (addedPending) setEmailInput('');
      const saved = await persistEmailConfig(cfg);
      setEmailCfg((prev) => ({ ...prev, ...saved, smtpPass: '' }));

      const res = await apiFetch('/api/notifications/approval-email', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          eventType: 'test',
          title: 'Test Admin Approval Alert (Brevo Verified Relay)',
          referenceNo: `TEST-${new Date().toISOString().slice(0, 10)}`,
          investorOrVendor: 'Nova Green Zest Head Office Test',
          notes: 'Verifying email delivery to configured Admin recipients.',
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        throw new Error(data.error || data.skippedReason || 'Test email failed');
      }
      setNotice({
        kind: 'ok',
        text: `Test approval email sent cleanly to: ${(data.sentTo || []).join(', ')}`,
      });
    } catch (err) {
      setNotice({ kind: 'err', text: err instanceof Error ? err.message : 'Test email delivery failed' });
    } finally {
      setEmailBusy(false);
    }
  };

  const persistAdminSmsConfig = async (cfgToSave: typeof adminSmsCfg) => {
    const res = await apiFetch('/api/settings/sms-config', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        enabled: cfgToSave.enabled,
        adminAlertPhones: cfgToSave.adminAlertPhones,
        autoAdminOnApprovalNeeded: cfgToSave.autoAdminOnApprovalNeeded,
        autoAdminOnApproved: cfgToSave.autoAdminOnApproved,
        autoAdminOnReminders: cfgToSave.autoAdminOnReminders,
        forceNonPromotional: cfgToSave.forceNonPromotional,
      }),
    });
    const data = await res.json();
    if (!res.ok || !data.ok) {
      throw new Error(data.error || 'Unable to save Admin SMS alert numbers');
    }
    return data.config as {
      enabled: boolean;
      adminAlertPhones: string[];
      autoAdminOnApprovalNeeded: boolean;
      autoAdminOnApproved: boolean;
      autoAdminOnReminders: boolean;
      forceNonPromotional: boolean;
    };
  };

  const buildAdminSmsWithPendingInput = () => {
    const pending = parsePhoneList(smsPhoneInput);
    const mergedPhones = Array.from(new Set([...adminSmsCfg.adminAlertPhones, ...pending]));
    return {
      cfg: {
        ...adminSmsCfg,
        adminAlertPhones: mergedPhones,
      },
      addedPending: pending.length > 0,
    };
  };

  const handleAddAdminPhone = async () => {
    const raw = smsPhoneInput.trim();
    if (!raw) return;
    const parts = parsePhoneList(raw);
    if (parts.length === 0) {
      setNotice({ kind: 'err', text: 'Enter a valid Sri Lanka mobile number (e.g. 076 976 2129).' });
      return;
    }
    const nextCfg = {
      ...adminSmsCfg,
      adminAlertPhones: Array.from(new Set([...adminSmsCfg.adminAlertPhones, ...parts])),
    };
    setAdminSmsCfg(nextCfg);
    setSmsPhoneInput('');
    setSmsBusy(true);
    setNotice(null);
    try {
      const saved = await persistAdminSmsConfig(nextCfg);
      setAdminSmsCfg({
        enabled: saved.enabled,
        adminAlertPhones: saved.adminAlertPhones || [],
        autoAdminOnApprovalNeeded: saved.autoAdminOnApprovalNeeded,
        autoAdminOnApproved: saved.autoAdminOnApproved,
        autoAdminOnReminders: saved.autoAdminOnReminders,
        forceNonPromotional: saved.forceNonPromotional ?? true,
      });
      setNotice({
        kind: 'ok',
        text: `Added & saved Admin SMS phone: ${parts.join(', ')} (${(saved.adminAlertPhones || []).length} active total).`,
      });
    } catch (err) {
      setNotice({ kind: 'err', text: err instanceof Error ? err.message : 'Unable to save Admin phone number' });
    } finally {
      setSmsBusy(false);
    }
  };

  const handleRemoveAdminPhone = async (targetPhone: string) => {
    const nextCfg = {
      ...adminSmsCfg,
      adminAlertPhones: adminSmsCfg.adminAlertPhones.filter((p) => p !== targetPhone),
    };
    setAdminSmsCfg(nextCfg);
    try {
      await persistAdminSmsConfig(nextCfg);
      setNotice({ kind: 'ok', text: `Removed ${targetPhone} from Admin SMS alerts & reminders.` });
    } catch {
      // Keep local update visible; Save button can retry
    }
  };

  const handleSaveAdminSmsSettings = async () => {
    setSmsBusy(true);
    setNotice(null);
    try {
      const { cfg, addedPending } = buildAdminSmsWithPendingInput();
      if (addedPending) setSmsPhoneInput('');
      const saved = await persistAdminSmsConfig(cfg);
      setAdminSmsCfg({
        enabled: saved.enabled,
        adminAlertPhones: saved.adminAlertPhones || [],
        autoAdminOnApprovalNeeded: saved.autoAdminOnApprovalNeeded,
        autoAdminOnApproved: saved.autoAdminOnApproved,
        autoAdminOnReminders: saved.autoAdminOnReminders,
        forceNonPromotional: saved.forceNonPromotional ?? true,
      });
      const count = (saved.adminAlertPhones || []).length;
      setNotice({
        kind: 'ok',
        text: `Admin SMS alert settings saved (${count} number${count === 1 ? '' : 's'}${count > 0 ? `: ${saved.adminAlertPhones.join(', ')}` : ''}).`,
      });
    } catch (err) {
      setNotice({ kind: 'err', text: err instanceof Error ? err.message : 'Unable to save Admin SMS settings' });
    } finally {
      setSmsBusy(false);
    }
  };

  const handleSendTestAdminSms = async () => {
    setSmsBusy(true);
    setNotice(null);
    try {
      const { cfg, addedPending } = buildAdminSmsWithPendingInput();
      if (addedPending) setSmsPhoneInput('');
      const saved = await persistAdminSmsConfig(cfg);
      setAdminSmsCfg({
        enabled: saved.enabled,
        adminAlertPhones: saved.adminAlertPhones || [],
        autoAdminOnApprovalNeeded: saved.autoAdminOnApprovalNeeded,
        autoAdminOnApproved: saved.autoAdminOnApproved,
        autoAdminOnReminders: saved.autoAdminOnReminders,
        forceNonPromotional: saved.forceNonPromotional ?? true,
      });

      const res = await apiFetch('/api/sms/reminders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode: 'test' }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        throw new Error(data.error || data.gatewayMessage || 'Admin test SMS failed');
      }
      setNotice({
        kind: 'ok',
        text: `Test Admin alert SMS sent (Code ${data.gatewayCode || 200}) to: ${(data.recipients || []).join(', ')}`,
      });
    } catch (err) {
      setNotice({ kind: 'err', text: err instanceof Error ? err.message : 'Admin test SMS failed' });
    } finally {
      setSmsBusy(false);
    }
  };

  const handleSendReminderDigestSms = async () => {
    setSmsBusy(true);
    setNotice(null);
    try {
      const { cfg, addedPending } = buildAdminSmsWithPendingInput();
      if (addedPending) setSmsPhoneInput('');
      await persistAdminSmsConfig(cfg);

      const res = await apiFetch('/api/sms/reminders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode: 'digest' }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        throw new Error(data.error || data.gatewayMessage || 'Reminder SMS failed');
      }
      setNotice({
        kind: 'ok',
        text: `Reminder digest SMS sent to ${(data.recipients || []).join(', ')}: "${data.renderedMessage}"`,
      });
    } catch (err) {
      setNotice({ kind: 'err', text: err instanceof Error ? err.message : 'Unable to send reminder digest SMS' });
    } finally {
      setSmsBusy(false);
    }
  };

  const handleSaveCompanyProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingCompany(true);
    setNotice(null);
    try {
      const sb = getSupabaseBrowser();
      const nextPayload = {
        ...companyRawSettings,
        company_name: companyForm.company_name.trim() || 'Nova Green Zest (Pvt) Ltd.',
        registration_no: companyForm.registration_no.trim(),
        primary_phone: companyForm.primary_phone.trim(),
        mobile_numbers: companyForm.mobile_numbers.map((m) => m.trim()).filter(Boolean),
        email: companyForm.email.trim(),
        website: companyForm.website.trim(),
        address: companyForm.address.trim(),
        branch_notes: companyForm.branch_notes.trim(),
        updated_at: new Date().toISOString(),
      };
      const { error } = await sb.from('system_settings').upsert({
        key: 'company_profile',
        value: nextPayload,
        updated_by: currentUser?.id || null,
        updated_at: new Date().toISOString(),
      });
      if (error) throw new Error(error.message);
      setCompanyRawSettings(nextPayload);
      await refreshAll();
      setNotice({ kind: 'ok', text: 'Company Profile, Mobile Numbers & Address saved and synced across Desktop & Mobile.' });
    } catch (err) {
      setNotice({ kind: 'err', text: err instanceof Error ? err.message : 'Unable to save company profile' });
    } finally {
      setSavingCompany(false);
    }
  };

  const tabs = [
    { id: 'company', label: 'Company Profile & Contacts', icon: Globe, show: isAdmin },
    { id: 'backup', label: 'Backup & Restore', icon: Database, show: isAdmin },
    { id: 'printer', label: 'Printer & Devices', icon: Printer, show: true },
    { id: 'updates', label: 'Updates (Desktop & Mobile)', icon: RefreshCw, show: true },
    { id: 'emails', label: 'Admin Alerts (Email & SMS)', icon: Bell, show: isAdmin },
    { id: 'fiscal', label: 'Agreement No, Fiscal & CoA', icon: BookOpen, show: isAdmin },
    { id: 'security', label: 'Account & Password', icon: KeyRound, show: true },
  ].filter((t) => t.show);

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-2">
        <h1 className="text-2xl font-bold text-slate-900">Settings</h1>
        <InfoTip text="Company profile, mobile numbers, address, backups, printer setup, updates, admin SMS & email alerts, and fiscal accounts." />
      </div>

      {notice && (
        <div
          className={`px-4 py-3 rounded-2xl text-xs font-semibold flex items-center gap-2 border ${
            notice.kind === 'ok'
              ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
              : 'bg-rose-50 text-rose-800 border-rose-200'
          }`}
        >
          {notice.kind === 'ok' ? <CheckCircle2 className="w-4 h-4 shrink-0" /> : <AlertTriangle className="w-4 h-4 shrink-0" />}
          <span>{notice.text}</span>
        </div>
      )}

      <div className="flex flex-wrap gap-2">
        {tabs.map((t) => {
          const Icon = t.icon;
          const active = tab === t.id;
          return (
            <button
              key={t.id}
              onClick={() => setTab(t.id as typeof tab)}
              className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold cursor-pointer transition ${
                active ? 'bg-[#16A34A] hover:bg-[#15803D] text-white shadow-xs' : 'bg-white border border-slate-200 text-slate-600'
              }`}
            >
              <Icon className="w-4 h-4" /> {t.label}
            </button>
          );
        })}
      </div>

      {/* TAB 0: COMPANY PROFILE, MOBILE NUMBERS & ADDRESS */}
      {tab === 'company' && isAdmin && (
        <form onSubmit={handleSaveCompanyProfile} className="bg-white rounded-2xl border border-slate-200 p-6 shadow-xs space-y-5 max-w-3xl">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="font-bold text-slate-900">Company Profile, Mobile Numbers &amp; Address</h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Update official company details, hotline/mobile numbers, and head office address. Synced live to Desktop, Web &amp; Android.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
            <label className="space-y-1">
              <span className="font-semibold text-slate-700">Company Legal Name</span>
              <input
                value={companyForm.company_name}
                onChange={(e) => setCompanyForm({ ...companyForm, company_name: e.target.value })}
                placeholder="Nova Green Zest (Pvt) Ltd."
                className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm font-medium"
                required
              />
            </label>
            <label className="space-y-1">
              <span className="font-semibold text-slate-700">Business Registration No</span>
              <input
                value={companyForm.registration_no}
                onChange={(e) => setCompanyForm({ ...companyForm, registration_no: e.target.value })}
                placeholder="e.g. PV 00291482"
                className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm"
              />
            </label>
            <label className="space-y-1">
              <span className="font-semibold text-slate-700">Primary Hotline / Mobile Number</span>
              <input
                value={companyForm.primary_phone}
                onChange={(e) => setCompanyForm({ ...companyForm, primary_phone: e.target.value })}
                placeholder="e.g. +94 77 123 4567"
                className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm"
              />
            </label>
            <label className="space-y-1">
              <span className="font-semibold text-slate-700">Official Email</span>
              <input
                type="email"
                value={companyForm.email}
                onChange={(e) => setCompanyForm({ ...companyForm, email: e.target.value })}
                placeholder="info@novagreenzest.lk"
                className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm"
              />
            </label>
            <label className="space-y-1 sm:col-span-2">
              <span className="font-semibold text-slate-700">Website</span>
              <input
                value={companyForm.website}
                onChange={(e) => setCompanyForm({ ...companyForm, website: e.target.value })}
                placeholder="https://novagreenzest.lk"
                className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm"
              />
            </label>
          </div>

          <div className="space-y-2 text-xs">
            <span className="font-semibold text-slate-700 block">Additional Company Mobile / Hotline Numbers</span>
            <div className="flex gap-2">
              <input
                value={newCompanyMobile}
                onChange={(e) => setNewCompanyMobile(e.target.value)}
                placeholder="Add another mobile/WhatsApp number (e.g. +94 71 234 5678)"
                className="flex-1 rounded-xl border border-slate-200 px-3 py-2 text-sm"
              />
              <button
                type="button"
                onClick={() => {
                  const clean = newCompanyMobile.trim();
                  if (!clean) return;
                  setCompanyForm((prev) => ({
                    ...prev,
                    mobile_numbers: [...prev.mobile_numbers, clean],
                  }));
                  setNewCompanyMobile('');
                }}
                className="px-4 py-2 rounded-xl bg-[#0D4A1F] text-[#C4E344] font-bold cursor-pointer"
              >
                + Add Number
              </button>
            </div>
            {companyForm.mobile_numbers.length > 0 && (
              <div className="flex flex-wrap gap-2 pt-1">
                {companyForm.mobile_numbers.map((num, idx) => (
                  <span
                    key={`${num}-${idx}`}
                    className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 font-semibold"
                  >
                    {num}
                    <button
                      type="button"
                      onClick={() =>
                        setCompanyForm((prev) => ({
                          ...prev,
                          mobile_numbers: prev.mobile_numbers.filter((_, i) => i !== idx),
                        }))
                      }
                      className="text-rose-600 hover:text-rose-800 font-black cursor-pointer"
                    >
                      ×
                    </button>
                  </span>
                ))}
              </div>
            )}
          </div>

          <label className="space-y-1 text-xs block">
            <span className="font-semibold text-slate-700">Head Office Registered Address</span>
            <textarea
              rows={3}
              value={companyForm.address}
              onChange={(e) => setCompanyForm({ ...companyForm, address: e.target.value })}
              placeholder="No. ..., Street, City, Sri Lanka"
              className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm"
            />
          </label>

          <label className="space-y-1 text-xs block">
            <span className="font-semibold text-slate-700">Additional Branch / Office Notes (Optional)</span>
            <textarea
              rows={2}
              value={companyForm.branch_notes}
              onChange={(e) => setCompanyForm({ ...companyForm, branch_notes: e.target.value })}
              placeholder="Regional office addresses or customer support hours..."
              className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm"
            />
          </label>

          <button
            type="submit"
            disabled={savingCompany}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#16A34A] hover:bg-[#15803D] text-white text-xs font-bold cursor-pointer disabled:opacity-60"
          >
            <Save className="w-4 h-4" />
            {savingCompany ? 'Saving Company Profile...' : 'Save Company Profile & Contacts'}
          </button>
        </form>
      )}

      {/* TAB 1: BACKUP & RESTORE */}
      {tab === 'backup' && isAdmin && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-xs space-y-4">
            <div className="flex items-center gap-2.5">
              <HardDrive className="w-5 h-5 text-emerald-600" />
              <h3 className="font-bold text-slate-900">Export Backups</h3>
            </div>
            <p className="text-xs text-slate-500">
              Download an instant database snapshot (.json), all uploaded Investor KYC &amp; expense voucher images (.zip), or a complete disaster-recovery archive.
            </p>

            {lastBackupMeta && (
              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-600">
                Last Export: <strong>{String(lastBackupMeta.mode || 'Backup')}</strong> on{' '}
                {lastBackupMeta.exportedAt ? new Date(String(lastBackupMeta.exportedAt)).toLocaleString() : 'N/A'} by{' '}
                <strong>{String(lastBackupMeta.exportedBy || 'Admin')}</strong>
              </div>
            )}

            <div className="space-y-2.5">
              <button
                onClick={() => handleDownloadBackup('db')}
                disabled={backupBusy !== null}
                className="w-full flex items-center justify-between px-4 py-3 rounded-xl bg-[#0D4A1F] text-white text-xs font-bold cursor-pointer disabled:opacity-60"
              >
                <span className="flex items-center gap-2">
                  <Database className="w-4 h-4 text-[#C4E344]" />
                  Full Database Backup (.json)
                </span>
                <span>{backupBusy === 'db' ? 'Exporting...' : 'Download JSON'}</span>
              </button>

              <button
                onClick={() => handleDownloadBackup('media')}
                disabled={backupBusy !== null}
                className="w-full flex items-center justify-between px-4 py-3 rounded-xl bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-900 text-xs font-bold cursor-pointer disabled:opacity-60"
              >
                <span className="flex items-center gap-2">
                  <FileArchive className="w-4 h-4 text-emerald-600" />
                  Image &amp; Document Vault Backup (.zip)
                </span>
                <span>{backupBusy === 'media' ? 'Zipping Images...' : 'Download Images ZIP'}</span>
              </button>

              <button
                onClick={() => handleDownloadBackup('full')}
                disabled={backupBusy !== null}
                className="w-full flex items-center justify-between px-4 py-3 rounded-xl bg-[#16A34A] hover:bg-[#15803D] text-white text-xs font-bold cursor-pointer disabled:opacity-60"
              >
                <span className="flex items-center gap-2">
                  <Download className="w-4 h-4" />
                  Complete Backup (Database + All Images .zip)
                </span>
                <span>{backupBusy === 'full' ? 'Bundling All...' : 'Download Full ZIP'}</span>
              </button>
            </div>
          </div>

          <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-xs space-y-4">
            <div className="flex items-center gap-2.5">
              <Upload className="w-5 h-5 text-blue-600" />
              <h3 className="font-bold text-slate-900">Restore Database or Image Vault</h3>
            </div>
            <p className="text-xs text-slate-500">
              Select a previously exported <code>.json</code> database snapshot or <code>.zip</code> complete archive to restore records &amp; images.
            </p>

            <label className="block p-6 rounded-2xl border-2 border-dashed border-slate-300 bg-slate-50 hover:border-[#0D4A1F] text-center cursor-pointer transition">
              <Upload className="w-6 h-6 text-slate-400 mx-auto mb-2" />
              <div className="text-xs font-bold text-slate-700">
                {restoreFile ? restoreFile.name : 'Choose .json or .zip backup file'}
              </div>
              <input
                type="file"
                accept=".json,.zip"
                className="hidden"
                onChange={(e) => void handleRestoreFilePick(e.target.files?.[0] || null)}
              />
            </label>

            {restorePreview && (
              <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-xs space-y-1.5">
                <div className="font-bold text-amber-900">Ready to Restore: {restorePreview.filename}</div>
                {restorePreview.exportedAt && (
                  <div className="text-amber-800">
                    Snapshot Time: {new Date(restorePreview.exportedAt).toLocaleString()}
                  </div>
                )}
                {restorePreview.counts && (
                  <div className="text-[11px] text-amber-700">
                    Tables: {Object.entries(restorePreview.counts).map(([k, v]) => `${k} (${v})`).join(', ')}
                  </div>
                )}
                {restorePreview.isZip && (
                  <div className="text-amber-800">ZIP archive will restore both database rows &amp; image vault objects.</div>
                )}
              </div>
            )}

            <button
              type="button"
              disabled={!restoreFile || restoreBusy}
              onClick={handleRunRestore}
              className="w-full py-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold cursor-pointer disabled:opacity-40"
            >
              {restoreBusy ? 'Restoring Data...' : 'Confirm & Execute Restore'}
            </button>
          </div>
        </div>
      )}

      {/* TAB 2: PRINTER & PERIPHERALS */}
      {tab === 'printer' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-xs space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Printer className="w-5 h-5 text-emerald-600" />
                <h3 className="font-bold text-slate-900">Printer Configuration</h3>
              </div>
              {isDesktopApp && (
                <button
                  onClick={loadPrinters}
                  className="text-xs font-semibold text-emerald-700 hover:underline cursor-pointer"
                >
                  Refresh Windows Printers
                </button>
              )}
            </div>

            <div className="grid grid-cols-3 gap-2">
              {(
                [
                  { id: 'thermal_80', label: '80mm Thermal POS' },
                  { id: 'thermal_58', label: '58mm Pocket POS' },
                  { id: 'a4', label: 'A4 Laser / Inkjet' },
                ] as const
              ).map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setPrinterCfg({ ...printerCfg, mode: m.id })}
                  className={`py-2.5 px-3 rounded-xl text-xs font-bold border cursor-pointer ${
                    printerCfg.mode === m.id
                      ? 'bg-[#0D4A1F] text-[#C4E344] border-[#0D4A1F]'
                      : 'bg-slate-50 text-slate-700 border-slate-200'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>

            <label className="block text-xs">
              <span className="text-slate-500 font-semibold block mb-1">Target Printer Device</span>
              {installedPrinters.length > 0 ? (
                <select
                  value={printerCfg.printerName}
                  onChange={(e) => setPrinterCfg({ ...printerCfg, printerName: e.target.value })}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                >
                  <option value="">System Default Printer</option>
                  {installedPrinters.map((p) => (
                    <option key={p.name} value={p.name}>
                      {p.displayName} {p.isDefault ? '(Default)' : ''}
                    </option>
                  ))}
                </select>
              ) : (
                <input
                  value={printerCfg.printerName}
                  onChange={(e) => setPrinterCfg({ ...printerCfg, printerName: e.target.value })}
                  placeholder="Browser Print Dialog (or enter Desktop printer name)"
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                />
              )}
            </label>

            <div className="grid grid-cols-2 gap-3 text-xs">
              <label>
                <span className="text-slate-500 font-semibold block mb-1">Receipt Header Title</span>
                <input
                  value={printerCfg.headerTitle}
                  onChange={(e) => setPrinterCfg({ ...printerCfg, headerTitle: e.target.value })}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2"
                />
              </label>
              <label>
                <span className="text-slate-500 font-semibold block mb-1">Company Reg / PV No</span>
                <input
                  value={printerCfg.regNumber}
                  onChange={(e) => setPrinterCfg({ ...printerCfg, regNumber: e.target.value })}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2"
                />
              </label>
            </div>

            <label className="block text-xs">
              <span className="text-slate-500 font-semibold block mb-1">Receipt Footer Message</span>
              <input
                value={printerCfg.footerNote}
                onChange={(e) => setPrinterCfg({ ...printerCfg, footerNote: e.target.value })}
                className="w-full rounded-xl border border-slate-200 px-3 py-2"
              />
            </label>

            <div className="space-y-2 text-xs pt-1">
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={printerCfg.silentPrint}
                  onChange={(e) => setPrinterCfg({ ...printerCfg, silentPrint: e.target.checked })}
                />
                <span className="font-semibold text-slate-700">Silent Direct Print (No Windows Print Popup in Desktop)</span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={printerCfg.autoPrintOnApproval}
                  onChange={(e) => setPrinterCfg({ ...printerCfg, autoPrintOnApproval: e.target.checked })}
                />
                <span className="font-semibold text-slate-700">Auto-print voucher when a Payout or Approval is completed</span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={printerCfg.cashDrawerEnabled}
                  onChange={(e) => setPrinterCfg({ ...printerCfg, cashDrawerEnabled: e.target.checked })}
                />
                <span className="font-semibold text-slate-700">Enable RJ11 Cash Drawer Kick Pulse via Thermal Printer</span>
              </label>
            </div>

            <div className="flex gap-2 pt-2">
              <button
                type="button"
                onClick={handleSavePrinter}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#16A34A] hover:bg-[#15803D] text-white text-xs font-bold cursor-pointer"
              >
                <Save className="w-3.5 h-3.5" /> Save Device Config
              </button>
              <button
                type="button"
                onClick={handleTestPrint}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#0D4A1F] text-white text-xs font-bold cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5 text-[#C4E344]" /> Print Test Voucher
              </button>
            </div>
          </div>

          <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-xs space-y-4">
            <div className="flex items-center gap-2">
              <ScanLine className="w-5 h-5 text-blue-600" />
              <h3 className="font-bold text-slate-900">Scanner &amp; Connected Peripherals Test</h3>
            </div>
            <p className="text-xs text-slate-500">
              Plug in any USB / Bluetooth HID Barcode or NIC QR scanner and scan below to verify input capture.
            </p>
            <input
              value={scannerTestValue}
              onChange={(e) => setScannerTestValue(e.target.value)}
              placeholder="Click here and scan a barcode or NIC QR..."
              className="w-full rounded-xl border border-slate-200 px-3 py-3 text-sm font-mono bg-slate-50"
            />
            {scannerTestValue && (
              <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs font-semibold text-emerald-800">
                Captured Input: <span className="font-mono">{scannerTestValue}</span>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 3: CLOUD SOFTWARE UPDATES (DESKTOP & MOBILE) */}
      {tab === 'updates' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Client Updater Card */}
          <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-xs space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Monitor className="w-5 h-5 text-emerald-600" />
                <h3 className="font-bold text-slate-900">Software Updates</h3>
                <InfoTip text="Checks Nova Green Zest Cloud Update Server for the latest Windows Desktop and Android releases." />
              </div>
              <span className="px-2.5 py-0.5 rounded-full bg-slate-100 text-xs font-bold">v{desktopVersion}</span>
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={checkingUpdates}
                onClick={handleCheckUpdates}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#0D4A1F] text-[#C4E344] text-xs font-bold cursor-pointer disabled:opacity-60"
              >
                <RefreshCw className={`w-4 h-4 ${checkingUpdates ? 'animate-spin' : ''}`} />{' '}
                {checkingUpdates ? 'Checking...' : 'Check for Updates'}
              </button>
            </div>

            {updateCheckInfo?.checked && (
              <div
                className={`p-4 rounded-xl border space-y-2.5 text-xs ${
                  updateCheckInfo.feedStatus === 'offline' && !updateCheckInfo.updateAvailable
                    ? 'bg-amber-50 border-amber-200'
                    : 'bg-slate-50 border-slate-200'
                }`}
              >
                <div className="font-bold text-slate-900">
                  {updateCheckInfo.updateAvailable
                    ? `Update v${updateCheckInfo.latestVersion} Available`
                    : updateCheckInfo.feedStatus === 'offline'
                    ? 'Unable to reach update server right now'
                    : updateCheckInfo.feedStatus === 'no_releases'
                    ? `Running v${desktopVersion} — no newer release published yet`
                    : `Up to date (v${desktopVersion})`}
                </div>
                {updateCheckInfo.releaseNotes && (
                  <div className="text-slate-600 whitespace-pre-line">{updateCheckInfo.releaseNotes}</div>
                )}
                <div className="text-slate-500">
                  Update Channel:{' '}
                  <strong className="text-[#0D4A1F]">Nova Green Zest Official Cloud</strong>
                  {(updateCheckInfo.deltaBytes || 0) > 0 && (
                    <span>
                      {' '}
                      • Package Size: <strong>{((updateCheckInfo.deltaBytes || 0) / 1024).toFixed(1)} KB</strong>
                    </span>
                  )}
                </div>

                <div className="flex flex-wrap gap-2 pt-1">
                  {updateCheckInfo.updateAvailable &&
                    isDesktopApp &&
                    updateProgress?.stage !== 'downloading' &&
                    updateProgress?.stage !== 'ready' && (
                    <button
                      type="button"
                      onClick={handleInstallDeltaUpdate}
                      className="px-4 py-2 rounded-xl bg-[#16A34A] hover:bg-[#15803D] text-white font-bold cursor-pointer"
                    >
                      Download &amp; Apply Update
                    </button>
                  )}
                </div>
              </div>
            )}

            {updateProgress && (
              <div
                className={`p-3 rounded-xl border text-xs space-y-2 ${
                  updateProgress.stage === 'error'
                    ? 'bg-amber-50 border-amber-200'
                    : 'bg-emerald-50 border-emerald-200'
                }`}
              >
                <div className="flex items-center justify-between gap-2 font-bold text-slate-900">
                  <span>{updateProgress.message}</span>
                  {typeof updateProgress.percent === 'number' && updateProgress.stage === 'downloading' && (
                    <span>{updateProgress.percent}%</span>
                  )}
                </div>
                {typeof updateProgress.percent === 'number' && updateProgress.stage === 'downloading' && (
                  <div className="w-full h-2 rounded-full bg-emerald-200 overflow-hidden">
                    <div
                      className="h-full bg-[#16A34A] transition-all"
                      style={{ width: `${Math.min(100, Math.max(0, updateProgress.percent))}%` }}
                    />
                  </div>
                )}
                {updateProgress.stage === 'ready' && isDesktopApp && (
                  <button
                    type="button"
                    onClick={() => void getDesktopBridge()?.applyAndRestart?.()}
                    className="px-3.5 py-1.5 rounded-lg bg-[#0D4A1F] text-[#C4E344] font-bold cursor-pointer"
                  >
                    Restart &amp; Install Update
                  </button>
                )}
              </div>
            )}

            {/* Mobile APK + App Sync Summary */}
            <div className="pt-3 border-t border-slate-100 flex items-start justify-between gap-3 text-xs">
              <div className="flex items-start gap-2.5">
                <Smartphone className="w-4 h-4 text-[#0D4A1F] mt-0.5 shrink-0" />
                <div>
                  <div className="font-bold text-slate-800">
                    Android App Release:{' '}
                    {githubLatest?.version
                      ? `v${githubLatest.version}`
                      : mobileReleaseInfo?.latestVersion
                      ? `v${mobileReleaseInfo.latestVersion}`
                      : 'v1.2.0 (Current)'}
                  </div>
                  <div className="text-slate-500">
                    {githubLatest?.androidApk
                      ? `${githubLatest.androidApk.name} (${(githubLatest.androidApk.size / 1024 / 1024).toFixed(1)} MB) ready to download.`
                      : mobileReleaseInfo?.releaseNotes || 'Android app automatically checks for new releases.'}
                  </div>
                </div>
              </div>
              <span className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-50 border border-emerald-200 text-[#0D4A1F] font-bold">
                In-App Auto-Update
              </span>
            </div>
          </div>

          {/* Admin Release Publisher */}
          {isAdmin && (
            <form onSubmit={handlePublishUpdate} className="bg-white rounded-2xl border border-slate-200 p-6 shadow-xs space-y-3">
              <div className="flex items-center gap-2">
                <ArrowUpCircle className="w-5 h-5 text-blue-600" />
                <h3 className="font-bold text-slate-900">Publish Incremental OTA Release</h3>
              </div>
              <p className="text-xs text-slate-500">
                Upload a <code>.zip</code> patch bundle, changed JS bundle/asset, or <code>.blockmap</code> + <code>latest.yml</code> feed URL. Unchanged files are automatically skipped.
              </p>

              <div className="grid grid-cols-2 gap-3 text-xs">
                <label>
                  <span className="text-slate-500 font-semibold block mb-1">Target App</span>
                  <select
                    value={pubPlatform}
                    onChange={(e) => setPubPlatform(e.target.value as 'desktop' | 'mobile')}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                  >
                    <option value="desktop">Windows Desktop App</option>
                    <option value="mobile">Android Mobile App</option>
                  </select>
                </label>
                <label>
                  <span className="text-slate-500 font-semibold block mb-1">New Version *</span>
                  <input
                    required
                    value={pubVersion}
                    onChange={(e) => setPubVersion(e.target.value)}
                    placeholder="e.g. 1.0.2"
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                  />
                </label>
              </div>

              <label className="block text-xs">
                <span className="text-slate-500 font-semibold block mb-1">Release Notes</span>
                <input
                  required
                  value={pubNotes}
                  onChange={(e) => setPubNotes(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                />
              </label>

              <label className="block text-xs">
                <span className="text-slate-500 font-semibold block mb-1">
                  Optional Blockmap / Expo Updates Feed URL
                </span>
                <input
                  value={pubFeedUrl}
                  onChange={(e) => setPubFeedUrl(e.target.value)}
                  placeholder="https://updates.novagreen.lk/desktop (optional)"
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                />
              </label>

              <label className="flex items-center gap-2 p-3 rounded-xl border border-dashed border-slate-300 bg-slate-50 text-xs cursor-pointer">
                <Upload className="w-4 h-4 text-emerald-600" />
                <span>{pubFile ? pubFile.name : 'Attach Delta Patch (.zip or changed asset)'}</span>
                <input
                  type="file"
                  className="hidden"
                  onChange={(e) => setPubFile(e.target.files?.[0] || null)}
                />
              </label>

              <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={pubMandatory}
                  onChange={(e) => setPubMandatory(e.target.checked)}
                />
                Mark as mandatory update
              </label>

              <button
                type="submit"
                disabled={pubBusy}
                className="w-full py-2.5 rounded-xl bg-[#16A34A] hover:bg-[#15803D] text-white text-xs font-bold cursor-pointer disabled:opacity-60"
              >
                {pubBusy ? 'Hashing & Publishing Delta...' : 'Publish Incremental Update'}
              </button>
            </form>
          )}
        </div>
      )}

      {/* TAB 4: NUMBERING, FISCAL YEAR & CHART OF ACCOUNTS */}
      {tab === 'fiscal' && isAdmin && (
        <div className="space-y-6">
          {/* Agreement Number Generator Customization */}
          <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-xs space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="font-bold text-slate-900">Agreement Numbering Format &amp; Sequence</h3>
                <p className="text-xs text-slate-500">
                  Customize how official Legal-size Agreement Numbers are automatically generated upon creation and final approval.
                </p>
              </div>
              <div className="px-4 py-2 rounded-xl bg-[#0D4A1F] text-white text-xs flex items-center gap-2">
                <span className="text-emerald-200/75 font-semibold">Live Preview:</span>
                <span className="font-mono font-extrabold text-[#C4E344] text-sm">
                  {formatAgreementNumber(agrConfig, agrConfig.nextSequence, { branchCode: 'BLG' })}
                </span>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 text-xs">
              <label>
                <span className="text-slate-500 font-semibold block mb-1">Prefix (e.g. NGZ-AGR, AGR)</span>
                <input
                  value={agrConfig.prefix}
                  onChange={(e) => setAgrConfig({ ...agrConfig, prefix: e.target.value })}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm font-mono font-bold"
                />
              </label>

              <label>
                <span className="text-slate-500 font-semibold block mb-1">Separator</span>
                <select
                  value={agrConfig.separator}
                  onChange={(e) => setAgrConfig({ ...agrConfig, separator: e.target.value as '-' | '/' | '' })}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm bg-white font-semibold"
                >
                  <option value="-">Hyphen (-)</option>
                  <option value="/">Slash (/)</option>
                  <option value="">None</option>
                </select>
              </label>

              <label>
                <span className="text-slate-500 font-semibold block mb-1">Year Token</span>
                <select
                  value={agrConfig.includeYear ? agrConfig.yearFormat : 'NONE'}
                  onChange={(e) => {
                    const val = e.target.value;
                    if (val === 'NONE') {
                      setAgrConfig({ ...agrConfig, includeYear: false });
                    } else {
                      setAgrConfig({ ...agrConfig, includeYear: true, yearFormat: val as 'YYYY' | 'YY' });
                    }
                  }}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm bg-white font-semibold"
                >
                  <option value="YYYY">Full Year (2026)</option>
                  <option value="YY">Short Year (26)</option>
                  <option value="NONE">Do Not Include Year</option>
                </select>
              </label>

              <label>
                <span className="text-slate-500 font-semibold block mb-1">Next Sequence Number</span>
                <input
                  type="number"
                  min={1}
                  value={agrConfig.nextSequence}
                  onChange={(e) => setAgrConfig({ ...agrConfig, nextSequence: Math.max(1, Number(e.target.value)) })}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm font-mono font-bold"
                />
              </label>

              <label>
                <span className="text-slate-500 font-semibold block mb-1">Sequence Zero-Padding Digits</span>
                <select
                  value={agrConfig.paddingDigits}
                  onChange={(e) => setAgrConfig({ ...agrConfig, paddingDigits: Number(e.target.value) })}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm bg-white font-semibold"
                >
                  <option value={3}>3 Digits (001)</option>
                  <option value={4}>4 Digits (0001)</option>
                  <option value={5}>5 Digits (00001)</option>
                  <option value={6}>6 Digits (000001)</option>
                </select>
              </label>

              <label>
                <span className="text-slate-500 font-semibold block mb-1">Branch Code Inclusion</span>
                <div className="flex items-center gap-2 rounded-xl border border-slate-200 px-3 py-2">
                  <input
                    type="checkbox"
                    checked={agrConfig.includeBranchCode}
                    onChange={(e) => setAgrConfig({ ...agrConfig, includeBranchCode: e.target.checked })}
                    className="accent-[#16A34A]"
                  />
                  <span className="font-semibold text-slate-700">Include Branch Code (e.g. BLG)</span>
                </div>
              </label>
            </div>
          </div>

          {/* Early Agreement Termination & Penalty Rules (Clause 6) */}
          <div className="bg-white rounded-2xl border border-rose-200/80 p-6 shadow-xs space-y-4">
            <div>
              <h3 className="font-bold text-slate-900">Early Agreement Termination &amp; Penalty Policy (Clause 6)</h3>
              <p className="text-xs text-slate-500">
                Configure cancellation penalties, benefit recovery, and administrative closure fees when an active client requests early termination.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 text-xs">
              <label>
                <span className="text-slate-500 font-semibold block mb-1">Default Penalty Rate (% of Principal)</span>
                <input
                  type="number"
                  min={0}
                  max={100}
                  step="0.5"
                  value={termPolicy.defaultPenaltyPct}
                  onChange={(e) => setTermPolicy({ ...termPolicy, defaultPenaltyPct: Number(e.target.value) })}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm font-bold"
                />
              </label>

              <label>
                <span className="text-slate-500 font-semibold block mb-1">Admin / Legal Fee (LKR)</span>
                <input
                  type="number"
                  min={0}
                  step="500"
                  value={termPolicy.adminFeeLkr}
                  onChange={(e) => setTermPolicy({ ...termPolicy, adminFeeLkr: Number(e.target.value) })}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm font-bold"
                />
              </label>

              <label className="flex items-center gap-2 rounded-xl border border-slate-200 px-3 py-2 mt-5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={termPolicy.deductBenefitsAlreadyPaid}
                  onChange={(e) => setTermPolicy({ ...termPolicy, deductBenefitsAlreadyPaid: e.target.checked })}
                  className="accent-[#16A34A]"
                />
                <span className="font-semibold text-slate-700">Deduct Benefits Paid</span>
              </label>

              <label className="flex items-center gap-2 rounded-xl border border-slate-200 px-3 py-2 mt-5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={termPolicy.deductCommissions}
                  onChange={(e) => setTermPolicy({ ...termPolicy, deductCommissions: e.target.checked })}
                  className="accent-[#16A34A]"
                />
                <span className="font-semibold text-slate-700">Deduct Commissions</span>
              </label>
            </div>

            <label className="block text-xs">
              <span className="text-slate-500 font-semibold block mb-1">Legal Clause 6 Termination Policy Note</span>
              <input
                value={termPolicy.clauseNote}
                onChange={(e) => setTermPolicy({ ...termPolicy, clauseNote: e.target.value })}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs"
              />
            </label>
          </div>

          <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-xs space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="font-bold text-slate-900">Sri Lanka Fiscal Rates &amp; LKAS 1 Chart of Accounts</h3>
                <p className="text-xs text-slate-500">
                  Standard Sri Lanka Financial Year: April 1 – March 31. Customize WHT/CIT defaults and account labels.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() =>
                    exportMultiSheetExcel(
                      [
                        {
                          sheetName: 'Fiscal & Policy',
                          rows: [
                            { Setting: 'Default Investor WHT / AIT Rate (%)', Value: whtRatePct },
                            { Setting: 'Corporate Income Tax Rate (%)', Value: citRatePct },
                            {
                              Setting: 'Agreement Format Preview',
                              Value: formatAgreementNumber(agrConfig, agrConfig.nextSequence || 1),
                            },
                            { Setting: 'Agreement Prefix', Value: agrConfig.prefix },
                            { Setting: 'Early Termination Penalty (%)', Value: termPolicy.defaultPenaltyPct },
                            { Setting: 'Termination Admin Fee (LKR)', Value: termPolicy.adminFeeLkr },
                          ],
                        },
                        {
                          sheetName: 'LKAS 1 Chart of Accounts',
                          rows: coaList.map((acc) => ({
                            Code: acc.code,
                            AccountTitle: acc.name,
                            Class: acc.accountType,
                            NormalSide: acc.normalSide,
                          })),
                        },
                      ],
                      `NGZ-Fiscal-CoA-Config-${new Date().toISOString().slice(0, 10)}.xlsx`
                    )
                  }
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" /> Export Excel
                </button>
                <button
                  type="button"
                  onClick={() =>
                    void exportBrandedPdf({
                      title: 'Sri Lanka Fiscal Rates & LKAS 1 Chart of Accounts',
                      subtitle: `WHT/AIT: ${whtRatePct}% • Corporate Tax: ${citRatePct}% • Agreement Preview: ${formatAgreementNumber(agrConfig, agrConfig.nextSequence || 1)}`,
                      columns: ['Account Code', 'Account Title', 'Class', 'Normal Side'],
                      rows: coaList.map((acc) => [acc.code, acc.name, acc.accountType, acc.normalSide]),
                      filename: `NGZ-Fiscal-CoA-${new Date().toISOString().slice(0, 10)}.pdf`,
                    })
                  }
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#0D4A1F] text-[#C4E344] text-xs font-bold cursor-pointer"
                >
                  <FileText className="w-3.5 h-3.5" /> Export PDF
                </button>
                <button
                  onClick={handleSaveFiscal}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#16A34A] hover:bg-[#15803D] text-white text-xs font-bold cursor-pointer"
                >
                  <Save className="w-3.5 h-3.5" /> Save Numbering, Fiscal &amp; CoA Config
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 max-w-lg text-xs">
              <label>
                <span className="text-slate-500 font-semibold block mb-1">Default Investor WHT / AIT Rate (%)</span>
                <input
                  type="number"
                  step="0.5"
                  value={whtRatePct}
                  onChange={(e) => setWhtRatePct(Number(e.target.value))}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm font-bold"
                />
              </label>
              <label>
                <span className="text-slate-500 font-semibold block mb-1">Standard Corporate Income Tax Rate (%)</span>
                <input
                  type="number"
                  step="1"
                  value={citRatePct}
                  onChange={(e) => setCitRatePct(Number(e.target.value))}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm font-bold"
                />
              </label>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-50 text-slate-500 uppercase">
                  <tr>
                    <th className="py-2 px-3">Account Code</th>
                    <th className="py-2 px-3">Account Title</th>
                    <th className="py-2 px-3">Class</th>
                    <th className="py-2 px-3">Normal Side</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {coaList.map((acc, i) => (
                    <tr key={acc.code}>
                      <td className="py-2 px-3 font-mono font-bold">{acc.code}</td>
                      <td className="py-2 px-3">
                        <input
                          value={acc.name}
                          onChange={(e) => {
                            const next = [...coaList];
                            next[i] = { ...acc, name: e.target.value };
                            setCoaList(next);
                          }}
                          className="w-full rounded-lg border border-slate-200 px-2.5 py-1"
                        />
                      </td>
                      <td className="py-2 px-3 text-slate-500">{acc.accountType}</td>
                      <td className="py-2 px-3 text-slate-500">{acc.normalSide}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 5: ADMIN ALERTS (APPROVAL & REMINDER SMS + EMAIL) */}
      {tab === 'emails' && isAdmin && (
        <div className="space-y-6">
          <div className="bg-white rounded-2xl border border-[#E2E8F0] p-6 shadow-xs space-y-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h3 className="font-bold text-[#0D4A1F] text-base flex items-center gap-2">
                  <MessageSquare className="w-4 h-4 text-[#16A34A]" />
                  Admin Approval &amp; Reminder SMS Numbers
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Add one or multiple Admin mobile numbers (e.g. <span className="font-mono font-semibold">076 976 2129</span>). All listed Admin numbers receive instant Mobitel SMS alerts whenever approvals are needed, proposals are approved, or payment/approval reminders trigger.
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={smsBusy}
                  onClick={() => void handleSendReminderDigestSms()}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-amber-200 bg-amber-50 hover:bg-amber-100 text-amber-900 text-xs font-extrabold cursor-pointer disabled:opacity-50"
                >
                  <Bell className="w-3.5 h-3.5" /> Send Reminder Digest Now
                </button>
                <button
                  type="button"
                  disabled={smsBusy}
                  onClick={() => void handleSendTestAdminSms()}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] hover:border-[#0D4A1F] text-[#0D4A1F] text-xs font-extrabold cursor-pointer disabled:opacity-50"
                >
                  <Send className="w-3.5 h-3.5" /> Send Test Admin SMS
                </button>
                <button
                  type="button"
                  disabled={smsBusy}
                  onClick={() => void handleSaveAdminSmsSettings()}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#0D4A1F] hover:bg-[#083615] text-[#C4E344] text-xs font-extrabold cursor-pointer disabled:opacity-50"
                >
                  <Save className="w-3.5 h-3.5" /> {smsBusy ? 'Saving...' : 'Save Admin SMS'}
                </button>
              </div>
            </div>

            <div className="p-4 rounded-xl bg-[#F8FAFC] border border-[#E2E8F0] space-y-3">
              <label className="block text-xs font-bold text-[#0D4A1F]">
                Add Admin Phone Number(s) (Supports Sri Lanka format e.g. 076 976 2129, +94769762129, or comma-separated)
              </label>
              <div className="flex flex-wrap gap-2">
                <input
                  type="text"
                  placeholder="e.g. 076 976 2129, 077 123 4567"
                  value={smsPhoneInput}
                  onChange={(e) => setSmsPhoneInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      void handleAddAdminPhone();
                    }
                  }}
                  className="flex-1 min-w-[240px] rounded-xl border border-[#E2E8F0] bg-white px-3.5 py-2 text-xs font-mono text-slate-900"
                />
                <button
                  type="button"
                  disabled={smsBusy}
                  onClick={() => void handleAddAdminPhone()}
                  className="inline-flex items-center gap-1 px-4 py-2 rounded-xl bg-[#0D4A1F] text-[#C4E344] text-xs font-bold cursor-pointer disabled:opacity-50"
                >
                  <Plus className="w-3.5 h-3.5" /> Add Phone
                </button>
              </div>

              <div className="flex flex-wrap gap-2 pt-1">
                {adminSmsCfg.adminAlertPhones.map((ph) => (
                  <span
                    key={ph}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#0D4A1F] text-white text-xs font-mono font-semibold"
                  >
                    <Phone className="w-3 h-3 text-[#C4E344]" />
                    {ph}
                    <button
                      type="button"
                      onClick={() => void handleRemoveAdminPhone(ph)}
                      title={`Remove ${ph}`}
                      className="ml-1 text-emerald-200 hover:text-white font-bold cursor-pointer"
                    >
                      ×
                    </button>
                  </span>
                ))}
                {adminSmsCfg.adminAlertPhones.length === 0 && (
                  <span className="text-xs text-amber-700 font-medium">
                    No Admin SMS phone numbers configured yet — add a number above to receive instant approval &amp; reminder SMS alerts.
                  </span>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 text-xs">
              {(
                [
                  { key: 'enabled', label: 'Enable Live Mobitel SMS Sending' },
                  { key: 'forceNonPromotional', label: 'Non-Promotional Mode (Type 0 — Rs. 0.50/SMS vs Rs. 1.00)' },
                  { key: 'autoAdminOnApprovalNeeded', label: 'SMS Admins on Approval Needed (Proposals / Expenses / KYC / Termination)' },
                  { key: 'autoAdminOnApproved', label: 'SMS Admins When Proposal Approved' },
                  { key: 'autoAdminOnReminders', label: 'Auto Daily Payout & Approval Reminder SMS' },
                ] as const
              ).map((item) => (
                <label
                  key={item.key}
                  className="flex items-start gap-2.5 p-3 rounded-xl border border-[#E2E8F0] bg-white cursor-pointer"
                >
                  <input
                    type="checkbox"
                    checked={Boolean(adminSmsCfg[item.key])}
                    onChange={(e) => setAdminSmsCfg({ ...adminSmsCfg, [item.key]: e.target.checked })}
                    className="accent-[#0D4A1F] mt-0.5"
                  />
                  <span className="font-semibold text-slate-800">{item.label}</span>
                </label>
              ))}
            </div>
          </div>

          <div className="bg-white rounded-2xl border border-[#E2E8F0] p-6 shadow-xs space-y-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h3 className="font-bold text-[#0D4A1F] text-base">Admin Approval Email Recipients</h3>
                <p className="text-xs text-slate-500">
                  Add one, two, or multiple Admin email addresses. Every time a BDO or officer submits a proposal, expense voucher, or KYC/agreement document for approval, all listed Admins receive an instant email alert.
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={emailBusy}
                  onClick={() => void handleSendTestEmail()}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] hover:border-[#0D4A1F] text-[#0D4A1F] text-xs font-extrabold cursor-pointer disabled:opacity-50"
                >
                  <Send className="w-3.5 h-3.5" /> Send Test Email
                </button>
                <button
                  type="button"
                  disabled={emailBusy}
                  onClick={() => void handleSaveEmailSettings()}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#0D4A1F] hover:bg-[#083615] text-[#C4E344] text-xs font-extrabold cursor-pointer disabled:opacity-50"
                >
                  <Save className="w-3.5 h-3.5" /> {emailBusy ? 'Saving...' : 'Save Email Settings'}
                </button>
              </div>
            </div>

            {/* Multi-Email Add Bar */}
            <div className="p-4 rounded-xl bg-[#F8FAFC] border border-[#E2E8F0] space-y-3">
              <label className="block text-xs font-bold text-[#0D4A1F]">
                Add Admin Notification Email Address (Supports 1, 2, or multiple separated by comma)
              </label>
              <div className="flex flex-wrap gap-2">
                <input
                  type="text"
                  placeholder="e.g. director@novagreenzest.com, admin@novagreenzest.com"
                  value={emailInput}
                  onChange={(e) => setEmailInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      void handleAddRecipientEmail();
                    }
                  }}
                  className="flex-1 min-w-[240px] rounded-xl border border-[#E2E8F0] bg-white px-3.5 py-2 text-xs text-slate-900"
                />
                <button
                  type="button"
                  disabled={emailBusy}
                  onClick={() => void handleAddRecipientEmail()}
                  className="inline-flex items-center gap-1 px-4 py-2 rounded-xl bg-[#0D4A1F] text-[#C4E344] text-xs font-bold cursor-pointer disabled:opacity-50"
                >
                  <Plus className="w-3.5 h-3.5" /> Add Email
                </button>
              </div>

              <div className="flex flex-wrap gap-2 pt-1">
                {emailCfg.recipientEmails.map((em) => (
                  <span
                    key={em}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#0D4A1F] text-white text-xs font-semibold"
                  >
                    <Mail className="w-3 h-3 text-[#C4E344]" />
                    {em}
                    <button
                      type="button"
                      onClick={() => void handleRemoveRecipientEmail(em)}
                      className="ml-1 text-emerald-200 hover:text-white font-bold cursor-pointer"
                    >
                      ×
                    </button>
                  </span>
                ))}
                {emailCfg.recipientEmails.length === 0 && (
                  <span className="text-xs text-amber-700 font-medium">
                    No custom emails added yet — alerts will fall back to active Super Admin user emails, or add your exact Admin emails above.
                  </span>
                )}
              </div>
            </div>

            {/* Event Trigger Toggles */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
              {(
                [
                  { key: 'enabled', label: 'Enable All Approval Email Alerts' },
                  { key: 'notifyOnProposal', label: 'New Proposal Submitted by BDO / Officer' },
                  { key: 'notifyOnExpense', label: 'Pending Expense / Voucher Submitted' },
                  { key: 'notifyOnDocument', label: 'KYC / Identity / Agreement Document Saved' },
                  { key: 'notifyOnTermination', label: 'Early Termination Requests' },
                ] as const
              ).map((item) => (
                <label
                  key={item.key}
                  className="flex items-center gap-2.5 p-3 rounded-xl border border-[#E2E8F0] bg-white cursor-pointer"
                >
                  <input
                    type="checkbox"
                    checked={Boolean(emailCfg[item.key])}
                    onChange={(e) => setEmailCfg({ ...emailCfg, [item.key]: e.target.checked })}
                    className="accent-[#0D4A1F]"
                  />
                  <span className="font-semibold text-slate-800">{item.label}</span>
                </label>
              ))}
            </div>

            {/* Brevo SMTP & Sender Identity Configuration */}
            <div className="pt-3 border-t border-slate-100 space-y-3">
              <h4 className="text-xs font-extrabold uppercase text-[#0D4A1F]">
                Brevo SMTP Relay &amp; Sender Details
              </h4>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
                <label>
                  <span className="text-slate-500 font-semibold block mb-1">Sender Display Name</span>
                  <input
                    value={emailCfg.senderName}
                    onChange={(e) => setEmailCfg({ ...emailCfg, senderName: e.target.value })}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2"
                  />
                </label>
                <label>
                  <span className="text-slate-500 font-semibold block mb-1">Verified Sender Email</span>
                  <input
                    value={emailCfg.senderEmail}
                    onChange={(e) => setEmailCfg({ ...emailCfg, senderEmail: e.target.value })}
                    placeholder="Verified Brevo sender email"
                    className="w-full rounded-xl border border-slate-200 px-3 py-2"
                  />
                </label>
                <label>
                  <span className="text-slate-500 font-semibold block mb-1">SMTP Server Host</span>
                  <input
                    value={emailCfg.smtpHost}
                    onChange={(e) => setEmailCfg({ ...emailCfg, smtpHost: e.target.value })}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 font-mono"
                  />
                </label>
                <label>
                  <span className="text-slate-500 font-semibold block mb-1">SMTP Port</span>
                  <input
                    type="number"
                    value={emailCfg.smtpPort}
                    onChange={(e) => setEmailCfg({ ...emailCfg, smtpPort: Number(e.target.value) })}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 font-mono"
                  />
                </label>
                <label>
                  <span className="text-slate-500 font-semibold block mb-1">SMTP Login User</span>
                  <input
                    value={emailCfg.smtpUser}
                    onChange={(e) => setEmailCfg({ ...emailCfg, smtpUser: e.target.value })}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 font-mono"
                  />
                </label>
                <label>
                  <span className="text-slate-500 font-semibold block mb-1">Override SMTP Key (Optional)</span>
                  <input
                    type="password"
                    value={emailCfg.smtpPass}
                    onChange={(e) => setEmailCfg({ ...emailCfg, smtpPass: e.target.value })}
                    placeholder="Pre-configured Brevo Key Active"
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 font-mono"
                  />
                </label>
              </div>
            </div>

            <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-950 space-y-1.5">
              <div className="font-bold flex items-center gap-1.5">
                <Mail className="w-4 h-4 text-amber-700" />
                Brevo Delivery Requirement — Authorised IPs &amp; Verified Sender
              </div>
              <p className="text-amber-900 leading-relaxed">
                If Brevo blocks sending with <code className="px-1 py-0.5 rounded bg-amber-100 font-mono">525 5.7.1 Unauthorized IP address</code> or{' '}
                <code className="px-1 py-0.5 rounded bg-amber-100 font-mono">unrecognised IP address</code>, open{' '}
                <a
                  href="https://app.brevo.com/security/authorised_ips"
                  target="_blank"
                  rel="noreferrer"
                  className="font-bold underline text-[#0D4A1F]"
                >
                  https://app.brevo.com/security/authorised_ips
                </a>{' '}
                in your Brevo account and either <strong>Deactivate &ldquo;Authorised IPs&rdquo;</strong> or add this office/server IP address. Also ensure the <strong>Verified Sender Email</strong> above is verified under Brevo → Senders &amp; Domains.
              </p>
            </div>
          </div>
        </div>
      )}

      {/* TAB: ACCOUNT & PASSWORD (ALL STAFF ROLES) */}
      {tab === 'security' && (
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            setNotice(null);
            const pw = newAccountPassword.trim();
            if (pw.length < 6) {
              setNotice({ kind: 'err', text: 'New password must be at least 6 characters.' });
              return;
            }
            if (pw !== confirmAccountPassword.trim()) {
              setNotice({ kind: 'err', text: 'New password and confirmation do not match.' });
              return;
            }
            setSavingPassword(true);
            try {
              const supabase = getSupabaseBrowser();
              const { error } = await supabase.auth.updateUser({ password: pw });
              if (error) throw new Error(error.message);
              setNewAccountPassword('');
              setConfirmAccountPassword('');
              setNotice({ kind: 'ok', text: 'Your password has been updated successfully.' });
            } catch (err) {
              setNotice({
                kind: 'err',
                text: err instanceof Error ? err.message : 'Unable to update password',
              });
            } finally {
              setSavingPassword(false);
            }
          }}
          className="bg-white rounded-2xl border border-slate-200 p-6 shadow-xs space-y-5 max-w-xl"
        >
          <div>
            <h3 className="font-bold text-slate-900 flex items-center gap-2">
              <KeyRound className="w-4 h-4 text-[#0D4A1F]" />
              Account Security &amp; Password Change
            </h3>
            <p className="text-xs text-slate-500 mt-1">
              Signed in as <strong className="text-slate-800">{currentUser?.full_name || 'Staff User'}</strong> ({currentUser?.email})
            </p>
          </div>

          <div className="space-y-3 text-xs">
            <label className="block">
              <span className="text-slate-600 font-semibold block mb-1">New Password (min 6 characters)</span>
              <input
                type="password"
                value={newAccountPassword}
                onChange={(e) => setNewAccountPassword(e.target.value)}
                placeholder="Enter new password"
                required
                minLength={6}
                className="w-full rounded-xl border border-slate-200 px-3 py-2.5 focus:outline-none focus:border-[#0D4A1F]"
              />
            </label>
            <label className="block">
              <span className="text-slate-600 font-semibold block mb-1">Confirm New Password</span>
              <input
                type="password"
                value={confirmAccountPassword}
                onChange={(e) => setConfirmAccountPassword(e.target.value)}
                placeholder="Re-enter new password"
                required
                minLength={6}
                className="w-full rounded-xl border border-slate-200 px-3 py-2.5 focus:outline-none focus:border-[#0D4A1F]"
              />
            </label>
          </div>

          <div className="pt-2">
            <button
              type="submit"
              disabled={savingPassword}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#0D4A1F] text-[#C4E344] text-xs font-bold hover:bg-[#14532D] disabled:opacity-60 cursor-pointer"
            >
              <Save className="w-4 h-4" />
              {savingPassword ? 'Updating Password...' : 'Update My Password'}
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
