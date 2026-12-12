import { z } from 'zod'

/**
 * One entry of the server-side model allowlist (section 4).
 * The server builds this from CHAT_MODELS + a metadata map; anything a
 * client sends that is not in the catalog is rejected with 400.
 */
export const modelCatalogEntrySchema = z.object({
  /** Provider model id, e.g. from CHAT_MODELS. */
  id: z.string().min(1),
  /** Friendly name shown in the picker; falls back to id. */
  label: z.string().min(1),
  /** One-liner: faster/cheaper vs. more capable. */
  description: z.string(),
  tier: z.literal('free'),
  contextWindow: z.number().int().positive(),
  supportsThinking: z.boolean(),
  /** Soft per-day request limit used by the Usage headroom estimate. */
  rpdSoftLimit: z.number().int().positive(),
})

export type ModelCatalogEntry = z.infer<typeof modelCatalogEntrySchema>

export const modelCatalogSchema = z.array(modelCatalogEntrySchema)
export type ModelCatalog = z.infer<typeof modelCatalogSchema>
