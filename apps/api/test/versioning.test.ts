/**
 * R3 — versioning.
 *
 * Runs against the real Supabase project (skipped when it is not configured).
 * The test proves that a new version only becomes answerable when it is
 * fully ingested, and that the superseded chunks are unreachable afterwards.
 */
import 'dotenv/config'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createClient, type SupabaseClient } from '@supabase/supabase-js'

const url = process.env.SUPABASE_URL
const key =
  process.env.SUPABASE_PUBLISHABLE_KEY ?? process.env.SUPABASE_ANON_KEY
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY
const configured = Boolean(url && key && serviceKey)

const EMAIL = `r3-${Date.now()}@example.com`
const PASSWORD = 'test-pass-123456'

const V1_TEXT = 'The first version says the launch is on 3 May 2026.'
const V2_TEXT = 'The second version says the launch was moved to 1 June 2026.'

type Ctx = {
  admin: SupabaseClient
  user: SupabaseClient
  userId: string
  documentId: string
  version1: string
  version2: string
  chunk1: string
  chunk2: string
}

const ctx = {} as Ctx

async function signUp(admin: SupabaseClient, email: string) {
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

async function addChunk(
  client: SupabaseClient,
  versionId: string,
  documentId: string,
  userId: string,
  text: string,
): Promise<string> {
  const { data, error } = await client
    .from('chunks')
    .insert({
      version_id: versionId,
      document_id: documentId,
      user_id: userId,
      chunk_index: 0,
      content: text,
      embed_text: text,
      page_start: 1,
      page_end: 1,
      embedding: Array.from({ length: 768 }, () => 0.1),
    })
    .select('id')
    .single()
  if (error || !data) throw new Error(`chunk insert failed: ${error?.message}`)
  return data.id
}

describe.skipIf(!configured)('R3: document versions', () => {
  beforeAll(async () => {
    ctx.admin = createClient(url!, serviceKey!, {
      auth: { persistSession: false, autoRefreshToken: false },
    })
    ctx.userId = await signUp(ctx.admin, EMAIL)
    ctx.user = await signInAs(EMAIL)

    const { data: document } = await ctx.user
      .from('documents')
      .insert({ user_id: ctx.userId, title: 'Versioned document' })
      .select('id')
      .single()
    if (!document) throw new Error('document insert failed')
    ctx.documentId = document.id

    const { data: version1 } = await ctx.user
      .from('document_versions')
      .insert({
        document_id: ctx.documentId,
        user_id: ctx.userId,
        version_number: 1,
        file_name: 'v1.pdf',
        mime_type: 'application/pdf',
        size_bytes: 10,
        storage_path: `${ctx.userId}/${ctx.documentId}/1.pdf`,
        status: 'ready',
      })
      .select('id')
      .single()
    if (!version1) throw new Error('version insert failed')
    ctx.version1 = version1.id

    ctx.chunk1 = await addChunk(
      ctx.user,
      ctx.version1,
      ctx.documentId,
      ctx.userId,
      V1_TEXT,
    )

    await ctx.admin
      .from('documents')
      .update({ current_version_id: ctx.version1 })
      .eq('id', ctx.documentId)

    // The second version is queued — it is not the current one yet.
    const { data: version2 } = await ctx.user
      .from('document_versions')
      .insert({
        document_id: ctx.documentId,
        user_id: ctx.userId,
        version_number: 2,
        file_name: 'v2.pdf',
        mime_type: 'application/pdf',
        size_bytes: 10,
        storage_path: `${ctx.userId}/${ctx.documentId}/2.pdf`,
        status: 'queued',
      })
      .select('id')
      .single()
    if (!version2) throw new Error('version insert failed')
    ctx.version2 = version2.id
  })

  afterAll(async () => {
    if (!ctx.admin) return
    await ctx.admin.auth.admin.deleteUser(ctx.userId)
  })

  it('answers from the current version while a new one is queued', async () => {
    const { data, error } = await ctx.user.rpc('match_chunks', {
      query_embedding: Array.from({ length: 768 }, () => 0.1),
      query_text: 'launch date june',
      match_count: 10,
      document_ids: null,
    })
    expect(error).toBeNull()
    expect(data).toHaveLength(1)
    expect(data![0].version_id).toBe(ctx.version1)
    expect(data![0].content).toContain('3 May 2026')
  })

  it('swaps the pointer atomically and drops the old version from the answers', async () => {
    // The worker calls `finalize_document_version` — the same function the
    // ingestion worker uses, so the swap is the real one.
    const { error } = await ctx.admin.rpc('finalize_document_version', {
      p_version_id: ctx.version2,
      p_document_id: ctx.documentId,
      p_user_id: ctx.userId,
      p_summary: 'The second version.',
      p_suggested_questions: ['When does it launch?'],
      p_flags: { prompt_injection_suspected: false },
      p_page_count: 1,
      p_chunks: [
        {
          chunk_index: 0,
          content: V2_TEXT,
          embed_text: V2_TEXT,
          page_start: 1,
          page_end: 1,
          heading_path: null,
          content_type: 'text',
          token_count: 12,
          embedding: `[${Array.from({ length: 768 }, () => 0.1).join(',')}]`,
        },
      ],
    })
    expect(error).toBeNull()

    const { data: document } = await ctx.admin
      .from('documents')
      .select('current_version_id')
      .eq('id', ctx.documentId)
      .single()
    expect(document?.current_version_id).toBe(ctx.version2)

    const { data: matches } = await ctx.user.rpc('match_chunks', {
      query_embedding: Array.from({ length: 768 }, () => 0.1),
      query_text: 'launch date june',
      match_count: 10,
      document_ids: null,
    })
    expect(matches).toHaveLength(1)
    expect(matches![0].version_id).toBe(ctx.version2)
    expect(matches![0].content).toContain('1 June 2026')
  })

  it('keeps the superseded chunk in the database but out of reach', async () => {
    const { data } = await ctx.admin
      .from('chunks')
      .select('id')
      .eq('id', ctx.chunk1)
    expect(data).toHaveLength(1)
  })
})
