/**
 * Documents API end-to-end: upload -> rows -> list -> detail.
 *
 * The ingestion itself is covered by the chunker unit tests and by the
 * manual pipeline check; this suite covers the HTTP contract and the
 * ownership rules (R2).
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

const EMAIL = `documents-${Date.now()}@example.com`
const PASSWORD = 'test-pass-123456'

let server: Server
let base: string
let userId: string
let accessToken: string
let documentId: string

describe.skipIf(!configured)('documents API', () => {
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
    if (signInError || !session)
      throw new Error(`signIn failed: ${signInError?.message}`)
    accessToken = session.session.access_token
  })

  afterAll(async () => {
    if (server)
      await new Promise<void>((resolve) => server.close(() => resolve()))
    if (userId) {
      const admin = createClient(url!, serviceKey!, {
        auth: { persistSession: false, autoRefreshToken: false },
      })
      // Deleting the user cascades to documents, versions, chunks and jobs.
      await admin.auth.admin.deleteUser(userId)
    }
  })

  const authHeaders = (extra: Record<string, string> = {}) => ({
    Authorization: `Bearer ${accessToken}`,
    ...extra,
  })

  it('rejects anonymous callers', async () => {
    const list = await fetch(`${base}/api/v1/documents`)
    expect(list.status).toBe(401)
    const upload = await fetch(`${base}/api/v1/documents`, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain' },
      body: 'hello',
    })
    expect(upload.status).toBe(401)
  })

  it('rejects an unsupported file type', async () => {
    const res = await fetch(`${base}/api/v1/documents`, {
      method: 'POST',
      headers: authHeaders({ 'Content-Type': 'application/x-msdownload' }),
      body: 'binary-ish',
    })
    expect(res.status).toBe(415)
  })

  it('rejects an empty file', async () => {
    const res = await fetch(`${base}/api/v1/documents`, {
      method: 'POST',
      headers: authHeaders({ 'Content-Type': 'text/plain' }),
      body: '',
    })
    expect(res.status).toBe(400)
  })

  it('stores the file and creates a queued version', async () => {
    const res = await fetch(`${base}/api/v1/documents`, {
      method: 'POST',
      headers: authHeaders({
        'Content-Type': 'text/plain',
        'x-file-name': 'notes.txt',
        'x-document-title': 'Meeting Notes',
      }),
      body: 'The meeting is on 15 March 2026.',
    })
    expect(res.status).toBe(201)

    const payload = (await res.json()) as {
      document: { id: string; title: string; status: string; fileName: string }
    }
    expect(payload.document.title).toBe('Meeting Notes')
    expect(payload.document.fileName).toBe('notes.txt')
    expect(payload.document.status).toBe('queued')
    documentId = payload.document.id

    const admin = createClient(url!, serviceKey!, {
      auth: { persistSession: false, autoRefreshToken: false },
    })
    const { data: rows } = await admin
      .from('document_versions')
      .select('id, user_id, storage_path, status')
      .eq('document_id', documentId)
    expect(rows).toHaveLength(1)
    expect(rows?.[0]?.user_id).toBe(userId)
    // The file lives under the owner's folder in the private bucket.
    expect(rows?.[0]?.storage_path).toContain(userId)

    const { data: jobs } = await admin
      .from('ingestion_jobs')
      .select('id, status')
      .eq('version_id', rows?.[0]?.id ?? '')
    expect(jobs?.length).toBe(1)
    expect(jobs?.[0]?.status).toBe('queued')
  })

  it('lists the document for its owner', async () => {
    const res = await fetch(`${base}/api/v1/documents`, {
      headers: authHeaders(),
    })
    expect(res.status).toBe(200)
    const payload = (await res.json()) as {
      documents: { id: string; title: string }[]
    }
    const found = payload.documents.find((d) => d.id === documentId)
    expect(found?.title).toBe('Meeting Notes')
  })

  it('returns the document detail', async () => {
    const res = await fetch(`${base}/api/v1/documents/${documentId}`, {
      headers: authHeaders(),
    })
    expect(res.status).toBe(200)
    const payload = (await res.json()) as {
      document: { id: string; versionNumber: number }
    }
    expect(payload.document.id).toBe(documentId)
    expect(payload.document.versionNumber).toBe(1)
  })

  it('does not leak another user’s document', async () => {
    const otherEmail = `documents-other-${Date.now()}@example.com`
    const admin = createClient(url!, serviceKey!, {
      auth: { persistSession: false, autoRefreshToken: false },
    })
    const { data: otherUser } = await admin.auth.admin.createUser({
      email: otherEmail,
      password: PASSWORD,
      email_confirm: true,
    })
    const anon = createClient(url!, key!, {
      auth: { persistSession: false, autoRefreshToken: false },
    })
    const { data: session, error: signInError } =
      await anon.auth.signInWithPassword({
        email: otherEmail,
        password: PASSWORD,
      })
    if (signInError || !session)
      throw new Error(`signIn failed: ${signInError?.message}`)

    const res = await fetch(`${base}/api/v1/documents/${documentId}`, {
      headers: { Authorization: `Bearer ${session.session.access_token}` },
    })
    // RLS hides the row, so the API answers 404 — not 403 (no existence leak).
    expect(res.status).toBe(404)

    if (otherUser?.user) await admin.auth.admin.deleteUser(otherUser.user.id)
  })

  it('answers 404 for an unknown document', async () => {
    const res = await fetch(
      `${base}/api/v1/documents/00000000-0000-4000-8000-000000000000`,
      { headers: authHeaders() },
    )
    expect(res.status).toBe(404)
  })
})
