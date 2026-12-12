/**
 * Usage API.
 *
 * The endpoint aggregates the `usage_events` of the caller: ids and numbers
 * only. The test proves that the numbers are right, that a refusal counts as
 * a refusal, and that another user's events stay invisible (R2).
 */
import 'dotenv/config'
import type { Server } from 'node:http'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { createApp } from '../src/app.js'

const url = process.env.SUPABASE_URL
const key =
  process.env.SUPABASE_PUBLISHABLE_KEY ?? process.env.SUPABASE_ANON_KEY
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY
const configured = Boolean(url && key && serviceKey)

const PASSWORD = 'test-pass-123456'

let server: Server
let base: string
let admin: SupabaseClient
let token: string
let otherToken: string
let userId: string
let otherUserId: string

async function signUp(email: string): Promise<string> {
  const { data, error } = await admin.auth.admin.createUser({
    email,
    password: PASSWORD,
    email_confirm: true,
  })
  if (error || !data.user)
    throw new Error(`createUser failed: ${error?.message}`)
  return data.user.id
}

async function signIn(email: string): Promise<string> {
  const anon = createClient(url!, key!, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
  const { data, error } = await anon.auth.signInWithPassword({
    email,
    password: PASSWORD,
  })
  if (error || !data.session)
    throw new Error(`signIn failed: ${error?.message}`)
  return data.session.access_token
}

describe.skipIf(!configured)('usage API', () => {
  beforeAll(async () => {
    const app = createApp()
    await new Promise<void>((resolve) => {
      server = app.listen(0, () => resolve())
    })
    const address = server.address()
    if (!address || typeof address === 'string') throw new Error('no port')
    base = `http://127.0.0.1:${address.port}`

    admin = createClient(url!, serviceKey!, {
      auth: { persistSession: false, autoRefreshToken: false },
    })

    const email = `usage-${Date.now()}@example.com`
    userId = await signUp(email)
    token = await signIn(email)

    const otherEmail = `usage-other-${Date.now()}@example.com`
    otherUserId = await signUp(otherEmail)
    otherToken = await signIn(otherEmail)

    await admin.from('usage_events').insert([
      {
        user_id: userId,
        kind: 'chat',
        model_id: 'gemini-test',
        input_tokens: 100,
        output_tokens: 40,
        latency_ms: 1200,
        status: 'ok',
      },
      {
        user_id: userId,
        kind: 'chat',
        model_id: 'gemini-test',
        input_tokens: 10,
        output_tokens: 0,
        status: 'refused',
      },
      {
        user_id: userId,
        kind: 'embed',
        model_id: 'gemini-embedding',
        input_tokens: 5,
        output_tokens: 0,
        status: 'ok',
      },
    ])

    // An event of another user — it must never show up in the totals.
    await admin.from('usage_events').insert({
      user_id: otherUserId,
      kind: 'chat',
      model_id: 'gemini-other',
      input_tokens: 9999,
      output_tokens: 9999,
      status: 'ok',
    })
  })

  afterAll(async () => {
    if (server)
      await new Promise<void>((resolve) => server.close(() => resolve()))
    if (admin && userId) await admin.auth.admin.deleteUser(userId)
    if (admin && otherUserId) await admin.auth.admin.deleteUser(otherUserId)
  })

  it('rejects anonymous callers', async () => {
    const res = await fetch(`${base}/api/v1/usage`)
    expect(res.status).toBe(401)
  })

  it('aggregates the events of the caller', async () => {
    const res = await fetch(`${base}/api/v1/usage`, {
      headers: { Authorization: `Bearer ${token}` },
    })
    expect(res.status).toBe(200)
    const body = (await res.json()) as {
      totals: {
        events: number
        inputTokens: number
        outputTokens: number
        refused: number
      }
      days: { date: string; events: number }[]
      models: { modelId: string; events: number }[]
      dailyLimit: number
    }

    expect(body.totals.events).toBe(3)
    expect(body.totals.inputTokens).toBe(115)
    expect(body.totals.outputTokens).toBe(40)
    expect(body.totals.refused).toBe(1)
    expect(body.days.length).toBeGreaterThan(0)
    expect(body.models.map((model) => model.modelId)).toContain('gemini-test')
    expect(body.dailyLimit).toBeGreaterThan(0)
  })

  it('never shows the events of another user', async () => {
    const res = await fetch(`${base}/api/v1/usage`, {
      headers: { Authorization: `Bearer ${otherToken}` },
    })
    const body = (await res.json()) as {
      totals: { events: number; inputTokens: number }
      models: { modelId: string }[]
    }
    expect(body.totals.events).toBe(1)
    expect(body.totals.inputTokens).toBe(9999)
    expect(body.models.map((model) => model.modelId)).not.toContain(
      'gemini-test',
    )
  })

  it('stores no content in the usage events', async () => {
    const { data } = await admin
      .from('usage_events')
      .select('*')
      .eq('user_id', userId)
      .limit(1)
      .single()
    const columns = Object.keys(data ?? {})
    expect(columns).not.toContain('prompt')
    expect(columns).not.toContain('content')
    expect(columns).not.toContain('text')
    expect(columns).not.toContain('answer')
  })
})
