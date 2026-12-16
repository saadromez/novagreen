export type RoleType =
  | 'super_admin'
  | 'management'
  | 'finance'
  | 'hr'
  | 'zonal_manager'
  | 'regional_manager'
  | 'branch_manager'
  | 'bdo';

export type PayoutFrequency =
  | 'monthly'
  | 'quarterly'
  | 'bi_annual'
  | 'annual'
  | 'at_maturity'
  | 'mutual';

export type ProposalStatus =
  | 'draft'
  | 'pending_branch'
  | 'pending_region'
  | 'pending_zone'
  | 'pending_admin'
  | 'returned'
  | 'approved'
  | 'rejected';

export type ApprovalMode = 'hierarchical' | 'direct_to_admin';

export type ExpenseScope = 'general' | 'branch' | 'project';

export type DocType =
  | 'nic_front'
  | 'nic_back'
  | 'passport'
  | 'photo'
  | 'billing_proof'
  | 'signed_agreement'
  | 'other';

export interface PermissionMatrix {
  dashboard: {
    view_national: boolean;
    view_zone: boolean;
    view_region: boolean;
    view_branch: boolean;
    view_own: boolean;
  };
  proposals: {
    view: boolean;
    create: boolean;
    edit: boolean;
    approve_branch: boolean;
    approve_region: boolean;
    approve_zone: boolean;
    approve_admin: boolean;
    reject: boolean;
    export: boolean;
  };
  investors: {
    view: boolean;
    create: boolean;
    edit: boolean;
    view_kyc: boolean;
    upload_kyc: boolean;
    export: boolean;
  };
  commissions: {
    view_own: boolean;
    view_team: boolean;
    view_all: boolean;
    configure_rates: boolean;
    mark_paid: boolean;
    export: boolean;
  };
  projects: {
    view: boolean;
    create: boolean;
    edit: boolean;
    allocate_capital: boolean;
    record_income: boolean;
    export: boolean;
  };
  expenses: {
    view: boolean;
    create_general: boolean;
    create_branch: boolean;
    create_project: boolean;
    approve: boolean;
    export: boolean;
  };
  payouts: {
    view: boolean;
    mark_paid: boolean;
    export: boolean;
  };
  accounting: {
    view_pnl: boolean;
    view_cashflow: boolean;
    export_pdf: boolean;
    export_excel: boolean;
  };
  salary_sheets: {
    view: boolean;
    edit: boolean;
    approve: boolean;
    export: boolean;
  };
  admin: {
    manage_users: boolean;
    manage_permissions: boolean;
    manage_hierarchy: boolean;
    manage_plans: boolean;
    view_audit_logs: boolean;
  };
}

export interface RoleTemplate {
  role: RoleType;
  label: string;
  hierarchy_level: number;
  default_commission_pct: number;
  permissions: PermissionMatrix;
}

export interface Zone {
  id: string;
  name: string;
  code: string;
  color: string;
  monthly_target: number;
  assigned_districts: string[];
  description?: string | null;
  manager_id?: string | null;
  is_active: boolean;
  created_at?: string;
}

export interface Region {
  id: string;
  zone_id: string;
  name: string;
  code: string;
  color: string;
  monthly_target: number;
  assigned_districts: string[];
  description?: string | null;
  manager_id?: string | null;
  is_active: boolean;
  created_at?: string;
}

export interface Branch {
  id: string;
  region_id: string;
  name: string;
  code: string;
  address?: string | null;
  district_code?: string | null;
  latitude: number;
  longitude: number;
  phone?: string | null;
  monthly_target: number;
  manager_id?: string | null;
  is_active: boolean;
  created_at?: string;
}

export interface UserProfile {
  id: string;
  email: string;
  full_name: string;
  employee_code?: string | null;
  phone?: string | null;
  nic?: string | null;
  role: RoleType;
  zone_id?: string | null;
  region_id?: string | null;
  branch_id?: string | null;
  reports_to_id?: string | null;
  commission_rate_override?: number | null;
  custom_permissions?: Partial<PermissionMatrix> | null;
  monthly_target: number;
  avatar_url?: string | null;
  is_active: boolean;
  created_at?: string;
}

export interface InvestmentPlan {
  id: string;
  name: string;
  code: string;
  description?: string | null;
  min_amount: number;
  max_amount: number;
  default_tenure_months: number;
  annual_interest_rate: number;
  allowed_frequencies: PayoutFrequency[];
  bdo_commission_pct: number;
  bm_commission_pct: number;
  rm_commission_pct: number;
  zm_commission_pct: number;
  is_active: boolean;
}

export interface Investor {
  id: string;
  investor_code: string;
  full_name: string;
  nic_or_passport: string;
  dob?: string | null;
  gender?: string | null;
  phone: string;
  alt_phone?: string | null;
  email?: string | null;
  residential_address: string;
  correspondence_address?: string | null;
  occupation?: string | null;
  nominee_name?: string | null;
  nominee_nic?: string | null;
  nominee_relationship?: string | null;
  nominee_phone?: string | null;
  bank_name?: string | null;
  bank_branch?: string | null;
  bank_account_no?: string | null;
  bank_account_holder?: string | null;
  assigned_bdo_id?: string | null;
  branch_id?: string | null;
  created_by?: string | null;
  created_at?: string;
}

export interface InvestorDocument {
  id: string;
  investor_id: string;
  proposal_id?: string | null;
  doc_type: DocType;
  file_name: string;
  b2_file_id: string;
  b2_file_name: string;
  b2_bucket: string;
  mime_type?: string | null;
  file_size?: number | null;
  uploaded_by?: string | null;
  created_at?: string;
}

export interface Proposal {
  id: string;
  proposal_no: string;
  investor_id: string;
  plan_id?: string | null;
  submitted_by: string;
  bdo_id?: string | null;
  branch_id?: string | null;
  region_id?: string | null;
  zone_id?: string | null;
  principal_amount: number;
  annual_interest_rate: number;
  tenure_months: number;
  payout_frequency: PayoutFrequency;
  mutual_terms_note?: string | null;
  start_date: string;
  maturity_date: string;
  approval_mode: ApprovalMode;
  status: ProposalStatus;
  return_remarks?: string | null;
  bdo_commission_pct: number;
  bm_commission_pct: number;
  rm_commission_pct: number;
  zm_commission_pct: number;
  approved_at?: string | null;
  approved_by?: string | null;
  created_at?: string;
  updated_at?: string;
  investor?: Investor;
  plan?: InvestmentPlan;
}

export interface ProposalApproval {
  id: string;
  proposal_id: string;
  stage: string;
  action: 'submitted' | 'approved' | 'returned' | 'rejected';
  actor_id: string;
  actor_role: string;
  remarks?: string | null;
  created_at: string;
}

export interface InvestorPayout {
  id: string;
  proposal_id: string;
  investor_id: string;
  installment_no: number;
  payout_type: 'interest' | 'principal' | 'interest_and_principal';
  due_date: string;
  amount: number;
  status: 'scheduled' | 'paid' | 'overdue';
  paid_at?: string | null;
  paid_by?: string | null;
  bank_reference?: string | null;
  notes?: string | null;
}

export interface Commission {
  id: string;
  proposal_id: string;
  staff_id: string;
  staff_role: string;
  tier_label: string;
  base_amount: number;
  rate_pct: number;
  commission_amount: number;
  status: 'pending' | 'approved' | 'paid';
  paid_at?: string | null;
  paid_by?: string | null;
  payment_reference?: string | null;
  created_at?: string;
}

export interface Project {
  id: string;
  project_code: string;
  name: string;
  category: 'farm' | 'plantation' | 'agribusiness' | 'commercial' | 'other';
  location?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  target_capital: number;
  allocated_capital: number;
  status: 'planning' | 'active' | 'harvesting' | 'completed' | 'paused';
  start_date: string;
  expected_end_date?: string | null;
  expected_roi_pct?: number | null;
  description?: string | null;
  manager_id?: string | null;
  created_at?: string;
}

export interface ProjectAllocation {
  id: string;
  project_id: string;
  amount: number;
  allocation_date: string;
  notes?: string | null;
  allocated_by?: string | null;
  created_at?: string;
}

export interface ProjectRevenue {
  id: string;
  project_id: string;
  title: string;
  revenue_type: 'harvest' | 'sale' | 'dividend' | 'capital_return' | 'other';
  amount: number;
  received_date: string;
  reference_no?: string | null;
  notes?: string | null;
  recorded_by?: string | null;
  created_at?: string;
}

export interface Expense {
  id: string;
  expense_code: string;
  scope: ExpenseScope;
  branch_id?: string | null;
  project_id?: string | null;
  category: string;
  title: string;
  description?: string | null;
  amount: number;
  expense_date: string;
  vendor_name?: string | null;
  receipt_b2_file_name?: string | null;
  receipt_b2_file_id?: string | null;
  receipt_b2_bucket?: string | null;
  status: 'pending' | 'approved' | 'rejected';
  submitted_by?: string | null;
  approved_by?: string | null;
  approved_at?: string | null;
  created_at?: string;
}

export interface AuditLog {
  id: string;
  actor_id?: string | null;
  actor_name?: string | null;
  actor_role?: string | null;
  action: string;
  entity_type: string;
  entity_id?: string | null;
  details?: Record<string, unknown>;
  created_at: string;
}
