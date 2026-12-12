import { z } from 'zod'
import { citationDataPartSchema } from './data-parts.js'

/**
 * Chat contracts.
 *
 * The browser speaks the AI SDK UI message protocol (`{ id, role, parts }`),
 * so the request body is validated with a permissive schema: unknown part
 * types are kept as they are and ignored by the server.
 */

/** One part of a UI message. Only the fields the server reads are typed. */
export const uiMessagePartSchema = z
  .object({
    type: z.string(),
    text: z.string().optional(),
  })
  .passthrough()

export const uiMessageSchema = z
  .object({
    id: z.string().optional(),
    role: z.enum(['system', 'user', 'assistant']),
    parts: z.array(uiMessagePartSchema),
  })
  .passthrough()

export type UiMessage = z.infer<typeof uiMessageSchema>

/**
 * The body of `POST /api/v1/chat`.
 *
 * `conversationId` keeps the thread; `documentIds` narrows the retrieval to
 * the documents the user picked; `modelId` is the chat model (the model
 * selector in the header). The parser/rewrite picks travel in the same
 * request — they live in the browser, not in the database.
 */
export const chatRequestSchema = z.object({
  messages: z.array(uiMessageSchema).min(1),
  conversationId: z.string().uuid().optional(),
  documentIds: z.array(z.string().uuid()).optional(),
  modelId: z.string().min(1).optional(),
  /** Parser/rewrite model picks, stored in the browser. */
  parseModel: z.string().min(1).optional(),
  rewriteModel: z.string().min(1).optional(),
})

export type ChatRequest = z.infer<typeof chatRequestSchema>

/**
 * The metadata the API attaches to an assistant message.
 *
 * It carries the **numbers** of the call (tokens, the model that answered) —
 * never the prompt and never the answer. The chat screen uses it for the
 * context indicator.
 */
export const chatUsageMetadataSchema = z.object({
  inputTokens: z.number().int().nonnegative().optional(),
  outputTokens: z.number().int().nonnegative().optional(),
  totalTokens: z.number().int().nonnegative().optional(),
  reasoningTokens: z.number().int().nonnegative().optional(),
})

export const chatMessageMetadataSchema = z.object({
  usage: chatUsageMetadataSchema.optional(),
  modelId: z.string().optional(),
})

export type ChatUsageMetadata = z.infer<typeof chatUsageMetadataSchema>
export type ChatMessageMetadata = z.infer<typeof chatMessageMetadataSchema>

/** A conversation in the sidebar. */
export const conversationSummarySchema = z.object({
  id: z.uuid(),
  title: z.string(),
  modelId: z.string().nullable(),
  /** Empty = all documents. */
  documentIds: z.array(z.uuid()),
  messageCount: z.number().int().nonnegative(),
  createdAt: z.string(),
  updatedAt: z.string(),
})

export type ConversationSummary = z.infer<typeof conversationSummarySchema>

export const conversationsResponseSchema = z.object({
  conversations: z.array(conversationSummarySchema),
})

export type ConversationsResponse = z.infer<typeof conversationsResponseSchema>

/** A stored message with the sources it cited. */
export const storedMessageSchema = z.object({
  id: z.uuid(),
  role: z.enum(['user', 'assistant']),
  parts: z.array(z.unknown()),
  modelId: z.string().nullable(),
  createdAt: z.string(),
  citations: z.array(citationDataPartSchema),
})

export type StoredMessage = z.infer<typeof storedMessageSchema>

export const conversationDetailSchema = z.object({
  conversation: conversationSummarySchema,
  messages: z.array(storedMessageSchema),
})

export type ConversationDetail = z.infer<typeof conversationDetailSchema>

export const conversationResponseSchema = z.object({
  conversation: conversationDetailSchema,
})

export type ConversationResponse = z.infer<typeof conversationResponseSchema>

/**
 * Status updates the stream sends while the answer is being prepared
 * ("retrieving", "gate_refused", "rate_limited"). They let the UI explain
 * itself instead of showing an empty bubble.
 */
export const chatStatusSchema = z.enum([
  'retrieving',
  'rewriting',
  'answering',
  'gate_refused',
  'rate_limited',
  'error',
])

export type ChatStatus = z.infer<typeof chatStatusSchema>

export const chatStatusDataPartSchema = z.object({
  status: chatStatusSchema,
  message: z.string(),
})

export type ChatStatusDataPart = z.infer<typeof chatStatusDataPartSchema>
