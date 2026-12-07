'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  DEFAULT_SMS_GATEWAY_CONFIG,
  OFFICIAL_NGZ_SMS_TEMPLATES,
  canPerform,
  containsNonAscii,
  detectTheroName,
  normalizeSriLankaPhone,
  parsePhoneList,
  renderSmsTemplate,
  type SmsGatewayConfig,
  type SmsLogRecord,
  type SmsTemplateId,
} from '@novagreen/shared';
import { useApp } from '@/components/AppProvider';
import { getSupabaseBrowser } from '@/lib/supabase';
import { exportBrandedPdf, exportMultiSheetExcel } from '@/lib/exports';
import {
  Cake,
  CheckCircle2,
  Download,
  ExternalLink,
  FileText,
  History,
  Lock,
  MessageSquare,
  Plus,
  RefreshCw,
  Send,
  Settings,
  Sparkles,
  Trash2,
  Users,
  XCircle,
  AlertTriangle,
} from 'lucide-react';
import { InfoTip } from '@/components/InfoTip';

type SmsTab = 'compose' | 'birthdays' | 'logs' | 'gateway';

interface SelectedRecipient {
  key: string;
  phone: string;
  name: string;
  source: 'investor' | 'staff' | 'custom';
  accountNo?: string | null;
  investorCode?: string;
}

const TRIGGER_LABELS: Record<string, string> = {
  benefit_paid: 'Benefit Payout',
  investment_created: 'Investment Created',
  investment_approved: 'Investment Approved',
  client_created: 'Client Created',
  birthday_wish: 'Birthday Wish',
  custom_broadcast: 'Custom / Bulk SMS',
  gateway_test: 'Gateway Test',
  admin_approval_alert: 'Admin Approval Alert',
  admin_reminder: 'Admin Reminder Digest',
};

export function SmsCenterView({ searchQuery = '' }: { searchQuery?: string }) {
  const { currentUser, permissions, investors, users, plans, branches, apiFetch } = useApp();
  const isAdmin =
    currentUser?.role === 'super_admin' ||
    canPerform(permissions, 'admin', 'manage_users') ||
    canPerform(permissions, 'admin', 'manage_hierarchy');

  const [tab, setTab] = useState<SmsTab>('compose');
  const [notice, setNotice] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  // Gateway configuration state
  const [gatewayCfg, setGatewayCfg] = useState<SmsGatewayConfig>(DEFAULT_SMS_GATEWAY_CONFIG);
  const [adminPhoneInput, setAdminPhoneInput] = useState('');
  const [cfgSaving, setCfgSaving] = useState(false);
  const [testPhone, setTestPhone] = useState('');

  // Sent SMS audit logs state
  const [logs, setLogs] = useState<SmsLogRecord[]>([]);
  const [logsLoading, setLogsLoading] = useState(false);
  const [logStatusFilter, setLogStatusFilter] = useState<'all' | 'sent' | 'failed' | 'unconfigured'>('all');
  const [logEventFilter, setLogEventFilter] = useState<string>('all');
  const [logSearch, setLogSearch] = useState('');

  // Composer state
  const [sourceListTab, setSourceListTab] = useState<'investors' | 'staff' | 'manual'>('investors');
  const [recipientFilter, setRecipientFilter] = useState('');
  const [branchFilter, setBranchFilter] = useState<string>('all');
  const [selectedRecipients, setSelectedRecipients] = useState<SelectedRecipient[]>([]);
  const [manualInput, setManualInput] = useState('');

  const [templateId, setTemplateId] = useState<SmsTemplateId>('custom');
  const [messageText, setMessageText] = useState('');
  const [messageType, setMessageType] = useState<0 | 1>(0);
  const [perRecipientRender, setPerRecipientRender] = useState(true);
  const [varAmount, setVarAmount] = useState('2500.00');
  const [varPlanName, setVarPlanName] = useState(plans[0]?.name || 'Short term crop cultivation');
  const [varAccountNo, setVarAccountNo] = useState('');
  const [sending, setSending] = useState(false);

  // Birthdays state
  const [birthdayFilter, setBirthdayFilter] = useState<'today' | 'month' | 'all_dob'>('month');

  const isConfigured = Boolean(gatewayCfg.username && gatewayCfg.password);

  const loadGatewayAndLogs = useCallback(async () => {
    setLogsLoading(true);
    try {
      const sb = getSupabaseBrowser();
      const { data: cfgRow } = await sb
        .from('system_settings')
        .select('value')
        .eq('key', 'sms_gateway_config')
        .maybeSingle();

      if (cfgRow?.value) {
        setGatewayCfg({ ...DEFAULT_SMS_GATEWAY_CONFIG, ...(cfgRow.value as Partial<SmsGatewayConfig>) });
      }

      const res = await apiFetch('/api/sms/send', { cache: 'no-store' });
      if (res.ok) {
        const json = await res.json();
        if (Array.isArray(json.logs)) {
          setLogs(json.logs);
        }
      }
    } catch {
      // Non-fatal
    } finally {
      setLogsLoading(false);
    }
  }, [apiFetch]);

  useEffect(() => {
    loadGatewayAndLogs();
  }, [loadGatewayAndLogs]);

  // Apply search query from top shell
  const effectiveFilter = (recipientFilter || searchQuery).toLowerCase();

  const filteredInvestors = useMemo(() => {
    return investors.filter((inv) => {
      if (branchFilter !== 'all' && inv.branch_id !== branchFilter) return false;
      if (!effectiveFilter) return true;
      return (
        inv.full_name.toLowerCase().includes(effectiveFilter) ||
        inv.phone.toLowerCase().includes(effectiveFilter) ||
        inv.investor_code.toLowerCase().includes(effectiveFilter) ||
        inv.nic_or_passport.toLowerCase().includes(effectiveFilter)
      );
    });
  }, [investors, branchFilter, effectiveFilter]);

  const filteredStaff = useMemo(() => {
    return users.filter((u) => {
      if (!u.phone) return false;
      if (!effectiveFilter) return true;
      return (
        u.full_name.toLowerCase().includes(effectiveFilter) ||
        (u.employee_code || '').toLowerCase().includes(effectiveFilter) ||
        (u.phone || '').toLowerCase().includes(effectiveFilter)
      );
    });
  }, [users, effectiveFilter]);

  const toggleRecipient = (rec: SelectedRecipient) => {
    setSelectedRecipients((prev) =>
      prev.some((x) => x.key === rec.key) ? prev.filter((x) => x.key !== rec.key) : [...prev, rec]
    );
  };

  const selectAllVisibleInvestors = () => {
    const nextMap = new Map(selectedRecipients.map((r) => [r.key, r]));
    for (const inv of filteredInvestors) {
      const norm = normalizeSriLankaPhone(inv.phone);
      if (norm) {
        const key = `inv:${inv.id}`;
        nextMap.set(key, {
          key,
          phone: norm,
          name: inv.full_name,
          source: 'investor',
          accountNo: inv.bank_account_no,
          investorCode: inv.investor_code,
        });
      }
    }
    setSelectedRecipients(Array.from(nextMap.values()));
  };

  const selectTheroInvestors = () => {
    const nextMap = new Map(selectedRecipients.map((r) => [r.key, r]));
    for (const inv of investors) {
      if (!detectTheroName(inv.full_name)) continue;
      const norm = normalizeSriLankaPhone(inv.phone);
      if (norm) {
        const key = `inv:${inv.id}`;
        nextMap.set(key, {
          key,
          phone: norm,
          name: inv.full_name,
          source: 'investor',
          accountNo: inv.bank_account_no,
          investorCode: inv.investor_code,
        });
      }
    }
    setSelectedRecipients(Array.from(nextMap.values()));
  };

  const handleAddManualNumbers = () => {
    const parsed = parsePhoneList(manualInput);
    if (parsed.length === 0) {
      setNotice({ kind: 'err', text: 'Enter valid Sri Lanka mobile numbers (e.g. 0771234567, 0719876543).' });
      return;
    }
    const nextMap = new Map(selectedRecipients.map((r) => [r.key, r]));
    parsed.forEach((p) => {
      const key = `custom:${p}`;
      if (!nextMap.has(key)) {
        nextMap.set(key, { key, phone: p, name: p, source: 'custom' });
      }
    });
    setSelectedRecipients(Array.from(nextMap.values()));
    setManualInput('');
    setNotice({ kind: 'ok', text: `Added ${parsed.length} recipient number(s) to queue.` });
  };

  const handleApplyTemplate = (id: SmsTemplateId) => {
    setTemplateId(id);
    const tpl = OFFICIAL_NGZ_SMS_TEMPLATES.find((t) => t.id === id);
    if (tpl) {
      setMessageType(gatewayCfg.forceNonPromotional !== false ? 0 : tpl.messageType);
      if (id !== 'custom') {
        setMessageText(tpl.body);
      }
    }
  };

  const previewText = useMemo(() => {
    const sample = selectedRecipients[0];
    return renderSmsTemplate('custom', {
      fullName: sample?.name || 'Valued Customer',
      amount: varAmount,
      accountNo: sample?.accountNo || varAccountNo || '123',
      planName: varPlanName,
      investorCode: sample?.investorCode || 'INV-2026-0001',
    }, messageText);
  }, [messageText, selectedRecipients, varAmount, varAccountNo, varPlanName]);

  const handleSendComposer = async () => {
    if (selectedRecipients.length === 0) {
      setNotice({ kind: 'err', text: 'Select at least one customer, staff member, or custom phone number.' });
      return;
    }
    if (!messageText.trim()) {
      setNotice({ kind: 'err', text: 'Please enter or select an SMS message.' });
      return;
    }

    setSending(true);
    setNotice(null);
    try {
      const shouldPerRecipient = perRecipientRender && /\{(fullName|salutation|accountMasked|investorCode)\}/.test(messageText);
      const res = await apiFetch('/api/sms/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          triggerEvent: templateId === 'customer_birthday' || templateId === 'staff_birthday' || templateId === 'thero_birthday' ? 'birthday_wish' : 'custom_broadcast',
          templateId: 'custom',
          customText: messageText,
          messageType: gatewayCfg.forceNonPromotional !== false ? 0 : messageType,
          perRecipientRender: shouldPerRecipient,
          vars: {
            amount: varAmount,
            planName: varPlanName,
            accountNo: varAccountNo,
          },
          recipients: selectedRecipients.map((r) => ({
            phone: r.phone,
            name: r.name,
            vars: {
              fullName: r.name,
              amount: varAmount,
              planName: varPlanName,
              accountNo: r.accountNo || varAccountNo,
              investorCode: r.investorCode,
            },
          })),
        }),
      });

      const json = await res.json();
      await loadGatewayAndLogs();

      if (json.ok) {
        setNotice({
          kind: 'ok',
          text: `SMS dispatched successfully to ${selectedRecipients.length} recipient(s) via Mobitel Enterprise Gateway.`,
        });
      } else {
        setNotice({
          kind: 'err',
          text: json.gatewayMessage || json.results?.[0]?.gatewayMessage || 'SMS recorded in audit log (check gateway settings).',
        });
      }
    } catch (err) {
      setNotice({ kind: 'err', text: err instanceof Error ? err.message : 'SMS send failed' });
    } finally {
      setSending(false);
    }
  };

  // Birthday Matching Engine
  const birthdayMatches = useMemo(() => {
    const now = new Date();
    const mm = String(now.getMonth() + 1).padStart(2, '0');
    const dd = String(now.getDate()).padStart(2, '0');
    const todayMmDd = `${mm}-${dd}`;

    return investors
      .filter((inv) => {
        if (!inv.dob || !normalizeSriLankaPhone(inv.phone)) return false;
        const dobMmDd = inv.dob.slice(5, 10);
        if (birthdayFilter === 'today') return dobMmDd === todayMmDd;
        if (birthdayFilter === 'month') return inv.dob.slice(5, 7) === mm;
        return true;
      })
      .map((inv) => ({
        investor: inv,
        isThero: detectTheroName(inv.full_name),
        phone: normalizeSriLankaPhone(inv.phone)!,
      }));
  }, [investors, birthdayFilter]);

  const handleSendSingleBirthday = async (params: {
    phone: string;
    name: string;
    tplId: 'customer_birthday' | 'thero_birthday' | 'staff_birthday';
    entityId?: string;
  }) => {
    setSending(true);
    setNotice(null);
    try {
      const res = await apiFetch('/api/sms/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          triggerEvent: 'birthday_wish',
          templateId: params.tplId,
          messageType: gatewayCfg.forceNonPromotional !== false ? 0 : messageType,
          recipients: [{ phone: params.phone, name: params.name }],
          vars: { fullName: params.name },
          entityId: params.entityId || null,
        }),
      });
      const json = await res.json();
      await loadGatewayAndLogs();
      setNotice({
        kind: json.ok ? 'ok' : 'err',
        text: json.ok
          ? `Birthday wish sent to ${params.name} (${params.phone})!`
          : json.gatewayMessage || 'Logged birthday wish (check Mobitel credentials).',
      });
    } finally {
      setSending(false);
    }
  };

  const handleSaveGateway = async (e: React.FormEvent) => {
    e.preventDefault();
    setCfgSaving(true);
    setNotice(null);
    try {
      const cleanedAlias = (gatewayCfg.senderAlias || 'NovaGreen').slice(0, 11);
      const pendingAdmin = adminPhoneInput.trim() ? parsePhoneList(adminPhoneInput) : [];
      const mergedAdminPhones = Array.from(
        new Set([...(gatewayCfg.adminAlertPhones || []), ...pendingAdmin])
      );
      if (pendingAdmin.length > 0) setAdminPhoneInput('');
      const nextCfg: SmsGatewayConfig = {
        ...gatewayCfg,
        senderAlias: cleanedAlias,
        adminAlertPhones: mergedAdminPhones,
      };
      const { error } = await getSupabaseBrowser()
        .from('system_settings')
        .upsert({ key: 'sms_gateway_config', value: nextCfg });

      if (error) throw new Error(error.message);
      setGatewayCfg(nextCfg);
      setNotice({ kind: 'ok', text: 'Mobitel mSMS Enterprise Gateway credentials & auto-triggers saved!' });
    } catch (err) {
      setNotice({ kind: 'err', text: err instanceof Error ? err.message : 'Failed to save gateway config' });
    } finally {
      setCfgSaving(false);
    }
  };

  const handleTestGateway = async () => {
    const norm = normalizeSriLankaPhone(testPhone);
    if (!norm) {
      setNotice({ kind: 'err', text: 'Enter a valid Sri Lanka mobile number to send a test SMS.' });
      return;
    }
    setSending(true);
    setNotice(null);
    try {
      const res = await apiFetch('/api/sms/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          triggerEvent: 'gateway_test',
          templateId: 'custom',
          customText: `Nova Green Zest Mobitel Enterprise SMS Test OK (${new Date().toLocaleTimeString()}).`,
          messageType: 0,
          recipients: [{ phone: norm, name: 'Gateway Test' }],
        }),
      });
      const json = await res.json();
      await loadGatewayAndLogs();
      setNotice({
        kind: json.ok ? 'ok' : 'err',
        text: json.ok
          ? `Test SMS delivered OK (Code 200) to ${norm}!`
          : `Gateway Code ${json.gatewayCode ?? 'ERR'}: ${json.gatewayMessage}`,
      });
    } finally {
      setSending(false);
    }
  };

  const filteredLogs = useMemo(() => {
    return logs.filter((l) => {
      if (logStatusFilter !== 'all' && l.status !== logStatusFilter) return false;
      if (logEventFilter !== 'all' && l.triggerEvent !== logEventFilter) return false;
      if (logSearch.trim()) {
        const q = logSearch.toLowerCase();
        const hay = `${l.recipients.join(' ')} ${l.recipientNames.join(' ')} ${l.messageText} ${l.triggeredBy}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [logs, logStatusFilter, logEventFilter, logSearch]);

  const handleExportLogs = () => {
    exportMultiSheetExcel(
      [
        {
          sheetName: 'Sent SMS Logs',
          rows: filteredLogs.map((l) => ({
            Timestamp: new Date(l.createdAt).toLocaleString(),
            Trigger: TRIGGER_LABELS[l.triggerEvent] || l.triggerEvent,
            Status: l.status.toUpperCase(),
            GatewayCode: l.gatewayCode ?? '-',
            Recipients: l.recipients.join(', '),
            Names: l.recipientNames.join(', '),
            Alias: l.senderAlias,
            Message: l.messageText,
            GatewayResponse: l.gatewayMessage,
            TriggeredBy: l.triggeredBy,
          })),
        },
      ],
      `NGZ-SMS-Delivery-Logs-${new Date().toISOString().slice(0, 10)}.xlsx`
    );
  };

  const smsStats = useMemo(() => {
    let deliveredMsgs = 0;
    let failedMsgs = 0;
    let segmentsUsed = 0;
    let segmentsSinceReset = 0;
    let lowBalanceAlert = false;
    const resetMs = gatewayCfg.creditResetAt ? new Date(gatewayCfg.creditResetAt).getTime() : 0;

    for (const l of logs) {
      if (l.gatewayCode === 159) lowBalanceAlert = true;
      if (l.status === 'sent') {
        const count = Math.max(1, l.recipients.length);
        const perMsgSeg = Math.max(
          1,
          Math.ceil((l.messageText || '').length / (containsNonAscii(l.messageText || '') ? 70 : 160))
        );
        const totalSeg = count * perMsgSeg;
        deliveredMsgs += count;
        segmentsUsed += totalSeg;
        if (!resetMs || new Date(l.createdAt).getTime() >= resetMs) {
          segmentsSinceReset += totalSeg;
        }
      } else if (l.status === 'failed') {
        failedMsgs += Math.max(1, l.recipients.length);
      }
    }

    const purchased = Number(gatewayCfg.purchasedCredits || 0);
    const estRemaining = purchased > 0 ? Math.max(0, purchased - segmentsSinceReset) : null;
    return { deliveredMsgs, failedMsgs, segmentsUsed, segmentsSinceReset, estRemaining, lowBalanceAlert };
  }, [logs, gatewayCfg.purchasedCredits, gatewayCfg.creditResetAt]);

  const handleExportLogsPdf = () => {
    void exportBrandedPdf({
      title: 'SMS Center Delivery & Usage Report',
      subtitle: `Mobitel mSMS Enterprise (${gatewayCfg.senderAlias || 'NovaGreen'}) • Delivered: ${smsStats.deliveredMsgs} SMS (${smsStats.segmentsUsed} segments)`,
      columns: ['Date / Time', 'Trigger', 'Recipients', 'Message Summary', 'Status', 'Sent By'],
      rows: filteredLogs.slice(0, 200).map((l) => [
        new Date(l.createdAt).toLocaleString(),
        TRIGGER_LABELS[l.triggerEvent] || l.triggerEvent,
        `${l.recipientNames.join(', ')} (${l.recipients.join(', ')})`,
        l.messageText.slice(0, 90),
        l.status === 'sent' ? '200 OK' : l.status === 'failed' ? `Failed ${l.gatewayCode || ''}` : 'Unconfigured',
        l.triggeredBy,
      ]),
      filename: `NGZ-SMS-Delivery-Report-${new Date().toISOString().slice(0, 10)}.pdf`,
    });
  };

  const usesUnicode = containsNonAscii(previewText);
  const segCount = Math.max(1, Math.ceil(previewText.length / (usesUnicode ? 70 : 160)));

  if (!isAdmin) {
    return (
      <div className="bg-white rounded-3xl border border-slate-200/90 p-10 text-center max-w-xl mx-auto mt-8 shadow-xs space-y-3">
        <div className="w-12 h-12 rounded-2xl bg-amber-50 border border-amber-200 flex items-center justify-center mx-auto text-amber-700">
          <Lock className="w-6 h-6" />
        </div>
        <h2 className="text-lg font-extrabold text-slate-900">Administrator Access Required</h2>
        <p className="text-xs text-slate-500 leading-relaxed">
          Manual Custom / Bulk SMS broadcasts, Birthday Campaigns, Delivery Logs, and Mobitel mSMS Enterprise Gateway configuration are restricted to Administrators only.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Clean Minimalist Header */}
      <div className="rounded-3xl bg-white border border-slate-200/85 p-5 shadow-xs flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-emerald-50 border border-emerald-200/70 flex items-center justify-center text-[#0D4A1F]">
            <MessageSquare className="w-5 h-5" />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-xl font-extrabold text-slate-900 tracking-tight">SMS Center</h1>
            <InfoTip text="Admin-only bulk SMS, birthday wishes, delivery reports, and Mobitel gateway settings." />
            <span
              className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider ${
                isConfigured
                  ? 'bg-emerald-50 text-[#0D4A1F] border border-emerald-200/80'
                  : 'bg-amber-50 text-amber-800 border border-amber-200'
              }`}
            >
              {isConfigured ? `Active · "${gatewayCfg.senderAlias}"` : 'Setup Required'}
            </span>
          </div>
        </div>

        <div className="flex flex-wrap gap-1.5 bg-slate-100 p-1 rounded-2xl border border-slate-200/70">
          {[
            { id: 'compose' as const, label: 'Compose & Bulk SMS', icon: Send },
            { id: 'birthdays' as const, label: 'Birthday Wishes', icon: Cake },
            { id: 'logs' as const, label: `Sent SMS Logs (${logs.length})`, icon: History },
            { id: 'gateway' as const, label: 'Mobitel API Settings', icon: Settings },
          ].map((t) => {
            const Icon = t.icon;
            return (
              <button
                key={t.id}
                onClick={() => setTab(t.id)}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold transition cursor-pointer ${
                  tab === t.id
                    ? 'bg-[#16A34A] text-white shadow'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-white/80'
                }`}
              >
                <Icon className="w-3.5 h-3.5" /> {t.label}
              </button>
            );
          })}
        </div>
      </div>

      {notice && (
        <div
          className={`rounded-2xl px-4 py-3 text-sm font-medium flex items-center justify-between gap-3 border ${
            notice.kind === 'ok'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-amber-50 border-amber-200 text-amber-900'
          }`}
        >
          <span className="flex items-center gap-2">
            {notice.kind === 'ok' ? (
              <CheckCircle2 className="w-4 h-4 text-[#16A34A] shrink-0" />
            ) : (
              <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
            )}
            {notice.text}
          </span>
          {!isConfigured && (
            <button
              onClick={() => setTab('gateway')}
              className="px-3 py-1 rounded-lg bg-[#0D4A1F] text-[#C4E344] text-xs font-bold cursor-pointer shrink-0"
            >
              Configure Mobitel API
            </button>
          )}
        </div>
      )}

      {/* TAB 1: COMPOSE & BULK SMS */}
      {tab === 'compose' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* LEFT: Recipient Database Selector */}
          <div className="lg:col-span-5 bg-white rounded-3xl border border-slate-200/90 shadow-xs overflow-hidden flex flex-col">
            <div className="p-4 border-b border-slate-200/80 bg-slate-50/70 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-extrabold text-slate-900 flex items-center gap-1.5">
                  <Users className="w-4 h-4 text-[#16A34A]" /> Select Recipients
                </h2>
                <span className="px-2.5 py-0.5 rounded-full bg-[#0D4A1F] text-[#C4E344] text-[11px] font-bold">
                  {selectedRecipients.length} Selected
                </span>
              </div>

              <div className="grid grid-cols-3 gap-1.5 bg-slate-200/70 p-1 rounded-xl">
                {[
                  { id: 'investors' as const, label: `Customers (${investors.length})` },
                  { id: 'staff' as const, label: `Staff (${users.length})` },
                  { id: 'manual' as const, label: 'Custom Nos' },
                ].map((s) => (
                  <button
                    key={s.id}
                    onClick={() => setSourceListTab(s.id)}
                    className={`py-1.5 rounded-lg text-[11px] font-bold transition cursor-pointer ${
                      sourceListTab === s.id
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {s.label}
                  </button>
                ))}
              </div>

              {sourceListTab !== 'manual' && (
                <div className="flex gap-2">
                  <input
                    value={recipientFilter}
                    onChange={(e) => setRecipientFilter(e.target.value)}
                    placeholder="Search name, NIC, code, mobile..."
                    className="flex-1 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs outline-none focus:border-emerald-500"
                  />
                  {sourceListTab === 'investors' && (
                    <select
                      value={branchFilter}
                      onChange={(e) => setBranchFilter(e.target.value)}
                      className="rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs outline-none"
                    >
                      <option value="all">All Branches</option>
                      {branches.map((b) => (
                        <option key={b.id} value={b.id}>
                          {b.name}
                        </option>
                      ))}
                    </select>
                  )}
                </div>
              )}

              {sourceListTab === 'investors' && (
                <div className="flex flex-wrap gap-1.5">
                  <button
                    onClick={selectAllVisibleInvestors}
                    className="px-2.5 py-1 rounded-lg bg-emerald-100 hover:bg-emerald-200 text-emerald-900 text-[11px] font-bold cursor-pointer"
                  >
                    + Select All Visible ({filteredInvestors.length})
                  </button>
                  <button
                    onClick={selectTheroInvestors}
                    className="px-2.5 py-1 rounded-lg bg-amber-100 hover:bg-amber-200 text-amber-900 text-[11px] font-bold cursor-pointer"
                  >
                    + Select Clergy / Theros
                  </button>
                  {selectedRecipients.length > 0 && (
                    <button
                      onClick={() => setSelectedRecipients([])}
                      className="px-2.5 py-1 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 text-[11px] font-bold cursor-pointer"
                    >
                      Clear All
                    </button>
                  )}
                </div>
              )}
            </div>

            {sourceListTab === 'manual' ? (
              <div className="p-4 space-y-3 flex-1">
                <label className="block text-xs font-bold text-slate-700">
                  Add Custom Mobile Numbers (comma, space or newline separated)
                </label>
                <textarea
                  rows={5}
                  value={manualInput}
                  onChange={(e) => setManualInput(e.target.value)}
                  placeholder={'0771234567, 0719876543\n+94765554433'}
                  className="w-full rounded-2xl border border-slate-200 p-3 text-xs font-mono outline-none focus:border-emerald-500"
                />
                <button
                  onClick={handleAddManualNumbers}
                  className="w-full inline-flex items-center justify-center gap-1.5 py-2.5 rounded-xl bg-[#0D4A1F] hover:bg-[#115C28] text-[#C4E344] text-xs font-bold cursor-pointer"
                >
                  <Plus className="w-4 h-4" /> Add Numbers to Recipient Queue
                </button>
              </div>
            ) : (
              <div className="flex-1 overflow-y-auto max-h-[380px] divide-y divide-slate-100">
                {sourceListTab === 'investors' &&
                  filteredInvestors.map((inv) => {
                    const norm = normalizeSriLankaPhone(inv.phone);
                    const key = `inv:${inv.id}`;
                    const checked = selectedRecipients.some((r) => r.key === key);
                    return (
                      <label
                        key={inv.id}
                        className={`flex items-center justify-between px-4 py-2.5 text-xs cursor-pointer hover:bg-emerald-50/50 transition ${
                          checked ? 'bg-emerald-50/70' : ''
                        }`}
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <input
                            type="checkbox"
                            disabled={!norm}
                            checked={checked}
                            onChange={() =>
                              norm &&
                              toggleRecipient({
                                key,
                                phone: norm,
                                name: inv.full_name,
                                source: 'investor',
                                accountNo: inv.bank_account_no,
                                investorCode: inv.investor_code,
                              })
                            }
                            className="rounded accent-[#16A34A]"
                          />
                          <div className="min-w-0">
                            <div className="font-bold text-slate-900 truncate flex items-center gap-1.5">
                              {inv.full_name}
                              {detectTheroName(inv.full_name) && (
                                <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 text-[9px] font-bold">
                                  Thero
                                </span>
                              )}
                            </div>
                            <div className="text-[11px] text-slate-400 truncate">
                              {inv.investor_code} · {inv.phone || 'No mobile'}
                            </div>
                          </div>
                        </div>
                        <span className="text-[11px] font-mono text-slate-600 shrink-0 ml-2">
                          {norm || 'Invalid'}
                        </span>
                      </label>
                    );
                  })}

                {sourceListTab === 'staff' &&
                  filteredStaff.map((u) => {
                    const norm = normalizeSriLankaPhone(u.phone);
                    const key = `staff:${u.id}`;
                    const checked = selectedRecipients.some((r) => r.key === key);
                    return (
                      <label
                        key={u.id}
                        className={`flex items-center justify-between px-4 py-2.5 text-xs cursor-pointer hover:bg-emerald-50/50 transition ${
                          checked ? 'bg-emerald-50/70' : ''
                        }`}
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <input
                            type="checkbox"
                            disabled={!norm}
                            checked={checked}
                            onChange={() =>
                              norm &&
                              toggleRecipient({
                                key,
                                phone: norm,
                                name: u.full_name,
                                source: 'staff',
                              })
                            }
                            className="rounded accent-[#16A34A]"
                          />
                          <div className="min-w-0">
                            <div className="font-bold text-slate-900 truncate">{u.full_name}</div>
                            <div className="text-[11px] text-slate-400">
                              {u.employee_code || u.role} · {u.phone}
                            </div>
                          </div>
                        </div>
                        <span className="text-[11px] font-mono text-slate-600">{norm}</span>
                      </label>
                    );
                  })}
              </div>
            )}

            {/* Selected Recipients Pill Tray */}
            {selectedRecipients.length > 0 && (
              <div className="p-3 bg-slate-50 border-t border-slate-200/80 max-h-28 overflow-y-auto flex flex-wrap gap-1.5">
                {selectedRecipients.map((r) => (
                  <span
                    key={r.key}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-white border border-emerald-200 text-[11px] text-slate-800"
                  >
                    <span className="font-semibold">{r.name}</span>
                    <span className="text-slate-400 font-mono">{r.phone}</span>
                    <button
                      onClick={() => toggleRecipient(r)}
                      className="text-rose-500 hover:text-rose-700 cursor-pointer"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </span>
                ))}
              </div>
            )}
          </div>

          {/* RIGHT: Official Templates & Message Composer */}
          <div className="lg:col-span-7 bg-white rounded-3xl border border-slate-200/90 shadow-xs p-5 space-y-4">
            <div>
              <label className="block text-xs font-extrabold uppercase tracking-wider text-slate-500 mb-2">
                1. Choose Official Nova Green Zest Template (Or Custom)
              </label>
              <div className="flex flex-wrap gap-2">
                {OFFICIAL_NGZ_SMS_TEMPLATES.map((tpl) => (
                  <button
                    key={tpl.id}
                    onClick={() => handleApplyTemplate(tpl.id)}
                    className={`px-3 py-1.5 rounded-xl text-xs font-bold transition cursor-pointer border ${
                      templateId === tpl.id
                        ? 'bg-[#0D4A1F] text-[#C4E344] border-[#0D4A1F]'
                        : 'bg-slate-50 hover:bg-emerald-50 text-slate-700 border-slate-200'
                    }`}
                  >
                    {tpl.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Dynamic Template Variable Inputs */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 bg-emerald-50/50 border border-emerald-100 rounded-2xl p-3">
              <div>
                <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                  {'{amount}'} (LKR)
                </label>
                <input
                  value={varAmount}
                  onChange={(e) => setVarAmount(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                  {'{planName}'}
                </label>
                <input
                  value={varPlanName}
                  onChange={(e) => setVarPlanName(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                  Fallback Bank Account
                </label>
                <input
                  value={varAccountNo}
                  onChange={(e) => setVarAccountNo(e.target.value)}
                  placeholder="Auto uses customer's bank no"
                  className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
                />
              </div>
            </div>

            <div>
              <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
                <label className="text-xs font-extrabold uppercase tracking-wider text-slate-500">
                  2. SMS Content
                </label>
                <div className="flex items-center gap-3 text-[11px]">
                  <label className="inline-flex items-center gap-1.5 text-slate-600 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={perRecipientRender}
                      onChange={(e) => setPerRecipientRender(e.target.checked)}
                      className="accent-[#16A34A]"
                    />
                    Personalize per recipient
                  </label>
                  <select
                    value={gatewayCfg.forceNonPromotional !== false ? 0 : messageType}
                    disabled={gatewayCfg.forceNonPromotional !== false}
                    onChange={(e) => setMessageType(Number(e.target.value) as 0 | 1)}
                    title={
                      gatewayCfg.forceNonPromotional !== false
                        ? 'Non-Promotional Mode (Type 0 / Rs. 0.50) is locked ON in Gateway Settings to save SMS costs'
                        : 'Select Mobitel messageType'
                    }
                    className="rounded-lg border border-slate-200 px-2 py-1 text-[11px] font-semibold disabled:bg-emerald-50 disabled:text-emerald-800 disabled:border-emerald-200"
                  >
                    <option value={0}>Non-Promotional (Type 0 · Rs. 0.50 rate)</option>
                    <option value={1}>Promotional (Type 1 · Rs. 1.00 rate)</option>
                  </select>
                </div>
              </div>

              <textarea
                rows={7}
                value={messageText}
                onChange={(e) => setMessageText(e.target.value)}
                placeholder="Type your SMS message or click a template above... Supports {fullName}, {amount}, {accountMasked}, {planName}"
                className="w-full rounded-2xl border border-slate-200 p-3.5 text-sm outline-none focus:border-emerald-500 font-sans leading-relaxed"
              />

              <div className="flex flex-wrap items-center justify-between gap-2 mt-2 text-[11px] text-slate-500">
                <span>
                  Encoding:{' '}
                  <strong className={usesUnicode ? 'text-amber-700' : 'text-emerald-700'}>
                    {usesUnicode ? 'MultiLang Unicode (esmsproxyMultilang)' : 'Standard GSM (esmsproxyURL)'}
                  </strong>
                </span>
                <span>
                  {previewText.length} chars · {segCount} SMS part(s)
                </span>
              </div>
            </div>

            {messageText && (
              <div className="rounded-2xl bg-[#0D4A1F] text-emerald-50 p-3.5 text-xs space-y-1">
                <div className="text-[10px] font-bold uppercase tracking-wider text-[#C4E344]">
                  Live Preview ({selectedRecipients[0]?.name || 'Sample Customer'})
                </div>
                <pre className="whitespace-pre-wrap font-sans leading-relaxed">{previewText}</pre>
              </div>
            )}

            <div className="flex justify-end pt-1">
              <button
                onClick={handleSendComposer}
                disabled={sending || selectedRecipients.length === 0 || !messageText.trim()}
                className="inline-flex items-center gap-2 px-6 py-3 rounded-xl bg-[#16A34A] hover:bg-[#15803D] disabled:opacity-50 text-white text-sm font-bold shadow-sm transition cursor-pointer"
              >
                <Send className="w-4 h-4" />
                {sending ? 'Sending via Mobitel...' : `Send SMS to ${selectedRecipients.length} Recipient(s)`}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: BIRTHDAY WISHES (Customers / Venerable Theros / Staff) */}
      {tab === 'birthdays' && (
        <div className="space-y-5">
          <div className="bg-white rounded-3xl border border-slate-200/90 p-5 shadow-xs space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-extrabold text-slate-900 flex items-center gap-2">
                  <Cake className="w-4 h-4 text-[#16A34A]" /> Customer, Venerable Thero &amp; Staff Birthday Wishes
                </h2>
                <p className="text-xs text-slate-500">
                  Automatically selects official Customer Birthday Wish, Venerable Thero Birthday Wish (detected from title/name), or Staff Birthday Wish format.
                </p>
              </div>

              <div className="inline-flex rounded-xl bg-slate-100 p-1">
                {[
                  { id: 'today' as const, label: 'Birthdays Today' },
                  { id: 'month' as const, label: 'This Month' },
                  { id: 'all_dob' as const, label: 'All With DOB' },
                ].map((f) => (
                  <button
                    key={f.id}
                    onClick={() => setBirthdayFilter(f.id)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer ${
                      birthdayFilter === f.id ? 'bg-[#0D4A1F] text-[#C4E344]' : 'text-slate-600'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-50 text-[10px] uppercase text-slate-500 border-b border-slate-200">
                  <tr>
                    <th className="py-2.5 px-4">Investor / Member</th>
                    <th className="py-2.5 px-3">Date of Birth</th>
                    <th className="py-2.5 px-3">Mobile</th>
                    <th className="py-2.5 px-3">Template Selected</th>
                    <th className="py-2.5 px-4 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {birthdayMatches.map(({ investor, isThero, phone }) => (
                    <tr key={investor.id} className="hover:bg-emerald-50/40">
                      <td className="py-2.5 px-4 font-bold text-slate-900">
                        {investor.full_name}
                        <span className="ml-2 text-[11px] font-normal text-slate-400">
                          {investor.investor_code}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 font-mono text-slate-600">{investor.dob}</td>
                      <td className="py-2.5 px-3 font-mono text-slate-700">{phone}</td>
                      <td className="py-2.5 px-3">
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                            isThero ? 'bg-amber-100 text-amber-800' : 'bg-emerald-100 text-emerald-800'
                          }`}
                        >
                          {isThero ? 'Venerable Thero Birthday Wish' : 'Customer Birthday Wish'}
                        </span>
                      </td>
                      <td className="py-2.5 px-4 text-right">
                        <button
                          disabled={sending}
                          onClick={() =>
                            handleSendSingleBirthday({
                              phone,
                              name: investor.full_name,
                              tplId: isThero ? 'thero_birthday' : 'customer_birthday',
                              entityId: investor.id,
                            })
                          }
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-[#16A34A] hover:bg-[#15803D] text-white text-[11px] font-bold cursor-pointer"
                        >
                          <Sparkles className="w-3 h-3" /> Send Wish
                        </button>
                      </td>
                    </tr>
                  ))}
                  {birthdayMatches.length === 0 && (
                    <tr>
                      <td colSpan={5} className="py-8 text-center text-slate-400">
                        No investors with Date of Birth matching this filter. Add DOB in Investors &amp; KYC or switch filter to &ldquo;All With DOB&rdquo;.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Staff Birthday Directory */}
          <div className="bg-white rounded-3xl border border-slate-200/90 p-5 shadow-xs space-y-3">
            <h3 className="text-sm font-extrabold text-slate-900">
              Staff Birthday Greeting Dispatch ({users.filter((u) => u.phone).length} Staff With Phone)
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
              {users
                .filter((u) => normalizeSriLankaPhone(u.phone))
                .map((u) => {
                  const phone = normalizeSriLankaPhone(u.phone)!;
                  return (
                    <div
                      key={u.id}
                      className="rounded-2xl border border-slate-200 p-3.5 flex items-center justify-between gap-2 bg-slate-50/50"
                    >
                      <div className="min-w-0">
                        <div className="font-bold text-xs text-slate-900 truncate">{u.full_name}</div>
                        <div className="text-[11px] text-slate-400 font-mono">
                          {u.employee_code || u.role} · {phone}
                        </div>
                      </div>
                      <button
                        disabled={sending}
                        onClick={() =>
                          handleSendSingleBirthday({
                            phone,
                            name: u.full_name,
                            tplId: 'staff_birthday',
                            entityId: u.id,
                          })
                        }
                        className="px-2.5 py-1.5 rounded-xl bg-[#0D4A1F] text-[#C4E344] text-[11px] font-bold shrink-0 cursor-pointer"
                      >
                        Send Staff Wish
                      </button>
                    </div>
                  );
                })}
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: SENT SMS LOGS & AUDIT HISTORY */}
      {tab === 'logs' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white rounded-2xl border border-slate-200/90 p-4 shadow-xs">
              <div className="text-[11px] font-bold uppercase text-slate-400">Delivered SMS</div>
              <div className="text-2xl font-extrabold text-[#0D4A1F] mt-1">{smsStats.deliveredMsgs}</div>
              <div className="text-[11px] text-slate-500 mt-0.5">{smsStats.segmentsUsed} total SMS segments used</div>
            </div>
            <div className="bg-white rounded-2xl border border-slate-200/90 p-4 shadow-xs">
              <div className="text-[11px] font-bold uppercase text-slate-400">Failed / Blocked</div>
              <div className={`text-2xl font-extrabold mt-1 ${smsStats.failedMsgs > 0 ? 'text-rose-600' : 'text-slate-800'}`}>
                {smsStats.failedMsgs}
              </div>
              <div className="text-[11px] text-slate-500 mt-0.5">
                {smsStats.lowBalanceAlert ? 'Warning: Code 159 (Low Balance) seen' : 'No gateway balance errors logged'}
              </div>
            </div>
            <div className="bg-white rounded-2xl border border-slate-200/90 p-4 shadow-xs">
              <div className="text-[11px] font-bold uppercase text-slate-400">Estimated Credits Left</div>
              <div className="text-2xl font-extrabold text-emerald-700 mt-1">
                {smsStats.estRemaining !== null ? smsStats.estRemaining.toLocaleString() : 'Set Quota'}
              </div>
              <div className="text-[11px] text-slate-500 mt-0.5">
                {smsStats.estRemaining !== null
                  ? `Used ${smsStats.segmentsSinceReset} since last reset`
                  : 'Enter bundle quota in Mobitel API Settings'}
              </div>
            </div>
            <div className="bg-white rounded-2xl border border-slate-200/90 p-4 shadow-xs flex flex-col justify-between">
              <div>
                <div className="text-[11px] font-bold uppercase text-slate-400">Live Carrier SMS Balance</div>
                <div className="text-[11px] text-slate-600 mt-1">
                  Mobitel API only alerts Code 159 if exhausted. Check exact carrier balance on the portal:
                </div>
              </div>
              <a
                href="https://msmsenterprise.mobitel.lk"
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center justify-center gap-1.5 mt-2 px-3 py-1.5 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-[#0D4A1F] text-xs font-bold border border-emerald-200"
              >
                <ExternalLink className="w-3.5 h-3.5" /> Open Mobitel mSMS Portal
              </a>
            </div>
          </div>

          <div className="bg-white rounded-3xl border border-slate-200/90 shadow-xs overflow-hidden">
          <div className="p-5 border-b border-slate-200/80 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-extrabold text-slate-900">Sent SMS Delivery History &amp; Reports</h2>
              <p className="text-xs text-slate-500">
                Complete audit trail of automated mandatory triggers, birthday wishes, and custom broadcasts.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <input
                value={logSearch}
                onChange={(e) => setLogSearch(e.target.value)}
                placeholder="Search number, customer, text..."
                className="rounded-xl border border-slate-200 px-3 py-1.5 text-xs outline-none focus:border-emerald-500"
              />
              <select
                value={logStatusFilter}
                onChange={(e) => setLogStatusFilter(e.target.value as 'all' | 'sent' | 'failed' | 'unconfigured')}
                className="rounded-xl border border-slate-200 px-2.5 py-1.5 text-xs"
              >
                <option value="all">All Status</option>
                <option value="sent">Delivered (200)</option>
                <option value="failed">Failed</option>
                <option value="unconfigured">Queued / Unconfigured</option>
              </select>
              <select
                value={logEventFilter}
                onChange={(e) => setLogEventFilter(e.target.value)}
                className="rounded-xl border border-slate-200 px-2.5 py-1.5 text-xs"
              >
                <option value="all">All Actions</option>
                {Object.entries(TRIGGER_LABELS).map(([k, lbl]) => (
                  <option key={k} value={k}>
                    {lbl}
                  </option>
                ))}
              </select>
              <button
                onClick={loadGatewayAndLogs}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-xs font-semibold text-slate-700 cursor-pointer"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${logsLoading ? 'animate-spin' : ''}`} /> Refresh
              </button>
              <button
                onClick={handleExportLogs}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-bold cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" /> Export Excel
              </button>
              <button
                onClick={handleExportLogsPdf}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-[#0D4A1F] text-[#C4E344] text-xs font-bold cursor-pointer"
              >
                <FileText className="w-3.5 h-3.5" /> Export PDF
              </button>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 text-[10px] uppercase text-slate-500 border-b border-slate-200">
                <tr>
                  <th className="py-3 px-4">Timestamp</th>
                  <th className="py-3 px-3">Action / Trigger</th>
                  <th className="py-3 px-3">Recipients</th>
                  <th className="py-3 px-3">Sent Message Body</th>
                  <th className="py-3 px-3">Status &amp; Code</th>
                  <th className="py-3 px-4">Triggered By</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredLogs.map((l) => (
                  <tr key={l.id} className="hover:bg-slate-50/70 align-top">
                    <td className="py-3 px-4 whitespace-nowrap text-slate-500 font-mono text-[11px]">
                      {new Date(l.createdAt).toLocaleString()}
                    </td>
                    <td className="py-3 px-3 whitespace-nowrap">
                      <span className="px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-800 font-bold text-[10px]">
                        {TRIGGER_LABELS[l.triggerEvent] || l.triggerEvent}
                      </span>
                    </td>
                    <td className="py-3 px-3">
                      <div className="font-bold text-slate-800">{l.recipientNames.join(', ')}</div>
                      <div className="text-[11px] font-mono text-slate-400">{l.recipients.join(', ')}</div>
                    </td>
                    <td className="py-3 px-3 max-w-md">
                      <pre className="whitespace-pre-wrap font-sans text-xs text-slate-700 bg-slate-50 rounded-xl p-2 border border-slate-100">
                        {l.messageText}
                      </pre>
                    </td>
                    <td className="py-3 px-3 whitespace-nowrap">
                      <div className="flex items-center gap-1 font-bold">
                        {l.status === 'sent' ? (
                          <span className="inline-flex items-center gap-1 text-emerald-700">
                            <CheckCircle2 className="w-3.5 h-3.5" /> 200 OK
                          </span>
                        ) : l.status === 'failed' ? (
                          <span className="inline-flex items-center gap-1 text-rose-600">
                            <XCircle className="w-3.5 h-3.5" /> Failed {l.gatewayCode || ''}
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-amber-600">
                            <AlertTriangle className="w-3.5 h-3.5" /> Setup Needed
                          </span>
                        )}
                      </div>
                      <div className="text-[10px] text-slate-400 max-w-[180px] truncate" title={l.gatewayMessage}>
                        {l.gatewayMessage}
                      </div>
                    </td>
                    <td className="py-3 px-4 text-slate-600 whitespace-nowrap">{l.triggeredBy}</td>
                  </tr>
                ))}
                {filteredLogs.length === 0 && (
                  <tr>
                    <td colSpan={6} className="py-10 text-center text-slate-400">
                      No SMS logs recorded yet. Send an SMS or perform a Benefit / Investment / Client action to populate live history.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
        </div>
      )}

      {/* TAB 4: MOBITEL ENTERPRISE API SETTINGS & AUTO-TRIGGERS */}
      {tab === 'gateway' && (
        <form onSubmit={handleSaveGateway} className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-7 bg-white rounded-3xl border border-slate-200/90 p-6 shadow-xs space-y-4">
            <h2 className="text-base font-extrabold text-slate-900">
              Mobitel mSMS Enterprise Gateway Credentials
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div>
                <label className="block font-bold text-slate-600 mb-1">Mobitel API Username</label>
                <input
                  value={gatewayCfg.username}
                  onChange={(e) => setGatewayCfg({ ...gatewayCfg, username: e.target.value })}
                  placeholder="Enter Mobitel mSMS Username"
                  className="w-full rounded-xl border border-slate-200 px-3 py-2"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-600 mb-1">Mobitel API Password</label>
                <input
                  type="password"
                  value={gatewayCfg.password}
                  onChange={(e) => setGatewayCfg({ ...gatewayCfg, password: e.target.value })}
                  placeholder="Enter Mobitel mSMS Password"
                  className="w-full rounded-xl border border-slate-200 px-3 py-2"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-600 mb-1">
                  Sender Alias / Mask (Max 11 chars)
                </label>
                <input
                  maxLength={11}
                  value={gatewayCfg.senderAlias}
                  onChange={(e) => setGatewayCfg({ ...gatewayCfg, senderAlias: e.target.value })}
                  placeholder="NovaGreen"
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 font-mono"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-600 mb-1">Master Gateway Status</label>
                <label className="flex items-center gap-2 rounded-xl border border-slate-200 px-3 py-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={gatewayCfg.enabled}
                    onChange={(e) => setGatewayCfg({ ...gatewayCfg, enabled: e.target.checked })}
                    className="accent-[#16A34A]"
                  />
                  <span className="font-semibold text-slate-800">Enable Live Mobitel SMS Sending</span>
                </label>
              </div>
              <div className="sm:col-span-2">
                <label className="block font-bold text-slate-600 mb-1">Standard URL Endpoint</label>
                <input
                  value={gatewayCfg.apiUrl}
                  onChange={(e) => setGatewayCfg({ ...gatewayCfg, apiUrl: e.target.value })}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 font-mono text-[11px]"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block font-bold text-slate-600 mb-1">Multi-Language (Sinhala/Tamil) Endpoint</label>
                <input
                  value={gatewayCfg.multilangApiUrl}
                  onChange={(e) => setGatewayCfg({ ...gatewayCfg, multilangApiUrl: e.target.value })}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 font-mono text-[11px]"
                />
              </div>
            </div>

            <div className="pt-2 border-t border-slate-100 space-y-2">
              <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-500">
                Mandatory Automatic Event Triggers
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                {[
                  { key: 'forceNonPromotional' as const, label: 'Send as Non-Promotional (Type 0 — Rs. 0.50/SMS rate instead of Promotional Rs. 1.00)' },
                  { key: 'autoOnBenefitPaid' as const, label: 'Auto-SMS when Customer Benefit Credited' },
                  { key: 'autoOnInvestmentCreate' as const, label: 'Auto-SMS when Investment Created' },
                  { key: 'autoOnInvestmentApprove' as const, label: 'Auto-SMS when Proposal Approved' },
                  { key: 'autoOnClientCreate' as const, label: 'Auto-SMS when New Client Created' },
                ].map((tog) => (
                  <label
                    key={tog.key}
                    className="flex items-center gap-2 rounded-xl border border-slate-200 p-2.5 bg-slate-50/70 cursor-pointer"
                  >
                    <input
                      type="checkbox"
                      checked={tog.key === 'forceNonPromotional' ? gatewayCfg.forceNonPromotional !== false : Boolean(gatewayCfg[tog.key])}
                      onChange={(e) => setGatewayCfg({ ...gatewayCfg, [tog.key]: e.target.checked })}
                      className="accent-[#16A34A]"
                    />
                    <span className="font-semibold text-slate-800">{tog.label}</span>
                  </label>
                ))}
              </div>
            </div>

            <div className="pt-3 border-t border-slate-100 space-y-2.5">
              <h3 className="text-xs font-extrabold uppercase tracking-wider text-[#0D4A1F]">
                Admin Approval &amp; Reminder SMS Phone Numbers
              </h3>
              <p className="text-[11px] text-slate-500">
                Add one or more Admin numbers (e.g. <span className="font-mono font-semibold">076 976 2129</span>) to get instant SMS alerts for approvals and reminders.
              </p>
              <div className="flex flex-wrap gap-2 text-xs">
                <input
                  type="text"
                  value={adminPhoneInput}
                  onChange={(e) => setAdminPhoneInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      const added = parsePhoneList(adminPhoneInput);
                      if (added.length > 0) {
                        setGatewayCfg({
                          ...gatewayCfg,
                          adminAlertPhones: Array.from(new Set([...(gatewayCfg.adminAlertPhones || []), ...added])),
                        });
                        setAdminPhoneInput('');
                      }
                    }
                  }}
                  placeholder="e.g. 076 976 2129, 077..."
                  className="flex-1 min-w-[200px] rounded-xl border border-slate-200 px-3 py-2 font-mono"
                />
                <button
                  type="button"
                  onClick={() => {
                    const added = parsePhoneList(adminPhoneInput);
                    if (added.length === 0) return;
                    setGatewayCfg({
                      ...gatewayCfg,
                      adminAlertPhones: Array.from(new Set([...(gatewayCfg.adminAlertPhones || []), ...added])),
                    });
                    setAdminPhoneInput('');
                  }}
                  className="inline-flex items-center gap-1 px-3.5 py-2 rounded-xl bg-[#0D4A1F] text-[#C4E344] text-xs font-bold cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" /> Add
                </button>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {(gatewayCfg.adminAlertPhones || []).map((ph) => (
                  <span
                    key={ph}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#0D4A1F] text-white text-[11px] font-mono font-semibold"
                  >
                    {ph}
                    <button
                      type="button"
                      onClick={() =>
                        setGatewayCfg({
                          ...gatewayCfg,
                          adminAlertPhones: (gatewayCfg.adminAlertPhones || []).filter((p) => p !== ph),
                        })
                      }
                      className="text-emerald-200 hover:text-white font-bold cursor-pointer"
                    >
                      ×
                    </button>
                  </span>
                ))}
                {(!gatewayCfg.adminAlertPhones || gatewayCfg.adminAlertPhones.length === 0) && (
                  <span className="text-[11px] text-amber-700">No Admin phone numbers added yet.</span>
                )}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs pt-1">
                {[
                  { key: 'autoAdminOnApprovalNeeded' as const, label: 'Approval Needed Alerts' },
                  { key: 'autoAdminOnApproved' as const, label: 'When Deal Approved' },
                  { key: 'autoAdminOnReminders' as const, label: 'Auto Daily Reminders' },
                ].map((tog) => (
                  <label
                    key={tog.key}
                    className="flex items-center gap-2 rounded-xl border border-slate-200 p-2 bg-slate-50/70 cursor-pointer"
                  >
                    <input
                      type="checkbox"
                      checked={gatewayCfg[tog.key] ?? true}
                      onChange={(e) => setGatewayCfg({ ...gatewayCfg, [tog.key]: e.target.checked })}
                      className="accent-[#0D4A1F]"
                    />
                    <span className="font-semibold text-slate-800">{tog.label}</span>
                  </label>
                ))}
              </div>
            </div>

            <div className="pt-2 flex justify-end">
              <button
                type="submit"
                disabled={cfgSaving || !currentUser}
                className="px-5 py-2.5 rounded-xl bg-[#16A34A] hover:bg-[#15803D] text-white text-xs font-bold cursor-pointer"
              >
                {cfgSaving ? 'Saving Settings...' : 'Save Mobitel Gateway Settings'}
              </button>
            </div>
          </div>

          <div className="lg:col-span-5 space-y-5">
            <div className="bg-white rounded-3xl border border-slate-200/90 p-6 shadow-xs space-y-4">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-base font-extrabold text-slate-900">SMS Credit Balance &amp; Quota</h2>
                <a
                  href="https://msmsenterprise.mobitel.lk"
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-[#0D4A1F] text-[11px] font-bold border border-emerald-200"
                >
                  <ExternalLink className="w-3 h-3" /> Mobitel Portal
                </a>
              </div>
              <p className="text-xs text-slate-500 leading-relaxed">
                Mobitel mSMS Enterprise API does not expose a live balance endpoint (sending returns Code <code className="px-1 py-0.5 rounded bg-slate-100 font-mono">159</code> when exhausted). Check live carrier credits on the Mobitel Portal or enter your recharge bundle below to estimate remaining SMS automatically:
              </p>

              <div className="grid grid-cols-2 gap-3 text-xs">
                <div>
                  <label className="block font-bold text-slate-600 mb-1">Recharged SMS Quota</label>
                  <input
                    type="number"
                    min={0}
                    value={gatewayCfg.purchasedCredits ?? ''}
                    onChange={(e) =>
                      setGatewayCfg({
                        ...gatewayCfg,
                        purchasedCredits: e.target.value === '' ? undefined : Math.max(0, Number(e.target.value)),
                      })
                    }
                    placeholder="e.g. 5000"
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 font-mono"
                  />
                </div>
                <div className="flex flex-col justify-end">
                  <button
                    type="button"
                    onClick={() =>
                      setGatewayCfg({
                        ...gatewayCfg,
                        creditResetAt: new Date().toISOString(),
                      })
                    }
                    className="w-full py-2 px-3 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-bold cursor-pointer"
                  >
                    Mark Recharged Now
                  </button>
                </div>
              </div>

              <div className="rounded-xl bg-slate-50 border border-slate-200/80 px-3 py-2.5 text-xs flex items-center justify-between">
                <span className="text-slate-600 font-semibold">Estimated Remaining Segments:</span>
                <span className="font-extrabold text-[#0D4A1F]">
                  {smsStats.estRemaining !== null ? `${smsStats.estRemaining.toLocaleString()} SMS` : 'Not tracked yet'}
                </span>
              </div>
              {gatewayCfg.creditResetAt && (
                <div className="text-[11px] text-slate-400">
                  Tracking usage since {new Date(gatewayCfg.creditResetAt).toLocaleString()} — click <strong>Save Mobitel Gateway Settings</strong> to store quota.
                </div>
              )}
            </div>

            <div className="bg-white rounded-3xl border border-slate-200/90 p-6 shadow-xs space-y-4">
              <h2 className="text-base font-extrabold text-slate-900">Send Gateway Test SMS</h2>
              <p className="text-xs text-slate-500">
                Verify Mobitel credentials and sender mask approval (<code className="px-1 py-0.5 rounded bg-slate-100 font-mono">200 - Message received OK</code>).
              </p>
              <input
                value={testPhone}
                onChange={(e) => setTestPhone(e.target.value)}
                placeholder="e.g. 0771234567"
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm font-mono"
              />
              <button
                type="button"
                onClick={handleTestGateway}
                disabled={sending}
                className="w-full py-2.5 rounded-xl bg-[#0D4A1F] hover:bg-[#115C28] text-[#C4E344] text-xs font-bold cursor-pointer"
              >
                {sending ? 'Testing Gateway...' : 'Dispatch Live Test SMS'}
              </button>
            </div>
          </div>
        </form>
      )}
    </div>
  );
}
