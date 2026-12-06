import type { PermissionMatrix, RoleTemplate, RoleType, UserProfile } from './types';

export const ROLE_LABELS: Record<RoleType, string> = {
  super_admin: 'Super Admin / Head Office',
  zonal_manager: 'Zonal Manager',
  regional_manager: 'Regional Manager',
  branch_manager: 'Branch Manager',
  bdo: 'Business Development Officer',
};

export const ROLE_HIERARCHY_LEVEL: Record<RoleType, number> = {
  super_admin: 1,
  zonal_manager: 2,
  regional_manager: 3,
  branch_manager: 4,
  bdo: 5,
};

export const DEFAULT_ROLE_PERMISSIONS: Record<RoleType, PermissionMatrix> = {
  super_admin: {
    dashboard: { view_national: true, view_zone: true, view_region: true, view_branch: true, view_own: true },
    proposals: { view: true, create: true, edit: true, approve_branch: true, approve_region: true, approve_zone: true, approve_admin: true, reject: true, export: true },
    investors: { view: true, create: true, edit: true, view_kyc: true, upload_kyc: true, export: true },
    commissions: { view_own: true, view_team: true, view_all: true, configure_rates: true, mark_paid: true, export: true },
    projects: { view: true, create: true, edit: true, allocate_capital: true, record_income: true, export: true },
    expenses: { view: true, create_general: true, create_branch: true, create_project: true, approve: true, export: true },
    payouts: { view: true, mark_paid: true, export: true },
    accounting: { view_pnl: true, view_cashflow: true, export_pdf: true, export_excel: true },
    admin: { manage_users: true, manage_permissions: true, manage_hierarchy: true, manage_plans: true, view_audit_logs: true },
  },
  zonal_manager: {
    dashboard: { view_national: false, view_zone: true, view_region: true, view_branch: true, view_own: true },
    proposals: { view: true, create: true, edit: false, approve_branch: false, approve_region: false, approve_zone: false, approve_admin: false, reject: false, export: false },
    investors: { view: true, create: true, edit: false, view_kyc: true, upload_kyc: true, export: false },
    commissions: { view_own: true, view_team: true, view_all: false, configure_rates: false, mark_paid: false, export: false },
    projects: { view: false, create: false, edit: false, allocate_capital: false, record_income: false, export: false },
    expenses: { view: true, create_general: false, create_branch: true, create_project: false, approve: false, export: false },
    payouts: { view: true, mark_paid: false, export: false },
    accounting: { view_pnl: false, view_cashflow: false, export_pdf: false, export_excel: false },
    admin: { manage_users: false, manage_permissions: false, manage_hierarchy: false, manage_plans: false, view_audit_logs: false },
  },
  regional_manager: {
    dashboard: { view_national: false, view_zone: false, view_region: true, view_branch: true, view_own: true },
    proposals: { view: true, create: true, edit: false, approve_branch: false, approve_region: false, approve_zone: false, approve_admin: false, reject: false, export: false },
    investors: { view: true, create: true, edit: false, view_kyc: true, upload_kyc: true, export: false },
    commissions: { view_own: true, view_team: true, view_all: false, configure_rates: false, mark_paid: false, export: false },
    projects: { view: false, create: false, edit: false, allocate_capital: false, record_income: false, export: false },
    expenses: { view: true, create_general: false, create_branch: true, create_project: false, approve: false, export: false },
    payouts: { view: true, mark_paid: false, export: false },
    accounting: { view_pnl: false, view_cashflow: false, export_pdf: false, export_excel: false },
    admin: { manage_users: false, manage_permissions: false, manage_hierarchy: false, manage_plans: false, view_audit_logs: false },
  },
  branch_manager: {
    dashboard: { view_national: false, view_zone: false, view_region: false, view_branch: true, view_own: true },
    proposals: { view: true, create: true, edit: true, approve_branch: false, approve_region: false, approve_zone: false, approve_admin: false, reject: false, export: false },
    investors: { view: true, create: true, edit: true, view_kyc: true, upload_kyc: true, export: false },
    commissions: { view_own: true, view_team: true, view_all: false, configure_rates: false, mark_paid: false, export: false },
    projects: { view: false, create: false, edit: false, allocate_capital: false, record_income: false, export: false },
    expenses: { view: true, create_general: false, create_branch: true, create_project: false, approve: false, export: false },
    payouts: { view: true, mark_paid: false, export: false },
    accounting: { view_pnl: false, view_cashflow: false, export_pdf: false, export_excel: false },
    admin: { manage_users: false, manage_permissions: false, manage_hierarchy: false, manage_plans: false, view_audit_logs: false },
  },
  bdo: {
    dashboard: { view_national: false, view_zone: false, view_region: false, view_branch: false, view_own: true },
    proposals: { view: true, create: true, edit: true, approve_branch: false, approve_region: false, approve_zone: false, approve_admin: false, reject: false, export: false },
    investors: { view: true, create: true, edit: true, view_kyc: true, upload_kyc: true, export: false },
    commissions: { view_own: true, view_team: false, view_all: false, configure_rates: false, mark_paid: false, export: false },
    projects: { view: false, create: false, edit: false, allocate_capital: false, record_income: false, export: false },
    expenses: { view: false, create_general: false, create_branch: false, create_project: false, approve: false, export: false },
    payouts: { view: true, mark_paid: false, export: false },
    accounting: { view_pnl: false, view_cashflow: false, export_pdf: false, export_excel: false },
    admin: { manage_users: false, manage_permissions: false, manage_hierarchy: false, manage_plans: false, view_audit_logs: false },
  },
};

export function resolveEffectivePermissions(
  profile: UserProfile | null | undefined,
  roleTemplates?: RoleTemplate[]
): PermissionMatrix {
  if (!profile) {
    return DEFAULT_ROLE_PERMISSIONS.bdo;
  }
  const tpl = roleTemplates?.find((r) => r.role === profile.role);
  const base = tpl?.permissions || DEFAULT_ROLE_PERMISSIONS[profile.role] || DEFAULT_ROLE_PERMISSIONS.bdo;

  const merged: PermissionMatrix = JSON.parse(JSON.stringify(base));
  if (profile.custom_permissions) {
    for (const mod of Object.keys(profile.custom_permissions) as Array<keyof PermissionMatrix>) {
      const customMod = profile.custom_permissions[mod];
      if (customMod && merged[mod]) {
        Object.assign(merged[mod], customMod);
      }
    }
  }

  // Non-admin roles can never inherit or be escalated to Admin, National, Accounting, or Project company controls
  if (profile.role !== 'super_admin') {
    merged.admin = {
      manage_users: false,
      manage_permissions: false,
      manage_hierarchy: false,
      manage_plans: false,
      view_audit_logs: false,
    };
    merged.accounting = {
      view_pnl: false,
      view_cashflow: false,
      export_pdf: false,
      export_excel: false,
    };
    merged.projects = {
      view: false,
      create: false,
      edit: false,
      allocate_capital: false,
      record_income: false,
      export: false,
    };
    merged.dashboard.view_national = false;
    if (profile.role !== 'zonal_manager') {
      merged.dashboard.view_zone = false;
    }
    if (profile.role !== 'zonal_manager' && profile.role !== 'regional_manager') {
      merged.dashboard.view_region = false;
    }
    if (profile.role === 'bdo') {
      merged.dashboard.view_branch = false;
    }
    merged.commissions.view_all = false;
    merged.commissions.configure_rates = false;
    merged.proposals.approve_admin = false;
    merged.expenses.create_general = false;
    merged.expenses.create_project = false;
    merged.expenses.approve = false;
  }

  return merged;
}

export function canPerform<M extends keyof PermissionMatrix>(
  permissions: PermissionMatrix,
  module: M,
  action: keyof PermissionMatrix[M]
): boolean {
  if (!permissions || !permissions[module]) return false;
  return Boolean(permissions[module][action]);
}
