-- Multi-Nominee & Extended Investor Details Table (Supports up to 3 Nominees matching Proposal Form Section 02)
CREATE TABLE IF NOT EXISTS public.investor_nominees (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  investor_id UUID NOT NULL REFERENCES public.investors(id) ON DELETE CASCADE,
  slot_order INT NOT NULL DEFAULT 1,
  full_name TEXT NOT NULL,
  nic_or_dob TEXT,
  relationship TEXT,
  phone TEXT,
  share_pct NUMERIC(5,2) NOT NULL DEFAULT 100,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_investor_nominees_investor_id
  ON public.investor_nominees(investor_id);

ALTER TABLE public.investor_nominees ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Authenticated users can read investor nominees" ON public.investor_nominees;
CREATE POLICY "Authenticated users can read investor nominees"
  ON public.investor_nominees FOR SELECT
  TO authenticated
  USING (true);

DROP POLICY IF EXISTS "Authenticated users can insert investor nominees" ON public.investor_nominees;
CREATE POLICY "Authenticated users can insert investor nominees"
  ON public.investor_nominees FOR INSERT
  TO authenticated
  WITH CHECK (true);

DROP POLICY IF EXISTS "Authenticated users can update investor nominees" ON public.investor_nominees;
CREATE POLICY "Authenticated users can update investor nominees"
  ON public.investor_nominees FOR UPDATE
  TO authenticated
  USING (true)
  WITH CHECK (true);

DROP POLICY IF EXISTS "Authenticated users can delete investor nominees" ON public.investor_nominees;
CREATE POLICY "Authenticated users can delete investor nominees"
  ON public.investor_nominees FOR DELETE
  TO authenticated
  USING (true);

-- Backfill Row 1 from existing investors.nominee_* columns if not already present
INSERT INTO public.investor_nominees (investor_id, slot_order, full_name, nic_or_dob, relationship, phone, share_pct)
SELECT i.id, 1, i.nominee_name, i.nominee_nic, i.nominee_relationship, i.nominee_phone, 100
FROM public.investors i
WHERE i.nominee_name IS NOT NULL
  AND length(trim(i.nominee_name)) > 0
  AND NOT EXISTS (
    SELECT 1 FROM public.investor_nominees n WHERE n.investor_id = i.id AND n.slot_order = 1
  );
