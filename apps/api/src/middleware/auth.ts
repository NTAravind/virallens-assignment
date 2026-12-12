import type { NextFunction, Request, Response } from 'express'
import type { SupabaseClient } from '@supabase/supabase-js'
import { createUserClient } from '../lib/supabase.js'

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      userId?: string
      accessToken?: string
      /** Per-request client carrying the caller's token (RLS applies). */
      supabase?: SupabaseClient
    }
  }
}

/**
 * Verifies the Supabase JWT on every request (R2):
 *
 * 1. Requires `Authorization: Bearer <access token>`.
 * 2. `getUser(token)` asks the Auth server to verify the token — the user id
 *    comes from a verified token, never from client-supplied data.
 * 3. Attaches the verified id and a per-request client (the same token) to
 *    `req`, so downstream queries run under the caller's RLS policies.
 */
export async function requireAuth(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  try {
    const header = req.headers.authorization
    const token =
      header && header.startsWith('Bearer ') ? header.slice(7) : null
    if (!token) {
      res.status(401).json({ error: 'unauthorized' })
      return
    }

    const supabase = createUserClient(token)
    const { data, error } = await supabase.auth.getUser(token)
    if (error || !data.user) {
      res.status(401).json({ error: 'unauthorized' })
      return
    }

    req.userId = data.user.id
    req.accessToken = token
    req.supabase = supabase
    next()
  } catch (err) {
    next(err)
  }
}

/** Narrow a request that passed `requireAuth`. */
export function auth(req: Request): {
  userId: string
  supabase: SupabaseClient
} {
  if (!req.userId || !req.supabase) {
    throw new Error('auth() called on a request that skipped requireAuth')
  }
  return { userId: req.userId, supabase: req.supabase }
}
