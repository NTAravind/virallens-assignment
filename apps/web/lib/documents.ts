import type {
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
