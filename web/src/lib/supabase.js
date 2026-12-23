import { createClient } from '@supabase/supabase-js';

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || '';
const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || '';

export const supabase = supabaseUrl && supabaseAnonKey
  ? createClient(supabaseUrl, supabaseAnonKey, {
      auth: {
        autoRefreshToken: true,
        persistSession: true,
        detectSessionInUrl: true,
      },
    })
  : null;

// Clear any stale/corrupted auth data on load to prevent 429 retry loops
if (typeof window !== 'undefined' && supabase) {
  const storageKey = `sb-${new URL(supabaseUrl).hostname.split('.')[0]}-auth-token`;
  try {
    const stored = localStorage.getItem(storageKey);
    if (stored) {
      const parsed = JSON.parse(stored);
      // If the token has expired, clear it so Supabase doesn't keep retrying
      if (parsed?.expires_at && parsed.expires_at * 1000 < Date.now()) {
        localStorage.removeItem(storageKey);
        console.log('[RankFlow] Cleared expired auth token');
      }
    }
  } catch {
    // Corrupted data — nuke it
    localStorage.removeItem(storageKey);
  }
}
