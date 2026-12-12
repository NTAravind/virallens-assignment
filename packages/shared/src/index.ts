/**
 * Shared contracts between apps/web and apps/api.
 *
 * Everything the browser and the API must agree on lives here:
 * zod request/response schemas, the provider-derived model catalog, and the
 * typed UI message data-part shapes used by the chat stream.
 */

export const APP_NAME = 'Chat With Your Documents'

/** Data parts streamed alongside AI SDK UI messages (R1 citations). */
export type { CitationDataPart, StreamDataPartName } from './data-parts.js'
export {
  citationDataPartSchema,
  streamDataPartNameSchema,
} from './data-parts.js'

/** Model catalog, fetched from the Gemini provider (never from the DB). */
export type { ModelCatalog, ModelCatalogEntry } from './models.js'
export {
  RPD_SOFT_LIMIT,
  defaultChatModel,
  geminiModelListSchema,
  modelCatalogEntrySchema,
  modelCatalogSchema,
  normalizeModelId,
  parseModelCatalog,
} from './models.js'

/** Parser/rewrite model settings (kept in the browser, sent per request). */
export type {
  AiSettings,
  AiSettingsDefaults,
  ModelsResponse,
} from './settings.js'
export {
  aiSettingsDefaultsSchema,
  aiSettingsSchema,
  modelsResponseSchema,
} from './settings.js'

/** Documents: upload payloads, parser output and the UI summary shape. */
export type {
  DocumentResponse,
  DocumentStatus,
  DocumentSummary,
  DocumentsResponse,
  ParsedDocument,
  ParsedSection,
  UploadMetadata,
  UploadResponse,
} from './documents.js'
export {
  ALLOWED_MIME_TYPES,
  documentResponseSchema,
  documentStatusSchema,
  documentSummarySchema,
  documentsResponseSchema,
  parsedDocumentSchema,
  parsedSectionSchema,
  uploadMetadataSchema,
  uploadResponseSchema,
} from './documents.js'
