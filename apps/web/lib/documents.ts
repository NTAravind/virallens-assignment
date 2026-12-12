import type {
  DeleteDocumentResponse,
  DeleteDocumentResult,
  DocumentResponse,
  DocumentSummary,
  DocumentsResponse,
  UploadResponse,
} from '@virallens/shared'
import { apiFetch } from './api'

/**
 * Client-side helpers for the documents API.
 *
 * The upload sends the raw file bytes (the file's own MIME type as
 * `Content-Type`) and the metadata in headers — no multipart encoding, so
 * the body is streamed to the API once.
 */

export const MAX_UPLOAD_BYTES = 25 * 1024 * 1024

export const ACCEPTED_FILE_TYPES = [
  'application/pdf',
  'text/plain',
  'text/markdown',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
]

export function isAcceptedFile(file: File): boolean {
  if (ACCEPTED_FILE_TYPES.includes(file.type)) return true
  // Some browsers report an empty type for .md and .txt files.
  return /\.(pdf|txt|md|docx)$/i.test(file.name)
}

export async function listDocuments(): Promise<{
  documents: DocumentSummary[]
  error: string | null
}> {
  const { data, error } = await apiFetch<DocumentsResponse>('/api/v1/documents')
  return { documents: data?.documents ?? [], error }
}

export async function getDocument(id: string): Promise<{
  document: DocumentSummary | null
  error: string | null
}> {
  const { data, error } = await apiFetch<DocumentResponse>(
    `/api/v1/documents/${encodeURIComponent(id)}`,
  )
  return { document: data?.document ?? null, error }
}

export async function uploadDocument(
  file: File,
  options: { title?: string; parseModel?: string } = {},
): Promise<{ document: DocumentSummary | null; error: string | null }> {
  const { data, error } = await apiFetch<UploadResponse>('/api/v1/documents', {
    method: 'POST',
    headers: {
      'Content-Type': file.type || 'application/octet-stream',
      'x-file-name': encodeURIComponent(file.name),
      ...(options.title ? { 'x-document-title': options.title } : {}),
      ...(options.parseModel ? { 'x-parse-model': options.parseModel } : {}),
    },
    body: file,
  })
  return { document: data?.document ?? null, error }
}

/**
 * Upload a new version of an existing document (R3).
 *
 * The old version stays answerable until the new one is fully ingested and
 * the pointer is swapped in one transaction.
 */
export async function uploadDocumentVersion(
  documentId: string,
  file: File,
  options: { parseModel?: string } = {},
): Promise<{ document: DocumentSummary | null; error: string | null }> {
  const { data, error } = await apiFetch<UploadResponse>(
    `/api/v1/documents/${encodeURIComponent(documentId)}/versions`,
    {
      method: 'POST',
      headers: {
        'Content-Type': file.type || 'application/octet-stream',
        'x-file-name': encodeURIComponent(file.name),
        ...(options.parseModel ? { 'x-parse-model': options.parseModel } : {}),
      },
      body: file,
    },
  )
  return { document: data?.document ?? null, error }
}

/**
 * Retry a failed ingestion.
 *
 * The same version is re-queued — the file is already stored, so nothing is
 * uploaded again and the document keeps its version number.
 */
export async function retryDocument(
  documentId: string,
): Promise<{ document: DocumentSummary | null; error: string | null }> {
  const { data, error } = await apiFetch<DocumentResponse>(
    `/api/v1/documents/${encodeURIComponent(documentId)}/retry`,
    { method: 'POST' },
  )
  return { document: data?.document ?? null, error }
}

/**
 * Delete a document (R6).
 *
 * The file, the versions and the chunks are gone; the answers that quoted
 * the document are redacted but keep their place in the thread.
 */
export async function deleteDocument(
  documentId: string,
): Promise<{ result: DeleteDocumentResult | null; error: string | null }> {
  const { data, error } = await apiFetch<DeleteDocumentResponse>(
    `/api/v1/documents/${encodeURIComponent(documentId)}`,
    { method: 'DELETE' },
  )
  return { result: data?.result ?? null, error }
}
