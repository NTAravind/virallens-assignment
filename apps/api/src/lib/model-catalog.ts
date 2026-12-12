import {
  parseModelCatalog,
  type AiSettingsDefaults,
  type ModelCatalog,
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
 * present in the catalog, otherwise the first catalog entry.
 */
export function defaultSettings(catalog: ModelCatalog): AiSettingsDefaults {
  const fallback = catalog[0]!.id
  const pick = (configured: string) =>
    configured && catalog.some((m) => m.id === configured)
      ? configured
      : fallback

  return {
    parseModel: pick(env.PARSE_MODEL),
    rewriteModel: pick(env.REWRITE_MODEL),
    embedModel: env.EMBED_MODEL,
    gateMinScore: env.GATE_MIN_SCORE,
  }
}

/** Test hook: drop the in-memory cache. */
export function clearModelCache() {
  cache = null
}
