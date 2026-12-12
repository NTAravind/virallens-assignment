'use client'

import type {
  AiSettings,
  AiSettingsDefaults,
  ModelCatalog,
  ModelsResponse,
} from '@virallens/shared'
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react'
import { apiFetch } from '@/lib/api'
import {
  mergeSettings,
  readStoredSettings,
  resolveSettings,
  writeStoredSettings,
} from '@/lib/ai-settings'

type Status = 'loading' | 'ready' | 'error'

type AiSettingsContextValue = {
  status: Status
  /** Live catalog fetched from the provider (empty until ready). */
  catalog: ModelCatalog
  defaults: AiSettingsDefaults | null
  /** Current picks: stored values merged over the server defaults. */
  settings: AiSettings | null
  error: string | null
  /** Persist a change to localStorage; it rides along on later requests. */
  update: (patch: Partial<AiSettings>) => void
  /** Re-read the catalog from the provider (e.g. after a failure). */
  refresh: () => void
}

const AiSettingsContext = createContext<AiSettingsContextValue | null>(null)

export function AiSettingsProvider({
  children,
}: {
  children: React.ReactNode
}) {
  const [status, setStatus] = useState<Status>('loading')
  const [catalog, setCatalog] = useState<ModelCatalog>([])
  const [defaults, setDefaults] = useState<AiSettingsDefaults | null>(null)
  const [settings, setSettings] = useState<AiSettings | null>(null)
  const [error, setError] = useState<string | null>(null)

  /** Push a provider response into state (always called async). */
  const apply = useCallback(
    (data: ModelsResponse | null, fetchError: string | null) => {
      if (!data || fetchError) {
        setStatus('error')
        setError(fetchError ?? 'Could not load models')
        return
      }
      setCatalog(data.models)
      setDefaults(data.defaults)
      setSettings(
        resolveSettings(readStoredSettings(), data.models, data.defaults),
      )
      setStatus('ready')
    },
    [],
  )

  // Initial load: the state already starts as 'loading', and the response is
  // applied in a promise callback (never synchronously in the effect body).
  useEffect(() => {
    let cancelled = false
    apiFetch<ModelsResponse>('/api/v1/models').then(({ data, error }) => {
      if (!cancelled) apply(data, error)
    })
    return () => {
      cancelled = true
    }
  }, [apply])

  /** Manual retry: shows the loading state while it runs. */
  const refresh = useCallback(async () => {
    setStatus('loading')
    setError(null)
    const { data, error } = await apiFetch<ModelsResponse>('/api/v1/models')
    apply(data, error)
  }, [apply])

  const update = useCallback((patch: Partial<AiSettings>) => {
    setSettings((current) => {
      if (!current) return current
      const next = mergeSettings(current, patch)
      writeStoredSettings(next)
      return next
    })
  }, [])

  const value = useMemo<AiSettingsContextValue>(
    () => ({
      status,
      catalog,
      defaults,
      settings,
      error,
      update,
      refresh: () => void refresh(),
    }),
    [status, catalog, defaults, settings, error, update, refresh],
  )

  return (
    <AiSettingsContext.Provider value={value}>
      {children}
    </AiSettingsContext.Provider>
  )
}

export function useAiSettings(): AiSettingsContextValue {
  const ctx = useContext(AiSettingsContext)
  if (!ctx) {
    throw new Error('useAiSettings must be used inside <AiSettingsProvider>')
  }
  return ctx
}
