import {
  parseModelCatalog,
  type AiSettingsDefaults,
  type ModelCatalog,
  type ModelCatalogEntry,
} from '@virallens/shared'
import { env } from '../env.js'

/**
 * The chat model catalog is fetched live from the Gemini provider — there is
 * no `models` table and no hard-coded id list (the user's requirement for
 * this build). The key never leaves the server.
 *
 * The response changes rarely, so it is cached in memory for a few minutes;
 * `fetchChatModels(true)` forces a refresh.
 */

const CACHE_TTL_MS = 5 * 60_000

let cache: { catalog: ModelCatalog; fetchedAt: number } | null = null

export class ModelCatalogError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message)
    this.name = 'ModelCatalogError'
  }
}

export async function fetchChatModels(force = false): Promise<ModelCatalog> {
  const now = Date.now()
  if (!force && cache && now - cache.fetchedAt < CACHE_TTL_MS) {
    return cache.catalog
  }

  if (!env.GOOGLE_GENERATIVE_AI_API_KEY) {
    throw new ModelCatalogError('GOOGLE_GENERATIVE_AI_API_KEY is not set', 503)
  }

  const url = new URL(`${env.GOOGLE_API_BASE}/models`)
  url.searchParams.set('key', env.GOOGLE_GENERATIVE_AI_API_KEY)
  url.searchParams.set('pageSize', '200')

  const response = await fetch(url, { signal: AbortSignal.timeout(15_000) })
  if (!response.ok) {
    throw new ModelCatalogError(
      `provider model list failed (${response.status})`,
      502,
    )
  }

  const parsed = parseModelCatalog(await response.json())
  if (!parsed.ok) {
    throw new ModelCatalogError(parsed.error, 502)
  }

  // Optional env allowlist narrows the provider list (never widens it).
  const allow = env.CHAT_MODELS.split(',')
    .map((id) => id.trim())
    .filter(Boolean)
  const catalog = allow.length
    ? parsed.catalog.filter((m) => allow.includes(m.id))
    : parsed.catalog
  if (catalog.length === 0) {
    throw new ModelCatalogError('no chat models available', 502)
  }

  cache = { catalog, fetchedAt: now }
  return catalog
}

/**
 * Server defaults for the settings dialog: `.env` picks when they are set and
 * present in the catalog, otherwise the model this key can actually call.
 */
export function defaultSettings(
  catalog: ModelCatalog,
  chatModel: string,
): AiSettingsDefaults {
  const fallback = chatModel || catalog[0]!.id
  const pick = (configured: string) =>
    configured && catalog.some((m) => m.id === configured)
      ? configured
      : fallback

  return {
    chatModel: fallback,
    parseModel: pick(env.PARSE_MODEL),
    rewriteModel: pick(env.REWRITE_MODEL),
    embedModel: env.EMBED_MODEL,
    gateMinScore: env.GATE_MIN_SCORE,
  }
}

/** Attach the cached availability results to the catalog entries. */
export function annotateAvailability(catalog: ModelCatalog): ModelCatalog {
  return catalog.map((model) => {
    const cached = availabilityCache.get(model.id)
    if (!cached) return model
    return { ...model, available: cached.available }
  })
}

/** Test hook: drop the in-memory cache. */
export function clearModelCache() {
  cache = null
  availabilityCache.clear()
}

/* -------------------------------------------------------------------------- */
/* Availability probing                                                        */
/* -------------------------------------------------------------------------- */

/**
 * The provider's model list is not a promise that a given key may call a
 * given model. With this key (a free-tier one) `gemini-2.5-*` answers
 * "no longer available to new users", `antigravity-*` only works with the
 * new Interactions API, and some models have a free-tier quota of 0.
 *
 * `countTokens` is the cheapest way to find out: it answers 404 for models
 * this key cannot use and 200 for the ones it can, and it does not consume
 * the generation quota.
 */
const availabilityCache = new Map<
  string,
  { available: boolean; reason?: string; checkedAt: number }
>()
const AVAILABILITY_TTL_MS = 60 * 60_000

export type Availability = {
  available: boolean
  reason?: string
}

export async function probeModelAvailability(
  modelId: string,
): Promise<Availability> {
  const cached = availabilityCache.get(modelId)
  if (cached && Date.now() - cached.checkedAt < AVAILABILITY_TTL_MS) {
    return { available: cached.available, reason: cached.reason }
  }

  if (!env.GOOGLE_GENERATIVE_AI_API_KEY) {
    return { available: false, reason: 'missing API key' }
  }

  const url = new URL(`${env.GOOGLE_API_BASE}/models/${modelId}:countTokens`)
  url.searchParams.set('key', env.GOOGLE_GENERATIVE_AI_API_KEY)

  let result: Availability
  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ role: 'user', parts: [{ text: 'ping' }] }],
      }),
      signal: AbortSignal.timeout(15_000),
    })
    if (response.ok) {
      result = { available: true }
    } else {
      const payload = (await response.json().catch(() => null)) as {
        error?: { message?: string }
      }
      result = {
        available: false,
        reason:
          payload?.error?.message?.split('\n')[0] ?? `HTTP ${response.status}`,
      }
    }
  } catch (err) {
    result = {
      available: false,
      reason: err instanceof Error ? err.message : 'probe failed',
    }
  }

  availabilityCache.set(modelId, { ...result, checkedAt: Date.now() })
  return result
}

/**
 * The default chat model is the first catalog entry this key can actually
 * call. Probes are cached for an hour, so the catalogue route costs at most
 * a handful of cheap `countTokens` calls per hour.
 */
export async function resolveDefaultModel(
  catalog: ModelCatalog,
): Promise<ModelCatalogEntry> {
  for (const model of catalog) {
    const availability = await probeModelAvailability(model.id)
    if (availability.available) {
      return { ...model, available: true }
    }
  }
  // Nothing probed successfully (e.g. the provider is unreachable): fall back
  // to the first entry and let the actual call surface the error.
  return catalog[0]!
}
