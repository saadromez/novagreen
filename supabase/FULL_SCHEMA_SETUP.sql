CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- ----------------------------------------------------------------------------
-- 1. SYSTEM SETTINGS & ROLE PERMISSION TEMPLATES
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.system_settings (
  key TEXT PRIMARY KEY,
  value JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_by UUID
);

INSERT INTO public.system_settings (key, value) VALUES
  ('company_profile', '{"name": "NovaGreen Capital (Pvt) Ltd", "currency": "LKR", "currency_symbol": "Rs.", "approval_mode": "hierarchical"}'::jsonb),
  ('default_commissions', '{"bdo": 9.0, "branch_manager": 3.5, "regional_manager": 1.5, "zonal_manager": 1.0}'::jsonb)
ON CONFLICT (key) DO NOTHING;

CREATE TABLE IF NOT EXISTS public.role_templates (
  role TEXT PRIMARY KEY,
  label TEXT NOT NULL,
  hierarchy_level INT NOT NULL,
  default_commission_pct NUMERIC(5,2) NOT NULL DEFAULT 0,
  permissions JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO public.role_templates (role, label, hierarchy_level, default_commission_pct, permissions) VALUES
(
  'super_admin',
  'Super Admin / Head Office',
  1,
  0,
  '{
    "dashboard": {"view_national": true, "view_zone": true, "view_region": true, "view_branch": true, "view_own": true},
    "proposals": {"view": true, "create": true, "edit": true, "approve_branch": true, "approve_region": true, "approve_zone": true, "approve_admin": true, "reject": true, "export": true},
    "investors": {"view": true, "create": true, "edit": true, "view_kyc": true, "upload_kyc": true, "export": true},
    "commissions": {"view_own": true, "view_team": true, "view_all": true, "configure_rates": true, "mark_paid": true, "export": true},
    "projects": {"view": true, "create": true, "edit": true, "allocate_capital": true, "record_income": true, "export": true},
    "expenses": {"view": true, "create_general": true, "create_branch": true, "create_project": true, "approve": true, "export": true},
    "payouts": {"view": true, "mark_paid": true, "export": true},
    "accounting": {"view_pnl": true, "view_cashflow": true, "export_pdf": true, "export_excel": true},
    "admin": {"manage_users": true, "manage_permissions": true, "manage_hierarchy": true, "manage_plans": true, "view_audit_logs": true}
  }'::jsonb
),
(
  'zonal_manager',
  'Zonal Manager',
  2,
  1.0,
  '{
    "dashboard": {"view_national": false, "view_zone": true, "view_region": true, "view_branch": true, "view_own": true},
    "proposals": {"view": true, "create": true, "edit": false, "approve_branch": false, "approve_region": false, "approve_zone": true, "approve_admin": false, "reject": true, "export": true},
    "investors": {"view": true, "create": true, "edit": false, "view_kyc": true, "upload_kyc": true, "export": true},
    "commissions": {"view_own": true, "view_team": true, "view_all": false, "configure_rates": false, "mark_paid": false, "export": true},
    "projects": {"view": true, "create": false, "edit": false, "allocate_capital": false, "record_income": false, "export": false},
    "expenses": {"view": true, "create_general": false, "create_branch": true, "create_project": false, "approve": false, "export": true},
    "payouts": {"view": true, "mark_paid": false, "export": true},
    "accounting": {"view_pnl": false, "view_cashflow": false, "export_pdf": true, "export_excel": true},
    "admin": {"manage_users": false, "manage_permissions": false, "manage_hierarchy": false, "manage_plans": false, "view_audit_logs": false}
  }'::jsonb
),
(
  'regional_manager',
  'Regional Manager',
  3,
  1.5,
  '{
    "dashboard": {"view_national": false, "view_zone": false, "view_region": true, "view_branch": true, "view_own": true},
    "proposals": {"view": true, "create": true, "edit": false, "approve_branch": false, "approve_region": true, "approve_zone": false, "approve_admin": false, "reject": true, "export": true},
    "investors": {"view": true, "create": true, "edit": false, "view_kyc": true, "upload_kyc": true, "export": true},
    "commissions": {"view_own": true, "view_team": true, "view_all": false, "configure_rates": false, "mark_paid": false, "export": true},
    "projects": {"view": true, "create": false, "edit": false, "allocate_capital": false, "record_income": false, "export": false},
    "expenses": {"view": true, "create_general": false, "create_branch": true, "create_project": false, "approve": false, "export": true},
    "payouts": {"view": true, "mark_paid": false, "export": true},
    "accounting": {"view_pnl": false, "view_cashflow": false, "export_pdf": true, "export_excel": true},
    "admin": {"manage_users": false, "manage_permissions": false, "manage_hierarchy": false, "manage_plans": false, "view_audit_logs": false}
  }'::jsonb
),
(
  'branch_manager',
  'Branch Manager',
  4,
  3.5,
  '{
    "dashboard": {"view_national": false, "view_zone": false, "view_region": false, "view_branch": true, "view_own": true},
    "proposals": {"view": true, "create": true, "edit": true, "approve_branch": true, "approve_region": false, "approve_zone": false, "approve_admin": false, "reject": true, "export": true},
    "investors": {"view": true, "create": true, "edit": true, "view_kyc": true, "upload_kyc": true, "export": true},
    "commissions": {"view_own": true, "view_team": true, "view_all": false, "configure_rates": false, "mark_paid": false, "export": true},
    "projects": {"view": false, "create": false, "edit": false, "allocate_capital": false, "record_income": false, "export": false},
    "expenses": {"view": true, "create_general": false, "create_branch": true, "create_project": false, "approve": false, "export": true},
    "payouts": {"view": true, "mark_paid": false, "export": false},
    "accounting": {"view_pnl": false, "view_cashflow": false, "export_pdf": true, "export_excel": true},
    "admin": {"manage_users": false, "manage_permissions": false, "manage_hierarchy": false, "manage_plans": false, "view_audit_logs": false}
  }'::jsonb
),
(
  'bdo',
  'Business Development Officer (BDO)',
  5,
  9.0,
  '{
    "dashboard": {"view_national": false, "view_zone": false, "view_region": false, "view_branch": false, "view_own": true},
    "proposals": {"view": true, "create": true, "edit": true, "approve_branch": false, "approve_region": false, "approve_zone": false, "approve_admin": false, "reject": false, "export": false},
    "investors": {"view": true, "create": true, "edit": true, "view_kyc": true, "upload_kyc": true, "export": false},
    "commissions": {"view_own": true, "view_team": false, "view_all": false, "configure_rates": false, "mark_paid": false, "export": false},
    "projects": {"view": false, "create": false, "edit": false, "allocate_capital": false, "record_income": false, "export": false},
    "expenses": {"view": false, "create_general": false, "create_branch": false, "create_project": false, "approve": false, "export": false},
    "payouts": {"view": true, "mark_paid": false, "export": false},
    "accounting": {"view_pnl": false, "view_cashflow": false, "export_pdf": false, "export_excel": false},
    "admin": {"manage_users": false, "manage_permissions": false, "manage_hierarchy": false, "manage_plans": false, "view_audit_logs": false}
  }'::jsonb
)
ON CONFLICT (role) DO NOTHING;

-- ----------------------------------------------------------------------------
-- 2. CUSTOMIZABLE SRI LANKA ZONES, REGIONS & BRANCHES
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.zones (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  code TEXT UNIQUE NOT NULL,
  color TEXT NOT NULL DEFAULT '#B8F22C',
  monthly_target NUMERIC(15,2) NOT NULL DEFAULT 5000000,
  assigned_districts TEXT[] NOT NULL DEFAULT '{}',
  description TEXT,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.regions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  zone_id UUID NOT NULL REFERENCES public.zones(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  code TEXT UNIQUE NOT NULL,
  color TEXT NOT NULL DEFAULT '#10B981',
  monthly_target NUMERIC(15,2) NOT NULL DEFAULT 2500000,
  assigned_districts TEXT[] NOT NULL DEFAULT '{}',
  description TEXT,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.branches (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  region_id UUID NOT NULL REFERENCES public.regions(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  code TEXT UNIQUE NOT NULL,
  address TEXT,
  district_code TEXT,
  latitude NUMERIC(9,6) NOT NULL DEFAULT 6.927079,
  longitude NUMERIC(9,6) NOT NULL DEFAULT 79.861244,
  phone TEXT,
  monthly_target NUMERIC(15,2) NOT NULL DEFAULT 1000000,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ----------------------------------------------------------------------------
-- 3. USER PROFILES & HIERARCHY
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.user_profiles (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email TEXT UNIQUE NOT NULL,
  full_name TEXT NOT NULL,
  employee_code TEXT UNIQUE,
  phone TEXT,
  nic TEXT,
  role TEXT NOT NULL DEFAULT 'bdo' REFERENCES public.role_templates(role),
  zone_id UUID REFERENCES public.zones(id) ON DELETE SET NULL,
  region_id UUID REFERENCES public.regions(id) ON DELETE SET NULL,
  branch_id UUID REFERENCES public.branches(id) ON DELETE SET NULL,
  reports_to_id UUID REFERENCES public.user_profiles(id) ON DELETE SET NULL,
  commission_rate_override NUMERIC(5,2),
  custom_permissions JSONB,
  monthly_target NUMERIC(15,2) NOT NULL DEFAULT 500000,
  avatar_url TEXT,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Add optional manager pointers back onto geography tables
ALTER TABLE public.zones ADD COLUMN IF NOT EXISTS manager_id UUID REFERENCES public.user_profiles(id) ON DELETE SET NULL;
ALTER TABLE public.regions ADD COLUMN IF NOT EXISTS manager_id UUID REFERENCES public.user_profiles(id) ON DELETE SET NULL;
ALTER TABLE public.branches ADD COLUMN IF NOT EXISTS manager_id UUID REFERENCES public.user_profiles(id) ON DELETE SET NULL;

-- Auto-create profile when a new Supabase Auth user is created
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  user_count INT;
  assigned_role TEXT;
BEGIN
  SELECT COUNT(*) INTO user_count FROM public.user_profiles;
  IF user_count = 0 THEN
    assigned_role := 'super_admin';
  ELSE
    assigned_role := COALESCE(NEW.raw_user_meta_data->>'role', 'bdo');
  END IF;

  INSERT INTO public.user_profiles (id, email, full_name, role, employee_code)
  VALUES (
    NEW.id,
    NEW.email,
    COALESCE(NEW.raw_user_meta_data->>'full_name', split_part(NEW.email, '@', 1)),
    assigned_role,
    'EMP-' || UPPER(SUBSTRING(NEW.id::text FROM 1 FOR 6))
  )
  ON CONFLICT (id) DO NOTHING;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- ----------------------------------------------------------------------------
-- 4. INVESTMENT PLANS
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.investment_plans (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  code TEXT UNIQUE NOT NULL,
  description TEXT,
  min_amount NUMERIC(15,2) NOT NULL DEFAULT 50000,
  max_amount NUMERIC(15,2) NOT NULL DEFAULT 50000000,
  default_tenure_months INT NOT NULL DEFAULT 12,
  annual_interest_rate NUMERIC(6,2) NOT NULL DEFAULT 18.00,
  allowed_frequencies TEXT[] NOT NULL DEFAULT ARRAY['monthly', 'quarterly', 'bi_annual', 'annual', 'at_maturity', 'mutual'],
  bdo_commission_pct NUMERIC(5,2) NOT NULL DEFAULT 9.00,
  bm_commission_pct NUMERIC(5,2) NOT NULL DEFAULT 3.50,
  rm_commission_pct NUMERIC(5,2) NOT NULL DEFAULT 1.50,
  zm_commission_pct NUMERIC(5,2) NOT NULL DEFAULT 1.00,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO public.investment_plans (name, code, description, min_amount, max_amount, default_tenure_months, annual_interest_rate, bdo_commission_pct, bm_commission_pct, rm_commission_pct, zm_commission_pct)
VALUES
  ('NovaGreen Agro Growth 12M', 'NG-AGRO-12', '12-month agricultural & plantation yield plan with flexible monthly or maturity payouts.', 100000, 25000000, 12, 18.00, 9.00, 3.50, 1.50, 1.00),
  ('NovaGreen Plantation Shield 24M', 'NG-PLANT-24', '24-month high-yield commercial plantation capital plan.', 250000, 50000000, 24, 21.00, 9.00, 3.50, 1.50, 1.00),
  ('NovaGreen Mutual Flex Plan', 'NG-MUTUAL-FLEX', 'Custom mutual-agreement investment term negotiated per investor proposal.', 50000, 100000000, 12, 16.50, 9.00, 3.50, 1.50, 1.00)
ON CONFLICT (code) DO NOTHING;

-- ----------------------------------------------------------------------------
-- 5. INVESTORS & DIGITAL KYC VAULT (BACKBLAZE B2 METADATA)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.investors (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  investor_code TEXT UNIQUE NOT NULL,
  full_name TEXT NOT NULL,
  nic_or_passport TEXT NOT NULL,
  dob DATE,
  gender TEXT,
  phone TEXT NOT NULL,
  alt_phone TEXT,
  email TEXT,
  residential_address TEXT NOT NULL,
  correspondence_address TEXT,
  occupation TEXT,
  nominee_name TEXT,
  nominee_nic TEXT,
  nominee_relationship TEXT,
  nominee_phone TEXT,
  bank_name TEXT,
  bank_branch TEXT,
  bank_account_no TEXT,
  bank_account_holder TEXT,
  assigned_bdo_id UUID REFERENCES public.user_profiles(id) ON DELETE SET NULL,
  branch_id UUID REFERENCES public.branches(id) ON DELETE SET NULL,
  created_by UUID REFERENCES public.user_profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.investor_documents (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  investor_id UUID NOT NULL REFERENCES public.investors(id) ON DELETE CASCADE,
  proposal_id UUID,
  doc_type TEXT NOT NULL CHECK (doc_type IN ('nic_front', 'nic_back', 'passport', 'photo', 'billing_proof', 'signed_agreement', 'other')),
  file_name TEXT NOT NULL,
  b2_file_id TEXT NOT NULL,
  b2_file_name TEXT NOT NULL,
  b2_bucket TEXT NOT NULL,
  mime_type TEXT,
  file_size BIGINT,
  uploaded_by UUID REFERENCES public.user_profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ----------------------------------------------------------------------------
-- 6. PROPOSALS, MULTI-LEVEL APPROVALS, PAYOUT SCHEDULES & COMMISSIONS
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.proposals (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  proposal_no TEXT UNIQUE NOT NULL,
  investor_id UUID NOT NULL REFERENCES public.investors(id) ON DELETE RESTRICT,
  plan_id UUID REFERENCES public.investment_plans(id) ON DELETE SET NULL,
  submitted_by UUID NOT NULL REFERENCES public.user_profiles(id) ON DELETE RESTRICT,
  bdo_id UUID REFERENCES public.user_profiles(id) ON DELETE SET NULL,
  branch_id UUID REFERENCES public.branches(id) ON DELETE SET NULL,
  region_id UUID REFERENCES public.regions(id) ON DELETE SET NULL,
  zone_id UUID REFERENCES public.zones(id) ON DELETE SET NULL,
  principal_amount NUMERIC(15,2) NOT NULL CHECK (principal_amount > 0),
  annual_interest_rate NUMERIC(6,2) NOT NULL CHECK (annual_interest_rate >= 0),
  tenure_months INT NOT NULL CHECK (tenure_months > 0),
  payout_frequency TEXT NOT NULL CHECK (payout_frequency IN ('monthly', 'quarterly', 'bi_annual', 'annual', 'at_maturity', 'mutual')),
  mutual_terms_note TEXT,
  start_date DATE NOT NULL DEFAULT CURRENT_DATE,
  maturity_date DATE NOT NULL,
  approval_mode TEXT NOT NULL DEFAULT 'hierarchical' CHECK (approval_mode IN ('hierarchical', 'direct_to_admin')),
  status TEXT NOT NULL DEFAULT 'pending_branch' CHECK (status IN ('draft', 'pending_branch', 'pending_region', 'pending_zone', 'pending_admin', 'returned', 'approved', 'rejected')),
  return_remarks TEXT,
  bdo_commission_pct NUMERIC(5,2) NOT NULL DEFAULT 9.00,
  bm_commission_pct NUMERIC(5,2) NOT NULL DEFAULT 3.50,
  rm_commission_pct NUMERIC(5,2) NOT NULL DEFAULT 1.50,
  zm_commission_pct NUMERIC(5,2) NOT NULL DEFAULT 1.00,
  approved_at TIMESTAMPTZ,
  approved_by UUID REFERENCES public.user_profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.investor_documents
  DROP CONSTRAINT IF EXISTS investor_documents_proposal_id_fkey;
ALTER TABLE public.investor_documents
  ADD CONSTRAINT investor_documents_proposal_id_fkey
  FOREIGN KEY (proposal_id) REFERENCES public.proposals(id) ON DELETE SET NULL;

CREATE TABLE IF NOT EXISTS public.proposal_approvals (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  proposal_id UUID NOT NULL REFERENCES public.proposals(id) ON DELETE CASCADE,
  stage TEXT NOT NULL,
  action TEXT NOT NULL CHECK (action IN ('submitted', 'approved', 'returned', 'rejected')),
  actor_id UUID NOT NULL REFERENCES public.user_profiles(id) ON DELETE RESTRICT,
  actor_role TEXT NOT NULL,
  remarks TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.investor_payouts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  proposal_id UUID NOT NULL REFERENCES public.proposals(id) ON DELETE CASCADE,
  investor_id UUID NOT NULL REFERENCES public.investors(id) ON DELETE CASCADE,
  installment_no INT NOT NULL,
  payout_type TEXT NOT NULL CHECK (payout_type IN ('interest', 'principal', 'interest_and_principal')),
  due_date DATE NOT NULL,
  amount NUMERIC(15,2) NOT NULL,
  status TEXT NOT NULL DEFAULT 'scheduled' CHECK (status IN ('scheduled', 'paid', 'overdue')),
  paid_at TIMESTAMPTZ,
  paid_by UUID REFERENCES public.user_profiles(id) ON DELETE SET NULL,
  bank_reference TEXT,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.commissions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  proposal_id UUID NOT NULL REFERENCES public.proposals(id) ON DELETE CASCADE,
  staff_id UUID NOT NULL REFERENCES public.user_profiles(id) ON DELETE RESTRICT,
  staff_role TEXT NOT NULL,
  tier_label TEXT NOT NULL,
  base_amount NUMERIC(15,2) NOT NULL,
  rate_pct NUMERIC(6,2) NOT NULL,
  commission_amount NUMERIC(15,2) NOT NULL,
  status TEXT NOT NULL DEFAULT 'approved' CHECK (status IN ('pending', 'approved', 'paid')),
  paid_at TIMESTAMPTZ,
  paid_by UUID REFERENCES public.user_profiles(id) ON DELETE SET NULL,
  payment_reference TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ----------------------------------------------------------------------------
-- 7. REAL-WORLD PROJECTS, CAPITAL ALLOCATIONS, REVENUES & MULTI-LEVEL EXPENSES
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.projects (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_code TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  category TEXT NOT NULL CHECK (category IN ('farm', 'plantation', 'agribusiness', 'commercial', 'other')),
  location TEXT,
  latitude NUMERIC(9,6),
  longitude NUMERIC(9,6),
  target_capital NUMERIC(15,2) NOT NULL DEFAULT 0,
  allocated_capital NUMERIC(15,2) NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('planning', 'active', 'harvesting', 'completed', 'paused')),
  start_date DATE NOT NULL DEFAULT CURRENT_DATE,
  expected_end_date DATE,
  expected_roi_pct NUMERIC(6,2) DEFAULT 25.00,
  description TEXT,
  manager_id UUID REFERENCES public.user_profiles(id) ON DELETE SET NULL,
  created_by UUID REFERENCES public.user_profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.project_allocations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id UUID NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  amount NUMERIC(15,2) NOT NULL CHECK (amount > 0),
  allocation_date DATE NOT NULL DEFAULT CURRENT_DATE,
  notes TEXT,
  allocated_by UUID REFERENCES public.user_profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.project_revenues (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id UUID NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  revenue_type TEXT NOT NULL CHECK (revenue_type IN ('harvest', 'sale', 'dividend', 'capital_return', 'other')),
  amount NUMERIC(15,2) NOT NULL CHECK (amount > 0),
  received_date DATE NOT NULL DEFAULT CURRENT_DATE,
  reference_no TEXT,
  notes TEXT,
  recorded_by UUID REFERENCES public.user_profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.expenses (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  expense_code TEXT UNIQUE NOT NULL,
  scope TEXT NOT NULL CHECK (scope IN ('general', 'branch', 'project')),
  branch_id UUID REFERENCES public.branches(id) ON DELETE SET NULL,
  project_id UUID REFERENCES public.projects(id) ON DELETE SET NULL,
  category TEXT NOT NULL,
  title TEXT NOT NULL,
  description TEXT,
  amount NUMERIC(15,2) NOT NULL CHECK (amount > 0),
  expense_date DATE NOT NULL DEFAULT CURRENT_DATE,
  vendor_name TEXT,
  receipt_b2_file_name TEXT,
  receipt_b2_file_id TEXT,
  receipt_b2_bucket TEXT,
  status TEXT NOT NULL DEFAULT 'approved' CHECK (status IN ('pending', 'approved', 'rejected')),
  submitted_by UUID REFERENCES public.user_profiles(id) ON DELETE SET NULL,
  approved_by UUID REFERENCES public.user_profiles(id) ON DELETE SET NULL,
  approved_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id UUID REFERENCES public.user_profiles(id) ON DELETE SET NULL,
  actor_name TEXT,
  actor_role TEXT,
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT,
  details JSONB DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ----------------------------------------------------------------------------
-- 8. ATOMIC PROPOSAL FINAL APPROVAL + PAYOUT & COMMISSION GENERATION RPC
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.finalize_proposal_approval(
  p_proposal_id UUID,
  p_actor_id UUID,
  p_remarks TEXT DEFAULT 'Final approval granted'
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_prop public.proposals%ROWTYPE;
  v_bdo public.user_profiles%ROWTYPE;
  v_bm public.user_profiles%ROWTYPE;
  v_rm public.user_profiles%ROWTYPE;
  v_zm public.user_profiles%ROWTYPE;
  v_bdo_rate NUMERIC(6,2);
  v_bm_rate NUMERIC(6,2);
  v_rm_rate NUMERIC(6,2);
  v_zm_rate NUMERIC(6,2);
  v_interval_months INT;
  v_total_installments INT;
  v_i INT;
  v_period_interest NUMERIC(15,2);
  v_total_interest NUMERIC(15,2);
  v_due DATE;
BEGIN
  SELECT * INTO v_prop FROM public.proposals WHERE id = p_proposal_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Proposal not found';
  END IF;
  IF v_prop.status = 'approved' THEN
    RETURN jsonb_build_object('ok', true, 'message', 'Already approved');
  END IF;

  -- Mark proposal approved
  UPDATE public.proposals
  SET status = 'approved',
      approved_at = NOW(),
      approved_by = p_actor_id,
      updated_at = NOW()
  WHERE id = p_proposal_id;

  -- Record approval audit
  INSERT INTO public.proposal_approvals (proposal_id, stage, action, actor_id, actor_role, remarks)
  VALUES (p_proposal_id, 'admin_final', 'approved', p_actor_id, 'super_admin', p_remarks);

  -- Clear any prior draft schedules/commissions for idempotency
  DELETE FROM public.investor_payouts WHERE proposal_id = p_proposal_id;
  DELETE FROM public.commissions WHERE proposal_id = p_proposal_id;

  -- 1. Generate Investor Payout Schedule
  v_total_interest := ROUND((v_prop.principal_amount * (v_prop.annual_interest_rate / 100.0) * (v_prop.tenure_months / 12.0))::numeric, 2);

  IF v_prop.payout_frequency = 'monthly' THEN v_interval_months := 1;
  ELSIF v_prop.payout_frequency = 'quarterly' THEN v_interval_months := 3;
  ELSIF v_prop.payout_frequency = 'bi_annual' THEN v_interval_months := 6;
  ELSIF v_prop.payout_frequency = 'annual' THEN v_interval_months := 12;
  ELSE v_interval_months := v_prop.tenure_months;
  END IF;

  IF v_prop.payout_frequency IN ('at_maturity', 'mutual') OR v_interval_months >= v_prop.tenure_months THEN
    INSERT INTO public.investor_payouts (proposal_id, investor_id, installment_no, payout_type, due_date, amount)
    VALUES (p_proposal_id, v_prop.investor_id, 1, 'interest_and_principal', v_prop.maturity_date, v_prop.principal_amount + v_total_interest);
  ELSE
    v_total_installments := GREATEST(1, FLOOR(v_prop.tenure_months / v_interval_months)::INT);
    v_period_interest := ROUND((v_total_interest / v_total_installments)::numeric, 2);

    FOR v_i IN 1..v_total_installments LOOP
      v_due := (v_prop.start_date + (v_i * v_interval_months || ' months')::INTERVAL)::DATE;
      IF v_i < v_total_installments THEN
        INSERT INTO public.investor_payouts (proposal_id, investor_id, installment_no, payout_type, due_date, amount)
        VALUES (p_proposal_id, v_prop.investor_id, v_i, 'interest', v_due, v_period_interest);
      ELSE
        -- Final installment includes principal return + remaining interest
        INSERT INTO public.investor_payouts (proposal_id, investor_id, installment_no, payout_type, due_date, amount)
        VALUES (p_proposal_id, v_prop.investor_id, v_i, 'interest_and_principal', v_prop.maturity_date, v_prop.principal_amount + (v_total_interest - v_period_interest * (v_total_installments - 1)));
      END IF;
    END LOOP;
  END IF;

  -- 2. Generate Multi-Tier Commissions (respecting per-user commission override if present)
  IF v_prop.bdo_id IS NOT NULL THEN
    SELECT * INTO v_bdo FROM public.user_profiles WHERE id = v_prop.bdo_id;
    IF FOUND THEN
      v_bdo_rate := COALESCE(v_bdo.commission_rate_override, v_prop.bdo_commission_pct);
      IF v_bdo_rate > 0 THEN
        INSERT INTO public.commissions (proposal_id, staff_id, staff_role, tier_label, base_amount, rate_pct, commission_amount)
        VALUES (p_proposal_id, v_bdo.id, v_bdo.role, 'BDO Direct Commission', v_prop.principal_amount, v_bdo_rate, ROUND((v_prop.principal_amount * v_bdo_rate / 100.0)::numeric, 2));
      END IF;
    END IF;
  END IF;

  IF v_prop.branch_id IS NOT NULL THEN
    SELECT up.* INTO v_bm FROM public.branches b
      JOIN public.user_profiles up ON up.id = b.manager_id
      WHERE b.id = v_prop.branch_id;
    IF NOT FOUND THEN
      SELECT * INTO v_bm FROM public.user_profiles WHERE branch_id = v_prop.branch_id AND role = 'branch_manager' AND is_active = true LIMIT 1;
    END IF;
    IF FOUND AND (v_prop.bdo_id IS NULL OR v_bm.id <> v_prop.bdo_id) THEN
      v_bm_rate := COALESCE(v_bm.commission_rate_override, v_prop.bm_commission_pct);
      IF v_bm_rate > 0 THEN
        INSERT INTO public.commissions (proposal_id, staff_id, staff_role, tier_label, base_amount, rate_pct, commission_amount)
        VALUES (p_proposal_id, v_bm.id, v_bm.role, 'Branch Manager Override', v_prop.principal_amount, v_bm_rate, ROUND((v_prop.principal_amount * v_bm_rate / 100.0)::numeric, 2));
      END IF;
    END IF;
  END IF;

  IF v_prop.region_id IS NOT NULL THEN
    SELECT up.* INTO v_rm FROM public.regions r
      JOIN public.user_profiles up ON up.id = r.manager_id
      WHERE r.id = v_prop.region_id;
    IF NOT FOUND THEN
      SELECT * INTO v_rm FROM public.user_profiles WHERE region_id = v_prop.region_id AND role = 'regional_manager' AND is_active = true LIMIT 1;
    END IF;
    IF FOUND AND (v_prop.bdo_id IS NULL OR v_rm.id <> v_prop.bdo_id) THEN
      v_rm_rate := COALESCE(v_rm.commission_rate_override, v_prop.rm_commission_pct);
      IF v_rm_rate > 0 THEN
        INSERT INTO public.commissions (proposal_id, staff_id, staff_role, tier_label, base_amount, rate_pct, commission_amount)
        VALUES (p_proposal_id, v_rm.id, v_rm.role, 'Regional Manager Override', v_prop.principal_amount, v_rm_rate, ROUND((v_prop.principal_amount * v_rm_rate / 100.0)::numeric, 2));
      END IF;
    END IF;
  END IF;

  IF v_prop.zone_id IS NOT NULL THEN
    SELECT up.* INTO v_zm FROM public.zones z
      JOIN public.user_profiles up ON up.id = z.manager_id
      WHERE z.id = v_prop.zone_id;
    IF NOT FOUND THEN
      SELECT * INTO v_zm FROM public.user_profiles WHERE zone_id = v_prop.zone_id AND role = 'zonal_manager' AND is_active = true LIMIT 1;
    END IF;
    IF FOUND AND (v_prop.bdo_id IS NULL OR v_zm.id <> v_prop.bdo_id) THEN
      v_zm_rate := COALESCE(v_zm.commission_rate_override, v_prop.zm_commission_pct);
      IF v_zm_rate > 0 THEN
        INSERT INTO public.commissions (proposal_id, staff_id, staff_role, tier_label, base_amount, rate_pct, commission_amount)
        VALUES (p_proposal_id, v_zm.id, v_zm.role, 'Zonal Manager Override', v_prop.principal_amount, v_zm_rate, ROUND((v_prop.principal_amount * v_zm_rate / 100.0)::numeric, 2));
      END IF;
    END IF;
  END IF;

  RETURN jsonb_build_object('ok', true, 'proposal_id', p_proposal_id);
END;
$$;

-- Trigger to keep projects.allocated_capital synced automatically
CREATE OR REPLACE FUNCTION public.sync_project_allocated_capital()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_pid UUID;
BEGIN
  v_pid := COALESCE(NEW.project_id, OLD.project_id);
  UPDATE public.projects
  SET allocated_capital = COALESCE((SELECT SUM(amount) FROM public.project_allocations WHERE project_id = v_pid), 0),
      updated_at = NOW()
  WHERE id = v_pid;
  RETURN COALESCE(NEW, OLD);
END;
$$;

DROP TRIGGER IF EXISTS trg_sync_project_alloc ON public.project_allocations;
CREATE TRIGGER trg_sync_project_alloc
  AFTER INSERT OR UPDATE OR DELETE ON public.project_allocations
  FOR EACH ROW EXECUTE FUNCTION public.sync_project_allocated_capital();

-- ----------------------------------------------------------------------------
-- 9. ROW LEVEL SECURITY (RLS) HELPERS & POLICIES
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_my_profile()
RETURNS public.user_profiles
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT * FROM public.user_profiles WHERE id = auth.uid() LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.is_super_admin()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.user_profiles
    WHERE id = auth.uid() AND role = 'super_admin' AND is_active = true
  );
$$;

CREATE OR REPLACE FUNCTION public.can_view_hierarchy(
  p_zone_id UUID,
  p_region_id UUID,
  p_branch_id UUID,
  p_owner_id UUID
)
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_me public.user_profiles%ROWTYPE;
BEGIN
  SELECT * INTO v_me FROM public.user_profiles WHERE id = auth.uid();
  IF NOT FOUND OR NOT v_me.is_active THEN
    RETURN false;
  END IF;
  IF v_me.role = 'super_admin' THEN
    RETURN true;
  ELSIF v_me.role = 'zonal_manager' THEN
    RETURN (v_me.zone_id IS NOT NULL AND p_zone_id = v_me.zone_id) OR p_owner_id = v_me.id;
  ELSIF v_me.role = 'regional_manager' THEN
    RETURN (v_me.region_id IS NOT NULL AND p_region_id = v_me.region_id) OR p_owner_id = v_me.id;
  ELSIF v_me.role = 'branch_manager' THEN
    RETURN (v_me.branch_id IS NOT NULL AND p_branch_id = v_me.branch_id) OR p_owner_id = v_me.id;
  ELSE
    RETURN p_owner_id = v_me.id;
  END IF;
END;
$$;

-- Enable RLS across all tables
ALTER TABLE public.system_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.role_templates ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.zones ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.regions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.branches ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.investment_plans ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.investors ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.investor_documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.proposals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.proposal_approvals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.investor_payouts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.commissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.projects ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.project_allocations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.project_revenues ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.expenses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;

-- Reference tables readable by all authenticated users, writable by super_admin
DROP POLICY IF EXISTS "read_settings" ON public.system_settings;
CREATE POLICY "read_settings" ON public.system_settings FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS "admin_settings" ON public.system_settings;
CREATE POLICY "admin_settings" ON public.system_settings FOR ALL TO authenticated USING (public.is_super_admin()) WITH CHECK (public.is_super_admin());

DROP POLICY IF EXISTS "read_roles" ON public.role_templates;
CREATE POLICY "read_roles" ON public.role_templates FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS "admin_roles" ON public.role_templates;
CREATE POLICY "admin_roles" ON public.role_templates FOR ALL TO authenticated USING (public.is_super_admin()) WITH CHECK (public.is_super_admin());

DROP POLICY IF EXISTS "read_zones" ON public.zones;
CREATE POLICY "read_zones" ON public.zones FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS "admin_zones" ON public.zones;
CREATE POLICY "admin_zones" ON public.zones FOR ALL TO authenticated USING (public.is_super_admin()) WITH CHECK (public.is_super_admin());

DROP POLICY IF EXISTS "read_regions" ON public.regions;
CREATE POLICY "read_regions" ON public.regions FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS "admin_regions" ON public.regions;
CREATE POLICY "admin_regions" ON public.regions FOR ALL TO authenticated USING (public.is_super_admin()) WITH CHECK (public.is_super_admin());

DROP POLICY IF EXISTS "read_branches" ON public.branches;
CREATE POLICY "read_branches" ON public.branches FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS "admin_branches" ON public.branches;
CREATE POLICY "admin_branches" ON public.branches FOR ALL TO authenticated USING (public.is_super_admin()) WITH CHECK (public.is_super_admin());

DROP POLICY IF EXISTS "read_plans" ON public.investment_plans;
CREATE POLICY "read_plans" ON public.investment_plans FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS "admin_plans" ON public.investment_plans;
CREATE POLICY "admin_plans" ON public.investment_plans FOR ALL TO authenticated USING (public.is_super_admin()) WITH CHECK (public.is_super_admin());

-- User profiles: read scoped to hierarchy or self; admin manages all
DROP POLICY IF EXISTS "read_profiles" ON public.user_profiles;
CREATE POLICY "read_profiles" ON public.user_profiles FOR SELECT TO authenticated
  USING (id = auth.uid() OR public.can_view_hierarchy(zone_id, region_id, branch_id, id));
DROP POLICY IF EXISTS "admin_profiles" ON public.user_profiles;
CREATE POLICY "admin_profiles" ON public.user_profiles FOR ALL TO authenticated
  USING (public.is_super_admin()) WITH CHECK (public.is_super_admin());
DROP POLICY IF EXISTS "update_own_profile" ON public.user_profiles;
CREATE POLICY "update_own_profile" ON public.user_profiles FOR UPDATE TO authenticated
  USING (id = auth.uid()) WITH CHECK (id = auth.uid());

-- Investors & Documents
DROP POLICY IF EXISTS "select_investors" ON public.investors;
CREATE POLICY "select_investors" ON public.investors FOR SELECT TO authenticated
  USING (
    public.is_super_admin()
    OR created_by = auth.uid()
    OR assigned_bdo_id = auth.uid()
    OR EXISTS (
      SELECT 1 FROM public.branches b
      JOIN public.regions r ON r.id = b.region_id
      WHERE b.id = investors.branch_id
        AND public.can_view_hierarchy(r.zone_id, r.id, b.id, investors.assigned_bdo_id)
    )
  );
DROP POLICY IF EXISTS "insert_investors" ON public.investors;
CREATE POLICY "insert_investors" ON public.investors FOR INSERT TO authenticated WITH CHECK (true);
DROP POLICY IF EXISTS "update_investors" ON public.investors;
CREATE POLICY "update_investors" ON public.investors FOR UPDATE TO authenticated
  USING (public.is_super_admin() OR created_by = auth.uid() OR assigned_bdo_id = auth.uid());

DROP POLICY IF EXISTS "select_investor_docs" ON public.investor_documents;
CREATE POLICY "select_investor_docs" ON public.investor_documents FOR SELECT TO authenticated
  USING (
    public.is_super_admin() OR uploaded_by = auth.uid() OR EXISTS (
      SELECT 1 FROM public.investors i WHERE i.id = investor_documents.investor_id
    )
  );
DROP POLICY IF EXISTS "insert_investor_docs" ON public.investor_documents;
CREATE POLICY "insert_investor_docs" ON public.investor_documents FOR INSERT TO authenticated WITH CHECK (true);
DROP POLICY IF EXISTS "delete_investor_docs" ON public.investor_documents;
CREATE POLICY "delete_investor_docs" ON public.investor_documents FOR DELETE TO authenticated
  USING (public.is_super_admin() OR uploaded_by = auth.uid());

-- Proposals & Approvals
DROP POLICY IF EXISTS "select_proposals" ON public.proposals;
CREATE POLICY "select_proposals" ON public.proposals FOR SELECT TO authenticated
  USING (public.can_view_hierarchy(zone_id, region_id, branch_id, COALESCE(bdo_id, submitted_by)));
DROP POLICY IF EXISTS "insert_proposals" ON public.proposals;
CREATE POLICY "insert_proposals" ON public.proposals FOR INSERT TO authenticated
  WITH CHECK (submitted_by = auth.uid() OR public.is_super_admin());
DROP POLICY IF EXISTS "update_proposals" ON public.proposals;
CREATE POLICY "update_proposals" ON public.proposals FOR UPDATE TO authenticated
  USING (public.can_view_hierarchy(zone_id, region_id, branch_id, COALESCE(bdo_id, submitted_by)));

DROP POLICY IF EXISTS "select_proposal_approvals" ON public.proposal_approvals;
CREATE POLICY "select_proposal_approvals" ON public.proposal_approvals FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.proposals p WHERE p.id = proposal_approvals.proposal_id));
DROP POLICY IF EXISTS "insert_proposal_approvals" ON public.proposal_approvals;
CREATE POLICY "insert_proposal_approvals" ON public.proposal_approvals FOR INSERT TO authenticated WITH CHECK (actor_id = auth.uid() OR public.is_super_admin());

-- Investor Payouts
DROP POLICY IF EXISTS "select_payouts" ON public.investor_payouts;
CREATE POLICY "select_payouts" ON public.investor_payouts FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.proposals p WHERE p.id = investor_payouts.proposal_id));
DROP POLICY IF EXISTS "admin_payouts" ON public.investor_payouts;
CREATE POLICY "admin_payouts" ON public.investor_payouts FOR ALL TO authenticated
  USING (public.is_super_admin()) WITH CHECK (public.is_super_admin());

-- Commissions
DROP POLICY IF EXISTS "select_commissions" ON public.commissions;
CREATE POLICY "select_commissions" ON public.commissions FOR SELECT TO authenticated
  USING (
    public.is_super_admin()
    OR staff_id = auth.uid()
    OR EXISTS (SELECT 1 FROM public.proposals p WHERE p.id = commissions.proposal_id)
  );
DROP POLICY IF EXISTS "admin_commissions" ON public.commissions;
CREATE POLICY "admin_commissions" ON public.commissions FOR ALL TO authenticated
  USING (public.is_super_admin()) WITH CHECK (public.is_super_admin());

-- Projects, Allocations, Revenues
DROP POLICY IF EXISTS "select_projects" ON public.projects;
CREATE POLICY "select_projects" ON public.projects FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS "admin_projects" ON public.projects;
CREATE POLICY "admin_projects" ON public.projects FOR ALL TO authenticated
  USING (public.is_super_admin()) WITH CHECK (public.is_super_admin());

DROP POLICY IF EXISTS "select_allocations" ON public.project_allocations;
CREATE POLICY "select_allocations" ON public.project_allocations FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS "admin_allocations" ON public.project_allocations;
CREATE POLICY "admin_allocations" ON public.project_allocations FOR ALL TO authenticated
  USING (public.is_super_admin()) WITH CHECK (public.is_super_admin());

DROP POLICY IF EXISTS "select_revenues" ON public.project_revenues;
CREATE POLICY "select_revenues" ON public.project_revenues FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS "admin_revenues" ON public.project_revenues;
CREATE POLICY "admin_revenues" ON public.project_revenues FOR ALL TO authenticated
  USING (public.is_super_admin()) WITH CHECK (public.is_super_admin());

-- Expenses
DROP POLICY IF EXISTS "select_expenses" ON public.expenses;
CREATE POLICY "select_expenses" ON public.expenses FOR SELECT TO authenticated
  USING (
    public.is_super_admin()
    OR submitted_by = auth.uid()
    OR (scope = 'branch' AND EXISTS (
      SELECT 1 FROM public.branches b JOIN public.regions r ON r.id = b.region_id
      WHERE b.id = expenses.branch_id AND public.can_view_hierarchy(r.zone_id, r.id, b.id, expenses.submitted_by)
    ))
  );
DROP POLICY IF EXISTS "insert_expenses" ON public.expenses;
CREATE POLICY "insert_expenses" ON public.expenses FOR INSERT TO authenticated WITH CHECK (submitted_by = auth.uid() OR public.is_super_admin());
DROP POLICY IF EXISTS "admin_expenses" ON public.expenses;
CREATE POLICY "admin_expenses" ON public.expenses FOR UPDATE TO authenticated USING (public.is_super_admin());

-- Audit Logs
DROP POLICY IF EXISTS "select_audit" ON public.audit_logs;
CREATE POLICY "select_audit" ON public.audit_logs FOR SELECT TO authenticated USING (public.is_super_admin());
DROP POLICY IF EXISTS "insert_audit" ON public.audit_logs;
CREATE POLICY "insert_audit" ON public.audit_logs FOR INSERT TO authenticated WITH CHECK (true);

-- ----------------------------------------------------------------------------
-- 10. INITIAL STARTER SRI LANKA ZONES, REGIONS, BRANCHES & SAMPLE PROJECT
--     (Fully editable & customizable inside the Admin Hierarchy Map UI)
-- ----------------------------------------------------------------------------
INSERT INTO public.zones (id, name, code, color, monthly_target, assigned_districts, description) VALUES
  ('11111111-1111-1111-1111-111111111101', 'Western Zone', 'Z-WEST', '#B8F22C', 15000000, ARRAY['LK-11', 'LK-12', 'LK-13'], 'Colombo, Gampaha & Kalutara commercial zone'),
  ('11111111-1111-1111-1111-111111111102', 'Central & Wayamba Zone', 'Z-CENT', '#10B981', 10000000, ARRAY['LK-21', 'LK-22', 'LK-23', 'LK-61', 'LK-62'], 'Central highlands and North-Western plantation belt'),
  ('11111111-1111-1111-1111-111111111103', 'Southern & Sabaragamuwa Zone', 'Z-SOUTH', '#3B82F6', 8000000, ARRAY['LK-31', 'LK-32', 'LK-33', 'LK-91', 'LK-92'], 'Southern coastal and Ratnapura/Kegalle region')
ON CONFLICT (code) DO NOTHING;

INSERT INTO public.regions (id, zone_id, name, code, color, monthly_target, assigned_districts) VALUES
  ('22222222-2222-2222-2222-222222222201', '11111111-1111-1111-1111-111111111101', 'Colombo Metro Region', 'R-CMB', '#B8F22C', 9000000, ARRAY['LK-11']),
  ('22222222-2222-2222-2222-222222222202', '11111111-1111-1111-1111-111111111101', 'Gampaha & Kalutara Region', 'R-GPK', '#84CC16', 6000000, ARRAY['LK-12', 'LK-13']),
  ('22222222-2222-2222-2222-222222222203', '11111111-1111-1111-1111-111111111102', 'Kandy & Kurunegala Region', 'R-KDY', '#10B981', 10000000, ARRAY['LK-21', 'LK-22', 'LK-61']),
  ('22222222-2222-2222-2222-222222222204', '11111111-1111-1111-1111-111111111103', 'Galle & Matara Region', 'R-GAL', '#3B82F6', 8000000, ARRAY['LK-31', 'LK-32', 'LK-33'])
ON CONFLICT (code) DO NOTHING;

INSERT INTO public.branches (id, region_id, name, code, address, district_code, latitude, longitude, monthly_target) VALUES
  ('33333333-3333-3333-3333-333333333301', '22222222-2222-2222-2222-222222222201', 'Colombo Head Office Branch', 'BR-CMB-01', 'World Trade Center, Colombo 01', 'LK-11', 6.932400, 79.843900, 5000000),
  ('33333333-3333-3333-3333-333333333302', '22222222-2222-2222-2222-222222222202', 'Gampaha City Branch', 'BR-GMP-01', 'Colombo Road, Gampaha', 'LK-12', 7.084000, 80.009800, 3500000),
  ('33333333-3333-3333-3333-333333333303', '22222222-2222-2222-2222-222222222203', 'Kandy Central Branch', 'BR-KDY-01', 'Dalada Veediya, Kandy', 'LK-21', 7.290600, 80.633700, 4000000),
  ('33333333-3333-3333-3333-333333333304', '22222222-2222-2222-2222-222222222203', 'Kurunegala Wayamba Branch', 'BR-KUR-01', 'Colombo Road, Kurunegala', 'LK-61', 7.486300, 80.362300, 3500000),
  ('33333333-3333-3333-3333-333333333305', '22222222-2222-2222-2222-222222222204', 'Galle Fort South Branch', 'BR-GAL-01', 'Wakwella Road, Galle', 'LK-31', 6.053500, 80.221000, 3000000)
ON CONFLICT (code) DO NOTHING;

INSERT INTO public.projects (project_code, name, category, location, latitude, longitude, target_capital, status, expected_roi_pct, description)
VALUES
  ('PRJ-AGRO-01', 'Dambulla Commercial Mango & Papaya Estate', 'plantation', 'Dambulla, Matale District', 7.874200, 80.651100, 5000000, 'active', 32.00, '45-acre export-grade TJC mango and red lady papaya plantation funded from net investor capital pool.'),
  ('PRJ-FARM-02', 'Kurunegala Integrated Greenhouse & Dairy Farm', 'farm', 'Pannala, Kurunegala District', 7.331000, 79.992000, 3500000, 'active', 28.50, 'High-yield hydroponic bell pepper greenhouses and modern dairy operations.')
ON CONFLICT (project_code) DO NOTHING;
