-- Allow authenticated Nova Green Zest staff (including Android mobile app users)
-- to securely upload and read signed URLs for encrypted KYC & receipt vault objects.

INSERT INTO storage.buckets (id, name, public)
VALUES ('novagreen-vault', 'novagreen-vault', false)
ON CONFLICT (id) DO NOTHING;

DROP POLICY IF EXISTS "authenticated_novagreen_vault_all" ON storage.objects;
CREATE POLICY "authenticated_novagreen_vault_all"
ON storage.objects
FOR ALL
TO authenticated
USING (bucket_id = 'novagreen-vault')
WITH CHECK (bucket_id = 'novagreen-vault');
