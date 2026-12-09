-- Enable Admin DELETE permissions via RLS for direct Mobile / Client operations
-- Run this in Supabase SQL Editor. Takes effect immediately for Android & Desktop.

CREATE OR REPLACE FUNCTION public.is_app_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.user_profiles
    WHERE id = auth.uid()
      AND role IN ('super_admin', 'admin')
      AND COALESCE(is_active, true) = true
  );
$$;

-- 1. proposals
DROP POLICY IF EXISTS "admin_delete_proposals" ON public.proposals;
CREATE POLICY "admin_delete_proposals"
  ON public.proposals FOR DELETE TO authenticated
  USING (public.is_app_admin());

-- 2. investors
DROP POLICY IF EXISTS "admin_delete_investors" ON public.investors;
CREATE POLICY "admin_delete_investors"
  ON public.investors FOR DELETE TO authenticated
  USING (public.is_app_admin());

-- 3. investor_payouts
DROP POLICY IF EXISTS "admin_delete_investor_payouts" ON public.investor_payouts;
CREATE POLICY "admin_delete_investor_payouts"
  ON public.investor_payouts FOR DELETE TO authenticated
  USING (public.is_app_admin());

-- 4. commissions
DROP POLICY IF EXISTS "admin_delete_commissions" ON public.commissions;
CREATE POLICY "admin_delete_commissions"
  ON public.commissions FOR DELETE TO authenticated
  USING (public.is_app_admin());

-- 5. proposal_approvals
DROP POLICY IF EXISTS "admin_delete_proposal_approvals" ON public.proposal_approvals;
CREATE POLICY "admin_delete_proposal_approvals"
  ON public.proposal_approvals FOR DELETE TO authenticated
  USING (public.is_app_admin());

-- 6. investor_documents
DROP POLICY IF EXISTS "admin_delete_investor_documents" ON public.investor_documents;
CREATE POLICY "admin_delete_investor_documents"
  ON public.investor_documents FOR DELETE TO authenticated
  USING (public.is_app_admin());

-- 7. investor_nominees
DROP POLICY IF EXISTS "admin_delete_investor_nominees" ON public.investor_nominees;
CREATE POLICY "admin_delete_investor_nominees"
  ON public.investor_nominees FOR DELETE TO authenticated
  USING (public.is_app_admin());

-- 8. investment_plans
DROP POLICY IF EXISTS "admin_delete_investment_plans" ON public.investment_plans;
CREATE POLICY "admin_delete_investment_plans"
  ON public.investment_plans FOR DELETE TO authenticated
  USING (public.is_app_admin());

-- 9. projects, allocations, revenues
DROP POLICY IF EXISTS "admin_delete_projects" ON public.projects;
CREATE POLICY "admin_delete_projects"
  ON public.projects FOR DELETE TO authenticated
  USING (public.is_app_admin());

DROP POLICY IF EXISTS "admin_delete_project_allocations" ON public.project_allocations;
CREATE POLICY "admin_delete_project_allocations"
  ON public.project_allocations FOR DELETE TO authenticated
  USING (public.is_app_admin());

DROP POLICY IF EXISTS "admin_delete_project_revenues" ON public.project_revenues;
CREATE POLICY "admin_delete_project_revenues"
  ON public.project_revenues FOR DELETE TO authenticated
  USING (public.is_app_admin());

-- 10. expenses
DROP POLICY IF EXISTS "admin_delete_expenses" ON public.expenses;
CREATE POLICY "admin_delete_expenses"
  ON public.expenses FOR DELETE TO authenticated
  USING (public.is_app_admin());

-- 11. Admin manage system_settings (Company Profile, Contacts, Address, Agreement Maps)
DROP POLICY IF EXISTS "admin_upsert_system_settings" ON public.system_settings;
CREATE POLICY "admin_upsert_system_settings"
  ON public.system_settings FOR ALL TO authenticated
  USING (public.is_app_admin())
  WITH CHECK (public.is_app_admin());

-- 12. Admin manage user_profiles (Create, Edit, Deactivate staff from Mobile & Desktop)
DROP POLICY IF EXISTS "admin_manage_user_profiles" ON public.user_profiles;
CREATE POLICY "admin_manage_user_profiles"
  ON public.user_profiles FOR ALL TO authenticated
  USING (public.is_app_admin())
  WITH CHECK (public.is_app_admin());
