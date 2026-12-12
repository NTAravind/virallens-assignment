import type { SupabaseClient } from '@supabase/supabase-js'
import { embedTexts } from './embeddings.js'
import { env } from '../env.js'

/**
 * Hybrid retrieval (R4).
 *
 * The query is embedded with `RETRIEVAL_QUERY` and handed to the
 * `match_chunks` Postgres function, which fuses the vector ranking with the
 * full-text ranking (RRF, k = 60) and only ever returns chunks of the
 * document's **current** version.
 *
 * The function is called through the caller's own Supabase client, so the
 * `chunks` RLS policy (`user_id = auth.uid()`) decides what is visible —
 * another user's chunks are not reachable, not filtered out afterwards (R2).
 */

/** A chunk as returned by `match_chunks`. */
export type RetrievedChunk = {
  id: string
  chunk_index: number
  content: string
  page_start: number
  page_end: number
  heading_path: string | null
  content_type: string
  token_count: number | null
  /** The hybrid RRF score — used for the order of the chunks. */
  score: number
  /** Cosine distance to the query embedding (null when it did not rank). */
  vector_distance: number | null
  /** Full-text rank of the chunk (null when the terms do not occur in it). */
  fts_rank: number | null
  document_id: string
  document_title: string
  version_id: string
  version_number: number
  file_name: string
}

export type RetrievalResult = {
  chunks: RetrievedChunk[]
  /** Best relevance on the 0..1 scale (see `relevanceOf`). */
  bestScore: number
  /** Why the answer was refused, if it was. */
  refused: boolean
  reason?: 'no_documents' | 'below_gate' | 'no_results'
}

/**
 * RRF scores are small by construction: a perfect hit contributes
 * `1 / (60 + 1) ≈ 0.0164` per ranking, so the raw maximum is `2 / 61 ≈
 * 0.0328`. The gate needs a 0..1 scale, so the raw score is divided by that
 * maximum: 1.0 = found by both rankings at the top, 0.5 = found by one.
 */
export const RRF_MAX_SCORE = 2 / 61

export function normalizeRrfScore(rawScore: number): number {
  if (!Number.isFinite(rawScore) || rawScore <= 0) return 0
  return Math.min(1, rawScore / RRF_MAX_SCORE)
}

/**
 * The relevance of a chunk on a 0..1 scale — this is what the gate looks at.
 *
 * Two signals:
 *
 * * the **vector** similarity, `1 - d² / 2` — `match_chunks` uses pgvector's
 *   `<->` (L2 distance) over unit vectors, where `||u - v||² = 2(1 - cos θ)`,
 *   so `1 - d² / 2` recovers the exact cosine similarity `cos θ`. Measured
 *   with `gemini-embedding-001`: a question that the chunk answers scores
 *   ≈ 0.65–0.86, an unrelated question ≈ 0.45 — the gap the gate uses.
 * * the **full-text** match: the query terms occur in the chunk. That is
 *   strong evidence (an exact number or name), so it counts as 0.75 — but it
 *   is not enough on its own to reach 1.0, because a single common word can
 *   match by accident.
 */
export const TEXT_MATCH_RELEVANCE = 0.75

export function relevanceOf(chunk: {
  vector_distance: number | null
  fts_rank: number | null
}): number {
  const similarity =
    chunk.vector_distance === null
      ? 0
      : Math.max(
          0,
          Math.min(1, 1 - Math.max(0, chunk.vector_distance) ** 2 / 2),
        )
  const textMatch = (chunk.fts_rank ?? 0) > 0 ? TEXT_MATCH_RELEVANCE : 0
  return Math.max(similarity, textMatch)
}

export type RetrieveOptions = {
  query: string
  supabase: SupabaseClient
  /** Narrow the search to specific documents; empty = all documents. */
  documentIds?: string[]
  /** Minimum relevance on the 0..1 scale; below it the answer is refused. */
  gateMinScore?: number
  matchCount?: number
  /** Called when the embedding endpoint is rate limited and retried. */
  onRateLimit?: (attempt: number, delayMs: number) => void
}

/** Run the hybrid search and apply the retrieval gate (R1). */
export async function retrieve(
  options: RetrieveOptions,
): Promise<RetrievalResult> {
  const {
    query,
    supabase,
    documentIds = [],
    gateMinScore = env.GATE_MIN_SCORE,
    matchCount = 8,
    onRateLimit,
  } = options

  const [embedding] = await embedTexts([query], {
    taskType: 'RETRIEVAL_QUERY',
    onRateLimit,
  })
  if (!embedding) {
    return { chunks: [], bestScore: 0, refused: true, reason: 'no_results' }
  }

  const { data, error } = await supabase.rpc('match_chunks', {
    query_embedding: `[${embedding.join(',')}]`,
    query_text: query,
    match_count: matchCount,
    document_ids: documentIds.length > 0 ? documentIds : null,
  })

  if (error) {
    throw new Error(`match_chunks failed: ${error.message}`)
  }

  const rows = (data ?? []) as RetrievedChunk[]
  const chunks = rows
    .map((row) => ({ ...row, score: normalizeRrfScore(row.score) }))
    .sort((a, b) => b.score - a.score)

  const bestScore = chunks.reduce(
    (best, chunk) => Math.max(best, relevanceOf(chunk)),
    0,
  )

  if (chunks.length === 0) {
    return { chunks, bestScore, refused: true, reason: 'no_results' }
  }
  if (bestScore < gateMinScore) {
    return { chunks, bestScore, refused: true, reason: 'below_gate' }
  }

  return { chunks, bestScore, refused: false }
}
