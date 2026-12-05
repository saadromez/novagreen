import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import {
  resolveEffectivePermissions,
  type PermissionMatrix,
  type RoleTemplate,
  type UserProfile,
} from '@novagreen/shared';

let runtimeUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || '';
let runtimeAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || '';

export function setRuntimeSupabaseConfig(url: string, anonKey?: string) {
  if (url) runtimeUrl = url;
  if (anonKey) runtimeAnonKey = anonKey;
  browserClient = null;
}

export function isSupabaseConfigured(): boolean {
  const effectiveUrl =
    runtimeUrl ||
    (typeof window !== 'undefined' ? localStorage.getItem('novagreen_supabase_url') || '' : '');
  const effectiveKey =
    runtimeAnonKey ||
    (typeof window !== 'undefined' ? localStorage.getItem('novagreen_supabase_anon_key') || '' : '');

  return (
    Boolean(effectiveUrl) &&
    !effectiveUrl.includes('YOUR_PROJECT_ID') &&
    effectiveUrl.startsWith('https://') &&
    Boolean(effectiveKey)
  );
}

let browserClient: SupabaseClient | null = null;

export function getSupabaseBrowser(): SupabaseClient {
  if (!browserClient) {
    const lsUrl = typeof window !== 'undefined' ? localStorage.getItem('novagreen_supabase_url') || '' : '';
    const lsKey = typeof window !== 'undefined' ? localStorage.getItem('novagreen_supabase_anon_key') || '' : '';
    const effectiveUrl = !runtimeUrl.includes('YOUR_PROJECT_ID') && runtimeUrl ? runtimeUrl : lsUrl;
    const effectiveKey = runtimeAnonKey || lsKey;
    const ready =
      Boolean(effectiveUrl) &&
      !effectiveUrl.includes('YOUR_PROJECT_ID') &&
      effectiveUrl.startsWith('https://') &&
      Boolean(effectiveKey);

    browserClient = createClient(
      ready ? effectiveUrl : 'https://placeholder.supabase.co',
      effectiveKey || 'placeholder-anon-key',
      {
        auth: {
          persistSession: true,
          autoRefreshToken: true,
          storage: typeof window !== 'undefined' ? window.sessionStorage : undefined,
        },
      }
    );
  }
  return browserClient;
}

export function getSupabaseAdmin(): SupabaseClient {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL || runtimeUrl;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
  if (!url || url.includes('YOUR_PROJECT_ID') || !serviceKey) {
    throw new Error('Supabase server environment variables are not configured.');
  }
  return createClient(url, serviceKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  });
}

export interface AuthenticatedContext {
  userId: string;
  email: string;
  profile: UserProfile;
  permissions: PermissionMatrix;
  supabaseAdmin: SupabaseClient;
}

export async function authenticateApiRequest(req: Request): Promise<AuthenticatedContext | null> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL || '';
  if (!url || url.includes('YOUR_PROJECT_ID')) return null;

  const authHeader = req.headers.get('authorization') || req.headers.get('Authorization');
  if (!authHeader || !authHeader.startsWith('Bearer ')) return null;
  const token = authHeader.slice(7).trim();
  if (!token) return null;

  const supabaseAdmin = getSupabaseAdmin();
  const { data: userData, error: userErr } = await supabaseAdmin.auth.getUser(token);
  if (userErr || !userData?.user) return null;

  const { data: profile } = await supabaseAdmin
    .from('user_profiles')
    .select('*')
    .eq('id', userData.user.id)
    .single();

  if (!profile || !profile.is_active) return null;

  const { data: templates } = await supabaseAdmin.from('role_templates').select('*');
  const permissions = resolveEffectivePermissions(
    profile as UserProfile,
    (templates as RoleTemplate[]) || undefined
  );

  return {
    userId: userData.user.id,
    email: userData.user.email || profile.email,
    profile: profile as UserProfile,
    permissions,
    supabaseAdmin,
  };
}
