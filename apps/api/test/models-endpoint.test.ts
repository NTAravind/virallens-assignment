/**
 * GET /api/v1/models end-to-end: verified JWT -> server-side provider fetch
 * -> validated catalog + defaults. Skipped when no Google API key is set.
 */
import 'dotenv/config'
import type { Server } from 'node:http'
import { modelsResponseSchema } from '@virallens/shared'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createClient } from '@supabase/supabase-js'
import { createApp } from '../src/app.js'

const url = process.env.SUPABASE_URL
const key =
  process.env.SUPABASE_PUBLISHABLE_KEY ?? process.env.SUPABASE_ANON_KEY
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY
const hasGoogleKey = Boolean(process.env.GOOGLE_GENERATIVE_AI_API_KEY)
const configured = Boolean(url && key && serviceKey) && hasGoogleKey

const EMAIL = `models-${Date.now()}@example.com`
const PASSWORD = 'test-pass-123456'

let server: Server
let base: string
let userId: string
let accessToken: string

describe.skipIf(!configured)('GET /api/v1/models', () => {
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
    if (error || !data.user)
      throw new Error(`createUser failed: ${error?.message}`)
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
    if (userId) {
      const admin = createClient(url!, serviceKey!, {
        auth: { persistSession: false, autoRefreshToken: false },
      })
      await admin.auth.admin.deleteUser(userId)
    }
  })

  it('rejects anonymous callers', async () => {
    const res = await fetch(`${base}/api/v1/models`)
    expect(res.status).toBe(401)
  })

  it('returns the live provider catalog and server defaults', async () => {
    const res = await fetch(`${base}/api/v1/models`, {
      headers: { Authorization: `Bearer ${accessToken}` },
    })
    expect(res.status).toBe(200)

    const payload = await res.json()
    const parsed = modelsResponseSchema.safeParse(payload)
    expect(parsed.success).toBe(true)
    if (!parsed.success) return

    expect(parsed.data.models.length).toBeGreaterThan(0)
    // Text chat models only — no TTS/image/music entries.
    expect(
      parsed.data.models.some((m) => /tts|image|lyria|transcribe/.test(m.id)),
    ).toBe(false)
    expect(parsed.data.defaults.parseModel).toBeTruthy()
    expect(parsed.data.defaults.rewriteModel).toBeTruthy()
    expect(parsed.data.defaults.chatModel).toBeTruthy()
    expect(parsed.data.defaults.embedModel).toBe(
      process.env.EMBED_MODEL ?? 'gemini-embedding-001',
    )
    // Defaults must be real catalog entries.
    const ids = new Set(parsed.data.models.map((m) => m.id))
    expect(ids.has(parsed.data.defaults.parseModel)).toBe(true)
    expect(ids.has(parsed.data.defaults.rewriteModel)).toBe(true)
    expect(ids.has(parsed.data.defaults.chatModel)).toBe(true)
    // The default chat model is one this key can actually call.
    const defaultEntry = parsed.data.models.find(
      (m) => m.id === parsed.data.defaults.chatModel,
    )
    expect(defaultEntry?.available).toBe(true)
  })

  it('serves the same catalog on a second call (cache)', async () => {
    const headers = { Authorization: `Bearer ${accessToken}` }
    const first = await (
      await fetch(`${base}/api/v1/models`, { headers })
    ).json()
    const second = await (
      await fetch(`${base}/api/v1/models`, { headers })
    ).json()
    expect(second).toEqual(first)
  })
})
