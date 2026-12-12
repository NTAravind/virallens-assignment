'use client'

import { useCallback, useEffect, useState } from 'react'
import type { DocumentSummary } from '@virallens/shared'
import { DocumentCard } from '@/components/documents/document-card'
import { UploadZone } from '@/components/documents/upload-zone'
import { Skeleton } from '@/components/ui/skeleton'
import {
  deleteDocument,
  listDocuments,
  retryDocument,
  uploadDocumentVersion,
} from '@/lib/documents'
import { useAiSettings } from '@/components/ai-settings-provider'

/** How often the list is refreshed while a document is still ingesting. */
const POLL_INTERVAL_MS = 3_000

/**
 * The documents screen. It polls while any document is still being ingested
 * (parsing / embedding) and stops as soon as everything is ready or failed.
 */
export function DocumentsView() {
  const { settings } = useAiSettings()
  const [documents, setDocuments] = useState<DocumentSummary[]>([])
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading')
  const [error, setError] = useState<string | null>(null)
  const [busyId, setBusyId] = useState<string | null>(null)

  const load = useCallback(async (): Promise<DocumentSummary[]> => {
    const { documents: loaded, error: loadError } = await listDocuments()
    if (loadError) {
      setStatus('error')
      setError(loadError)
      return []
    }
    setDocuments(loaded)
    setStatus('ready')
    setError(null)
    return loaded
  }, [])

  const hasPending = documents.some(
    (document) => document.status !== 'ready' && document.status !== 'failed',
  )

  /** Upload a new version of a document (R3). */
  const replace = useCallback(
    async (documentId: string, file: File) => {
      setBusyId(documentId)
      const { document, error: replaceError } = await uploadDocumentVersion(
        documentId,
        file,
        { parseModel: settings?.parseModel },
      )
      setBusyId(null)
      if (replaceError) {
        setError(replaceError)
        return
      }
      setError(null)
      if (document) {
        setDocuments((current) =>
          current.map((item) => (item.id === documentId ? document : item)),
        )
      }
    },
    [settings?.parseModel],
  )

  /**
   * Retry a failed ingestion: the same version is re-queued, the file is
   * still in Storage, so nothing has to be uploaded again.
   */
  const retry = useCallback(async (documentId: string) => {
    setBusyId(documentId)
    const { document, error: retryError } = await retryDocument(documentId)
    setBusyId(null)
    if (retryError) {
      setError(retryError)
      return
    }
    setError(null)
    if (document) {
      setDocuments((current) =>
        current.map((item) => (item.id === documentId ? document : item)),
      )
    }
  }, [])

  /** Delete a document and redact the answers that quoted it (R6). */
  const remove = useCallback(async (documentId: string) => {
    setBusyId(documentId)
    const { error: deleteError } = await deleteDocument(documentId)
    setBusyId(null)
    if (deleteError) {
      setError(deleteError)
      return
    }
    setError(null)
    setDocuments((current) => current.filter((item) => item.id !== documentId))
  }, [])

  useEffect(() => {
    let cancelled = false
    let timer: ReturnType<typeof setTimeout> | undefined

    async function poll() {
      const loaded = await load()
      if (cancelled) return
      const pending = loaded.some(
        (document) =>
          document.status !== 'ready' && document.status !== 'failed',
      )
      if (pending) timer = setTimeout(poll, POLL_INTERVAL_MS)
    }

    void poll()

    return () => {
      cancelled = true
      if (timer) clearTimeout(timer)
    }
  }, [load, hasPending])

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-6 p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-balance">
            Documents
          </h1>
          <p className="text-muted-foreground text-sm text-pretty">
            Upload files to make them searchable. Every file is parsed, chunked
            and embedded before it can be cited.
          </p>
        </div>
      </div>

      <UploadZone
        onUploaded={(document) => {
          // Show the document immediately; the poll then refreshes its state.
          setDocuments((current) => [document, ...current])
        }}
      />

      {status === 'loading' ? (
        <div className="grid gap-3">
          <Skeleton className="h-32 w-full rounded-xl" />
          <Skeleton className="h-32 w-full rounded-xl" />
        </div>
      ) : status === 'error' ? (
        <p className="text-destructive text-sm" role="alert">
          Could not load your documents: {error}
        </p>
      ) : documents.length === 0 ? (
        <div className="flex min-h-40 flex-col items-center justify-center gap-2 rounded-xl border border-dashed p-8 text-center">
          <p className="text-sm font-medium">No documents yet</p>
          <p className="text-muted-foreground text-sm">
            Upload a PDF, DOCX, TXT or MD file to get started.
          </p>
        </div>
      ) : (
        <div className="grid gap-3 lg:grid-cols-2">
          {documents.map((document) => (
            <DocumentCard
              key={document.id}
              document={document}
              busy={busyId === document.id}
              onReplace={(documentId, file) => void replace(documentId, file)}
              onDelete={(documentId) => void remove(documentId)}
              onRetry={(documentId) => void retry(documentId)}
            />
          ))}
        </div>
      )}
    </div>
  )
}
