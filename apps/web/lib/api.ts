import { createClient } from '@/lib/supabase/client'

const API_BASE = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000'

/**
 * Calls the Express API with the caller's current access token attached.
 * The token is re-read from the auth client on every call, so a refreshed
 * session is picked up automatically.
 */
export async function apiFetch<T>(
  path: string,
  init: RequestInit = {},
): Promise<{ data: T | null; error: string | null; status: number }> {
  const supabase = createClient()
  const {
    data: { session },
  } = await supabase.auth.getSession()

  if (!session) {
    return { data: null, error: 'unauthorized', status: 401 }
  }

  const res = await fetch(`${API_BASE}${path}`, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...init.headers,
      Authorization: `Bearer ${session.access_token}`,
    },
  })

  if (!res.ok) {
    let message = `request failed (${res.status})`
    try {
      const body = (await res.json()) as { error?: string }
      if (body.error) message = body.error
    } catch {
      // non-JSON error body — keep the generic message
    }
    return { data: null, error: message, status: res.status }
  }

  return { data: (await res.json()) as T, error: null, status: res.status }
}
