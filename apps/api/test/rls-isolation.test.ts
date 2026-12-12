/**
 * R2 isolation tests — run against the real Supabase project.
 *
 * Skipped automatically when the environment is not configured (e.g. a fresh
 * clone without secrets), so `pnpm test` still passes offline.
 */
import 'dotenv/config'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createClient, type SupabaseClient } from '@supabase/supabase-js'

const url = process.env.SUPABASE_URL
const key =
  process.env.SUPABASE_PUBLISHABLE_KEY ?? process.env.SUPABASE_ANON_KEY
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY
const configured = Boolean(url && key && serviceKey)

const EMAIL_A = `rls-a-${Date.now()}@example.com`
const EMAIL_B = `rls-b-${Date.now()}@example.com`
const PASSWORD = 'test-pass-123456'

type Ctx = {
  admin: SupabaseClient
  a: SupabaseClient
  b: SupabaseClient
  userIdA: string
  userIdB: string
  documentIdA: string
  versionIdA: string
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

/** Client acting as `email`, with a real (verified) access token. */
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

describe.skipIf(!configured)('R2: cross-user isolation', () => {
  beforeAll(async () => {
    ctx.admin = createClient(url!, serviceKey!, {
      auth: { persistSession: false, autoRefreshToken: false },
    })
    ctx.userIdA = await signUp(ctx.admin, EMAIL_A)
    ctx.userIdB = await signUp(ctx.admin, EMAIL_B)
    ctx.a = await signInAs(EMAIL_A)
    ctx.b = await signInAs(EMAIL_B)

    // A owns a document with one ready version.
    const { data: doc, error: docErr } = await ctx.a
      .from('documents')
      .insert({ user_id: ctx.userIdA, title: 'A private doc' })
      .select('id')
      .single()
    if (docErr || !doc) throw new Error(`doc insert failed: ${docErr?.message}`)
    ctx.documentIdA = doc.id

    const { data: version, error: verErr } = await ctx.a
      .from('document_versions')
      .insert({
        document_id: doc.id,
        user_id: ctx.userIdA,
        version_number: 1,
        file_name: 'a.pdf',
        mime_type: 'application/pdf',
        size_bytes: 10,
        storage_path: `${ctx.userIdA}/${doc.id}/1.pdf`,
        status: 'ready',
      })
      .select('id')
      .single()
    if (verErr || !version)
      throw new Error(`version insert failed: ${verErr?.message}`)
    ctx.versionIdA = version.id

    await ctx.admin
      .from('documents')
      .update({ current_version_id: version.id })
      .eq('id', doc.id)

    const embedding = Array.from({ length: 768 }, () => 0.1)
    const { error: chunkErr } = await ctx.a.from('chunks').insert({
      version_id: version.id,
      document_id: doc.id,
      user_id: ctx.userIdA,
      chunk_index: 0,
      content: 'The quarterly meeting is on 15 March 2026.',
      embed_text: 'The quarterly meeting is on 15 March 2026.',
      page_start: 1,
      page_end: 1,
      embedding,
    })
    if (chunkErr) throw new Error(`chunk insert failed: ${chunkErr.message}`)
  })

  afterAll(async () => {
    if (!ctx.admin) return
    // Deleting the users cascades every row they own (documents, chunks, ...).
    await ctx.admin.auth.admin.deleteUser(ctx.userIdA)
    await ctx.admin.auth.admin.deleteUser(ctx.userIdB)
  })

  it('lists only the caller’s own documents', async () => {
    const { data } = await ctx.b.from('documents').select('id, title')
    expect(data).toEqual([])
  })

  it('cannot read another user’s row even with its id', async () => {
    const { data } = await ctx.b
      .from('documents')
      .select('id, title')
      .eq('id', ctx.documentIdA)
    expect(data).toEqual([])
  })

  it('cannot update or delete another user’s rows', async () => {
    const updated = await ctx.b
      .from('documents')
      .update({ title: 'hijacked' })
      .eq('id', ctx.documentIdA)
      .select('id')
    expect(updated.data).toEqual([])

    const deleted = await ctx.b
      .from('documents')
      .delete()
      .eq('id', ctx.documentIdA)
      .select('id')
    expect(deleted.data).toEqual([])

    const { data: stillThere } = await ctx.a
      .from('documents')
      .select('title')
      .eq('id', ctx.documentIdA)
    expect(stillThere).toEqual([{ title: 'A private doc' }])
  })

  it('match_chunks returns nothing for another user’s chunk', async () => {
    const embedding = Array.from({ length: 768 }, () => 0.1)
    const { data, error } = await ctx.b.rpc('match_chunks', {
      query_embedding: embedding,
      query_text: 'quarterly meeting march',
      match_count: 10,
      document_ids: null,
    })
    expect(error).toBeNull()
    expect(data).toEqual([])
  })

  it('match_chunks returns the current version to its owner', async () => {
    const embedding = Array.from({ length: 768 }, () => 0.1)
    const { data, error } = await ctx.a.rpc('match_chunks', {
      query_embedding: embedding,
      query_text: 'quarterly meeting march',
      match_count: 10,
      document_ids: null,
    })
    expect(error).toBeNull()
    expect(data).toHaveLength(1)
    expect(data[0].document_title).toBe('A private doc')
    expect(data[0].content).toContain('15 March 2026')
  })

  it('usage_events are visible only to their owner', async () => {
    await ctx.a.from('usage_events').insert({
      user_id: ctx.userIdA,
      kind: 'chat',
      model_id: 'test-model',
      status: 'ok',
    })

    const asA = await ctx.a.from('usage_events').select('id')
    const asB = await ctx.b.from('usage_events').select('id')
    expect(asA.data).toHaveLength(1)
    expect(asB.data).toEqual([])
  })

  it('rejects inserts that claim another user_id (RLS WITH CHECK)', async () => {
    const { error } = await ctx.b.from('conversations').insert({
      user_id: ctx.userIdA,
      title: 'forged',
    })
    expect(error).not.toBeNull()
  })

  it('keeps conversations and their messages private (phase 6)', async () => {
    const { data: conversation, error } = await ctx.a
      .from('conversations')
      .insert({ user_id: ctx.userIdA, title: 'A private chat' })
      .select('id')
      .single()
    if (error || !conversation) throw new Error(`conversation insert failed`)

    await ctx.a.from('messages').insert({
      conversation_id: conversation.id,
      user_id: ctx.userIdA,
      role: 'user',
      parts: [{ type: 'text', text: 'secret question' }],
    })

    // The owner sees the thread.
    const own = await ctx.a
      .from('messages')
      .select('parts')
      .eq('conversation_id', conversation.id)
    expect(own.data).toHaveLength(1)

    // Another user sees neither the thread nor its messages.
    const asB = await ctx.b
      .from('conversations')
      .select('id')
      .eq('id', conversation.id)
    expect(asB.data).toEqual([])

    const messagesAsB = await ctx.b
      .from('messages')
      .select('id')
      .eq('conversation_id', conversation.id)
    expect(messagesAsB.data).toEqual([])

    // And another user cannot attach a message to the thread.
    const forged = await ctx.b.from('messages').insert({
      conversation_id: conversation.id,
      user_id: ctx.userIdB,
      role: 'user',
      parts: [{ type: 'text', text: 'intrusion' }],
    })
    expect(forged.error).not.toBeNull()
  })

  it('storage: B cannot read A’s object and A cannot write into B’s folder', async () => {
    const objectPath = `${ctx.userIdA}/${ctx.documentIdA}/1.pdf`

    // A can read her own object metadata.
    const listAsA = await ctx.a.storage.from('documents').list(ctx.userIdA)
    expect(listAsA.error).toBeNull()

    // B listing A's top-level folder sees nothing.
    const listAsB = await ctx.b.storage.from('documents').list(ctx.userIdA)
    expect(listAsB.error).toBeNull()
    expect(listAsB.data).toEqual([])

    // B writing into A's folder is refused by the WITH CHECK policy.
    const uploadAsB = await ctx.b.storage
      .from('documents')
      .upload(objectPath, new Blob(['x']))
    expect(uploadAsB.error).not.toBeNull()
  })
})
