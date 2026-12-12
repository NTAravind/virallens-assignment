/**
 * Retry a failed ingestion.
 *
 * The retry re-queues the **same version** — the file is already in Storage,
 * so no new version and no upload. The test drives the real HTTP endpoint
 * and checks that the old job is closed, a new one is queued, and that a
 * version that is not failed cannot be retried.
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
let user: SupabaseClient
let userId: string
let accessToken: string
let documentId: string
let versionId: string
let failedJobId: string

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

async function signInAs(email: string): Promise<SupabaseClient> {
  const client = createClient(url!, key!, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
  const { data, error } = await client.auth.signInWithPassword({
    email,
    password: PASSWORD,
  })
  if (error || !data.session)
    throw new Error(`signIn failed: ${error?.message}`)
  return createClient(url!, key!, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: {
      headers: { Authorization: `Bearer ${data.session.access_token}` },
    },
  })
}

/** The access token of a user (for the HTTP calls). */
async function signInToken(email: string): Promise<string> {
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

describe.skipIf(!configured)('retry a failed document', () => {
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

    const email = `retry-${Date.now()}@example.com`
    userId = await signUp(email)
    user = await signInAs(email)

    const anon = createClient(url!, key!, {
      auth: { persistSession: false, autoRefreshToken: false },
    })
    const { data: session, error: signInError } =
      await anon.auth.signInWithPassword({
        email,
        password: PASSWORD,
      })
    if (signInError || !session)
      throw new Error(`signIn failed: ${signInError?.message}`)
    accessToken = session.session.access_token
    const { data: document } = await user
      .from('documents')
      .insert({ user_id: userId, title: 'Broken document' })
      .select('id')
      .single()
    if (!document) throw new Error('document insert failed')
    documentId = document.id

    const { data: version } = await user
      .from('document_versions')
      .insert({
        document_id: documentId,
        user_id: userId,
        version_number: 1,
        file_name: 'broken.pdf',
        mime_type: 'application/pdf',
        size_bytes: 10,
        storage_path: `${userId}/${documentId}/broken.pdf`,
        status: 'failed',
        progress: 40,
        error: 'the parser gave up',
      })
      .select('id')
      .single()
    if (!version) throw new Error('version insert failed')
    versionId = version.id

    const { data: job } = await user
      .from('ingestion_jobs')
      .insert({
        version_id: versionId,
        user_id: userId,
        status: 'failed',
        attempts: 3,
        last_error: 'the parser gave up',
      })
      .select('id')
      .single()
    if (!job) throw new Error('job insert failed')
    failedJobId = job.id
  })

  afterAll(async () => {
    if (server)
      await new Promise<void>((resolve) => server.close(() => resolve()))
    if (admin && userId) await admin.auth.admin.deleteUser(userId)
  })

  it('rejects anonymous callers', async () => {
    const res = await fetch(`${base}/api/v1/documents/${documentId}/retry`, {
      method: 'POST',
    })
    expect(res.status).toBe(401)
  })

  it('re-queues the failed version and queues a new job', async () => {
    const res = await fetch(`${base}/api/v1/documents/${documentId}/retry`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${accessToken}` },
    })
    expect(res.status).toBe(202)

    const body = (await res.json()) as {
      document: { status: string; versionNumber: number; error: string | null }
    }
    expect(body.document.status).toBe('queued')
    expect(body.document.versionNumber).toBe(1)
    expect(body.document.error).toBeNull()

    const { data: version } = await admin
      .from('document_versions')
      .select('status, progress, error')
      .eq('id', versionId)
      .single()
    expect(version?.status).toBe('queued')
    expect(version?.progress).toBe(0)
    expect(version?.error).toBeNull()

    const { data: jobs } = await admin
      .from('ingestion_jobs')
      .select('id, status')
      .eq('version_id', versionId)
      .order('created_at', { ascending: true })
    expect(jobs).toHaveLength(2)
    // The old job is closed, the new one waits for the worker.
    expect(jobs?.find((job) => job.id === failedJobId)?.status).toBe('failed')
    expect(jobs?.filter((job) => job.status === 'queued')).toHaveLength(1)
  })

  it('refuses to retry a version that is not failed', async () => {
    const res = await fetch(`${base}/api/v1/documents/${documentId}/retry`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${accessToken}` },
    })
    expect(res.status).toBe(409)
  })

  it('answers 404 for a document of another user', async () => {
    const otherEmail = `retry-other-${Date.now()}@example.com`
    const otherId = await signUp(otherEmail)
    const otherToken = await signInToken(otherEmail)

    const res = await fetch(`${base}/api/v1/documents/${documentId}/retry`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${otherToken}` },
    })
    expect(res.status).toBe(404)

    await admin.auth.admin.deleteUser(otherId)
  })

  it('answers 404 for a document that does not exist', async () => {
    const res = await fetch(
      `${base}/api/v1/documents/11111111-1111-4111-8111-111111111111/retry`,
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${accessToken}` },
      },
    )
    expect(res.status).toBe(404)
  })
})
