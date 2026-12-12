import {
  ALLOWED_MIME_TYPES,
  documentsResponseSchema,
  documentResponseSchema,
} from '@virallens/shared'
import { Router, raw } from 'express'
import { auth, requireAuth } from '../middleware/auth.js'
import {
  toDocumentSummary,
  type DocumentWithVersions,
} from '../lib/documents.js'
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

documentsRouter.post(
  '/documents',
  requireAuth,
  raw({ type: '*/*', limit: env.MAX_UPLOAD_MB + 'mb' }),
  async (req, res, next) => {
    try {
      const { userId, supabase } = auth(req)

      const body = req.body
      if (!Buffer.isBuffer(body) || body.length === 0) {
        res.status(400).json({ error: 'empty_file' })
        return
      }
      if (body.length > MAX_BYTES) {
        res.status(413).json({ error: 'file_too_large' })
        return
      }

      const mimeType = (req.headers['content-type'] ?? '')
        .split(';')[0]!
        .trim()
        .toLowerCase()
      if (!(ALLOWED_MIME_TYPES as readonly string[]).includes(mimeType)) {
        res.status(415).json({ error: 'unsupported_file_type' })
        return
      }

      const fileName = decodeURIComponent(
        (req.headers['x-file-name'] as string | undefined) ?? 'document',
      )
      const titleHeader = req.headers['x-document-title'] as string | undefined
      const title =
        titleHeader?.trim() ||
        fileName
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

      const extension = mimeType === 'application/pdf' ? '.pdf' : '.bin'
      const storagePath = `${userId}/${document.id}/${crypto.randomUUID()}${extension}`

      const { data: version, error: versionError } = await supabase
        .from('document_versions')
        .insert({
          document_id: document.id,
          user_id: userId,
          version_number: 1,
          file_name: fileName,
          mime_type: mimeType,
          size_bytes: body.length,
          storage_path: storagePath,
          status: 'queued',
          parse_model: parseModel,
        })
        .select('id')
        .single()
      if (versionError || !version) {
        res.status(500).json({ error: 'could_not_create_version' })
        return
      }

      const { error: uploadError } = await supabase.storage
        .from('documents')
        .upload(storagePath, body, {
          contentType: mimeType,
          upsert: false,
        })
      if (uploadError) {
        await supabase
          .from('document_versions')
          .update({ status: 'failed', error: uploadError.message })
          .eq('id', version.id)
        res.status(500).json({ error: 'could_not_store_file' })
        return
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
        res.status(500).json({ error: 'could_not_queue_ingestion' })
        return
      }

      const summary = toDocumentSummary({
        ...(document as DocumentWithVersions),
        document_versions: [
          {
            id: version.id,
            version_number: 1,
            file_name: fileName,
            mime_type: mimeType,
            size_bytes: body.length,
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

documentsRouter.get('/documents', requireAuth, async (req, res, next) => {
  try {
    const { supabase } = auth(req)
    const { data, error } = await supabase
      .from('documents')
      .select(
        // The FK hint is required: `documents` references `document_versions`
        // twice (via document_id and via current_version_id), so PostgREST
        // cannot pick the relationship on its own.
        'id, title, created_at, updated_at, current_version_id, document_versions!document_versions_document_id_fkey(id, document_id, user_id, version_number, file_name, mime_type, size_bytes, status, progress, error, summary, suggested_questions, flags, page_count, created_at)',
      )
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
      .select(
        'id, title, created_at, updated_at, current_version_id, document_versions!document_versions_document_id_fkey(id, document_id, user_id, version_number, file_name, mime_type, size_bytes, status, progress, error, summary, suggested_questions, flags, page_count, created_at)',
      )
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
