import { z } from 'zod'

/**
 * Names of the typed custom data parts the chat stream emits.
 * Defined here so the API produces and the web consumes the same shapes.
 *
 * `citation` is sent BEFORE the text of an assistant message so the UI can
 * resolve `[n]` markers as they stream in (R1).
 */
export const streamDataPartNameSchema = z.enum([
  'citation',
  'status',
  'conversation',
])
export type StreamDataPartName = z.infer<typeof streamDataPartNameSchema>

/** Metadata for one retrieved chunk referenced by an `[n]` marker. */
export const citationDataPartSchema = z.object({
  /** Marker number shown in the answer text, 1-based. */
  marker: z.number().int().min(1),
  chunkId: z.string(),
  documentId: z.string(),
  documentTitle: z.string(),
  versionId: z.string(),
  versionNumber: z.number().int().min(1),
  pageStart: z.number().int().min(1),
  pageEnd: z.number().int().min(1),
  headingPath: z.string(),
  excerpt: z.string(),
})

export type CitationDataPart = z.infer<typeof citationDataPartSchema>

/**
 * Sent as soon as the conversation row exists, so the browser can put the
 * conversation id in the URL and keep the thread after a reload.
 */
export const conversationDataPartSchema = z.object({
  conversationId: z.uuid(),
})

export type ConversationDataPart = z.infer<typeof conversationDataPartSchema>
