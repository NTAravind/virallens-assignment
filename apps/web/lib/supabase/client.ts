'use client'

import { createBrowserClient } from '@supabase/ssr'

/**
 * Browser-side Supabase client (singleton). Safe to call from any Client
 * Component; it reads the session from cookies written by the proxy.
 */
export function createClient() {
  return createBrowserClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
  )
}
