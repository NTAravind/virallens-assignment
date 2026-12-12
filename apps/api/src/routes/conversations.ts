import {
  conversationResponseSchema,
  conversationsResponseSchema,
  type ConversationSummary,
} from '@virallens/shared'
import { Router } from 'express'
import { auth, requireAuth } from '../middleware/auth.js'

/**
 * Conversations API.
 *
 * The sidebar needs the list of threads and the messages of the selected
 * one. Every query runs through the caller's Supabase client, so the RLS
 * policy (`user_id = auth.uid()`) decides what is visible — another user's
 * conversation is not found, not filtered afterwards (R2).
 */

export const conversationsRouter = Router()

type ConversationRow = {
  id: string
  title: string
  model_id: string | null
  scope_document_ids: string[]
  created_at: string
  updated_at: string
}

const CONVERSATION_SELECT =
  'id, title, model_id, scope_document_ids, created_at, updated_at'

conversationsRouter.get(
  '/conversations',
  requireAuth,
  async (req, res, next) => {
    try {
      const { supabase } = auth(req)
      const { data, error } = await supabase
        .from('conversations')
        .select(CONVERSATION_SELECT)
        .order('updated_at', { ascending: false })
        .limit(100)

      if (error) {
        res.status(500).json({ error: 'could_not_list_conversations' })
        return
      }

      const rows = (data ?? []) as ConversationRow[]
      const conversations: ConversationSummary[] = await Promise.all(
        rows.map(async (row) => {
          const { count } = await supabase
            .from('messages')
            .select('id', { count: 'exact', head: true })
            .eq('conversation_id', row.id)
          return {
            id: row.id,
            title: row.title,
            modelId: row.model_id,
            documentIds: row.scope_document_ids ?? [],
            messageCount: count ?? 0,
            createdAt: row.created_at,
            updatedAt: row.updated_at,
          }
        }),
      )

      res.json(conversationsResponseSchema.parse({ conversations }))
    } catch (err) {
      next(err)
    }
  },
)

conversationsRouter.get(
  '/conversations/:id',
  requireAuth,
  async (req, res, next) => {
    try {
      const { supabase } = auth(req)
      const { data, error } = await supabase
        .from('conversations')
        .select(CONVERSATION_SELECT)
        .eq('id', req.params.id)
        .maybeSingle()

      if (error) {
        res.status(500).json({ error: 'could_not_load_conversation' })
        return
      }
      if (!data) {
        res.status(404).json({ error: 'not_found' })
        return
      }
      const conversation = data as ConversationRow

      const { data: messageRows, error: messageError } = await supabase
        .from('messages')
        .select('id, role, parts, model_id, created_at')
        .eq('conversation_id', conversation.id)
        .order('created_at', { ascending: true })

      if (messageError) {
        res.status(500).json({ error: 'could_not_load_messages' })
        return
      }

      const messages = (messageRows ?? []) as {
        id: string
        role: 'user' | 'assistant'
        parts: unknown[]
        model_id: string | null
        created_at: string
      }[]

      const withCitations = await Promise.all(
        messages.map(async (message) => {
          const { data: citationRows } = await supabase
            .from('message_citations')
            .select('chunk_id, document_id, version_id, marker')
            .eq('message_id', message.id)

          const citations = (citationRows ?? []).map((row) => {
            const marker = row.marker as number
            const part = message.parts.find(
              (item) =>
                typeof item === 'object' &&
                item !== null &&
                (item as { type?: string }).type === 'data-citation' &&
                (item as { data?: { marker?: number } }).data?.marker ===
                  marker,
            ) as { data?: Record<string, unknown> } | undefined
            const data = part?.data ?? {}
            return {
              marker,
              chunkId: (row.chunk_id as string | null) ?? '',
              documentId: row.document_id as string,
              documentTitle: String(data.documentTitle ?? ''),
              versionId: row.version_id as string,
              versionNumber: Number(data.versionNumber ?? 1),
              pageStart: Number(data.pageStart ?? 1),
              pageEnd: Number(data.pageEnd ?? 1),
              headingPath: String(data.headingPath ?? ''),
              excerpt: String(data.excerpt ?? ''),
            }
          })

          return {
            id: message.id,
            role: message.role,
            parts: message.parts,
            modelId: message.model_id,
            createdAt: message.created_at,
            citations,
          }
        }),
      )

      const { count } = await supabase
        .from('messages')
        .select('id', { count: 'exact', head: true })
        .eq('conversation_id', conversation.id)

      res.json(
        conversationResponseSchema.parse({
          conversation: {
            conversation: {
              id: conversation.id,
              title: conversation.title,
              modelId: conversation.model_id,
              documentIds: conversation.scope_document_ids ?? [],
              messageCount: count ?? messages.length,
              createdAt: conversation.created_at,
              updatedAt: conversation.updated_at,
            },
            messages: withCitations,
          },
        }),
      )
    } catch (err) {
      next(err)
    }
  },
)

conversationsRouter.delete(
  '/conversations/:id',
  requireAuth,
  async (req, res, next) => {
    try {
      const { supabase } = auth(req)
      const { error } = await supabase
        .from('conversations')
        .delete()
        .eq('id', req.params.id)
      if (error) {
        res.status(500).json({ error: 'could_not_delete_conversation' })
        return
      }
      res.status(204).end()
    } catch (err) {
      next(err)
    }
  },
)
