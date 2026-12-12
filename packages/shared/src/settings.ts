import { z } from 'zod'
import { modelCatalogSchema } from './models.js'

/**
 * Non-chat model choices (parser, rewriter). The catalog of *available*
 * models comes from the provider; these are the user's picks among it.
 *
 * Storage decision: the browser keeps its own choices in `localStorage` and
 * sends them with every request that needs them (ingestion carries its parse
 * model, the rewrite step carries its rewrite model). The server's `.env`
 * values are the defaults when a client sends nothing. Nothing about model
 * selection is stored in the database.
 */
export const aiSettingsSchema = z.object({
  /** Used to parse uploaded documents into chunks. */
  parseModel: z.string().min(1),
  /** Used to rewrite the retrieved context before answering. */
  rewriteModel: z.string().min(1),
})

export type AiSettings = z.infer<typeof aiSettingsSchema>

/** Server-side defaults (from `.env`) sent alongside the catalog. */
export const aiSettingsDefaultsSchema = aiSettingsSchema.extend({
  /** Chat model used when a conversation does not pick one. */
  chatModel: z.string().min(1),
  /** Embedding model — fixed by the stored `vector(768)` column. */
  embedModel: z.string().min(1),
  /** Retrieval gate: best hybrid score below this refuses the LLM (R1). */
  gateMinScore: z.number().min(0).max(1),
})

export type AiSettingsDefaults = z.infer<typeof aiSettingsDefaultsSchema>

export const modelsResponseSchema = z.object({
  models: modelCatalogSchema,
  defaults: aiSettingsDefaultsSchema,
})

export type ModelsResponse = z.infer<typeof modelsResponseSchema>
