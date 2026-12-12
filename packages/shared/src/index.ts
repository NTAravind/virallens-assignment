/**
 * Shared contracts between apps/web and apps/api.
 *
 * Everything the browser and the API must agree on lives here:
 * zod request/response schemas, the provider-derived model catalog, and the
 * typed UI message data-part shapes used by the chat stream.
 */

export const APP_NAME = 'Chat With Your Documents'

/** Data parts streamed alongside AI SDK UI messages (R1 citations). */
export type {
  CitationDataPart,
  ConversationDataPart,
  StreamDataPartName,
} from './data-parts.js'
export {
  citationDataPartSchema,
  conversationDataPartSchema,
  streamDataPartNameSchema,
} from './data-parts.js'

/** Citation validation: every `[n]` marker must point at a real source. */
export type { CitationValidation } from './citations.js'
export {
  citationValidationSchema,
  extractCitationMarkers,
  validateCitations,
} from './citations.js'

/** The evaluation golden set: the cases and the (pure) scoring. */
export type {
  EvalCase,
  EvalCaseResult,
  EvalObservation,
  EvalReport,
} from './eval.js'
export {
  EVAL_THRESHOLDS,
  evalCaseResultSchema,
  evalCaseSchema,
  evalObservationSchema,
  evalReportSchema,
  meetsThresholds,
  scoreEvalCase,
  scoreEvalSet,
} from './eval.js'

/** Usage: the numbers of the free tier (ids and counts only). */
export type {
  UsageDay,
  UsageKind,
  UsageModel,
  UsageResponse,
  UsageStatus,
  UsageTotals,
} from './usage.js'
export {
  usageDaySchema,
  usageKindSchema,
  usageModelSchema,
  usageResponseSchema,
  usageStatusSchema,
  usageTotalsSchema,
} from './usage.js'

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
  deleteDocumentResponseSchema,
  deleteDocumentResultSchema,
  documentResponseSchema,
  documentStatusSchema,
  documentSummarySchema,
  documentsResponseSchema,
  parsedDocumentSchema,
  parsedSectionSchema,
  uploadMetadataSchema,
  uploadResponseSchema,
} from './documents.js'
export type {
  DeleteDocumentResponse,
  DeleteDocumentResult,
} from './documents.js'

/** Chat: request shape, conversations and the status data parts. */
export type {
  ChatMessageMetadata,
  ChatRequest,
  ChatStatus,
  ChatStatusDataPart,
  ChatUsageMetadata,
  ConversationDetail,
  ConversationResponse,
  ConversationSummary,
  ConversationsResponse,
  StoredMessage,
  UiMessage,
} from './chat.js'
export {
  chatMessageMetadataSchema,
  chatRequestSchema,
  chatStatusDataPartSchema,
  chatStatusSchema,
  chatUsageMetadataSchema,
  conversationDetailSchema,
  conversationResponseSchema,
  conversationSummarySchema,
  conversationsResponseSchema,
  storedMessageSchema,
  uiMessagePartSchema,
  uiMessageSchema,
} from './chat.js'
