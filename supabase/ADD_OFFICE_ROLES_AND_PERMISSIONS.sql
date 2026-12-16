-- ============================================================================
-- NOVA GREEN ZEST (PVT) LTD. — OFFICE ROLES, GRANULAR PERMISSIONS & RLS UPDATE
-- Run this script once in Supabase Dashboard -> SQL Editor -> Run
-- Safe & Idempotent (can be re-run without errors).
-- Adds roles: management, finance, hr
-- Updates role_templates (including salary_sheets permissions)
-- Updates RLS helpers so Management, Finance, HR & custom-permitted staff work seamlessly.
-- ============================================================================

-- 1. Ensure role_templates has management, finance, hr, plus salary_sheets module on existing roles
INSERT INTO public.role_templates (role, label, hierarchy_level, permissions) VALUES
  (
    'super_admin',
    'Super Admin',
    100,
    '{
      "dashboard": {"view_national": true, "view_zone": true, "view_region": true, "view_branch": true, "view_own": true},
      "proposals": {"view": true, "create": true, "edit": true, "approve_branch": true, "approve_region": true, "approve_zone": true, "approve_admin": true, "reject": true, "export": true},
      "investors": {"view": true, "create": true, "edit": true, "view_kyc": true, "upload_kyc": true, "export": true},
      "payouts": {"view": true, "mark_paid": true, "export": true},
      "commissions": {"view_own": true, "view_team": true, "view_all": true, "configure_rates": true, "mark_paid": true, "export": true},
      "projects": {"view": true, "create": true, "edit": true, "allocate_capital": true, "record_income": true, "export": true},
      "expenses": {"view": true, "create_branch": true, "create_project": true, "create_general": true, "approve": true, "export": true},
      "salary_sheets": {"view": true, "edit": true, "approve": true, "export": true},
      "accounting": {"view_pnl": true, "view_cashflow": true, "export_pdf": true, "export_excel": true},
      "admin": {"manage_users": true, "manage_permissions": true, "manage_hierarchy": true, "manage_plans": true, "view_audit_logs": true}
    }'::jsonb
  ),
  (
    'management',
    'Management',
    90,
    '{
      "dashboard": {"view_national": true, "view_zone": true, "view_region": true, "view_branch": true, "view_own": true},
      "proposals": {"view": true, "create": false, "edit": false, "approve_branch": false, "approve_region": false, "approve_zone": false, "approve_admin": false, "reject": false, "export": true},
      "investors": {"view": true, "create": false, "edit": false, "view_kyc": true, "upload_kyc": false, "export": true},
      "payouts": {"view": true, "mark_paid": false, "export": true},
      "commissions": {"view_own": true, "view_team": true, "view_all": true, "configure_rates": false, "mark_paid": false, "export": true},
      "projects": {"view": true, "create": false, "edit": false, "allocate_capital": false, "record_income": false, "export": true},
      "expenses": {"view": true, "create_branch": false, "create_project": false, "create_general": false, "approve": false, "export": true},
      "salary_sheets": {"view": true, "edit": false, "approve": false, "export": true},
      "accounting": {"view_pnl": true, "view_cashflow": true, "export_pdf": true, "export_excel": true},
      "admin": {"manage_users": false, "manage_permissions": false, "manage_hierarchy": false, "manage_plans": false, "view_audit_logs": true}
    }'::jsonb
  ),
  (
    'finance',
    'Finance',
    85,
    '{
      "dashboard": {"view_national": true, "view_zone": true, "view_region": true, "view_branch": true, "view_own": true},
      "proposals": {"view": true, "create": false, "edit": false, "approve_branch": false, "approve_region": false, "approve_zone": false, "approve_admin": false, "reject": false, "export": true},
      "investors": {"view": true, "create": false, "edit": false, "view_kyc": true, "upload_kyc": false, "export": true},
      "payouts": {"view": true, "mark_paid": true, "export": true},
      "commissions": {"view_own": true, "view_team": true, "view_all": true, "configure_rates": false, "mark_paid": true, "export": true},
      "projects": {"view": true, "create": true, "edit": true, "allocate_capital": true, "record_income": true, "export": true},
      "expenses": {"view": true, "create_branch": true, "create_project": true, "create_general": true, "approve": true, "export": true},
      "salary_sheets": {"view": true, "edit": true, "approve": true, "export": true},
      "accounting": {"view_pnl": true, "view_cashflow": true, "export_pdf": true, "export_excel": true},
      "admin": {"manage_users": false, "manage_permissions": false, "manage_hierarchy": false, "manage_plans": false, "view_audit_logs": true}
    }'::jsonb
  ),
  (
    'hr',
    'HR',
    75,
    '{
      "dashboard": {"view_national": true, "view_zone": false, "view_region": false, "view_branch": false, "view_own": true},
      "proposals": {"view": false, "create": false, "edit": false, "approve_branch": false, "approve_region": false, "approve_zone": false, "approve_admin": false, "reject": false, "export": false},
      "investors": {"view": false, "create": false, "edit": false, "view_kyc": false, "upload_kyc": false, "export": false},
      "payouts": {"view": false, "mark_paid": false, "export": false},
      "commissions": {"view_own": true, "view_team": true, "view_all": true, "configure_rates": false, "mark_paid": false, "export": true},
      "projects": {"view": false, "create": false, "edit": false, "allocate_capital": false, "record_income": false, "export": false},
      "expenses": {"view": false, "create_branch": false, "create_project": false, "create_general": false, "approve": false, "export": false},
      "salary_sheets": {"view": true, "edit": true, "approve": true, "export": true},
      "accounting": {"view_pnl": false, "view_cashflow": false, "export_pdf": false, "export_excel": false},
      "admin": {"manage_users": false, "manage_permissions": false, "manage_hierarchy": false, "manage_plans": false, "view_audit_logs": false}
    }'::jsonb
  ),
  (
    'zonal_manager',
    'Zonal Manager',
    70,
    '{
      "dashboard": {"view_national": false, "view_zone": true, "view_region": true, "view_branch": true, "view_own": true},
      "proposals": {"view": true, "create": true, "edit": false, "approve_branch": false, "approve_region": false, "approve_zone": false, "approve_admin": false, "reject": false, "export": false},
      "investors": {"view": true, "create": true, "edit": false, "view_kyc": true, "upload_kyc": true, "export": false},
      "payouts": {"view": true, "mark_paid": false, "export": false},
      "commissions": {"view_own": true, "view_team": true, "view_all": false, "configure_rates": false, "mark_paid": false, "export": false},
      "projects": {"view": false, "create": false, "edit": false, "allocate_capital": false, "record_income": false, "export": false},
      "expenses": {"view": true, "create_branch": true, "create_project": false, "create_general": false, "approve": false, "export": false},
      "salary_sheets": {"view": false, "edit": false, "approve": false, "export": false},
      "accounting": {"view_pnl": false, "view_cashflow": false, "export_pdf": false, "export_excel": false},
      "admin": {"manage_users": false, "manage_permissions": false, "manage_hierarchy": false, "manage_plans": false, "view_audit_logs": false}
    }'::jsonb
  ),
  (
    'regional_manager',
    'Regional Manager',
    50,
    '{
      "dashboard": {"view_national": false, "view_zone": false, "view_region": true, "view_branch": true, "view_own": true},
      "proposals": {"view": true, "create": true, "edit": false, "approve_branch": false, "approve_region": false, "approve_zone": false, "approve_admin": false, "reject": false, "export": false},
      "investors": {"view": true, "create": true, "edit": false, "view_kyc": true, "upload_kyc": true, "export": false},
      "payouts": {"view": true, "mark_paid": false, "export": false},
      "commissions": {"view_own": true, "view_team": true, "view_all": false, "configure_rates": false, "mark_paid": false, "export": false},
      "projects": {"view": false, "create": false, "edit": false, "allocate_capital": false, "record_income": false, "export": false},
      "expenses": {"view": true, "create_branch": true, "create_project": false, "create_general": false, "approve": false, "export": false},
      "salary_sheets": {"view": false, "edit": false, "approve": false, "export": false},
      "accounting": {"view_pnl": false, "view_cashflow": false, "export_pdf": false, "export_excel": false},
      "admin": {"manage_users": false, "manage_permissions": false, "manage_hierarchy": false, "manage_plans": false, "view_audit_logs": false}
    }'::jsonb
  ),
  (
    'branch_manager',
    'Branch Manager',
    30,
    '{
      "dashboard": {"view_national": false, "view_zone": false, "view_region": false, "view_branch": true, "view_own": true},
      "proposals": {"view": true, "create": true, "edit": true, "approve_branch": false, "approve_region": false, "approve_zone": false, "approve_admin": false, "reject": false, "export": false},
      "investors": {"view": true, "create": true, "edit": true, "view_kyc": true, "upload_kyc": true, "export": false},
      "payouts": {"view": true, "mark_paid": false, "export": false},
      "commissions": {"view_own": true, "view_team": true, "view_all": false, "configure_rates": false, "mark_paid": false, "export": false},
      "projects": {"view": false, "create": false, "edit": false, "allocate_capital": false, "record_income": false, "export": false},
      "expenses": {"view": true, "create_branch": true, "create_project": false, "create_general": false, "approve": false, "export": false},
      "salary_sheets": {"view": false, "edit": false, "approve": false, "export": false},
      "accounting": {"view_pnl": false, "view_cashflow": false, "export_pdf": false, "export_excel": false},
      "admin": {"manage_users": false, "manage_permissions": false, "manage_hierarchy": false, "manage_plans": false, "view_audit_logs": false}
    }'::jsonb
  ),
  (
    'bdo',
    'Business Development Officer',
    10,
    '{
      "dashboard": {"view_national": false, "view_zone": false, "view_region": false, "view_branch": false, "view_own": true},
      "proposals": {"view": true, "create": true, "edit": true, "approve_branch": false, "approve_region": false, "approve_zone": false, "approve_admin": false, "reject": false, "export": false},
      "investors": {"view": true, "create": true, "edit": true, "view_kyc": true, "upload_kyc": true, "export": false},
      "payouts": {"view": true, "mark_paid": false, "export": false},
      "commissions": {"view_own": true, "view_team": false, "view_all": false, "configure_rates": false, "mark_paid": false, "export": false},
      "projects": {"view": false, "create": false, "edit": false, "allocate_capital": false, "record_income": false, "export": false},
      "expenses": {"view": false, "create_branch": false, "create_project": false, "create_general": false, "approve": false, "export": false},
      "salary_sheets": {"view": false, "edit": false, "approve": false, "export": false},
      "accounting": {"view_pnl": false, "view_cashflow": false, "export_pdf": false, "export_excel": false},
      "admin": {"manage_users": false, "manage_permissions": false, "manage_hierarchy": false, "manage_plans": false, "view_audit_logs": false}
    }'::jsonb
  )
ON CONFLICT (role) DO UPDATE
SET
  label = EXCLUDED.label,
  hierarchy_level = EXCLUDED.hierarchy_level,
  permissions = CASE
    WHEN role_templates.role IN ('management', 'finance', 'hr', 'super_admin') THEN EXCLUDED.permissions
    ELSE jsonb_set(
      COALESCE(role_templates.permissions, EXCLUDED.permissions),
      '{salary_sheets}',
      COALESCE(role_templates.permissions->'salary_sheets', EXCLUDED.permissions->'salary_sheets', '{"view": false, "edit": false, "approve": false, "export": false}'::jsonb),
      true
    )
  END;

-- 2. Effective Permission & Global Office Scope Helpers for RLS
CREATE OR REPLACE FUNCTION public.has_app_permission(
  p_module TEXT,
  p_action TEXT
)
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_me public.user_profiles%ROWTYPE;
  v_tpl JSONB;
  v_custom JSONB;
  v_val TEXT;
BEGIN
  SELECT * INTO v_me FROM public.user_profiles WHERE id = auth.uid();
  IF NOT FOUND OR NOT v_me.is_active THEN
    RETURN false;
  END IF;
  IF v_me.role = 'super_admin' THEN
    RETURN true;
  END IF;

  SELECT permissions INTO v_tpl FROM public.role_templates WHERE role = v_me.role;
  v_custom := COALESCE(v_me.custom_permissions, '{}'::jsonb);

  IF v_custom ? p_module AND (v_custom->p_module) ? p_action THEN
    v_val := (v_custom->p_module)->>p_action;
    RETURN v_val = 'true';
  END IF;

  IF v_tpl IS NOT NULL AND v_tpl ? p_module AND (v_tpl->p_module) ? p_action THEN
    v_val := (v_tpl->p_module)->>p_action;
    RETURN v_val = 'true';
  END IF;

  RETURN false;
END;
$$;

CREATE OR REPLACE FUNCTION public.is_global_office_role()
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
  IF v_me.role IN ('super_admin', 'management', 'finance', 'hr') THEN
    RETURN true;
  END IF;
  RETURN public.has_app_permission('dashboard', 'view_national')
    OR public.has_app_permission('proposals', 'approve_admin')
    OR public.has_app_permission('accounting', 'view_pnl')
    OR public.has_app_permission('accounting', 'view_cashflow');
END;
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
  IF public.is_global_office_role() THEN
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

-- 3. Update RLS Policies to respect new office roles & Admin-granted custom permissions
DROP POLICY IF EXISTS "read_profiles" ON public.user_profiles;
CREATE POLICY "read_profiles" ON public.user_profiles FOR SELECT TO authenticated
  USING (
    id = auth.uid()
    OR public.has_app_permission('admin', 'manage_users')
    OR public.has_app_permission('admin', 'manage_permissions')
    OR public.has_app_permission('admin', 'manage_hierarchy')
    OR public.has_app_permission('salary_sheets', 'view')
    OR public.has_app_permission('commissions', 'view_all')
    OR public.can_view_hierarchy(zone_id, region_id, branch_id, id)
  );

DROP POLICY IF EXISTS "admin_profiles" ON public.user_profiles;
CREATE POLICY "admin_profiles" ON public.user_profiles FOR ALL TO authenticated
  USING (
    public.is_super_admin()
    OR public.has_app_permission('admin', 'manage_users')
    OR public.has_app_permission('admin', 'manage_permissions')
  )
  WITH CHECK (
    public.is_super_admin()
    OR public.has_app_permission('admin', 'manage_users')
    OR public.has_app_permission('admin', 'manage_permissions')
  );

DROP POLICY IF EXISTS "select_investors" ON public.investors;
CREATE POLICY "select_investors" ON public.investors FOR SELECT TO authenticated
  USING (
    public.is_global_office_role()
    OR created_by = auth.uid()
    OR assigned_bdo_id = auth.uid()
    OR EXISTS (
      SELECT 1 FROM public.branches b
      JOIN public.regions r ON r.id = b.region_id
      WHERE b.id = investors.branch_id
        AND public.can_view_hierarchy(r.zone_id, r.id, b.id, investors.assigned_bdo_id)
    )
  );

DROP POLICY IF EXISTS "update_investors" ON public.investors;
CREATE POLICY "update_investors" ON public.investors FOR UPDATE TO authenticated
  USING (
    public.is_super_admin()
    OR public.has_app_permission('investors', 'edit')
    OR created_by = auth.uid()
    OR assigned_bdo_id = auth.uid()
  );

DROP POLICY IF EXISTS "select_investor_docs" ON public.investor_documents;
CREATE POLICY "select_investor_docs" ON public.investor_documents FOR SELECT TO authenticated
  USING (
    public.is_global_office_role()
    OR uploaded_by = auth.uid()
    OR EXISTS (SELECT 1 FROM public.investors i WHERE i.id = investor_documents.investor_id)
  );

DROP POLICY IF EXISTS "update_proposals" ON public.proposals;
CREATE POLICY "update_proposals" ON public.proposals FOR UPDATE TO authenticated
  USING (
    public.has_app_permission('proposals', 'approve_admin')
    OR public.can_view_hierarchy(zone_id, region_id, branch_id, COALESCE(bdo_id, submitted_by))
  );

DROP POLICY IF EXISTS "admin_payouts" ON public.investor_payouts;
CREATE POLICY "admin_payouts" ON public.investor_payouts FOR ALL TO authenticated
  USING (public.is_super_admin() OR public.has_app_permission('payouts', 'mark_paid'))
  WITH CHECK (public.is_super_admin() OR public.has_app_permission('payouts', 'mark_paid'));

DROP POLICY IF EXISTS "select_commissions" ON public.commissions;
CREATE POLICY "select_commissions" ON public.commissions FOR SELECT TO authenticated
  USING (
    public.is_global_office_role()
    OR public.has_app_permission('commissions', 'view_all')
    OR public.has_app_permission('salary_sheets', 'view')
    OR staff_id = auth.uid()
    OR EXISTS (SELECT 1 FROM public.proposals p WHERE p.id = commissions.proposal_id)
  );

DROP POLICY IF EXISTS "admin_commissions" ON public.commissions;
CREATE POLICY "admin_commissions" ON public.commissions FOR ALL TO authenticated
  USING (public.is_super_admin() OR public.has_app_permission('commissions', 'mark_paid'))
  WITH CHECK (public.is_super_admin() OR public.has_app_permission('commissions', 'mark_paid'));

DROP POLICY IF EXISTS "admin_projects" ON public.projects;
CREATE POLICY "admin_projects" ON public.projects FOR ALL TO authenticated
  USING (
    public.is_super_admin()
    OR public.has_app_permission('projects', 'create')
    OR public.has_app_permission('projects', 'edit')
    OR public.has_app_permission('projects', 'allocate_capital')
  )
  WITH CHECK (
    public.is_super_admin()
    OR public.has_app_permission('projects', 'create')
    OR public.has_app_permission('projects', 'edit')
    OR public.has_app_permission('projects', 'allocate_capital')
  );

DROP POLICY IF EXISTS "admin_allocations" ON public.project_allocations;
CREATE POLICY "admin_allocations" ON public.project_allocations FOR ALL TO authenticated
  USING (public.is_super_admin() OR public.has_app_permission('projects', 'allocate_capital'))
  WITH CHECK (public.is_super_admin() OR public.has_app_permission('projects', 'allocate_capital'));

DROP POLICY IF EXISTS "admin_revenues" ON public.project_revenues;
CREATE POLICY "admin_revenues" ON public.project_revenues FOR ALL TO authenticated
  USING (public.is_super_admin() OR public.has_app_permission('projects', 'record_income'))
  WITH CHECK (public.is_super_admin() OR public.has_app_permission('projects', 'record_income'));

DROP POLICY IF EXISTS "select_expenses" ON public.expenses;
CREATE POLICY "select_expenses" ON public.expenses FOR SELECT TO authenticated
  USING (
    public.is_global_office_role()
    OR public.has_app_permission('expenses', 'approve')
    OR public.has_app_permission('expenses', 'create_general')
    OR submitted_by = auth.uid()
    OR (scope = 'branch' AND EXISTS (
      SELECT 1 FROM public.branches b JOIN public.regions r ON r.id = b.region_id
      WHERE b.id = expenses.branch_id AND public.can_view_hierarchy(r.zone_id, r.id, b.id, expenses.submitted_by)
    ))
  );

DROP POLICY IF EXISTS "insert_expenses" ON public.expenses;
CREATE POLICY "insert_expenses" ON public.expenses FOR INSERT TO authenticated
  WITH CHECK (
    submitted_by = auth.uid()
    OR public.is_super_admin()
    OR public.has_app_permission('expenses', 'create_general')
    OR public.has_app_permission('expenses', 'create_project')
    OR public.has_app_permission('expenses', 'create_branch')
  );

DROP POLICY IF EXISTS "admin_expenses" ON public.expenses;
CREATE POLICY "admin_expenses" ON public.expenses FOR UPDATE TO authenticated
  USING (public.is_super_admin() OR public.has_app_permission('expenses', 'approve'));

DROP POLICY IF EXISTS "select_audit" ON public.audit_logs;
CREATE POLICY "select_audit" ON public.audit_logs FOR SELECT TO authenticated
  USING (public.is_super_admin() OR public.has_app_permission('admin', 'view_audit_logs'));
