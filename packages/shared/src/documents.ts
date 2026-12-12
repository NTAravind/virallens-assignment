import { z } from 'zod'

/** Lifecycle of a document version (see `document_versions.status`). */
export const documentStatusSchema = z.enum([
  'queued',
  'parsing',
  'embedding',
  'ready',
  'failed',
])
export type DocumentStatus = z.infer<typeof documentStatusSchema>

/** What the parser produced for one document. */
export const parsedSectionSchema = z.object({
  /** Heading path, e.g. "Quarterly Results > Revenue". */
  heading: z.string(),
  pageStart: z.number().int().positive(),
  pageEnd: z.number().int().positive(),
  /** Plain text or a markdown rendering of a table. */
  content: z.string(),
  contentType: z.enum(['text', 'table']),
})
export type ParsedSection = z.infer<typeof parsedSectionSchema>

export const parsedDocumentSchema = z.object({
  /** Short overview shown on the document card and used by the suggestions. */
  overview: z.string(),
  sections: z.array(parsedSectionSchema),
  /** 3-5 questions the document can answer (suggestion chips). */
  suggestedQuestions: z.array(z.string().min(1)).min(3).max(5),
  /** Prompt-injection and other safety signals (R5). */
  flags: z.object({
    promptInjectionSuspected: z.boolean(),
    notes: z.string(),
  }),
})
export type ParsedDocument = z.infer<typeof parsedDocumentSchema>

/** A document as shown in the UI. */
export const documentSummarySchema = z.object({
  id: z.uuid(),
  title: z.string(),
  fileName: z.string(),
  mimeType: z.string(),
  sizeBytes: z.number().int().nonnegative(),
  status: documentStatusSchema,
  progress: z.number().int().min(0).max(100),
  /** Human-readable status, e.g. "rate limited, retrying". */
  error: z.string().nullable(),
  versionId: z.uuid().nullable(),
  versionNumber: z.number().int().positive().nullable(),
  pageCount: z.number().int().positive().nullable(),
  overview: z.string().nullable(),
  suggestedQuestions: z.array(z.string()),
  promptInjectionSuspected: z.boolean(),
  createdAt: z.string(),
  updatedAt: z.string(),
})
export type DocumentSummary = z.infer<typeof documentSummarySchema>

export const documentsResponseSchema = z.object({
  documents: z.array(documentSummarySchema),
})
export type DocumentsResponse = z.infer<typeof documentsResponseSchema>

export const documentResponseSchema = z.object({
  document: documentSummarySchema,
})
export type DocumentResponse = z.infer<typeof documentResponseSchema>

/** Upload request: the parser model is chosen in the browser and sent along. */
export const uploadMetadataSchema = z.object({
  title: z.string().trim().min(1).max(200).optional(),
  /** Model id chosen in the settings dialog; the server falls back to its own. */
  parseModel: z.string().min(1).optional(),
})
export type UploadMetadata = z.infer<typeof uploadMetadataSchema>

export const uploadResponseSchema = z.object({
  document: documentSummarySchema,
})
export type UploadResponse = z.infer<typeof uploadResponseSchema>

/** File types the app accepts. */
export const ALLOWED_MIME_TYPES = [
  'application/pdf',
  'text/plain',
  'text/markdown',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
] as const

/** What a delete did (R6). */
export const deleteDocumentResultSchema = z.object({
  documentId: z.uuid(),
  /** Answers that quoted the document and were redacted. */
  redactedMessages: z.number().int().nonnegative(),
  /** Files removed from Storage. */
  removedFiles: z.number().int().nonnegative(),
})

export type DeleteDocumentResult = z.infer<typeof deleteDocumentResultSchema>

export const deleteDocumentResponseSchema = z.object({
  result: deleteDocumentResultSchema,
})

export type DeleteDocumentResponse = z.infer<
  typeof deleteDocumentResponseSchema
>
