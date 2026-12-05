'use client';

import React, { useEffect, useState } from 'react';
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
} from 'lucide-react';
import { canPerform, formatLKR, ROLE_LABELS } from '@novagreen/shared';
import { useApp } from '@/components/AppProvider';
import { DashboardView } from '@/components/views/DashboardView';
import { ProposalsView } from '@/components/views/ProposalsView';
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
    proposals,
    payouts,
    expenses,
    investors,
    signIn,
    signOut,
  } = useApp();

  const [activeTab, setActiveTab] = useState<string>('dashboard');
  const [searchQuery, setSearchQuery] = useState('');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [isDesktopShell, setIsDesktopShell] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);

  useEffect(() => {
    try {
      const saved = localStorage.getItem('ng_sidebar_collapsed');
      if (saved === '1') setSidebarCollapsed(true);
      const bridge = (window as unknown as { novagreenDesktop?: { isDesktop?: boolean } }).novagreenDesktop;
      if (bridge?.isDesktop) setIsDesktopShell(true);
    } catch {}
  }, []);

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
  const [authBusy, setAuthBusy] = useState(false);

  useEffect(() => {
    const t1 = setTimeout(() => setSplashStage('nova'), 3000);
    const t2 = setTimeout(() => setSplashStage('login'), 5400);
    return () => {
      clearTimeout(t1);
      clearTimeout(t2);
    };
  }, []);

  // ANIMATED SPLASH & ENTERPRISE LOGIN PAGE (Initial load plays LunaPOS -> Customer Brand -> Sign In; never bypassed on cold boot)
  if (!currentUser || (loading && splashStage !== 'login')) {
    const handleSubmit = async (e: React.FormEvent) => {
      e.preventDefault();
      setAuthError(null);
      setAuthBusy(true);
      try {
        const res = await signIn(email, password);
        if (res.error) setAuthError(res.error);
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
              'radial-gradient(circle at top right, rgba(237,76,123,0.40), transparent 45%), radial-gradient(circle at bottom left, rgba(60,188,207,0.40), transparent 45%), radial-gradient(circle at center, rgba(39,52,106,0.12), transparent 50%)',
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

        {/* STAGE 1: LunaPOS Brand Presentation (By Lunatech Creations) */}
        <div
          className={`absolute inset-0 flex flex-col items-center justify-center transition-all duration-1000 ease-in-out z-20 ${
            splashStage === 'luna'
              ? 'opacity-100 scale-100 pointer-events-auto'
              : 'opacity-0 scale-110 pointer-events-none'
          }`}
        >
          <div className="w-36 h-36 rounded-[2rem] bg-white/95 shadow-2xl shadow-[#27346A]/20 flex items-center justify-center mb-6 p-4 border border-slate-100 backdrop-blur-md">
            <img
              src="/lunapos-logo.png"
              alt="LunaPOS"
              className="w-full h-full object-contain drop-shadow-md animate-bounce-subtle"
            />
          </div>
          <h1 className="text-5xl sm:text-6xl font-black text-[#27346A] tracking-tighter mb-2">
            Luna<span className="text-[#ED4C7B]">POS</span>
          </h1>
          <p className="text-xs sm:text-sm font-black text-slate-500 tracking-[0.28em] uppercase">
            By Lunatech Creations (Pvt) Ltd
          </p>
          <div className="mt-5 flex items-center gap-2 px-4 py-1.5 rounded-full bg-[#27346A]/5 border border-[#27346A]/10 text-[11px] font-black text-[#27346A]/80 uppercase tracking-widest">
            <span className="w-2 h-2 rounded-full bg-[#ED4C7B] animate-pulse" />
            <span>Enterprise Financial &amp; Investment Core</span>
          </div>
          <div className="mt-6 w-48 h-1 rounded-full bg-slate-200/80 overflow-hidden">
            <div className="h-full bg-gradient-to-r from-[#27346A] via-[#ED4C7B] to-[#3CBCCF] animate-pulse w-full rounded-full" />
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
              </form>

              {/* Technical Support Footer matching Lunatech reference */}
              <div className="mt-6 pt-4 border-t border-slate-100 text-center">
                <p className="text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-2">
                  Technical Support
                </p>
                <div className="flex flex-col items-center space-y-1">
                  <div className="flex items-center text-xs font-semibold text-slate-700">
                    <Phone size={12} className="mr-2 text-emerald-600" />
                    +94 740 181 200 &nbsp;•&nbsp; 072 019 1200 &nbsp;•&nbsp; 078 800 0828
                  </div>
                  <div className="flex items-center text-xs font-semibold text-slate-600">
                    <Globe size={12} className="mr-2 text-teal-600" />
                    lunapos.site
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
  const navGroups = [
    {
      section: 'Core',
      items: [
        { id: 'dashboard', label: 'Overview', icon: LayoutDashboard, show: true },
        { id: 'proposals', label: 'Proposals', icon: FileCheck2, show: canPerform(permissions, 'proposals', 'view') },
        { id: 'investors', label: 'Investors & KYC', icon: Users, show: canPerform(permissions, 'investors', 'view') },
        { id: 'sms', label: 'SMS & Alerts', icon: MessageSquare, show: canPerform(permissions, 'investors', 'view') || canPerform(permissions, 'admin', 'manage_users') },
      ],
    },
    {
      section: 'Finance & Harvest',
      items: [
        { id: 'payouts', label: 'Payouts & Comm.', icon: Percent, show: canPerform(permissions, 'payouts', 'view') || canPerform(permissions, 'commissions', 'view_own') },
        { id: 'projects', label: 'Projects & Farms', icon: Sprout, show: canPerform(permissions, 'projects', 'view') },
        { id: 'expenses', label: 'Expenses', icon: Receipt, show: canPerform(permissions, 'expenses', 'view') },
        { id: 'accounting', label: 'Accounting & Tax', icon: BookOpen, show: canPerform(permissions, 'accounting', 'view_pnl') || canPerform(permissions, 'accounting', 'export_pdf') },
      ],
    },
    {
      section: 'Administration',
      items: [
        { id: 'admin', label: 'Territories & Staff', icon: Settings2, show: canPerform(permissions, 'admin', 'manage_users') || canPerform(permissions, 'admin', 'manage_hierarchy') },
        { id: 'settings', label: 'Settings', icon: SlidersHorizontal, show: true },
      ],
    },
  ]
    .map((g) => ({ ...g, items: g.items.filter((i) => i.show) }))
    .filter((g) => g.items.length > 0);

  const pendingBadgeCount = proposals.filter((p) => p.status.startsWith('pending')).length;
  const isAdminApprover =
    currentUser.role === 'super_admin' ||
    canPerform(permissions, 'proposals', 'approve_admin') ||
    canPerform(permissions, 'expenses', 'approve');
  const todayStr = new Date().toISOString().slice(0, 10);
  const plus7Str = new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10);
  const duePayoutAlerts = payouts.filter((p) => p.status !== 'paid' && p.due_date <= plus7Str);
  const pendingExpenseAlerts = isAdminApprover ? expenses.filter((e) => e.status === 'pending') : [];
  const totalReminderBadge =
    (isAdminApprover ? pendingBadgeCount : 0) + duePayoutAlerts.length + pendingExpenseAlerts.length;

  return (
    <div className="h-screen overflow-hidden bg-[#F8FAFC] flex text-slate-900">
      {/* Fixed Viewport Sidebar — NGZ Forest Emerald */}
      <aside
        className={`fixed inset-y-0 left-0 z-40 h-screen bg-[#0D4A1F] text-white flex flex-col justify-between transition-all duration-200 lg:static lg:translate-x-0 shrink-0 border-r border-emerald-950/60 ${
          sidebarCollapsed ? 'w-60 lg:w-[72px] p-2.5' : 'w-60 p-3.5'
        } ${mobileMenuOpen ? 'translate-x-0' : '-translate-x-full'}`}
      >
        {/* Top Brand Row */}
        <div
          style={isDesktopShell ? ({ WebkitAppRegion: 'drag' } as React.CSSProperties) : undefined}
          className={`flex items-center ${sidebarCollapsed ? 'lg:justify-center justify-between' : 'justify-between'} px-1.5 py-2 mb-3 shrink-0`}
        >
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-white p-1 flex items-center justify-center shrink-0">
              <img src="/ngz-logo.png" alt="Nova Green Zest (Pvt) Ltd." className="w-full h-full object-contain" />
            </div>
            <div className={sidebarCollapsed ? 'lg:hidden' : ''}>
              <div className="font-bold text-sm leading-tight tracking-tight">Nova Green Zest</div>
              <div className="text-[10px] text-[#C4E344] font-medium">PV 00349123</div>
            </div>
          </div>
          <button
            onClick={toggleSidebarCollapsed}
            style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}
            title={sidebarCollapsed ? 'Expand Sidebar' : 'Icon-Only Mode'}
            className="hidden lg:flex w-7 h-7 rounded-lg bg-white/10 hover:bg-white/20 items-center justify-center text-emerald-200/75 hover:text-[#C4E344] cursor-pointer transition"
          >
            {sidebarCollapsed ? <PanelLeftOpen className="w-3.5 h-3.5" /> : <PanelLeftClose className="w-3.5 h-3.5" />}
          </button>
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
                    } py-2 rounded-xl text-xs font-semibold transition cursor-pointer ${
                      active
                        ? 'bg-[#C4E344] text-[#0D4A1F] font-bold shadow-xs'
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
                      <span className="hidden lg:group-hover:block fixed left-[78px] px-2.5 py-1 rounded-lg bg-[#0D4A1F] text-white text-[11px] font-semibold whitespace-nowrap shadow-xl border border-emerald-500/20 z-50 pointer-events-none">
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
        {/* Clean Header Bar (Acts as Frameless Window Drag Handle on Desktop) */}
        <header
          style={isDesktopShell ? ({ WebkitAppRegion: 'drag' } as React.CSSProperties) : undefined}
          className="shrink-0 bg-white/95 backdrop-blur-md border-b border-slate-200/80 px-4 lg:px-7 py-2.5 flex items-center justify-between gap-3 select-none"
        >
          <div
            style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}
            className="flex items-center gap-3"
          >
            <button
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-2 rounded-xl bg-slate-100 text-slate-700"
            >
              <Menu className="w-4 h-4" />
            </button>
            <button
              onClick={toggleSidebarCollapsed}
              title={sidebarCollapsed ? 'Expand Sidebar' : 'Icon-Only Sidebar'}
              className="hidden lg:inline-flex p-2 rounded-xl bg-slate-100 hover:bg-emerald-50 text-slate-700 hover:text-emerald-800 cursor-pointer transition"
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
            <div className="relative flex-1 max-w-xs hidden sm:block">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search investor, proposal, branch..."
                className="w-full rounded-xl bg-slate-100/80 border border-slate-200 pl-8 pr-3 py-1.5 text-xs focus:outline-none focus:bg-white focus:border-emerald-600"
              />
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
            {activeTab === 'investors' && <InvestorsKycView searchQuery={searchQuery} />}
            {activeTab === 'sms' && <SmsCenterView searchQuery={searchQuery} />}
            {activeTab === 'payouts' && <PayoutsCommissionsView searchQuery={searchQuery} />}
            {activeTab === 'projects' && <ProjectsCapitalView />}
            {activeTab === 'expenses' && <ExpensesAccountingView defaultTab="expenses" />}
            {activeTab === 'accounting' && <ExpensesAccountingView defaultTab="accounting" />}
            {activeTab === 'admin' && <AdminHierarchyView />}
            {activeTab === 'settings' && <SettingsView />}
          </div>
        </main>
      </div>
    </div>
  );
}
