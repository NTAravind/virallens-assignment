/**
 * Shared contracts between apps/web and apps/api.
 *
 * Everything the browser and the API must agree on lives here:
 * zod request/response schemas, the model catalog, and the typed
 * UI message data-part shapes used by the chat stream.
 */

export const APP_NAME = 'Chat With Your Documents'

/** Data parts streamed alongside AI SDK UI messages (R1 citations). */
export type { CitationDataPart, StreamDataPartName } from './data-parts.js'
export {
  citationDataPartSchema,
  streamDataPartNameSchema,
} from './data-parts.js'

/** Model catalog (server-side allowlist built from CHAT_MODELS). */
export type { ModelCatalogEntry, ModelCatalog } from './models.js'
export { modelCatalogEntrySchema } from './models.js'
