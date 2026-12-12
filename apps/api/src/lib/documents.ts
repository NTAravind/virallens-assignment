import type { DocumentSummary } from '@virallens/shared'

/** A document row with its versions, as returned by PostgREST. */
export type DocumentWithVersions = {
  id: string
  title: string
  created_at: string
  updated_at: string
  current_version_id: string | null
  document_versions: VersionRow[]
}

export type VersionRow = {
  id: string
  version_number: number
  file_name: string
  mime_type: string
  size_bytes: number
  status: string
  progress: number
  error: string | null
  summary: string | null
  suggested_questions: unknown
  flags: unknown
  page_count: number | null
  created_at: string
}

/**
 * The version the UI should show.
 *
 * A version that is newer than the current one wins — even while it is still
 * being ingested or if it failed: the user has to see the progress and the
 * error of the file they just uploaded. The **current** version stays
 * answerable until the atomic swap (R3), so a failed upload never takes the
 * document offline.
 */
export function pickVersion(document: DocumentWithVersions): VersionRow | null {
  const versions = [...(document.document_versions ?? [])].sort(
    (a, b) => b.version_number - a.version_number,
  )
  if (versions.length === 0) return null

  const current = versions.find(
    (version) => version.id === document.current_version_id,
  )
  const newest = versions[0]!

  if (newest.version_number > (current?.version_number ?? 0)) return newest
  return current ?? newest
}

function toStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  return value.filter((item): item is string => typeof item === 'string')
}

export function toDocumentSummary(
  document: DocumentWithVersions,
): DocumentSummary {
  const version = pickVersion(document)
  const flags = (version?.flags ?? {}) as {
    prompt_injection_suspected?: boolean
    promptInjectionSuspected?: boolean
  }

  return {
    id: document.id,
    title: document.title,
    fileName: version?.file_name ?? '',
    mimeType: version?.mime_type ?? '',
    sizeBytes: version?.size_bytes ?? 0,
    status: (version?.status ?? 'queued') as DocumentSummary['status'],
    progress: version?.progress ?? 0,
    error: version?.error ?? null,
    versionId: version?.id ?? null,
    versionNumber: version?.version_number ?? null,
    pageCount: version?.page_count ?? null,
    overview: version?.summary ?? null,
    suggestedQuestions: toStringArray(version?.suggested_questions),
    promptInjectionSuspected: Boolean(
      flags.prompt_injection_suspected ?? flags.promptInjectionSuspected,
    ),
    createdAt: document.created_at,
    updatedAt: document.updated_at,
  }
}
