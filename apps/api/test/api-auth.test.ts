/**
 * API auth chain: every /api/v1 request must carry a verified Supabase JWT,
 * and the handler must see the verified user id (never client-supplied data).
 */
import 'dotenv/config'
import type { Server } from 'node:http'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createClient } from '@supabase/supabase-js'
import { createApp } from '../src/app.js'

const url = process.env.SUPABASE_URL
const key =
  process.env.SUPABASE_PUBLISHABLE_KEY ?? process.env.SUPABASE_ANON_KEY
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY
const configured = Boolean(url && key && serviceKey)

const EMAIL = `api-auth-${Date.now()}@example.com`
const PASSWORD = 'test-pass-123456'

let server: Server
let base: string
let userId: string
let accessToken: string

describe.skipIf(!configured)('API auth middleware', () => {
  beforeAll(async () => {
    const app = createApp()
    await new Promise<void>((resolve) => {
      server = app.listen(0, () => resolve())
    })
    const address = server.address()
    if (!address || typeof address === 'string') throw new Error('no port')
    base = `http://127.0.0.1:${address.port}`

    const admin = createClient(url!, serviceKey!, {
      auth: { persistSession: false, autoRefreshToken: false },
    })
    const { data, error } = await admin.auth.admin.createUser({
      email: EMAIL,
      password: PASSWORD,
      email_confirm: true,
    })
    if (error || !data.user) {
      throw new Error(`createUser failed: ${error?.message}`)
    }
    userId = data.user.id

    const anon = createClient(url!, key!, {
      auth: { persistSession: false, autoRefreshToken: false },
    })
    const { data: session, error: signInError } =
      await anon.auth.signInWithPassword({ email: EMAIL, password: PASSWORD })
    if (signInError || !session) {
      throw new Error(`signIn failed: ${signInError?.message}`)
    }
    accessToken = session.session.access_token
  })

  afterAll(async () => {
    if (server)
      await new Promise<void>((resolve) => server.close(() => resolve()))
    if (configured && userId) {
      const admin = createClient(url!, serviceKey!, {
        auth: { persistSession: false, autoRefreshToken: false },
      })
      await admin.auth.admin.deleteUser(userId)
    }
  })

  it('rejects requests without a token', async () => {
    const res = await fetch(`${base}/api/v1/me`)
    expect(res.status).toBe(401)
  })

  it('rejects garbage tokens', async () => {
    const res = await fetch(`${base}/api/v1/me`, {
      headers: { Authorization: 'Bearer not-a-jwt' },
    })
    expect(res.status).toBe(401)
  })

  it('accepts a verified token and returns the verified user id', async () => {
    const res = await fetch(`${base}/api/v1/me`, {
      headers: { Authorization: `Bearer ${accessToken}` },
    })
    const body = (await res.json()) as { userId: string }
    expect(body.userId).toBe(userId)
  })

  it('404s unknown routes as JSON', async () => {
    const res = await fetch(`${base}/api/v1/nope`)
    expect(res.status).toBe(404)
  })
})
