import 'server-only'

import { connection } from 'next/server'
import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'

export type SessionUser = {
  id: string
  email: string | null
}

/**
 * Verified session or null. `getClaims()` validates the JWT signature on
 * every call (never trust an unverified cookie), per Supabase's SSR guide.
 *
 * `await connection()` forces this read to happen at request time: the
 * session check is time-dependent (it compares token expiry against "now"),
 * so it must never be evaluated while prerendering the static shell —
 * otherwise Next reports an unstable `Date.now()` and the shell could hold a
 * value that belongs to whoever triggered the build.
 */
export async function getSessionUser(): Promise<SessionUser | null> {
  await connection()
  const supabase = await createClient()
  const { data, error } = await supabase.auth.getClaims()
  if (error || !data?.claims?.sub) return null
  return {
    id: data.claims.sub,
    email: typeof data.claims.email === 'string' ? data.claims.email : null,
  }
}

/** Like getSessionUser but redirects to /login when signed out. */
export async function requireUser(): Promise<SessionUser> {
  const user = await getSessionUser()
  if (!user) redirect('/login')
  return user
}
