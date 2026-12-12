import { createServerClient } from '@supabase/ssr'
import { NextResponse, type NextRequest } from 'next/server'

const PROTECTED_PREFIXES = ['/chat', '/documents', '/usage']
const AUTH_PAGES = ['/login', '/signup']

/**
 * Next.js 16 Proxy (formerly middleware). Runs before every matched route:
 *
 * 1. Creates a server client bound to this request's cookies.
 * 2. Calls `supabase.auth.getClaims()` — this VERIFIES the JWT signature and
 *    refreshes the session when it is close to expiry, writing the new cookies
 *    onto both the request (so Server Components see them) and the response.
 *    Never use getSession() here: it trusts the raw cookie.
 * 3. Redirects unauthenticated users away from protected pages and signed-in
 *    users away from /login and /signup.
 */
export async function proxy(request: NextRequest) {
  let supabaseResponse = NextResponse.next({ request })

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll()
        },
        setAll(cookiesToSet, headers) {
          cookiesToSet.forEach(({ name, value }) =>
            request.cookies.set(name, value),
          )
          supabaseResponse = NextResponse.next({ request })
          cookiesToSet.forEach(({ name, value, options }) =>
            supabaseResponse.cookies.set(name, value, options),
          )
          // Auth cookies must never be served from a shared cache.
          for (const [key, value] of Object.entries(headers)) {
            supabaseResponse.headers.set(key, value)
          }
        },
      },
    },
  )

  // Do not run code between client creation and getClaims().
  const { data, error } = await supabase.auth.getClaims()
  const signedIn = !error && Boolean(data?.claims?.sub)

  const path = request.nextUrl.pathname
  const isProtected = PROTECTED_PREFIXES.some(
    (p) => path === p || path.startsWith(`${p}/`),
  )
  const isAuthPage = AUTH_PAGES.includes(path)

  if (isProtected && !signedIn) {
    return withSession(
      NextResponse.redirect(
        new URL(`/login?next=${encodeURIComponent(path)}`, request.url),
      ),
      supabaseResponse,
    )
  }

  if (isAuthPage && signedIn) {
    return withSession(
      NextResponse.redirect(new URL('/chat', request.url)),
      supabaseResponse,
    )
  }

  return supabaseResponse
}

/** Carry refreshed cookies + no-cache headers onto a redirect response. */
function withSession(response: NextResponse, session: NextResponse) {
  for (const cookie of session.cookies.getAll()) {
    response.cookies.set(cookie)
  }
  for (const header of ['cache-control', 'expires', 'pragma']) {
    const value = session.headers.get(header)
    if (value) response.headers.set(header, value)
  }
  return response
}

export const config = {
  matcher: [
    // Skip static assets and Next internals.
    '/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)',
  ],
}
