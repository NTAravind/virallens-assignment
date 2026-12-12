import { createAdminClient } from './supabase.js'
import { chunkDocument } from './chunker.js'
import { embedTexts } from './embeddings.js'
import { isDailyQuotaExceeded, isRateLimited } from './provider-errors.js'
import { parseDocument } from './parse.js'
import { env } from '../env.js'

/**
 * The ingestion worker.
 *
 * It runs inside the API process and polls the `ingestion_jobs` table. Every
 * write it makes goes through the service-role client, so **every query
 * filters by `user_id` explicitly** (R2) — the service role bypasses RLS by
 * design.
 *
 * Pipeline: download from Storage -> parse with Gemini -> chunk -> embed ->
 * store chunks -> atomic version swap. The version only becomes the
 * document's `current_version_id` after all chunks are stored (R3), so
 * retrieval never sees a half-ingested document.
 */

const MAX_ATTEMPTS = 3
const POLL_INTERVAL_MS = 5_000

type Job = {
  id: string
  version_id: string
  user_id: string
  attempts: number
  parse_model: string | null
}

type VersionRow = {
  id: string
  document_id: string
  user_id: string
  storage_path: string
  mime_type: string
  file_name: string
  parse_model: string | null
}

type DocumentRow = {
  id: string
  user_id: string
  title: string
}

/** Take the next queued job, if it is still queued when we lock it. */
export async function claimNextJob(): Promise<Job | null> {
  const admin = createAdminClient()

  const { data: candidates, error } = await admin
    .from('ingestion_jobs')
    .select('id, version_id, user_id, attempts, parse_model')
    .eq('status', 'queued')
    .order('created_at', { ascending: true })
    .limit(1)

  if (error || !candidates || candidates.length === 0) return null
  const candidate = candidates[0] as Job

  const { data: locked, error: lockError } = await admin
    .from('ingestion_jobs')
    .update({
      status: 'running',
      attempts: candidate.attempts + 1,
      locked_at: new Date().toISOString(),
    })
    .eq('id', candidate.id)
    .eq('status', 'queued')
    .select('id, version_id, user_id, attempts, parse_model')

  if (lockError || !locked || locked.length === 0) return null
  return locked[0] as Job
}

async function setVersionStatus(
  versionId: string,
  update: {
    status?: string
    progress?: number
    error?: string | null
    summary?: string
    suggested_questions?: string[]
    flags?: Record<string, unknown>
    page_count?: number
    parse_model?: string
  },
) {
  const admin = createAdminClient()
  const { error } = await admin
    .from('document_versions')
    .update(update)
    .eq('id', versionId)
  if (error) throw error
}

/** Download the original file from private Storage. */
async function downloadFile(path: string): Promise<Buffer> {
  const admin = createAdminClient()
  const { data, error } = await admin.storage.from('documents').download(path)
  if (error || !data) {
    throw new Error(
      `could not download the file (${error?.message ?? 'unknown'})`,
    )
  }
  return Buffer.from(await data.arrayBuffer())
}

/** Process one job: parse -> chunk -> embed -> store -> swap. */
export async function processJob(job: Job): Promise<void> {
  const admin = createAdminClient()

  const { data: versionRows, error: versionError } = await admin
    .from('document_versions')
    .select(
      'id, document_id, user_id, storage_path, mime_type, file_name, parse_model',
    )
    .eq('id', job.version_id)
    .eq('user_id', job.user_id)
    .limit(1)

  if (versionError || !versionRows || versionRows.length === 0) {
    await admin
      .from('ingestion_jobs')
      .update({ status: 'failed', last_error: 'version not found' })
      .eq('id', job.id)
    return
  }
  const version = versionRows[0] as VersionRow

  const { data: documentRows } = await admin
    .from('documents')
    .select('id, user_id, title')
    .eq('id', version.document_id)
    .eq('user_id', job.user_id)
    .limit(1)
  const document = documentRows?.[0] as DocumentRow | undefined
  if (!document) {
    await admin
      .from('ingestion_jobs')
      .update({ status: 'failed', last_error: 'document not found' })
      .eq('id', job.id)
    return
  }

  const parseModel = version.parse_model ?? job.parse_model ?? env.PARSE_MODEL

  try {
    await setVersionStatus(version.id, {
      status: 'parsing',
      progress: 5,
      error: null,
      parse_model: parseModel,
    })

    const bytes = await downloadFile(version.storage_path)
    const parsed = await parseDocument({
      bytes,
      mimeType: version.mime_type,
      fileName: version.file_name,
      model: parseModel,
      maxPages: env.MAX_PAGES,
    })

    await setVersionStatus(version.id, { status: 'embedding', progress: 55 })

    const chunks = chunkDocument(document.title, parsed.sections)
    if (chunks.length === 0) {
      throw new Error('the document produced no chunks')
    }

    const embeddings = await embedTexts(
      chunks.map((chunk) => chunk.embedText),
      {
        taskType: 'RETRIEVAL_DOCUMENT',
        onRateLimit: (attempt, delayMs) => {
          void setVersionStatus(version.id, {
            error: `rate limited, retrying (attempt ${attempt}, next try in ${Math.round(delayMs / 1000)}s)`,
          })
        },
      },
    )

    // The chunks are handed to a Postgres function that stores them, marks
    // the version ready and swaps `documents.current_version_id` in ONE
    // transaction (R3) — a reader never sees a half-ingested version.
    const chunkRows = chunks.map((chunk, index) => ({
      chunk_index: chunk.chunkIndex,
      content: chunk.content,
      embed_text: chunk.embedText,
      page_start: chunk.pageStart,
      page_end: chunk.pageEnd,
      heading_path: chunk.headingPath,
      content_type: chunk.contentType,
      token_count: chunk.tokenCount,
      // pgvector accepts the text representation; the function casts it.
      embedding: `[${embeddings[index]!.join(',')}]`,
    }))

    const pageCount = Math.max(
      ...parsed.sections.map((section) => section.pageEnd),
      1,
    )

    const { error: finalizeError } = await admin.rpc(
      'finalize_document_version',
      {
        p_version_id: version.id,
        p_document_id: document.id,
        p_user_id: job.user_id,
        p_summary: parsed.overview,
        p_suggested_questions: parsed.suggestedQuestions,
        p_flags: parsed.flags,
        p_page_count: pageCount,
        p_chunks: chunkRows,
      },
    )
    if (finalizeError) throw finalizeError

    await admin
      .from('ingestion_jobs')
      .update({ status: 'succeeded', locked_at: null, last_error: null })
      .eq('id', job.id)
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    const rateLimited = isRateLimited(error)

    // The daily quota of the free tier is exhausted: the provider names the
    // time of the next reset, so retrying now would only waste attempts.
    if (isDailyQuotaExceeded(error)) {
      const quotaMessage =
        'the free tier’s daily quota is used up — the document can be retried after the quota resets'
      await setVersionStatus(version.id, {
        status: 'failed',
        error: quotaMessage,
      })
      await admin
        .from('ingestion_jobs')
        .update({
          status: 'failed',
          locked_at: null,
          last_error: quotaMessage,
        })
        .eq('id', job.id)
      return
    }

    if (rateLimited && job.attempts < MAX_ATTEMPTS) {
      // Put it back in the queue; the UI shows "rate limited, retrying".
      await setVersionStatus(version.id, {
        status: 'queued',
        error: `rate limited, retrying (attempt ${job.attempts} of ${MAX_ATTEMPTS})`,
      })
      await admin
        .from('ingestion_jobs')
        .update({
          status: 'queued',
          locked_at: null,
          last_error: message,
        })
        .eq('id', job.id)
      return
    }

    await setVersionStatus(version.id, {
      status: 'failed',
      error: message.slice(0, 500),
    })
    await admin
      .from('ingestion_jobs')
      .update({
        status: 'failed',
        locked_at: null,
        last_error: message.slice(0, 500),
      })
      .eq('id', job.id)
  }
}

/** Process at most one job. Returns true when a job was handled. */
export async function runIngestionOnce(): Promise<boolean> {
  const job = await claimNextJob()
  if (!job) return false
  await processJob(job)
  return true
}

/** Start the polling worker. Returns a function that stops it. */
export function startIngestionWorker(): () => void {
  let running = false
  const timer = setInterval(() => {
    if (running) return
    running = true
    void runIngestionOnce()
      .catch((error) => {
        console.error('[ingestion] worker error:', error)
      })
      .finally(() => {
        running = false
      })
  }, POLL_INTERVAL_MS)
  timer.unref?.()
  return () => clearInterval(timer)
}
