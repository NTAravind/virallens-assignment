import {
  ALLOWED_MIME_TYPES,
  deleteDocumentResponseSchema,
  documentsResponseSchema,
  documentResponseSchema,
} from '@virallens/shared'
import { Router, raw, type Request, type Response } from 'express'
import type { SupabaseClient } from '@supabase/supabase-js'
import { auth, requireAuth } from '../middleware/auth.js'
import {
  toDocumentSummary,
  type DocumentWithVersions,
  type VersionRow,
} from '../lib/documents.js'
import { deleteDocument } from '../lib/deletion.js'
import { env } from '../env.js'
import { fetchChatModels, resolveDefaultModel } from '../lib/model-catalog.js'

/**
 * Documents API.
 *
 * The upload sends the raw file bytes (`Content-Type` is the file's MIME
 * type) with the metadata in headers — no multipart parser needed and the
 * body is never buffered twice.
 */
export const documentsRouter = Router()

const MAX_BYTES = env.MAX_UPLOAD_MB * 1024 * 1024

const DOCUMENT_SELECT =
  // The FK hint is required: `documents` references `document_versions`
  // twice (via document_id and via current_version_id), so PostgREST
  // cannot pick the relationship on its own.
  'id, title, created_at, updated_at, current_version_id, document_versions!document_versions_document_id_fkey(id, document_id, user_id, version_number, file_name, mime_type, size_bytes, status, progress, error, summary, suggested_questions, flags, page_count, created_at)'

/** Which model parses the document: the user's pick, else the server default. */
async function resolveParseModel(candidate: string | undefined) {
  try {
    const catalog = await fetchChatModels()
    const defaultModel = await resolveDefaultModel(catalog)
    if (candidate && catalog.some((model) => model.id === candidate)) {
      return candidate
    }
    return defaultModel.id
  } catch {
    return env.PARSE_MODEL || candidate || 'gemini-3-flash-preview'
  }
}

type UploadedFile = {
  body: Buffer
  mimeType: string
  fileName: string
}

/** Validate the raw body and the headers of an upload. */
function readUpload(req: Request, res: Response): UploadedFile | null {
  const body = req.body
  if (!Buffer.isBuffer(body) || body.length === 0) {
    res.status(400).json({ error: 'empty_file' })
    return null
  }
  if (body.length > MAX_BYTES) {
    res.status(413).json({ error: 'file_too_large' })
    return null
  }

  const mimeType = (req.headers['content-type'] ?? '')
    .split(';')[0]!
    .trim()
    .toLowerCase()
  if (!(ALLOWED_MIME_TYPES as readonly string[]).includes(mimeType)) {
    res.status(415).json({ error: 'unsupported_file_type' })
    return null
  }

  const fileName = decodeURIComponent(
    (req.headers['x-file-name'] as string | undefined) ?? 'document',
  )

  return { body, mimeType, fileName }
}

/**
 * Store the file, create the version row and queue the ingestion.
 *
 * The version is `queued` until the worker has parsed, chunked and embedded
 * it; only then does `finalize_document_version` swap the pointer (R3).
 */
async function createVersion(options: {
  supabase: SupabaseClient
  userId: string
  documentId: string
  versionNumber: number
  upload: UploadedFile
  parseModel: string
}) {
  const { supabase, userId, documentId, versionNumber, upload, parseModel } =
    options

  const extension =
    upload.mimeType === 'application/pdf'
      ? '.pdf'
      : upload.mimeType === 'text/markdown'
        ? '.md'
        : upload.mimeType === 'text/plain'
          ? '.txt'
          : '.bin'
  const storagePath = `${userId}/${documentId}/${crypto.randomUUID()}${extension}`

  const { data: version, error: versionError } = await supabase
    .from('document_versions')
    .insert({
      document_id: documentId,
      user_id: userId,
      version_number: versionNumber,
      file_name: upload.fileName,
      mime_type: upload.mimeType,
      size_bytes: upload.body.length,
      storage_path: storagePath,
      status: 'queued',
      parse_model: parseModel,
    })
    .select('id')
    .single()

  if (versionError || !version) {
    throw new Error(`could_not_create_version: ${versionError?.message}`)
  }

  const { error: uploadError } = await supabase.storage
    .from('documents')
    .upload(storagePath, upload.body, {
      contentType: upload.mimeType,
      upsert: false,
    })
  if (uploadError) {
    await supabase
      .from('document_versions')
      .update({ status: 'failed', error: uploadError.message })
      .eq('id', version.id)
    throw new Error(`could_not_store_file: ${uploadError.message}`)
  }

  const { error: jobError } = await supabase.from('ingestion_jobs').insert({
    version_id: version.id,
    user_id: userId,
    status: 'queued',
    parse_model: parseModel,
  })
  if (jobError) {
    await supabase
      .from('document_versions')
      .update({ status: 'failed', error: jobError.message })
      .eq('id', version.id)
    throw new Error(`could_not_queue_ingestion: ${jobError.message}`)
  }

  return { version: version as { id: string }, storagePath }
}

documentsRouter.post(
  '/documents',
  requireAuth,
  raw({ type: '*/*', limit: env.MAX_UPLOAD_MB + 'mb' }),
  async (req, res, next) => {
    try {
      const { userId, supabase } = auth(req)

      const upload = readUpload(req, res)
      if (!upload) return

      const titleHeader = req.headers['x-document-title'] as string | undefined
      const title =
        titleHeader?.trim() ||
        upload.fileName
          .replace(/\.[^.]+$/, '')
          .replace(/[_-]+/g, ' ')
          .trim() ||
        'Untitled document'

      const parseModel = await resolveParseModel(
        req.headers['x-parse-model'] as string | undefined,
      )

      const { data: document, error: documentError } = await supabase
        .from('documents')
        .insert({ user_id: userId, title })
        .select('id, title, created_at, updated_at, current_version_id')
        .single()
      if (documentError || !document) {
        res.status(500).json({ error: 'could_not_create_document' })
        return
      }

      let created
      try {
        created = await createVersion({
          supabase,
          userId,
          documentId: document.id,
          versionNumber: 1,
          upload,
          parseModel,
        })
      } catch (error) {
        console.error('[documents] upload failed:', error)
        const code = String((error as Error).message).split(':')[0]
        res
          .status(code === 'could_not_store_file' ? 500 : 500)
          .json({ error: code || 'could_not_store_file' })
        return
      }

      const summary = toDocumentSummary({
        ...(document as DocumentWithVersions),
        document_versions: [
          {
            id: created.version.id,
            version_number: 1,
            file_name: upload.fileName,
            mime_type: upload.mimeType,
            size_bytes: upload.body.length,
            status: 'queued',
            progress: 0,
            error: null,
            summary: null,
            suggested_questions: [],
            flags: {},
            page_count: null,
            created_at: new Date().toISOString(),
          },
        ],
      })

      res.status(201).json(documentResponseSchema.parse({ document: summary }))
    } catch (err) {
      next(err)
    }
  },
)

/**
 * Upload a new version of an existing document (R3).
 *
 * The old version stays `current` — and therefore answerable — until the
 * new one is fully ingested and the pointer is swapped in one transaction.
 */
documentsRouter.post(
  '/documents/:id/versions',
  requireAuth,
  raw({ type: '*/*', limit: env.MAX_UPLOAD_MB + 'mb' }),
  async (req, res, next) => {
    try {
      const { userId, supabase } = auth(req)

      const upload = readUpload(req, res)
      if (!upload) return

      // RLS decides whether the document exists for this user: the row of
      // another user is simply not found.
      const { data: document, error: documentError } = await supabase
        .from('documents')
        .select('id, title, created_at, updated_at, current_version_id')
        .eq('id', req.params.id)
        .maybeSingle()

      if (documentError) {
        res.status(500).json({ error: 'could_not_load_document' })
        return
      }
      if (!document) {
        res.status(404).json({ error: 'not_found' })
        return
      }

      const { data: versions } = await supabase
        .from('document_versions')
        .select('version_number')
        .eq('document_id', document.id)
        .order('version_number', { ascending: false })
        .limit(1)

      const latest =
        (versions?.[0] as VersionRow | undefined)?.version_number ?? 0
      const versionNumber = latest + 1

      const parseModel = await resolveParseModel(
        req.headers['x-parse-model'] as string | undefined,
      )

      try {
        await createVersion({
          supabase,
          userId,
          documentId: document.id,
          versionNumber,
          upload,
          parseModel,
        })
      } catch (error) {
        console.error('[documents] new version failed:', error)
        const code = String((error as Error).message).split(':')[0]
        res.status(500).json({ error: code || 'could_not_store_file' })
        return
      }

      // The document now points at the *old* version until the swap; the UI
      // shows the new version as pending.
      const { data: fresh, error: freshError } = await supabase
        .from('documents')
        .select(DOCUMENT_SELECT)
        .eq('id', document.id)
        .maybeSingle()

      if (freshError || !fresh) {
        res.status(500).json({ error: 'could_not_load_document' })
        return
      }

      res.status(201).json(
        documentResponseSchema.parse({
          document: toDocumentSummary(fresh as DocumentWithVersions),
        }),
      )
    } catch (err) {
      next(err)
    }
  },
)

/**
 * Delete a document (R6).
 *
 * The file, the versions, the chunks and the citations are gone; the answers
 * that quoted it are redacted but keep their place in the thread.
 */
documentsRouter.delete(
  '/documents/:id',
  requireAuth,
  async (req, res, next) => {
    try {
      const { userId, supabase } = auth(req)

      const { data: document } = await supabase
        .from('documents')
        .select('id')
        .eq('id', req.params.id)
        .maybeSingle()

      if (!document) {
        res.status(404).json({ error: 'not_found' })
        return
      }

      const result = await deleteDocument(supabase, userId, req.params.id)
      res.json(deleteDocumentResponseSchema.parse({ result }))
    } catch (err) {
      next(err)
    }
  },
)

/**
 * Retry a failed ingestion.
 *
 * The **same version** is re-queued: the file is already in Storage, so a
 * retry neither creates a new version nor burns a version number, and the
 * document keeps the version it had. The jobs of that version are closed
 * first, so the worker can never ingest the same version twice.
 */
documentsRouter.post(
  '/documents/:id/retry',
  requireAuth,
  async (req, res, next) => {
    try {
      const { userId, supabase } = auth(req)

      // RLS decides whether the document exists for this user: the document
      // of another user is simply not found.
      const { data: document, error: documentError } = await supabase
        .from('documents')
        .select('id')
        .eq('id', req.params.id)
        .maybeSingle()

      if (documentError) {
        res.status(500).json({ error: 'could_not_load_document' })
        return
      }
      if (!document) {
        res.status(404).json({ error: 'not_found' })
        return
      }

      const { data: versions } = await supabase
        .from('document_versions')
        .select('id, version_number, status, parse_model')
        .eq('document_id', document.id)
        .order('version_number', { ascending: false })
        .limit(1)

      const version = versions?.[0] as
        | {
            id: string
            version_number: number
            status: string
            parse_model: string | null
          }
        | undefined

      if (!version) {
        res.status(404).json({ error: 'not_found' })
        return
      }
      // Only a failed version can be retried — anything else is either
      // running or already answerable.
      if (version.status !== 'failed') {
        res.status(409).json({ error: 'not_failed' })
        return
      }

      // Close the older jobs of this version: one ingestion at a time.
      const { error: closeError } = await supabase
        .from('ingestion_jobs')
        .update({
          status: 'failed',
          locked_at: null,
          last_error: 'superseded by a manual retry',
        })
        .eq('version_id', version.id)
        .in('status', ['queued', 'running'])

      if (closeError) {
        res.status(500).json({ error: 'could_not_close_job' })
        return
      }

      const { error: resetError } = await supabase
        .from('document_versions')
        .update({ status: 'queued', progress: 0, error: null })
        .eq('id', version.id)

      if (resetError) {
        res.status(500).json({ error: 'could_not_reset_version' })
        return
      }

      const { error: jobError } = await supabase.from('ingestion_jobs').insert({
        version_id: version.id,
        user_id: userId,
        status: 'queued',
        parse_model: version.parse_model,
      })

      if (jobError) {
        // The retry could not be queued: put the version back into the
        // failed state, so the user can try again.
        await supabase
          .from('document_versions')
          .update({
            status: 'failed',
            error: `could not queue the retry: ${jobError.message}`,
          })
          .eq('id', version.id)
        res.status(500).json({ error: 'could_not_queue_ingestion' })
        return
      }

      const { data: fresh, error: freshError } = await supabase
        .from('documents')
        .select(DOCUMENT_SELECT)
        .eq('id', document.id)
        .maybeSingle()

      if (freshError || !fresh) {
        res.status(500).json({ error: 'could_not_load_document' })
        return
      }

      res.status(202).json(
        documentResponseSchema.parse({
          document: toDocumentSummary(fresh as DocumentWithVersions),
        }),
      )
    } catch (err) {
      next(err)
    }
  },
)

documentsRouter.get('/documents', requireAuth, async (req, res, next) => {
  try {
    const { supabase } = auth(req)
    const { data, error } = await supabase
      .from('documents')
      .select(DOCUMENT_SELECT)
      .order('created_at', { ascending: false })
      .limit(100)

    if (error) {
      res.status(500).json({ error: 'could_not_list_documents' })
      return
    }

    const documents = (data as DocumentWithVersions[]).map(toDocumentSummary)
    res.json(documentsResponseSchema.parse({ documents }))
  } catch (err) {
    next(err)
  }
})

documentsRouter.get('/documents/:id', requireAuth, async (req, res, next) => {
  try {
    const { supabase } = auth(req)
    const { data, error } = await supabase
      .from('documents')
      .select(DOCUMENT_SELECT)
      .eq('id', req.params.id)
      .maybeSingle()

    if (error) {
      res.status(500).json({ error: 'could_not_load_document' })
      return
    }
    if (!data) {
      res.status(404).json({ error: 'not_found' })
      return
    }

    res.json(
      documentResponseSchema.parse({
        document: toDocumentSummary(data as DocumentWithVersions),
      }),
    )
  } catch (err) {
    next(err)
  }
})
