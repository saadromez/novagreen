'use client';

import React, { useEffect, useMemo, useState } from 'react';
import {
  LayoutDashboard,
  FileCheck2,
  Users,
  Percent,
  Sprout,
  Receipt,
  BookOpen,
  Settings2,
  Search,
  Bell,
  LogOut,
  Menu,
  X,
  AlertCircle,
  Lock,
  Mail,
  Eye,
  EyeOff,
  ArrowRight,
  Phone,
  Globe,
  SlidersHorizontal,
  PanelLeftClose,
  PanelLeftOpen,
  Minus,
  Square,
  MessageSquare,
  Calculator,
  Briefcase,
} from 'lucide-react';
import {
  canPerform,
  formatLKR,
  matchesInvestorQuery,
  matchesProposalQuery,
  resolveProposalAgreementNo,
  ROLE_LABELS,
  type Investor,
  type InvestorPayout,
  type Proposal,
} from '@novagreen/shared';
import { useApp } from '@/components/AppProvider';
import { getSupabaseBrowser } from '@/lib/supabase';
import { loadAgreementNumberState } from '@/lib/agreementNumbering';
import { DashboardView } from '@/components/views/DashboardView';
import { ProposalsView } from '@/components/views/ProposalsView';
import { DealsView } from '@/components/views/DealsView';
import { InvestorsKycView } from '@/components/views/InvestorsKycView';
import { PayoutsCommissionsView } from '@/components/views/PayoutsCommissionsView';
import { ProjectsCapitalView } from '@/components/views/ProjectsCapitalView';
import { ExpensesAccountingView } from '@/components/views/ExpensesAccountingView';
import { AdminHierarchyView } from '@/components/views/AdminHierarchyView';
import { SettingsView } from '@/components/views/SettingsView';
import { SmsCenterView } from '@/components/views/SmsCenterView';

export function NovaGreenShell() {
  const {
    loading,
    currentUser,
    permissions,
    hierarchyScope,
    proposals,
    payouts,
    expenses,
    investors,
    plans,
    apiFetch,
    signIn,
    signOut,
  } = useApp();

  const [activeTab, setActiveTab] = useState<string>('dashboard');
  const [searchQuery, setSearchQuery] = useState('');
  const [lookupDropdownOpen, setLookupDropdownOpen] = useState(false);
  const [quickInspectInvestor, setQuickInspectInvestor] = useState<Investor | null>(null);
  const [expandedQuickPlanIds, setExpandedQuickPlanIds] = useState<Record<string, boolean>>({});
  const [agreementMap, setAgreementMap] = useState<Record<string, string>>({});
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [isDesktopShell, setIsDesktopShell] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [smsRemBusy, setSmsRemBusy] = useState(false);
  const [smsRemMsg, setSmsRemMsg] = useState<string | null>(null);

  // Reset navigation & transient UI cleanly whenever the authenticated user changes (prevents stale admin tab across signOut -> signIn)
  useEffect(() => {
    setActiveTab('dashboard');
    setSearchQuery('');
    setLookupDropdownOpen(false);
    setQuickInspectInvestor(null);
    setNotifOpen(false);
    setMobileMenuOpen(false);
  }, [currentUser?.id]);

  useEffect(() => {
    if (!currentUser || loading) return;
    const allowed = new Set<string>(['dashboard', 'settings']);
    if (canPerform(permissions, 'proposals', 'view')) {
      allowed.add('proposals');
      allowed.add('deals');
    }
    if (canPerform(permissions, 'investors', 'view')) allowed.add('investors');
    if (
      hierarchyScope.isAdmin ||
      canPerform(permissions, 'admin', 'manage_users') ||
      canPerform(permissions, 'admin', 'manage_hierarchy')
    ) {
      allowed.add('sms');
    }
    if (
      canPerform(permissions, 'payouts', 'view') ||
      canPerform(permissions, 'commissions', 'view_own') ||
      canPerform(permissions, 'commissions', 'view_team') ||
      canPerform(permissions, 'commissions', 'view_all')
    ) {
      allowed.add('payouts');
    }
    if (hierarchyScope.isAdmin || canPerform(permissions, 'projects', 'view')) allowed.add('projects');
    if (hierarchyScope.isAdmin || canPerform(permissions, 'expenses', 'view')) allowed.add('expenses');
    if (hierarchyScope.isAdmin || canPerform(permissions, 'salary_sheets', 'view')) allowed.add('salary');
    if (
      hierarchyScope.isAdmin ||
      canPerform(permissions, 'accounting', 'view_pnl') ||
      canPerform(permissions, 'accounting', 'view_cashflow')
    ) {
      allowed.add('accounting');
    }
    if (
      hierarchyScope.isAdmin ||
      canPerform(permissions, 'admin', 'manage_users') ||
      canPerform(permissions, 'admin', 'manage_permissions') ||
      canPerform(permissions, 'admin', 'manage_hierarchy') ||
      canPerform(permissions, 'admin', 'view_audit_logs')
    ) {
      allowed.add('admin');
    }
    if (!allowed.has(activeTab)) {
      setActiveTab('dashboard');
    }
  }, [currentUser, loading, hierarchyScope.isAdmin, permissions, activeTab]);

  useEffect(() => {
    try {
      const saved = localStorage.getItem('ng_sidebar_collapsed');
      if (saved === '1') setSidebarCollapsed(true);
      const bridge = (window as unknown as { novagreenDesktop?: { isDesktop?: boolean } }).novagreenDesktop;
      if (bridge?.isDesktop) setIsDesktopShell(true);
    } catch {}
  }, []);

  useEffect(() => {
    if (!currentUser) return;
    loadAgreementNumberState(getSupabaseBrowser())
      .then((st) => setAgreementMap(st.agreementMap))
      .catch(() => {});
  }, [currentUser, proposals.length]);

  const scopedProposals = useMemo(
    () => proposals.filter((p) => hierarchyScope.canSeeProposal(p)),
    [proposals, hierarchyScope]
  );

  const scopedInvestors = useMemo(
    () => investors.filter((inv) => hierarchyScope.canSeeInvestor(inv, scopedProposals)),
    [investors, hierarchyScope, scopedProposals]
  );

  const globalLookup = useMemo(() => {
    const q = searchQuery.trim();
    if (!q) {
      return { investors: [] as Investor[], proposals: [] as Proposal[], payouts: [] as InvestorPayout[] };
    }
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
    const visiblePropIds = new Set(scopedProposals.map((p) => p.id));
    const visibleInvIds = new Set(scopedInvestors.map((i) => i.id));
    const matchedInvIds = new Set(matchedInvestors.map((i) => i.id));
    const matchedPropIds = new Set(matchedProposals.map((p) => p.id));
    const matchedPayouts = payouts
      .filter(
        (pay) =>
          hierarchyScope.canSeePayout(pay, visiblePropIds, visibleInvIds) &&
          (matchedInvIds.has(pay.investor_id) || matchedPropIds.has(pay.proposal_id) || pay.due_date.includes(q))
      )
      .sort((a, b) => (a.status === b.status ? a.due_date.localeCompare(b.due_date) : a.status === 'paid' ? 1 : -1))
      .slice(0, 5);
    return { investors: matchedInvestors, proposals: matchedProposals, payouts: matchedPayouts };
  }, [searchQuery, scopedInvestors, scopedProposals, plans, payouts, agreementMap, hierarchyScope]);

  const callWindowControl = (action: 'minimize' | 'toggleMaximize' | 'close') => {
    const bridge = (
      window as unknown as {
        novagreenDesktop?: {
          windowMinimize?: () => Promise<unknown>;
          windowToggleMaximize?: () => Promise<unknown>;
          windowClose?: () => Promise<unknown>;
        };
      }
    ).novagreenDesktop;
    if (action === 'minimize') void bridge?.windowMinimize?.();
    else if (action === 'toggleMaximize') void bridge?.windowToggleMaximize?.();
    else if (action === 'close') void bridge?.windowClose?.();
  };

  const toggleSidebarCollapsed = () => {
    setSidebarCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('ng_sidebar_collapsed', next ? '1' : '0');
      } catch {}
      return next;
    });
  };

  // Splash & Login animation state (matching Lunatech / NovaFresh brand flow)
  const [splashStage, setSplashStage] = useState<'luna' | 'nova' | 'login'>('luna');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [authNotice, setAuthNotice] = useState<string | null>(null);
  const [authBusy, setAuthBusy] = useState(false);

  useEffect(() => {
    const t1 = setTimeout(() => setSplashStage('nova'), 3000);
    const t2 = setTimeout(() => setSplashStage('login'), 5400);
    return () => {
      clearTimeout(t1);
      clearTimeout(t2);
    };
  }, []);

  // ANIMATED SPLASH & ENTERPRISE LOGIN PAGE (Initial load plays Lunatech Creations -> Customer Brand -> Sign In; never bypassed on cold boot)
  if (!currentUser || (loading && splashStage !== 'login')) {
    const handleSubmit = async (e: React.FormEvent) => {
      e.preventDefault();
      setAuthError(null);
      setAuthNotice(null);
      setAuthBusy(true);
      try {
        const res = await signIn(email, password);
        if (res.error) setAuthError(res.error);
      } finally {
        setAuthBusy(false);
      }
    };

    const handleForgotPassword = async () => {
      const clean = email.trim();
      setAuthError(null);
      setAuthNotice(null);
      if (!clean) {
        setAuthError('Enter your Work Email above first, then click Forgot Password.');
        return;
      }
      setAuthBusy(true);
      try {
        const sb = getSupabaseBrowser();
        const { error } = await sb.auth.resetPasswordForEmail(clean);
        if (error) {
          setAuthError(error.message);
        } else {
          setAuthNotice(
            `Password reset email sent to ${clean}. Or ask your System Administrator to reset it in Territories & Staff.`
          );
        }
      } catch (err) {
        setAuthError(err instanceof Error ? err.message : 'Unable to send reset email.');
      } finally {
        setAuthBusy(false);
      }
    };

    return (
      <div className="fixed inset-0 bg-[#F8FAFC] flex items-center justify-center z-50 overflow-y-auto p-4 select-none">
        {isDesktopShell && (
          <div
            style={{ WebkitAppRegion: 'drag' } as React.CSSProperties}
            className="fixed top-0 left-0 right-0 h-12 flex items-center justify-end px-4 gap-1.5 z-50"
          >
            <button
              type="button"
              onClick={() => callWindowControl('minimize')}
              style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}
              className="w-8 h-8 rounded-xl bg-white/80 hover:bg-slate-200 text-slate-700 border border-slate-200/80 shadow-xs flex items-center justify-center cursor-pointer transition"
              title="Minimize"
            >
              <Minus className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => callWindowControl('toggleMaximize')}
              style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}
              className="w-8 h-8 rounded-xl bg-white/80 hover:bg-slate-200 text-slate-700 border border-slate-200/80 shadow-xs flex items-center justify-center cursor-pointer transition"
              title="Toggle Fullscreen / Window"
            >
              <Square className="w-3 h-3" />
            </button>
            <button
              type="button"
              onClick={() => callWindowControl('close')}
              style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}
              className="inline-flex items-center gap-1 px-2.5 h-8 rounded-xl bg-rose-50 hover:bg-rose-600 text-rose-700 hover:text-white border border-rose-200 shadow-xs text-xs font-bold cursor-pointer transition"
              title="Exit Application"
            >
              <X className="w-3.5 h-3.5" /> Exit
            </button>
          </div>
        )}
        {/* Background Radial Glows */}
        <div
          className={`absolute inset-0 pointer-events-none transition-opacity duration-1000 ${
            splashStage === 'luna' ? 'opacity-45' : 'opacity-0'
          }`}
          style={{
            background:
              'radial-gradient(circle at top right, rgba(220,38,38,0.28), transparent 45%), radial-gradient(circle at bottom left, rgba(30,41,59,0.28), transparent 45%), radial-gradient(circle at center, rgba(185,28,28,0.10), transparent 50%)',
          }}
        />
        <div
          className={`absolute inset-0 pointer-events-none transition-opacity duration-1000 ${
            splashStage !== 'luna' ? 'opacity-35' : 'opacity-0'
          }`}
          style={{
            background:
              'radial-gradient(circle at top right, rgba(0,139,68,0.28), transparent 45%), radial-gradient(circle at bottom left, rgba(184,242,44,0.32), transparent 45%), radial-gradient(circle at center, rgba(16,185,129,0.14), transparent 50%)',
          }}
        />

        {/* STAGE 1: Lunatech Creations (Pvt) Ltd. Presentation */}
        <div
          className={`absolute inset-0 flex flex-col items-center justify-center transition-all duration-1000 ease-in-out z-20 px-4 ${
            splashStage === 'luna'
              ? 'opacity-100 scale-100 pointer-events-auto'
              : 'opacity-0 scale-110 pointer-events-none'
          }`}
        >
          <div className="w-56 h-36 rounded-[2rem] bg-white/95 shadow-2xl shadow-red-900/15 flex items-center justify-center mb-6 p-4 border border-slate-100 backdrop-blur-md">
            <img
              src="/lunatech-logo.png"
              alt="Lunatech Creations (Pvt) Ltd."
              className="w-full h-full object-contain drop-shadow-sm animate-bounce-subtle"
            />
          </div>
          <h1 className="text-3xl sm:text-4xl font-black text-slate-900 tracking-tight text-center mb-1.5">
            Lunatech <span className="text-[#DC2626]">Creations</span>
          </h1>
          <p className="text-xs sm:text-sm font-black text-slate-500 tracking-[0.26em] uppercase text-center">
            Powered By Lunatech Creations (Pvt) Ltd.
          </p>
          <div className="mt-5 flex items-center gap-2 px-4 py-1.5 rounded-full bg-red-50 border border-red-200/70 text-[11px] font-black text-red-900 uppercase tracking-widest">
            <span className="w-2 h-2 rounded-full bg-[#DC2626] animate-pulse" />
            <span>Enterprise Financial &amp; Investment Core</span>
          </div>
          <div className="mt-6 w-48 h-1 rounded-full bg-slate-200/80 overflow-hidden">
            <div className="h-full bg-gradient-to-r from-slate-900 via-[#DC2626] to-slate-800 animate-pulse w-full rounded-full" />
          </div>
        </div>

        {/* STAGE 2 & 3: Nova Green Zest (Pvt) Ltd. Identity & Login Screen */}
        <div
          className={`relative z-10 w-full max-w-md transition-all duration-1000 ease-out my-auto ${
            splashStage === 'luna'
              ? 'opacity-0 translate-y-10 pointer-events-none'
              : 'opacity-100 translate-y-0 pointer-events-auto'
          }`}
        >
          {/* Animated Customer Brand Showcase */}
          <div
            className={`transition-all duration-1000 ease-out flex flex-col items-center ${
              splashStage === 'login' ? 'translate-y-0 scale-100 mb-5' : 'translate-y-16 scale-125'
            }`}
          >
            <div className="w-24 h-24 rounded-3xl bg-white shadow-2xl flex items-center justify-center mb-3.5 relative overflow-hidden border border-emerald-200 p-2">
              <img
                src="/ngz-logo.png"
                alt="Nova Green Zest (Pvt) Ltd."
                className="w-full h-full object-contain relative z-10"
              />
            </div>
            <h1 className="text-3xl font-black text-slate-900 tracking-tight text-center">
              Nova <span className="text-emerald-600">Green Zest</span>
            </h1>
            <p className="text-slate-500 font-bold tracking-widest uppercase text-[10px] mt-1">
              (Pvt) Ltd. • Reg: PV 00349123 • Balangoda
            </p>
            {splashStage === 'nova' && (
              <div className="mt-3 text-[11px] font-bold text-emerald-700 animate-pulse tracking-wider uppercase">
                Loading Investment Management Suite...
              </div>
            )}
          </div>

          {/* Login Card */}
          <div
            className={`transition-all duration-700 ease-out delay-150 ${
              splashStage === 'login' && !loading
                ? 'opacity-100 translate-y-0 pointer-events-auto'
                : 'opacity-0 translate-y-10 pointer-events-none'
            }`}
          >
            <div className="bg-white p-7 rounded-[2rem] shadow-2xl shadow-emerald-700/10 border border-emerald-100 backdrop-blur-sm">
              <div className="mb-5 p-2.5 rounded-2xl bg-emerald-50/80 border border-emerald-200/80 flex items-center justify-between text-xs">
                <div className="flex items-center gap-2 font-bold text-slate-800">
                  <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 animate-pulse" />
                  <span>Encrypted Portal</span>
                </div>
                <span className="text-[10px] font-bold text-emerald-700 bg-emerald-100 px-2 py-0.5 rounded-lg">
                  v1.0
                </span>
              </div>

              <h2 className="text-xl font-bold text-slate-900 mb-1 text-center">Authorized Staff Sign In</h2>
              <p className="text-xs text-slate-500 mb-5 text-center font-medium">
                Enter your credentials assigned by your Administrator
              </p>

              <form onSubmit={handleSubmit} className="space-y-4">
                <div>
                  <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-1.5">
                    Work Email
                  </label>
                  <div className="relative">
                    <Mail className="absolute left-4 top-1/2 -translate-y-1/2 text-emerald-600" size={18} />
                    <input
                      required
                      type="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="name@novagreenzest.com"
                      className="w-full bg-slate-50 border border-slate-200 rounded-2xl pl-11 pr-4 py-3 outline-none focus:border-emerald-600 focus:ring-4 focus:ring-emerald-500/15 text-slate-900 font-semibold text-sm transition-all"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-1.5">
                    Password
                  </label>
                  <div className="relative">
                    <Lock className="absolute left-4 top-1/2 -translate-y-1/2 text-emerald-600" size={18} />
                    <input
                      required
                      type={showPassword ? 'text' : 'password'}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Enter password"
                      className="w-full bg-slate-50 border border-slate-200 rounded-2xl pl-11 pr-11 py-3 outline-none focus:border-emerald-600 focus:ring-4 focus:ring-emerald-500/15 text-slate-900 font-semibold text-sm transition-all"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword(!showPassword)}
                      className="absolute right-4 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                    >
                      {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                    </button>
                  </div>
                </div>

                {authError && (
                  <div className="bg-rose-50 border border-rose-200 text-rose-600 p-3 rounded-xl text-xs font-bold flex items-center">
                    <AlertCircle size={16} className="mr-2 shrink-0" />
                    {authError}
                  </div>
                )}

                {authNotice && (
                  <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 p-3 rounded-xl text-xs font-semibold">
                    {authNotice}
                  </div>
                )}

                <button
                  type="submit"
                  disabled={authBusy}
                  className="w-full bg-emerald-600 hover:bg-emerald-700 text-white rounded-2xl py-3.5 font-black text-sm flex items-center justify-center transition-all shadow-lg shadow-emerald-600/25 group disabled:opacity-70 cursor-pointer active:scale-[0.98]"
                >
                  {authBusy ? (
                    <div className="w-5 h-5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                  ) : (
                    <>
                      Sign In <ArrowRight size={18} className="ml-2 group-hover:translate-x-1 transition-transform" />
                    </>
                  )}
                </button>

                <div className="text-center">
                  <button
                    type="button"
                    disabled={authBusy}
                    onClick={() => void handleForgotPassword()}
                    className="text-xs font-bold text-emerald-700 hover:text-emerald-900 hover:underline cursor-pointer"
                  >
                    Forgot / Reset Password?
                  </button>
                </div>
              </form>

              {/* Technical Support Footer — Lunatech Creations */}
              <div className="mt-6 pt-4 border-t border-slate-100 text-center">
                <p className="text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-2">
                  Technical Support • Lunatech Creations
                </p>
                <div className="flex flex-col items-center space-y-1">
                  <div className="flex items-center text-xs font-semibold text-slate-700">
                    <Phone size={12} className="mr-2 text-emerald-600" />
                    +94 740 181 200 &nbsp;•&nbsp; 072 019 1200 &nbsp;•&nbsp; 078 800 0828
                  </div>
                  <div className="flex items-center text-xs font-semibold text-slate-600">
                    <Globe size={12} className="mr-2 text-teal-600" />
                    lunatech.lk
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // ORGANIZED NAVIGATION GROUPS (Filtered cleanly by user permissions)
  const isAdmin = hierarchyScope.isAdmin;
  const canViewSms =
    isAdmin ||
    canPerform(permissions, 'admin', 'manage_users') ||
    canPerform(permissions, 'admin', 'manage_hierarchy');
  const canViewProjects = isAdmin || canPerform(permissions, 'projects', 'view');
  const canViewSalary = isAdmin || canPerform(permissions, 'salary_sheets', 'view');
  const canViewAccounting =
    isAdmin || canPerform(permissions, 'accounting', 'view_pnl') || canPerform(permissions, 'accounting', 'view_cashflow');
  const canViewAdminMenu =
    isAdmin ||
    canPerform(permissions, 'admin', 'manage_users') ||
    canPerform(permissions, 'admin', 'manage_permissions') ||
    canPerform(permissions, 'admin', 'manage_hierarchy') ||
    canPerform(permissions, 'admin', 'view_audit_logs');

  const navGroups = [
    {
      section: 'Core',
      items: [
        { id: 'dashboard', label: 'Overview', icon: LayoutDashboard, show: true },
        { id: 'proposals', label: 'Proposals', icon: FileCheck2, show: canPerform(permissions, 'proposals', 'view') },
        { id: 'deals', label: 'Deals', icon: Briefcase, show: canPerform(permissions, 'proposals', 'view') },
        { id: 'investors', label: 'Investors & KYC', icon: Users, show: canPerform(permissions, 'investors', 'view') },
        { id: 'sms', label: 'SMS & Alerts', icon: MessageSquare, show: canViewSms },
      ],
    },
    {
      section: 'Finance & Harvest',
      items: [
        {
          id: 'payouts',
          label: 'Payouts & Comm.',
          icon: Percent,
          show:
            canPerform(permissions, 'payouts', 'view') ||
            canPerform(permissions, 'commissions', 'view_own') ||
            canPerform(permissions, 'commissions', 'view_team') ||
            canPerform(permissions, 'commissions', 'view_all'),
        },
        { id: 'projects', label: 'Projects & Farms', icon: Sprout, show: canViewProjects },
        { id: 'expenses', label: 'Expenses', icon: Receipt, show: isAdmin || canPerform(permissions, 'expenses', 'view') },
        { id: 'salary', label: 'Salary Sheets', icon: Calculator, show: canViewSalary },
        { id: 'accounting', label: 'Accounting & Tax', icon: BookOpen, show: canViewAccounting },
      ],
    },
    {
      section: 'Administration',
      items: [
        { id: 'admin', label: 'Territories & Staff', icon: Settings2, show: canViewAdminMenu },
        { id: 'settings', label: 'Settings', icon: SlidersHorizontal, show: true },
      ],
    },
  ]
    .map((g) => ({ ...g, items: g.items.filter((i) => i.show) }))
    .filter((g) => g.items.length > 0);

  const visiblePropIds = new Set(scopedProposals.map((p) => p.id));
  const visibleInvIds = new Set(scopedInvestors.map((i) => i.id));

  const pendingBadgeCount = scopedProposals.filter((p) => p.status.startsWith('pending')).length;
  const isAdminApprover = isAdmin || canPerform(permissions, 'proposals', 'approve_admin');
  const canApproveExpensesBell = isAdmin || canPerform(permissions, 'expenses', 'approve');
  const todayStr = new Date().toISOString().slice(0, 10);
  const plus7Str = new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10);
  const recentOutcomeCutoff = new Date(Date.now() - 14 * 86400000).toISOString();
  const myReturnedProposals = scopedProposals.filter(
    (p) =>
      p.status === 'returned' &&
      (p.bdo_id === currentUser.id ||
        (currentUser.role === 'branch_manager' && p.branch_id === currentUser.branch_id))
  );
  const myRecentRejectedOrRefunded = scopedProposals.filter(
    (p) =>
      p.status === 'rejected' &&
      p.bdo_id === currentUser.id &&
      (p.updated_at || p.created_at || '') >= recentOutcomeCutoff
  );
  const duePayoutAlerts = payouts.filter(
    (p) =>
      p.status !== 'paid' &&
      p.due_date <= plus7Str &&
      hierarchyScope.canSeePayout(p, visiblePropIds, visibleInvIds)
  );
  const pendingExpenseAlerts = canApproveExpensesBell ? expenses.filter((e) => e.status === 'pending') : [];
  const totalReminderBadge =
    (isAdminApprover ? pendingBadgeCount : 0) +
    myReturnedProposals.length +
    myRecentRejectedOrRefunded.length +
    duePayoutAlerts.length +
    pendingExpenseAlerts.length;

  return (
    <div className="h-screen overflow-hidden bg-transparent flex text-slate-900">
      {/* Fixed Viewport Sidebar — Frosted Deep Forest Glass */}
      <aside
        className={`fixed inset-y-0 left-0 z-40 h-screen ngz-glass-dark text-white flex flex-col justify-between transition-all duration-200 lg:static lg:translate-x-0 shrink-0 border-r border-white/10 shadow-xl ${
          sidebarCollapsed ? 'w-60 lg:w-[76px] p-2.5' : 'w-60 p-3.5'
        } ${mobileMenuOpen ? 'translate-x-0' : '-translate-x-full'}`}
      >
        {/* Top Brand Row */}
        <div
          style={isDesktopShell ? ({ WebkitAppRegion: 'drag' } as React.CSSProperties) : undefined}
          className={`flex items-center ${sidebarCollapsed ? 'lg:justify-center justify-between' : 'justify-between'} px-1.5 py-2 mb-3 shrink-0`}
        >
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-white/95 p-1 flex items-center justify-center shrink-0 shadow-sm">
              <img src="/ngz-logo.png" alt="Nova Green Zest (Pvt) Ltd." className="w-full h-full object-contain" />
            </div>
            <div className={sidebarCollapsed ? 'lg:hidden' : ''}>
              <div className="font-bold text-sm leading-tight tracking-tight">Nova Green Zest</div>
              <div className="text-[10px] text-[#C4E344] font-medium">PV 00349123</div>
            </div>
          </div>
          <button onClick={() => setMobileMenuOpen(false)} className="lg:hidden text-emerald-200">
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Grouped Navigation (Fits cleanly on screen; scrolls internally only on tiny viewports) */}
        <nav className="flex-1 overflow-y-auto space-y-4 pr-0.5">
          {navGroups.map((grp) => (
            <div key={grp.section} className="space-y-1">
              <div
                className={`text-[10px] uppercase tracking-wider text-emerald-200/50 font-bold px-2.5 pb-0.5 ${
                  sidebarCollapsed ? 'lg:hidden' : ''
                }`}
              >
                {grp.section}
              </div>
              {grp.items.map((item) => {
                const Icon = item.icon;
                const active = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    title={item.label}
                    onClick={() => {
                      setActiveTab(item.id);
                      setMobileMenuOpen(false);
                    }}
                    className={`group relative w-full flex items-center ${
                      sidebarCollapsed ? 'lg:justify-center justify-between lg:px-0 px-3' : 'justify-between px-3'
                    } py-2 rounded-xl text-xs font-semibold transition-all duration-150 cursor-pointer ${
                      active
                        ? 'bg-[#C4E344] text-[#0D4A1F] font-bold shadow-sm'
                        : 'text-emerald-100/85 hover:bg-white/10 hover:text-white'
                    }`}
                  >
                    <span className="flex items-center gap-2.5">
                      <Icon className="w-4 h-4 shrink-0" />
                      <span className={sidebarCollapsed ? 'lg:hidden' : ''}>{item.label}</span>
                    </span>
                    {item.id === 'proposals' && pendingBadgeCount > 0 && (
                      <span
                        className={`px-1.5 py-0.5 rounded-md text-[10px] font-bold ${
                          sidebarCollapsed ? 'lg:absolute lg:top-0.5 lg:right-0.5 lg:px-1 lg:text-[9px]' : ''
                        } ${
                          active ? 'bg-[#083615] text-[#C4E344]' : 'bg-white/10 text-[#C4E344]'
                        }`}
                      >
                        {pendingBadgeCount}
                      </span>
                    )}
                    {sidebarCollapsed && (
                      <span className="hidden lg:group-hover:block fixed left-[78px] px-2.5 py-1 rounded-lg bg-[#0D4A1F]/95 backdrop-blur-md text-white text-[11px] font-semibold whitespace-nowrap shadow-xl border border-emerald-500/20 z-50 pointer-events-none">
                        {item.label}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          ))}
        </nav>

        {/* Clean Bottom Sign Out Only */}
        <div className="pt-3 border-t border-white/10 shrink-0">
          <button
            onClick={signOut}
            title="Sign Out"
            className="w-full flex items-center justify-center gap-2 py-2.5 rounded-xl bg-white/5 hover:bg-rose-500/20 hover:text-rose-200 text-emerald-100/80 text-xs font-semibold transition cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5 shrink-0" />
            <span className={sidebarCollapsed ? 'lg:hidden' : ''}>Sign Out</span>
          </button>
        </div>
      </aside>

      {/* Main Content Canvas (Scrolls independently from fixed sidebar) */}
      <div className="flex-1 flex flex-col min-w-0 h-screen overflow-hidden">
        {/* Clean Minimalist Glass Header Bar */}
        <header
          style={isDesktopShell ? ({ WebkitAppRegion: 'drag' } as React.CSSProperties) : undefined}
          className="shrink-0 bg-white/72 backdrop-blur-xl border-b border-white/70 shadow-2xs px-4 lg:px-7 py-2.5 flex items-center justify-between gap-3 select-none"
        >
          <div
            style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}
            className="flex items-center gap-3"
          >
            <button
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-2 rounded-xl bg-white/80 border border-slate-200/70 text-slate-700"
            >
              <Menu className="w-4 h-4" />
            </button>
            <button
              onClick={toggleSidebarCollapsed}
              title={sidebarCollapsed ? 'Expand Sidebar' : 'Icon-Only Sidebar'}
              className="hidden lg:inline-flex p-2 rounded-xl bg-white/75 border border-slate-200/60 hover:bg-emerald-50 text-slate-700 hover:text-emerald-800 cursor-pointer transition"
            >
              {sidebarCollapsed ? <PanelLeftOpen className="w-4 h-4" /> : <PanelLeftClose className="w-4 h-4" />}
            </button>
            <div>
              <div className="text-sm sm:text-base font-bold text-slate-900 leading-tight">
                {currentUser.full_name}
              </div>
              <div className="text-[11px] text-slate-500">
                {ROLE_LABELS[currentUser.role]} • {currentUser.employee_code || 'Staff'}
              </div>
            </div>
          </div>

          <div
            style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}
            className="flex items-center gap-2.5 flex-1 max-w-xl justify-end"
          >
            <div className="relative flex-1 max-w-sm">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                value={searchQuery}
                onFocus={() => setLookupDropdownOpen(true)}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setLookupDropdownOpen(true);
                }}
                placeholder="Search Agreement No, NIC, Phone, Name..."
                className="w-full rounded-xl bg-white/75 backdrop-blur-md border border-slate-200/75 pl-8 pr-7 py-1.5 text-xs focus:outline-none focus:bg-white focus:border-emerald-600 transition"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery('');
                    setLookupDropdownOpen(false);
                  }}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}

              {lookupDropdownOpen && searchQuery.trim().length > 0 && (
                <div className="absolute right-0 left-0 sm:left-auto sm:w-[430px] mt-2 rounded-2xl bg-white/92 backdrop-blur-2xl shadow-2xl border border-white/80 z-50 overflow-hidden">
                  <div className="px-4 py-2.5 bg-[#0D4A1F] text-white flex items-center justify-between text-xs">
                    <span className="font-bold text-[#C4E344]">
                      Quick Lookup ({globalLookup.investors.length} Client • {globalLookup.proposals.length} Plan)
                    </span>
                    <button
                      type="button"
                      onClick={() => setLookupDropdownOpen(false)}
                      className="text-emerald-200 hover:text-white cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <div className="max-h-96 overflow-y-auto divide-y divide-slate-100 text-xs">
                    {globalLookup.investors.map((inv) => {
                      const invProps = proposals.filter((p) => p.investor_id === inv.id);
                      const nextPay = payouts
                        .filter((pay) => pay.investor_id === inv.id && pay.status !== 'paid')
                        .sort((a, b) => a.due_date.localeCompare(b.due_date))[0];
                      return (
                        <button
                          key={inv.id}
                          type="button"
                          onClick={() => {
                            setQuickInspectInvestor(inv);
                            setLookupDropdownOpen(false);
                          }}
                          className="w-full text-left px-4 py-2.5 hover:bg-emerald-50/70 transition cursor-pointer"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-bold text-slate-900">{inv.full_name}</span>
                            <span className="px-2 py-0.5 rounded-full bg-[#0D4A1F] text-[#C4E344] text-[10px] font-bold">
                              {invProps.length} Plan{invProps.length === 1 ? '' : 's'}
                            </span>
                          </div>
                          <div className="text-[11px] text-slate-500 mt-0.5">
                            {inv.investor_code} • NIC: {inv.nic_or_passport} • {inv.phone}
                          </div>
                          <div className="text-[11px] font-semibold text-[#0D4A1F] mt-0.5">
                            {nextPay
                              ? `Next Due: ${nextPay.due_date} (${formatLKR(nextPay.amount)})`
                              : 'No upcoming dues'}
                          </div>
                        </button>
                      );
                    })}

                    {globalLookup.proposals.map((p) => {
                      const inv = investors.find((i) => i.id === p.investor_id);
                      const pl = plans.find((x) => x.id === p.plan_id);
                      const agrNo = resolveProposalAgreementNo(p, agreementMap);
                      return (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() => {
                            if (inv) setQuickInspectInvestor(inv);
                            else setActiveTab('proposals');
                            setLookupDropdownOpen(false);
                          }}
                          className="w-full text-left px-4 py-2.5 hover:bg-lime-50/70 transition cursor-pointer"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-mono font-bold text-[#0D4A1F]">
                              {agrNo} <span className="text-slate-400 font-normal">({p.proposal_no})</span>
                            </span>
                            <span className="font-extrabold text-slate-900">{formatLKR(p.principal_amount)}</span>
                          </div>
                          <div className="text-[11px] text-slate-500 mt-0.5">
                            {inv?.full_name || 'Investor'} • {pl?.name || 'Custom Plan'} • {p.status.replace(/_/g, ' ').toUpperCase()}
                          </div>
                        </button>
                      );
                    })}

                    {globalLookup.payouts.slice(0, 3).map((pay) => {
                      const inv = investors.find((i) => i.id === pay.investor_id);
                      const prop = proposals.find((p) => p.id === pay.proposal_id);
                      return (
                        <button
                          key={pay.id}
                          type="button"
                          onClick={() => {
                            setActiveTab('payouts');
                            setLookupDropdownOpen(false);
                          }}
                          className="w-full text-left px-4 py-2 hover:bg-amber-50/70 transition cursor-pointer"
                        >
                          <div className="flex items-center justify-between">
                            <span className="font-bold text-slate-800">
                              #{pay.installment_no} ({pay.status.toUpperCase()}) • {pay.due_date}
                            </span>
                            <span className="font-extrabold text-[#0D4A1F]">{formatLKR(pay.amount)}</span>
                          </div>
                          <div className="text-[11px] text-slate-500">
                            {inv?.full_name || 'Investor'} • {prop ? resolveProposalAgreementNo(prop, agreementMap) : '—'}
                          </div>
                        </button>
                      );
                    })}

                    {globalLookup.investors.length === 0 &&
                      globalLookup.proposals.length === 0 &&
                      globalLookup.payouts.length === 0 && (
                        <div className="px-4 py-6 text-center text-slate-400">
                          No investors, agreements, or payments match &ldquo;{searchQuery}&rdquo;.
                        </div>
                      )}
                  </div>
                </div>
              )}
            </div>

            <div className="relative">
              <button
                onClick={() => setNotifOpen((o) => !o)}
                title="Payment Reminders & Admin Permissions"
                className="relative p-2 rounded-xl bg-slate-100 hover:bg-emerald-50 text-slate-700 cursor-pointer transition"
              >
                <Bell className="w-4 h-4" />
                {totalReminderBadge > 0 && (
                  <span className="absolute -top-1 -right-1 min-w-4 h-4 px-1 rounded-full bg-rose-500 text-white text-[10px] font-bold flex items-center justify-center">
                    {totalReminderBadge}
                  </span>
                )}
              </button>

              {notifOpen && (
                <div className="absolute right-0 mt-2 w-80 rounded-2xl bg-white shadow-2xl border border-slate-200 z-50 overflow-hidden">
                  <div className="px-4 py-3 bg-[#0D4A1F] text-white flex items-center justify-between">
                    <span className="text-xs font-bold text-[#C4E344]">Reminders &amp; Permissions</span>
                    <button
                      onClick={() => setNotifOpen(false)}
                      className="text-slate-300 hover:text-white cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <div className="max-h-80 overflow-y-auto divide-y divide-slate-100 text-xs">
                    {myReturnedProposals.map((p) => {
                      const inv = investors.find((i) => i.id === p.investor_id);
                      return (
                        <button
                          key={`ret-${p.id}`}
                          onClick={() => {
                            setActiveTab('proposals');
                            setNotifOpen(false);
                          }}
                          className="w-full text-left px-4 py-3 bg-amber-50/70 hover:bg-amber-100/70 transition cursor-pointer"
                        >
                          <div className="font-bold text-amber-900">
                            RE-DO NEEDED • {p.proposal_no}
                          </div>
                          <div className="text-slate-700 mt-0.5 truncate">
                            {inv?.full_name || 'Investor'} • {p.return_remarks || 'Returned for correction'}
                          </div>
                        </button>
                      );
                    })}

                    {myRecentRejectedOrRefunded.map((p) => {
                      const inv = investors.find((i) => i.id === p.investor_id);
                      const isTerm = (p.return_remarks || '').startsWith('[TERMINATED]');
                      return (
                        <button
                          key={`rej-${p.id}`}
                          onClick={() => {
                            setActiveTab('proposals');
                            setNotifOpen(false);
                          }}
                          className="w-full text-left px-4 py-3 bg-rose-50/60 hover:bg-rose-100/60 transition cursor-pointer"
                        >
                          <div className="font-bold text-rose-800">
                            {isTerm ? 'REFUNDED / TERMINATED' : 'REJECTED'} • {p.proposal_no}
                          </div>
                          <div className="text-slate-700 mt-0.5 truncate">
                            {inv?.full_name || 'Investor'} • {p.return_remarks || 'Review remarks'}
                          </div>
                        </button>
                      );
                    })}

                    {isAdminApprover && pendingBadgeCount > 0 && (
                      <button
                        onClick={() => {
                          setActiveTab('proposals');
                          setNotifOpen(false);
                        }}
                        className="w-full text-left px-4 py-3 hover:bg-emerald-50/70 transition cursor-pointer"
                      >
                        <div className="font-bold text-slate-900">
                          {pendingBadgeCount} Proposal(s) Awaiting Admin Approval
                        </div>
                        <div className="text-slate-500 mt-0.5">Click to review and grant approval →</div>
                      </button>
                    )}

                    {isAdminApprover && pendingExpenseAlerts.length > 0 && (
                      <button
                        onClick={() => {
                          setActiveTab('expenses');
                          setNotifOpen(false);
                        }}
                        className="w-full text-left px-4 py-3 hover:bg-emerald-50/70 transition cursor-pointer"
                      >
                        <div className="font-bold text-slate-900">
                          {pendingExpenseAlerts.length} Expense Voucher(s) Pending Permission
                        </div>
                        <div className="text-slate-500 mt-0.5">Click to review receipts and approve →</div>
                      </button>
                    )}

                    {duePayoutAlerts.slice(0, 6).map((pay) => {
                      const inv = investors.find((i) => i.id === pay.investor_id);
                      const isOverdue = pay.due_date < todayStr;
                      return (
                        <button
                          key={pay.id}
                          onClick={() => {
                            setActiveTab('payouts');
                            setNotifOpen(false);
                          }}
                          className="w-full text-left px-4 py-2.5 hover:bg-amber-50/70 transition cursor-pointer"
                        >
                          <div className="flex items-center justify-between">
                            <span className="font-bold text-slate-900">{inv?.full_name || 'Investor'}</span>
                            <span className={`font-extrabold ${isOverdue ? 'text-rose-600' : 'text-amber-700'}`}>
                              {formatLKR(pay.amount)}
                            </span>
                          </div>
                          <div className="text-[11px] text-slate-500 mt-0.5">
                            {isOverdue ? 'OVERDUE' : 'Due soon'} • {pay.due_date} ({pay.payout_type})
                          </div>
                        </button>
                      );
                    })}

                    {totalReminderBadge === 0 && (
                      <div className="px-4 py-6 text-center text-slate-400">
                        No pending payments or admin approvals right now.
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>

            <div className="w-8 h-8 rounded-full bg-[#0D4A1F] text-[#C4E344] font-bold text-xs flex items-center justify-center shrink-0">
              {currentUser.full_name
                .split(' ')
                .map((s) => s[0])
                .join('')
                .slice(0, 2)
                .toUpperCase()}
            </div>

            {/* Integrated Frameless Window Controls (Visible inside Electron Desktop only) */}
            {isDesktopShell && (
              <div className="flex items-center gap-1 pl-2 ml-1 border-l border-slate-200">
                <button
                  type="button"
                  onClick={() => callWindowControl('minimize')}
                  title="Minimize"
                  className="w-7 h-7 rounded-lg hover:bg-slate-200 text-slate-600 flex items-center justify-center cursor-pointer transition"
                >
                  <Minus className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => callWindowControl('toggleMaximize')}
                  title="Toggle Fullscreen / Window"
                  className="w-7 h-7 rounded-lg hover:bg-slate-200 text-slate-600 flex items-center justify-center cursor-pointer transition"
                >
                  <Square className="w-3 h-3" />
                </button>
                <button
                  type="button"
                  onClick={() => callWindowControl('close')}
                  title="Exit Application"
                  className="inline-flex items-center gap-1 px-2 h-7 rounded-lg bg-rose-50 hover:bg-rose-600 hover:text-white text-rose-700 text-[11px] font-bold cursor-pointer transition"
                >
                  <X className="w-3.5 h-3.5" /> Exit
                </button>
              </div>
            )}
          </div>
        </header>

        {/* Scrollable Active Module View */}
        <main className="flex-1 overflow-y-auto p-4 lg:p-7">
          <div className="max-w-[1440px] w-full mx-auto">
            {activeTab === 'dashboard' && (
              <DashboardView searchQuery={searchQuery} onNavigate={setActiveTab} />
            )}
            {activeTab === 'proposals' && <ProposalsView searchQuery={searchQuery} />}
            {activeTab === 'deals' && <DealsView searchQuery={searchQuery} />}
            {activeTab === 'investors' && <InvestorsKycView searchQuery={searchQuery} />}
            {activeTab === 'sms' && canViewSms && <SmsCenterView searchQuery={searchQuery} />}
            {activeTab === 'payouts' && <PayoutsCommissionsView searchQuery={searchQuery} />}
            {activeTab === 'projects' && canViewProjects && <ProjectsCapitalView />}
            {activeTab === 'expenses' && <ExpensesAccountingView key="expenses" defaultTab="expenses" />}
            {activeTab === 'salary' && canViewSalary && <ExpensesAccountingView key="salary" defaultTab="salary" />}
            {activeTab === 'accounting' && canViewAccounting && <ExpensesAccountingView key="accounting" defaultTab="accounting" />}
            {activeTab === 'admin' && canViewAdminMenu && <AdminHierarchyView />}
            {activeTab === 'settings' && <SettingsView />}
          </div>
        </main>
      </div>

      {/* QUICK CLIENT, MULTI-PLAN & PAYMENT INSPECTOR MODAL */}
      {quickInspectInvestor && (() => {
        const invProps = scopedProposals.filter((p) => p.investor_id === quickInspectInvestor.id);
        const invPays = payouts
          .filter(
            (pay) =>
              pay.investor_id === quickInspectInvestor.id &&
              hierarchyScope.canSeePayout(pay, visiblePropIds, visibleInvIds)
          )
          .sort((a, b) => a.due_date.localeCompare(b.due_date) || a.installment_no - b.installment_no);
        const activePrincipal = invProps
          .filter((p) => p.status === 'approved')
          .reduce((s, p) => s + Number(p.principal_amount || 0), 0);
        const paidAmt = invPays.filter((p) => p.status === 'paid').reduce((s, p) => s + Number(p.amount || 0), 0);
        const leftAmt = invPays.filter((p) => p.status !== 'paid').reduce((s, p) => s + Number(p.amount || 0), 0);

        return (
          <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
            <div className="bg-white rounded-2xl max-w-4xl w-full max-h-[90vh] overflow-y-auto shadow-2xl border border-slate-200">
              <div className="px-6 py-4 bg-[#0D4A1F] text-white sticky top-0 z-10 flex items-start justify-between gap-3">
                <div>
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="px-2 py-0.5 rounded bg-[#C4E344] text-[#0D4A1F] font-extrabold">
                      {quickInspectInvestor.investor_code}
                    </span>
                    <span className="text-emerald-200 font-semibold">
                      NIC: {quickInspectInvestor.nic_or_passport} • {quickInspectInvestor.phone}
                    </span>
                  </div>
                  <h2 className="text-lg font-extrabold mt-1">{quickInspectInvestor.full_name}</h2>
                </div>
                <button
                  type="button"
                  onClick={() => setQuickInspectInvestor(null)}
                  className="text-emerald-200 hover:text-white cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="p-6 space-y-5 text-xs">
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                    <div className="text-slate-500">Investment Plans</div>
                    <div className="text-base font-extrabold text-slate-900">{invProps.length}</div>
                  </div>
                  <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                    <div className="text-slate-500">Active Principal</div>
                    <div className="text-base font-extrabold text-[#0D4A1F]">{formatLKR(activePrincipal)}</div>
                  </div>
                  <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200">
                    <div className="text-emerald-700">Paid Out</div>
                    <div className="text-base font-extrabold text-emerald-800">{formatLKR(paidAmt)}</div>
                  </div>
                  <div className="p-3 rounded-xl bg-amber-50 border border-amber-200">
                    <div className="text-amber-700">Remaining Due</div>
                    <div className="text-base font-extrabold text-amber-800">{formatLKR(leftAmt)}</div>
                  </div>
                </div>

                <div className="space-y-3">
                  <div className="font-extrabold uppercase text-[#0D4A1F]">
                    All Investment Plans &amp; Upcoming Payments ({invProps.length})
                  </div>
                  {invProps.map((p, idx) => {
                    const pl = plans.find((x) => x.id === p.plan_id);
                    const agrNo = resolveProposalAgreementNo(p, agreementMap);
                    const pPays = invPays.filter((pay) => pay.proposal_id === p.id);
                    const pPaidCount = pPays.filter((x) => x.status === 'paid').length;
                    const pNext = pPays.find((x) => x.status !== 'paid');
                    const isExp = Boolean(expandedQuickPlanIds[p.id]);
                    return (
                      <div key={p.id} className="rounded-xl border border-slate-200 p-4 space-y-2.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 font-bold text-[10px]">
                              Plan {idx + 1} of {invProps.length}
                            </span>
                            <span className="px-2 py-0.5 rounded bg-[#0D4A1F] text-[#C4E344] font-mono font-extrabold">
                              {agrNo}
                            </span>
                            <span className="font-mono text-slate-500">{p.proposal_no}</span>
                          </div>
                          <span className="font-extrabold text-[#0D4A1F] text-sm">{formatLKR(p.principal_amount)}</span>
                        </div>
                        <div className="flex flex-wrap items-center justify-between gap-2 text-slate-600">
                          <div>
                            <strong className="text-slate-900">{pl?.name || 'Custom Plan'}</strong> • {p.annual_interest_rate}% p.a. •{' '}
                            {p.tenure_months}M ({p.payout_frequency}) • {p.start_date} → {p.maturity_date}
                          </div>
                          <div>
                            {pPaidCount}/{pPays.length} paid
                            {pNext ? ` • Next: ${pNext.due_date} (${formatLKR(pNext.amount)})` : ''}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedQuickPlanIds((prev) => ({ ...prev, [p.id]: !prev[p.id] }))
                          }
                          className="px-3 py-1.5 rounded-lg border border-slate-200 hover:border-[#0D4A1F] font-bold text-[#0D4A1F] cursor-pointer"
                        >
                          {isExp ? 'Hide Schedule ▲' : `View Installments (${pPays.length}) ▼`}
                        </button>
                        {isExp && (
                          <div className="overflow-x-auto border-t border-slate-100 pt-2">
                            <table className="w-full text-left text-[11px]">
                              <thead className="bg-slate-50 text-slate-500 uppercase">
                                <tr>
                                  <th className="py-1.5 px-2">Inst #</th>
                                  <th className="py-1.5 px-2">Due Date</th>
                                  <th className="py-1.5 px-2">Type</th>
                                  <th className="py-1.5 px-2 text-right">Amount</th>
                                  <th className="py-1.5 px-2">Status</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-slate-100">
                                {pPays.map((pay) => (
                                  <tr key={pay.id}>
                                    <td className="py-1.5 px-2 font-bold">#{pay.installment_no}</td>
                                    <td className="py-1.5 px-2 font-mono">{pay.due_date}</td>
                                    <td className="py-1.5 px-2 capitalize">{pay.payout_type.replace(/_/g, ' ')}</td>
                                    <td className="py-1.5 px-2 text-right font-bold">{formatLKR(pay.amount)}</td>
                                    <td className="py-1.5 px-2 uppercase font-bold">{pay.status}</td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        )}
                      </div>
                    );
                  })}
                  {invProps.length === 0 && (
                    <div className="text-slate-500 py-4 text-center">No plans recorded for this investor yet.</div>
                  )}
                </div>

                <div className="flex flex-wrap justify-end gap-2 pt-3 border-t border-slate-100">
                  <button
                    type="button"
                    onClick={() => {
                      setSearchQuery(quickInspectInvestor.nic_or_passport);
                      setActiveTab('investors');
                      setQuickInspectInvestor(null);
                    }}
                    className="px-4 py-2 rounded-xl bg-[#0D4A1F] text-[#C4E344] font-bold cursor-pointer"
                  >
                    Open in Investors &amp; KYC →
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setSearchQuery(quickInspectInvestor.nic_or_passport);
                      setActiveTab('payouts');
                      setQuickInspectInvestor(null);
                    }}
                    className="px-4 py-2 rounded-xl border border-slate-200 font-bold text-slate-700 cursor-pointer"
                  >
                    Open in Payments →
                  </button>
                </div>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
}
