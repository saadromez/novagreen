import { NextResponse } from 'next/server';
import { isSupabaseConfigured } from '@/lib/supabase';
import { authorizeB2 } from '@/lib/backblaze';

export async function GET() {
  const supabaseReady = isSupabaseConfigured();
  let b2Ready = false;
  let b2Error: string | null = null;

  try {
    if (process.env.B2_KEY_ID && process.env.B2_APP_KEY) {
      await authorizeB2();
      b2Ready = true;
    }
  } catch (err) {
    b2Error = err instanceof Error ? err.message : 'B2 connection error';
  }

  return NextResponse.json({
    ok: true,
    supabaseConfigured: supabaseReady,
    b2Configured: b2Ready,
    b2Error,
    timestamp: new Date().toISOString(),
  });
}
