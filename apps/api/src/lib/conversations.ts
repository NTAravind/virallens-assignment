import type { SupabaseClient } from '@supabase/supabase-js'
import type { CitationDataPart, UiMessage } from '@virallens/shared'

/**
 * Conversation persistence.
 *
 * Every write goes through the caller's own Supabase client, so the RLS
 * policies decide what may be written — a user can never attach a message
 * to somebody else's conversation (R2).
 */

export type ConversationRow = {
  id: string
  title: string
  model_id: string | null
  scope_document_ids: string[]
}

/** A short, readable title for a new conversation. */
export function titleFromQuestion(question: string): string {
  const clean = question.replace(/\s+/g, ' ').trim()
  if (!clean) return 'New chat'
  return clean.length > 60 ? `${clean.slice(0, 57)}…` : clean
}

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** True when the id can be used as a `uuid` primary key. */
export function isUuid(value: string | undefined): value is string {
  return typeof value === 'string' && UUID_PATTERN.test(value)
}

/**
 * Return the conversation the request belongs to, creating it when needed.
 * A conversation id that does not belong to the caller is ignored (the RLS
 * policy hides it), so a stale id can never mix two users' threads.
 */
export async function ensureConversation(
  supabase: SupabaseClient,
  userId: string,
  conversationId: string | undefined,
  question: string,
  modelId: string | null,
  documentIds: string[],
): Promise<ConversationRow> {
  if (conversationId) {
    const { data } = await supabase
      .from('conversations')
      .select('id, title, model_id, scope_document_ids')
      .eq('id', conversationId)
      .maybeSingle()
    if (data) {
      const row = data as ConversationRow
      // Keep the scope and the model in sync with the current request.
      const { data: updated } = await supabase
        .from('conversations')
        .update({
          model_id: modelId ?? row.model_id,
          scope_document_ids: documentIds,
        })
        .eq('id', row.id)
        .select('id, title, model_id, scope_document_ids')
        .single()
      return (updated ?? row) as ConversationRow
    }
  }

  const { data, error } = await supabase
    .from('conversations')
    .insert({
      user_id: userId,
      title: titleFromQuestion(question),
      model_id: modelId,
      scope_document_ids: documentIds,
    })
    .select('id, title, model_id, scope_document_ids')
    .single()

  if (error || !data) {
    throw new Error(`could not create the conversation: ${error?.message}`)
  }
  return data as ConversationRow
}

/** Store the user's turn. Returns the message id. */
export async function persistUserMessage(
  supabase: SupabaseClient,
  userId: string,
  conversationId: string,
  message: UiMessage,
): Promise<string | null> {
  // The browser owns the message id, so a regenerated answer re-sends the
  // same turn: the upsert keeps the row unique instead of duplicating it.
  const id = isUuid(message.id) ? message.id : crypto.randomUUID()

  const { data, error } = await supabase
    .from('messages')
    .upsert(
      {
        id,
        conversation_id: conversationId,
        user_id: userId,
        role: 'user',
        parts: message.parts,
      },
      { onConflict: 'id', ignoreDuplicates: true },
    )
    .select('id')
    .maybeSingle()

  if (error) {
    console.error('[chat] could not store the user message:', error.message)
    return null
  }
  return (data as { id: string } | null)?.id ?? id
}

/** Store the assistant's answer together with the sources it cited. */
export async function persistAssistantMessage(
  supabase: SupabaseClient,
  userId: string,
  conversationId: string,
  messageId: string,
  parts: unknown[],
  modelId: string,
  citations: CitationDataPart[],
  latencyMs: number,
): Promise<void> {
  const { error } = await supabase.from('messages').upsert(
    {
      id: messageId,
      conversation_id: conversationId,
      user_id: userId,
      role: 'assistant',
      parts,
      model_id: modelId,
      latency_ms: latencyMs,
    },
    { onConflict: 'id' },
  )
  if (error) {
    console.error('[chat] could not store the answer:', error.message)
    return
  }

  if (citations.length > 0) {
    const { error: citationError } = await supabase
      .from('message_citations')
      .upsert(
        citations.map((citation) => ({
          message_id: messageId,
          user_id: userId,
          chunk_id: citation.chunkId,
          document_id: citation.documentId,
          version_id: citation.versionId,
          marker: citation.marker,
        })),
        { onConflict: 'message_id,marker' },
      )
    if (citationError) {
      console.error(
        '[chat] could not store the citations:',
        citationError.message,
      )
    }
  }
}

/** Record what the request cost (ids and numbers only — never content, R2). */
export async function recordUsage(
  supabase: SupabaseClient,
  userId: string,
  event: {
    kind: 'chat' | 'embed' | 'parse' | 'rewrite'
    modelId: string
    inputTokens?: number
    outputTokens?: number
    latencyMs?: number
    status: 'ok' | 'error' | 'rate_limited' | 'refused'
    conversationId?: string
  },
): Promise<void> {
  const { error } = await supabase.from('usage_events').insert({
    user_id: userId,
    kind: event.kind,
    model_id: event.modelId,
    input_tokens: event.inputTokens ?? 0,
    output_tokens: event.outputTokens ?? 0,
    latency_ms: event.latencyMs ?? null,
    status: event.status,
    conversation_id: event.conversationId ?? null,
  })
  if (error) {
    console.error('[chat] could not record the usage:', error.message)
  }
}
