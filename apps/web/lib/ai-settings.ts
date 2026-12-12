import type {
  AiSettings,
  AiSettingsDefaults,
  ModelCatalog,
} from '@virallens/shared'

/**
 * The user's parser/rewrite model picks live in the browser (localStorage) —
 * never in the database. They are sent with the requests that need them, and
 * the server's `.env` values are the fallback when nothing is stored.
 */

const STORAGE_KEY = 'virallens.ai-settings'

/** Read raw stored settings; null when absent or unreadable. */
export function readStoredSettings(): Partial<AiSettings> | null {
  if (typeof window === 'undefined') return null
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY)
    if (!raw) return null
    const parsed: unknown = JSON.parse(raw)
    if (typeof parsed !== 'object' || parsed === null) return null
    return parsed as Partial<AiSettings>
  } catch {
    return null
  }
}

export function writeStoredSettings(settings: AiSettings): void {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(settings))
  } catch {
    // Private mode / quota exceeded — the session still works with defaults.
  }
}

/**
 * Merge stored picks with the server defaults, dropping anything the
 * provider no longer offers (a renamed or retired model id) so the UI never
 * points at a model that cannot be called.
 */
export function resolveSettings(
  stored: Partial<AiSettings> | null,
  catalog: ModelCatalog,
  defaults: AiSettingsDefaults,
): AiSettings {
  const available = new Set(catalog.map((m) => m.id))
  const pick = (candidate: unknown, fallback: string) =>
    typeof candidate === 'string' && available.has(candidate)
      ? candidate
      : fallback

  return {
    parseModel: pick(stored?.parseModel, defaults.parseModel),
    rewriteModel: pick(stored?.rewriteModel, defaults.rewriteModel),
  }
}

/** Apply a partial change on top of the current settings. */
export function mergeSettings(
  current: AiSettings,
  patch: Partial<AiSettings>,
): AiSettings {
  return { ...current, ...patch }
}
