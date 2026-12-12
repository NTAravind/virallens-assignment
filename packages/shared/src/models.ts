import { z } from 'zod'

/**
 * Model catalog entries are built from the provider's own model list
 * (`GET https://generativelanguage.googleapis.com/v1beta/models`) — nothing
 * about available chat models is stored in the database or hard-coded here.
 * The API validates the provider payload with `geminiModelListSchema`, filters
 * it with `parseModelCatalog`, and the browser only ever sees the result.
 */

/** Soft per-day request limit used by the Usage headroom estimate. */
export const RPD_SOFT_LIMIT = 50

export const modelCatalogEntrySchema = z.object({
  /** Provider model id without the `models/` prefix, e.g. `gemini-2.5-flash`. */
  id: z.string().min(1),
  /** Display name from the provider, e.g. `Gemini 2.5 Flash`. */
  label: z.string().min(1),
  description: z.string(),
  tier: z.literal('free'),
  /** `inputTokenLimit` from the provider. */
  contextWindow: z.number().int().positive(),
  /** `outputTokenLimit` from the provider. */
  maxOutputTokens: z.number().int().positive(),
  /** Whether the provider reports the `thinking` capability. */
  supportsThinking: z.boolean(),
  /**
   * Whether the model can actually be called with this API key. `undefined`
   * = not checked yet. The provider lists models that a new key cannot use
   * (e.g. "no longer available to new users") or that have no free-tier
   * quota, so availability is verified with a cheap probe, not assumed.
   */
  available: z.boolean().optional(),
  /** Soft per-day request limit used by the Usage headroom estimate. */
  rpdSoftLimit: z.number().int().positive(),
})

export type ModelCatalogEntry = z.infer<typeof modelCatalogEntrySchema>

export const modelCatalogSchema = z.array(modelCatalogEntrySchema)
export type ModelCatalog = z.infer<typeof modelCatalogSchema>

/**
 * One record of the provider's model list. Fields the app does not use are
 * allowed but not required, so a provider-side addition never breaks parsing.
 */
const geminiModelSchema = z.object({
  name: z.string(),
  displayName: z.string().optional(),
  description: z.string().optional(),
  inputTokenLimit: z.number().int().positive().optional(),
  outputTokenLimit: z.number().int().positive().optional(),
  supportedGenerationMethods: z.array(z.string()).optional(),
  thinking: z.boolean().optional(),
})

export const geminiModelListSchema = z.object({
  models: z.array(geminiModelSchema),
})

export type GeminiModelList = z.infer<typeof geminiModelListSchema>

/**
 * Models the provider lists that are NOT text chat: text-to-speech, image
 * generation, music and transcription. They advertise `generateContent` too,
 * so the method filter alone cannot separate them.
 */
const NON_TEXT_MODEL_RE = /-(tts|image|lyria|transcribe|video)(-|$)|^lyria-/

/**
 * Models advertising `createCachedContent` carry the full chat API surface
 * (context caching, batching, token counting) — general-purpose chat models
 * such as Gemini Flash/Pro. Specialised previews (antigravity, deep
 * research, omni, computer use, gemma) do not. Used for *ranking*, never as
 * a hard filter, so a provider metadata change cannot empty the catalog.
 */
function isFullChatModel(methods: readonly string[]): boolean {
  return (
    methods.includes('createCachedContent') &&
    methods.includes('batchGenerateContent')
  )
}

/** `models/gemini-2.5-flash` -> `gemini-2.5-flash` */
export function normalizeModelId(name: string): string {
  return name.startsWith('models/') ? name.slice('models/'.length) : name
}

export type ParsedCatalog =
  { ok: true; catalog: ModelCatalog } | { ok: false; error: string }

/**
 * Validate a raw provider payload and reduce it to chat-ready catalog entries:
 * keeps text models that support `generateContent`, drops audio/image/music/
 * transcription models, and sorts by display name.
 */
export function parseModelCatalog(payload: unknown): ParsedCatalog {
  const parsed = geminiModelListSchema.safeParse(payload)
  if (!parsed.success) {
    return { ok: false, error: 'provider returned a malformed model list' }
  }

  const entries: ModelCatalogEntry[] = parsed.data.models
    .filter((m) => m.supportedGenerationMethods?.includes('generateContent'))
    .filter((m) => !NON_TEXT_MODEL_RE.test(normalizeModelId(m.name)))
    .map((m) => {
      const id = normalizeModelId(m.name)
      return {
        entry: {
          id,
          label: m.displayName ?? id,
          description: m.description ?? '',
          tier: 'free' as const,
          contextWindow: m.inputTokenLimit ?? 0,
          maxOutputTokens: m.outputTokenLimit ?? 0,
          supportsThinking: m.thinking ?? false,
          rpdSoftLimit: RPD_SOFT_LIMIT,
        },
        fullChat: isFullChatModel(m.supportedGenerationMethods ?? []),
      }
    })
    // The schema above cannot express "positive if present" on the raw record,
    // so drop anything the provider described incompletely.
    .filter(({ entry }) => entry.contextWindow > 0 && entry.maxOutputTokens > 0)
    // Full-featured chat models first, then alphabetical: the first entry is
    // the default chat/parser/rewrite model.
    .sort(
      (a, b) =>
        Number(b.fullChat) - Number(a.fullChat) ||
        a.entry.label.localeCompare(b.entry.label),
    )
    .map(({ entry }) => entry)

  if (entries.length === 0) {
    return { ok: false, error: 'provider returned no chat models' }
  }

  return { ok: true, catalog: entries }
}

/** First entry (alphabetically earliest label) — the default chat model. */
export function defaultChatModel(
  catalog: ModelCatalog,
): ModelCatalogEntry | null {
  return catalog[0] ?? null
}
