'use client';

import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import {
  buildUserHierarchyScope,
  DEFAULT_ROLE_PERMISSIONS,
  filterDatasetByHierarchyScope,
  resolveEffectivePermissions,
  type AuditLog,
  type Branch,
  type Commission,
  type Expense,
  type HierarchyScope,
  type InvestmentPlan,
  type Investor,
  type InvestorDocument,
  type InvestorPayout,
  type PermissionMatrix,
  type Project,
  type ProjectAllocation,
  type ProjectRevenue,
  type Proposal,
  type Region,
  type RoleTemplate,
  type UserProfile,
  type Zone,
} from '@novagreen/shared';
import { getSupabaseBrowser, isSupabaseConfigured, setRuntimeSupabaseConfig } from '@/lib/supabase';

const FALLBACK_ROLE_TEMPLATES: RoleTemplate[] = [
  { role: 'super_admin', label: 'Super Admin / Head Office', hierarchy_level: 1, default_commission_pct: 0, permissions: DEFAULT_ROLE_PERMISSIONS.super_admin },
  { role: 'management', label: 'Management', hierarchy_level: 2, default_commission_pct: 0, permissions: DEFAULT_ROLE_PERMISSIONS.management },
  { role: 'finance', label: 'Finance', hierarchy_level: 2, default_commission_pct: 0, permissions: DEFAULT_ROLE_PERMISSIONS.finance },
  { role: 'hr', label: 'HR', hierarchy_level: 3, default_commission_pct: 0, permissions: DEFAULT_ROLE_PERMISSIONS.hr },
  { role: 'zonal_manager', label: 'Zonal Manager', hierarchy_level: 2, default_commission_pct: 1.0, permissions: DEFAULT_ROLE_PERMISSIONS.zonal_manager },
  { role: 'regional_manager', label: 'Regional Manager', hierarchy_level: 3, default_commission_pct: 1.5, permissions: DEFAULT_ROLE_PERMISSIONS.regional_manager },
  { role: 'branch_manager', label: 'Branch Manager', hierarchy_level: 4, default_commission_pct: 3.5, permissions: DEFAULT_ROLE_PERMISSIONS.branch_manager },
  { role: 'bdo', label: 'Business Development Officer (BDO)', hierarchy_level: 5, default_commission_pct: 9.0, permissions: DEFAULT_ROLE_PERMISSIONS.bdo },
];

interface AppContextValue {
  loading: boolean;
  supabaseReady: boolean;
  session: Session | null;
  currentUser: UserProfile | null;
  permissions: PermissionMatrix;
  hierarchyScope: HierarchyScope;
  zones: Zone[];
  regions: Region[];
  branches: Branch[];
  users: UserProfile[];
  roleTemplates: RoleTemplate[];
  plans: InvestmentPlan[];
  investors: Investor[];
  investorDocuments: InvestorDocument[];
  proposals: Proposal[];
  commissions: Commission[];
  payouts: InvestorPayout[];
  projects: Project[];
  allocations: ProjectAllocation[];
  revenues: ProjectRevenue[];
  expenses: Expense[];
  auditLogs: AuditLog[];
  approvalMode: 'hierarchical' | 'direct_to_admin';
  signIn: (email: string, password: string) => Promise<{ error?: string }>;
  signOut: () => Promise<void>;
  refreshAll: () => Promise<void>;
  refreshUsers: () => Promise<void>;
  apiFetch: (path: string, init?: RequestInit) => Promise<Response>;
}

const AppContext = createContext<AppContextValue | null>(null);

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [supabaseReady, setSupabaseReady] = useState(() => isSupabaseConfigured());
  const [loading, setLoading] = useState(true);
  const [session, setSession] = useState<Session | null>(null);

  const [zones, setZones] = useState<Zone[]>([]);
  const [regions, setRegions] = useState<Region[]>([]);
  const [branches, setBranches] = useState<Branch[]>([]);
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [roleTemplates, setRoleTemplates] = useState<RoleTemplate[]>(FALLBACK_ROLE_TEMPLATES);
  const [plans, setPlans] = useState<InvestmentPlan[]>([]);
  const [investors, setInvestors] = useState<Investor[]>([]);
  const [investorDocuments, setInvestorDocuments] = useState<InvestorDocument[]>([]);
  const [proposals, setProposals] = useState<Proposal[]>([]);
  const [commissions, setCommissions] = useState<Commission[]>([]);
  const [payouts, setPayouts] = useState<InvestorPayout[]>([]);
  const [projects, setProjects] = useState<Project[]>([]);
  const [allocations, setAllocations] = useState<ProjectAllocation[]>([]);
  const [revenues, setRevenues] = useState<ProjectRevenue[]>([]);
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);
  const [approvalMode, setApprovalMode] = useState<'hierarchical' | 'direct_to_admin'>('direct_to_admin');
  const [liveProfile, setLiveProfile] = useState<UserProfile | null>(null);

  const refreshAll = useCallback(async () => {
    if (!isSupabaseConfigured()) return;
    const sb = getSupabaseBrowser();
    const { data: sessData } = await sb.auth.getSession();
    const activeSession = sessData.session;
    if (!activeSession) return;

    const [
      profileRes,
      rolesRes,
      settingsRes,
      zonesRes,
      regionsRes,
      branchesRes,
      usersRes,
      plansRes,
      investorsRes,
      docsRes,
      proposalsRes,
      commissionsRes,
      payoutsRes,
      projectsRes,
      allocRes,
      revRes,
      expRes,
      auditRes,
    ] = await Promise.all([
      sb.from('user_profiles').select('*').eq('id', activeSession.user.id).single(),
      sb.from('role_templates').select('*').order('hierarchy_level'),
      sb.from('system_settings').select('*'),
      sb.from('zones').select('*').order('name'),
      sb.from('regions').select('*').order('name'),
      sb.from('branches').select('*').order('name'),
      sb.from('user_profiles').select('*').order('full_name'),
      sb.from('investment_plans').select('*').order('name'),
      sb.from('investors').select('*').order('created_at', { ascending: false }),
      sb.from('investor_documents').select('*').order('created_at', { ascending: false }),
      sb.from('proposals').select('*').order('created_at', { ascending: false }),
      sb.from('commissions').select('*').order('created_at', { ascending: false }),
      sb.from('investor_payouts').select('*').order('due_date', { ascending: true }),
      sb.from('projects').select('*').order('created_at', { ascending: false }),
      sb.from('project_allocations').select('*').order('allocation_date', { ascending: false }),
      sb.from('project_revenues').select('*').order('received_date', { ascending: false }),
      sb.from('expenses').select('*').order('expense_date', { ascending: false }),
      sb.from('audit_logs').select('*').order('created_at', { ascending: false }).limit(1000),
    ]);

    const currentProfile = (profileRes.data as UserProfile) || null;
    if (currentProfile) setLiveProfile(currentProfile);
    if (rolesRes.data?.length) setRoleTemplates(rolesRes.data as RoleTemplate[]);
    if (settingsRes.data) {
      const company = settingsRes.data.find((s) => s.key === 'company_profile');
      if (company?.value?.approval_mode) {
        setApprovalMode(company.value.approval_mode);
      }
    }

    const rawZones = (zonesRes.data as Zone[]) || [];
    const rawRegions = (regionsRes.data as Region[]) || [];
    const rawBranches = (branchesRes.data as Branch[]) || [];
    const rawUsers = (usersRes.data as UserProfile[]) || [];
    const rawInvestors = (investorsRes.data as Investor[]) || [];
    const rawDocs = (docsRes.data as InvestorDocument[]) || [];
    const rawProposals = (proposalsRes.data as Proposal[]) || [];
    const rawCommissions = (commissionsRes.data as Commission[]) || [];
    const rawPayouts = (payoutsRes.data as InvestorPayout[]) || [];
    const rawProjects = (projectsRes.data as Project[]) || [];
    const rawAllocations = (allocRes.data as ProjectAllocation[]) || [];
    const rawRevenues = (revRes.data as ProjectRevenue[]) || [];
    const rawExpenses = (expRes.data as Expense[]) || [];
    const rawAuditLogs = (auditRes.data as AuditLog[]) || [];

    const activePerms = resolveEffectivePermissions(
      currentProfile,
      (rolesRes.data as RoleTemplate[] | null) || FALLBACK_ROLE_TEMPLATES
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
      auditLogs: rawAuditLogs,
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
    setUsers(canSeeAllUsers ? rawUsers : scopedData.users);
    if (plansRes.data) setPlans(plansRes.data as InvestmentPlan[]);
    setInvestors(canSeeAllProposals ? rawInvestors : scopedData.investors);
    setInvestorDocuments(canSeeAllProposals ? rawDocs : scopedData.investorDocuments);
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
    setAuditLogs(scope.hasGlobalScope || activePerms.admin.view_audit_logs ? rawAuditLogs : scopedData.auditLogs);
  }, []);

  useEffect(() => {
    let mounted = true;
    async function init() {
      try {
        const res = await fetch('/api/runtime-config', { cache: 'no-store' });
        if (res.ok) {
          const cfg = await res.json();
          if (cfg.supabaseUrl && !cfg.supabaseUrl.includes('YOUR_PROJECT_ID')) {
            setRuntimeSupabaseConfig(cfg.supabaseUrl, cfg.supabaseAnonKey);
            if (mounted) setSupabaseReady(true);
          }
        }
      } catch {
        // Ignore runtime fetch errors
      }

      const readyNow = isSupabaseConfigured();
      if (mounted && readyNow !== supabaseReady) {
        setSupabaseReady(readyNow);
      }

      if (!readyNow) {
        if (mounted) setLoading(false);
        return;
      }

      if (typeof window !== 'undefined') {
        try {
          for (const k of Object.keys(window.localStorage)) {
            if (k.startsWith('sb-')) window.localStorage.removeItem(k);
          }
        } catch {}
      }

      const sb = getSupabaseBrowser();
      const { data } = await sb.auth.getSession();
      if (mounted) {
        setSession(data.session);
        if (data.session) {
          await refreshAll();
        }
        setLoading(false);
      }

      const { data: listener } = sb.auth.onAuthStateChange(async (_event, nextSession) => {
        setSession(nextSession);
        if (nextSession) {
          await refreshAll();
        } else {
          setLiveProfile(null);
        }
      });

      return () => {
        listener.subscription.unsubscribe();
      };
    }
    const cleanupPromise = init();
    return () => {
      mounted = false;
      void cleanupPromise.then((fn) => {
        if (typeof fn === 'function') fn();
      });
    };
  }, [supabaseReady, refreshAll]);

  // Real-time cloud sync so proposals, NIC photos & mobile signatures appear automatically for Admin
  useEffect(() => {
    if (!supabaseReady || !session) return;
    const sb = getSupabaseBrowser();
    let syncTimer: ReturnType<typeof setTimeout> | null = null;
    let lastFocusSync = 0;

    const scheduleRefresh = () => {
      if (syncTimer) clearTimeout(syncTimer);
      syncTimer = setTimeout(() => {
        void refreshAll();
      }, 650);
    };

    const channel = sb
      .channel('ngz-live-proposals-docs')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'proposals' }, scheduleRefresh)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'investor_documents' }, scheduleRefresh)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'investors' }, scheduleRefresh)
      .subscribe();

    const keepSessionFresh = async (alsoRefreshData: boolean) => {
      try {
        const { data } = await sb.auth.getSession();
        const cur = data.session;
        const nowSec = Math.floor(Date.now() / 1000);
        if (!cur?.access_token || (cur.expires_at && cur.expires_at - nowSec < 600)) {
          const { data: refreshed } = await sb.auth.refreshSession();
          if (refreshed.session) {
            setSession(refreshed.session);
          }
        }
      } catch {
        // Non-fatal; next attempt will retry
      }
      if (alsoRefreshData) {
        void refreshAll();
      }
    };

    const onWindowWake = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      if (Date.now() - lastFocusSync > 10_000) {
        lastFocusSync = Date.now();
        void keepSessionFresh(true);
      }
    };
    const heartbeat = setInterval(() => {
      void keepSessionFresh(false);
    }, 15 * 60 * 1000);

    if (typeof window !== 'undefined') {
      window.addEventListener('focus', onWindowWake);
      window.addEventListener('online', onWindowWake);
      document.addEventListener('visibilitychange', onWindowWake);
    }

    return () => {
      if (syncTimer) clearTimeout(syncTimer);
      clearInterval(heartbeat);
      if (typeof window !== 'undefined') {
        window.removeEventListener('focus', onWindowWake);
        window.removeEventListener('online', onWindowWake);
        document.removeEventListener('visibilitychange', onWindowWake);
      }
      void sb.removeChannel(channel);
    };
  }, [supabaseReady, session, refreshAll]);

  const signIn = useCallback(
    async (email: string, password: string) => {
      if (!isSupabaseConfigured()) {
        return { error: 'Service is currently unavailable. Please contact your system administrator.' };
      }
      const sb = getSupabaseBrowser();
      const { error } = await sb.auth.signInWithPassword({ email, password });
      if (error) return { error: error.message };
      await refreshAll();
      return {};
    },
    [refreshAll]
  );

  const signOut = useCallback(async () => {
    if (isSupabaseConfigured()) {
      await getSupabaseBrowser().auth.signOut();
    }
    setSession(null);
    setLiveProfile(null);
    setZones([]);
    setRegions([]);
    setBranches([]);
    setUsers([]);
    setInvestors([]);
    setInvestorDocuments([]);
    setProposals([]);
    setCommissions([]);
    setPayouts([]);
    setProjects([]);
    setAllocations([]);
    setRevenues([]);
    setExpenses([]);
    setAuditLogs([]);
  }, []);

  const refreshUsers = useCallback(async () => {
    if (!isSupabaseConfigured()) return;
    const sb = getSupabaseBrowser();
    const {
      data: { session: activeSession },
    } = await sb.auth.getSession();

    const [profileRes, usersRes, zonesRes, regionsRes, branchesRes] = await Promise.all([
      activeSession?.user
        ? sb.from('user_profiles').select('*').eq('id', activeSession.user.id).single()
        : Promise.resolve({ data: null }),
      sb.from('user_profiles').select('*').order('full_name'),
      sb.from('zones').select('*').order('name'),
      sb.from('regions').select('*').order('name'),
      sb.from('branches').select('*').order('name'),
    ]);

    const currentProfile = (profileRes.data as UserProfile) || liveProfile;
    if (profileRes.data) setLiveProfile(profileRes.data as UserProfile);

    const rawUsers = (usersRes.data as UserProfile[]) || [];
    const rawZones = (zonesRes.data as Zone[]) || [];
    const rawRegions = (regionsRes.data as Region[]) || [];
    const rawBranches = (branchesRes.data as Branch[]) || [];

    const scope = buildUserHierarchyScope({
      currentUser: currentProfile,
      zones: rawZones,
      regions: rawRegions,
      branches: rawBranches,
      users: rawUsers,
    });

    setUsers(scope.scopedUsers);
    setZones(scope.scopedZones);
    setRegions(scope.scopedRegions);
    setBranches(scope.scopedBranches);
  }, [liveProfile]);

  const permissions = useMemo(
    () => resolveEffectivePermissions(liveProfile, roleTemplates),
    [liveProfile, roleTemplates]
  );

  const hierarchyScope = useMemo(
    () =>
      buildUserHierarchyScope({
        currentUser: liveProfile,
        zones,
        regions,
        branches,
        users,
      }),
    [liveProfile, zones, regions, branches, users]
  );

  const ensureFreshAccessToken = useCallback(async (): Promise<string | undefined> => {
    if (!isSupabaseConfigured()) return session?.access_token;
    const sb = getSupabaseBrowser();
    try {
      const { data } = await sb.auth.getSession();
      const cur = data.session;
      const nowSec = Math.floor(Date.now() / 1000);
      if (cur?.access_token && (!cur.expires_at || cur.expires_at - nowSec > 300)) {
        return cur.access_token;
      }
      const { data: refreshed } = await sb.auth.refreshSession();
      if (refreshed.session?.access_token) {
        setSession(refreshed.session);
        return refreshed.session.access_token;
      }
      return cur?.access_token || session?.access_token;
    } catch {
      return session?.access_token;
    }
  }, [session]);

  const apiFetch = useCallback(
    async (path: string, init?: RequestInit) => {
      const buildHeaders = (tok?: string) => {
        const h = new Headers(init?.headers || {});
        if (tok) h.set('Authorization', `Bearer ${tok}`);
        return h;
      };

      const token = await ensureFreshAccessToken();
      const res = await fetch(path, { ...init, headers: buildHeaders(token) });
      if (res.status === 401 && isSupabaseConfigured()) {
        try {
          const { data: refreshed } = await getSupabaseBrowser().auth.refreshSession();
          const freshToken = refreshed.session?.access_token;
          if (freshToken) {
            setSession(refreshed.session);
            return fetch(path, { ...init, headers: buildHeaders(freshToken) });
          }
        } catch {}
      }
      return res;
    },
    [ensureFreshAccessToken]
  );

  const value: AppContextValue = {
    loading,
    supabaseReady,
    session,
    currentUser: liveProfile,
    permissions,
    hierarchyScope,
    zones,
    regions,
    branches,
    users,
    roleTemplates,
    plans,
    investors,
    investorDocuments,
    proposals,
    commissions,
    payouts,
    projects,
    allocations,
    revenues,
    expenses,
    auditLogs,
    approvalMode,
    signIn,
    signOut,
    refreshAll,
    refreshUsers,
    apiFetch,
  };

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useApp() {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppProvider');
  return ctx;
}
