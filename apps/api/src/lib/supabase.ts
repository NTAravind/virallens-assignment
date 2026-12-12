import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { env } from '../env.js'

/**
 * Per-request client bound to the caller's access token (R2). Every query
 * made through it runs with the user's JWT, so PostgREST evaluates RLS as
 * that user — there is no path that queries data without a session.
 */
export function createUserClient(accessToken: string): SupabaseClient {
  return createClient(env.SUPABASE_URL, env.supabaseKey, {
    global: { headers: { Authorization: `Bearer ${accessToken}` } },
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  })
}

/**
 * Service-role client — used ONLY by the ingestion worker and admin flows
 * (R2). It bypasses RLS, so every query made with it must filter by
 * `user_id` explicitly. Never hand this client to a request handler.
 */
export function createAdminClient(): SupabaseClient {
  return createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
}
