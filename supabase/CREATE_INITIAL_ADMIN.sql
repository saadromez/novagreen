DO $$
DECLARE v_id UUID := gen_random_uuid();
BEGIN
  IF NOT EXISTS (SELECT 1 FROM auth.users WHERE email = 'admin@novafresh.lk') THEN
    INSERT INTO auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at, confirmation_token, email_change, email_change_token_new, recovery_token)
    VALUES ('00000000-0000-0000-0000-000000000000', v_id, 'authenticated', 'authenticated', 'admin@novafresh.lk', crypt('Admin@2026!', gen_salt('bf')), NOW(), '{"provider":"email","providers":["email"]}'::jsonb, '{"full_name":"Super Admin","role":"super_admin"}'::jsonb, NOW(), NOW(), '', '', '', '');
    INSERT INTO auth.identities (id, user_id, provider_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
    VALUES (gen_random_uuid(), v_id, v_id::text, jsonb_build_object('sub', v_id::text, 'email', 'admin@novafresh.lk'), 'email', NOW(), NOW(), NOW());
  END IF;
  UPDATE public.user_profiles SET role = 'super_admin', is_active = true WHERE email = 'admin@novafresh.lk';
END $$;
