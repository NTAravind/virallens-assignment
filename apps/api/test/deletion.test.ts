/**
 * R6 — hard delete with redaction.
 *
 * Runs against the real Supabase project (skipped when it is not configured).
 * The test proves that nothing of a deleted document survives: not the file,
 * not the chunks, not the embeddings, not the citations — and that the answer
 * that quoted it is redacted instead of keeping the document's text.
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

const EMAIL = `r6-${Date.now()}@example.com`
const PASSWORD = 'test-pass-123456'

const SECRET = 'The launch code is PURPLE-ELEPHANT-42.'

let server: Server
let base: string
let admin: SupabaseClient
let user: SupabaseClient
let userId: string
let accessToken: string
let documentId: string
let versionId: string
let chunkId: string
let messageId: string
let storagePath: string

async function signUp(email: string) {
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

describe.skipIf(!configured)('R6: deleting a document', () => {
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
    userId = await signUp(EMAIL)
    user = await signInAs(EMAIL)

    const anon = createClient(url!, key!, {
      auth: { persistSession: false, autoRefreshToken: false },
    })
    const { data: session, error: signInError } =
      await anon.auth.signInWithPassword({
        email: EMAIL,
        password: PASSWORD,
      })
    if (signInError || !session)
      throw new Error(`signIn failed: ${signInError?.message}`)
    accessToken = session.session.access_token

    const { data: document } = await user
      .from('documents')
      .insert({ user_id: userId, title: 'Doomed document' })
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
        file_name: 'doomed.pdf',
        mime_type: 'application/pdf',
        size_bytes: 10,
        storage_path: `${userId}/${documentId}/1.pdf`,
        status: 'ready',
      })
      .select('id')
      .single()
    if (!version) throw new Error('version insert failed')
    versionId = version.id
    storagePath = `${userId}/${documentId}/1.pdf`

    await admin.storage
      .from('documents')
      .upload(storagePath, new Blob(['doomed']))

    await admin
      .from('documents')
      .update({ current_version_id: versionId })
      .eq('id', documentId)

    const { data: chunk } = await user
      .from('chunks')
      .insert({
        version_id: versionId,
        document_id: documentId,
        user_id: userId,
        chunk_index: 0,
        content: SECRET,
        embed_text: SECRET,
        page_start: 1,
        page_end: 1,
        embedding: Array.from({ length: 768 }, () => 0.1),
      })
      .select('id')
      .single()
    if (!chunk) throw new Error('chunk insert failed')
    chunkId = chunk.id

    const { data: conversation } = await user
      .from('conversations')
      .insert({ user_id: userId, title: 'R6 thread' })
      .select('id')
      .single()
    if (!conversation) throw new Error('conversation insert failed')

    const { data: message } = await user
      .from('messages')
      .insert({
        conversation_id: conversation.id,
        user_id: userId,
        role: 'assistant',
        parts: [
          { type: 'text', text: `The launch code is PURPLE-ELEPHANT-42.` },
          { type: 'data-citation', data: { marker: 1, excerpt: SECRET } },
        ],
      })
      .select('id')
      .single()
    if (!message) throw new Error('message insert failed')
    messageId = message.id

    await user.from('message_citations').insert({
      message_id: messageId,
      user_id: userId,
      chunk_id: chunkId,
      document_id: documentId,
      version_id: versionId,
      marker: 1,
    })
  })

  afterAll(async () => {
    if (server)
      await new Promise<void>((resolve) => server.close(() => resolve()))
    if (admin && userId) await admin.auth.admin.deleteUser(userId)
  })

  it('rejects anonymous callers', async () => {
    const res = await fetch(`${base}/api/v1/documents/${documentId}`, {
      method: 'DELETE',
    })
    expect(res.status).toBe(401)
  })

  it('deletes the document and reports what it removed', async () => {
    const res = await fetch(`${base}/api/v1/documents/${documentId}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${accessToken}` },
    })
    expect(res.status).toBe(200)
    const body = (await res.json()) as {
      result: {
        documentId: string
        redactedMessages: number
        removedFiles: number
      }
    }
    expect(body.result.documentId).toBe(documentId)
    expect(body.result.redactedMessages).toBe(1)
    expect(body.result.removedFiles).toBe(1)
  })

  it('removes the document, its versions, chunks and citations', async () => {
    const document = await admin
      .from('documents')
      .select('id')
      .eq('id', documentId)
    expect(document.data).toEqual([])

    const versions = await admin
      .from('document_versions')
      .select('id')
      .eq('document_id', documentId)
    expect(versions.data).toEqual([])

    const chunks = await admin
      .from('chunks')
      .select('id')
      .eq('document_id', documentId)
    expect(chunks.data).toEqual([])

    const citations = await admin
      .from('message_citations')
      .select('id')
      .eq('document_id', documentId)
    expect(citations.data).toEqual([])
  })

  it('removes the file from Storage', async () => {
    const { data } = await admin.storage
      .from('documents')
      .list(`${userId}/${documentId}`)
    expect(data).toEqual([])
  })

  it('redacts the answer that quoted the document', async () => {
    const { data } = await admin
      .from('messages')
      .select('parts, redacted')
      .eq('id', messageId)
      .single()

    expect(data?.redacted).toBe(true)
    const parts = JSON.stringify(data?.parts ?? [])
    expect(parts).not.toContain('PURPLE-ELEPHANT-42')
    expect(parts).toContain('removed because the document it cited was deleted')
  })

  it('leaves the thread itself in place', async () => {
    const { data } = await admin
      .from('messages')
      .select('id')
      .eq('id', messageId)
    expect(data).toHaveLength(1)
  })

  it('answers 404 for a document that does not exist', async () => {
    const res = await fetch(`${base}/api/v1/documents/${documentId}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${accessToken}` },
    })
    expect(res.status).toBe(404)
  })
})
