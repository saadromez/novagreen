-- Run this SQL script once in Supabase SQL Editor (or via service role) to sync
-- official Nova Green Zest (Pvt) Ltd. branding and investment plans from Proposal__Final_.pdf

INSERT INTO public.system_settings (key, value)
VALUES (
  'company_profile',
  '{
    "name": "Nova Green Zest (Pvt) Ltd.",
    "reg_no": "PV 00349123",
    "address": "No.86/C/1/1, Barns Rathwaththa Mawatha, Balangoda",
    "hotline": "+94 452289814",
    "email": "info@novagreenzest.com",
    "web": "www.novagreenzest.com",
    "currency": "LKR",
    "currency_symbol": "Rs.",
    "approval_mode": "hierarchical"
  }'::jsonb
)
ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW();

INSERT INTO public.investment_plans (
  name, code, description, min_amount, max_amount,
  default_tenure_months, annual_interest_rate,
  bdo_commission_pct, bm_commission_pct, rm_commission_pct, zm_commission_pct, is_active
)
VALUES
  ('Agarwood Plan', 'NGZ-AGARWOOD', 'Long-term Agarwood cultivation investment plan with harvest return schedule.', 100000, 100000000, 36, 24.00, 9.00, 3.50, 1.50, 1.00, true),
  ('Privilege Plan 01', 'NGZ-PRIV-01', '12-month Privilege Cultivation Plan (Monthly average harvest income + principal maturity).', 300000, 50000000, 12, 30.00, 9.00, 3.50, 1.50, 1.00, true),
  ('Privilege Plan 02', 'NGZ-PRIV-02', '24-month extended Privilege Cultivation Plan with monthly or annual benefit distributions.', 250000, 75000000, 24, 24.00, 9.00, 3.50, 1.50, 1.00, true),
  ('Golden Harvest Plan', 'NGZ-GOLDEN-HARVEST', 'High-yield Golden Harvest crop cycle plan with flexible maturity & monthly payout options.', 100000, 50000000, 12, 20.00, 9.00, 3.50, 1.50, 1.00, true)
ON CONFLICT (code) DO UPDATE SET
  name = EXCLUDED.name,
  description = EXCLUDED.description,
  annual_interest_rate = EXCLUDED.annual_interest_rate,
  default_tenure_months = EXCLUDED.default_tenure_months,
  is_active = true;
