import { createClient } from '@supabase/supabase-js';
import { tell } from './tell';

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || '';
const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || '';

// Google sends you back here with the login inside the link. That only counts right after the
// button was pressed. Otherwise a link from a stranger could sign you into the stranger's account.
const SIGNING_IN = 'rf_signing_in';
const inBrowser = typeof window !== 'undefined';
const comesFromGoogle = inBrowser && sessionStorage.getItem(SIGNING_IN) !== null;
if (inBrowser) sessionStorage.removeItem(SIGNING_IN);

export const supabase = supabaseUrl && supabaseAnonKey
  ? createClient(supabaseUrl, supabaseAnonKey, {
      auth: {
        autoRefreshToken: true,
        persistSession: true,
        detectSessionInUrl: comesFromGoogle,
      },
      global: { fetch: askDatabase },
    })
  : null;

export function signInWithGoogle() {
  sessionStorage.setItem(SIGNING_IN, '1');
  return supabase.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: window.location.origin } });
}

/** Shows in the black window when the database or the login has a problem. */
async function askDatabase(address, options) {
  const what = `${options?.method || "GET"} ${new URL(address?.url || address).pathname.replace(/^\/rest\/v1\//, "")}`;
  const res = await fetch(address, options).catch((err) => { tell("Database", `${what}: no answer. ${err.message}`, "bad"); throw err; });
  if (!res.ok) res.clone().text().then((text) => tell("Database", `${what}: ${res.status} ${text}`, "bad"), () => {});
  return res;
}

// Clear any stale/corrupted auth data on load to prevent 429 retry loops
if (inBrowser && supabase) {
  const storageKey = `sb-${new URL(supabaseUrl).hostname.split('.')[0]}-auth-token`;
  try {
    const stored = localStorage.getItem(storageKey);
    if (stored) {
      const parsed = JSON.parse(stored);
      // A login lasts one hour and then renews itself. Only clear one that cannot
      // renew any more, so Supabase doesn't keep retrying.
      const hoursOver = (Date.now() - parsed?.expires_at * 1000) / 36e5;
      if (parsed?.expires_at && (hoursOver > 24 * 30 || (hoursOver > 0 && !parsed.refresh_token))) {
        localStorage.removeItem(storageKey);
        console.log('[RankFlow] Cleared expired auth token');
      }
    }
  } catch {
    // Corrupted data — nuke it
    localStorage.removeItem(storageKey);
  }
}
