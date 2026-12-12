import type {
  ConversationDetail,
  ConversationsResponse,
  StoredMessage,
} from '@virallens/shared'
import type { UIMessage } from 'ai'
import { apiFetch } from './api'
import { createClient } from '@/lib/supabase/client'

const API_BASE = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000'

/**
 * A fetch that attaches the caller's access token.
 *
 * The chat endpoint streams, so it cannot go through `apiFetch` (which
 * buffers JSON). The token is read from the browser Supabase client on every
 * request, so a refreshed session is picked up automatically.
 */
export async function authorizedFetch(
  input: RequestInfo | URL,
  init?: RequestInit,
): Promise<Response> {
  const supabase = createClient()
  const {
    data: { session },
  } = await supabase.auth.getSession()

  const headers = new Headers(init?.headers)
  if (session?.access_token) {
    headers.set('Authorization', `Bearer ${session.access_token}`)
  }
  return fetch(input, { ...init, headers })
}

/** The URL the chat transport talks to. */
export const CHAT_API_URL = `${API_BASE}/api/v1/chat`

export async function listConversations(): Promise<{
  conversations: ConversationDetail['conversation'][]
  error: string | null
}> {
  const { data, error } = await apiFetch<ConversationsResponse>(
    '/api/v1/conversations',
  )
  return { conversations: data?.conversations ?? [], error }
}

export async function getConversation(id: string): Promise<{
  conversation: ConversationDetail | null
  error: string | null
}> {
  const { data, error } = await apiFetch<{
    conversation: ConversationDetail
  }>(`/api/v1/conversations/${encodeURIComponent(id)}`)
  return { conversation: data?.conversation ?? null, error }
}

export async function deleteConversation(id: string): Promise<boolean> {
  const { error, status } = await apiFetch<never>(
    `/api/v1/conversations/${encodeURIComponent(id)}`,
    { method: 'DELETE' },
  )
  return !error && status === 204
}

/**
 * Turn the stored messages into UI messages.
 *
 * The stored assistant message keeps its text and its citation data parts,
 * so a conversation that is reloaded looks exactly like the streamed one.
 */
export function storedToUiMessages(messages: StoredMessage[]): UIMessage[] {
  return messages.map((message) => ({
    id: message.id,
    role: message.role,
    parts: message.parts as UIMessage['parts'],
  }))
}
