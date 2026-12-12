import { embedMany } from 'ai'
import { google } from '@ai-sdk/google'
import { env } from '../env.js'

/**
 * Embeddings for retrieval.
 *
 * The Gemini embedding endpoint returns **unnormalized** vectors (measured
 * L2 norm ≈ 0.58), while the `vector_cosine_ops` index and the
 * `<->` distance in `match_chunks` assume unit vectors. Every vector is
 * therefore L2-normalized here, once, before it is stored.
 *
 * The free tier answers 429 when the per-minute or per-day quota is hit, so
 * requests are retried with exponential backoff and jitter; the caller can
 * report "rate limited, retrying" while that happens.
 */

/** Small batches: the free tier is rate limited and one huge batch fails. */
export const EMBED_BATCH_SIZE = 16

const MAX_ATTEMPTS = 4
const BASE_DELAY_MS = 1_000
const MAX_DELAY_MS = 30_000

export type EmbedTaskType = 'RETRIEVAL_DOCUMENT' | 'RETRIEVAL_QUERY'

/** L2-normalize a vector. A zero vector is returned unchanged. */
export function l2Normalize(vector: number[]): number[] {
  let sum = 0
  for (const value of vector) sum += value * value
  const norm = Math.sqrt(sum)
  if (norm === 0) return vector
  return vector.map((value) => value / norm)
}

/** True for the status codes the provider uses for rate limits. */
export function isRateLimited(error: unknown): boolean {
  const status = (error as { statusCode?: number })?.statusCode
  return status === 429 || status === 503
}

/** Backoff with full jitter, so parallel workers do not retry in lockstep. */
export function backoffDelay(attempt: number, random = Math.random): number {
  const ceiling = Math.min(MAX_DELAY_MS, BASE_DELAY_MS * 2 ** attempt)
  return Math.floor(random() * ceiling)
}

export type EmbedOptions = {
  taskType: EmbedTaskType
  /** Called before each retry so the UI can show "rate limited, retrying". */
  onRateLimit?: (attempt: number, delayMs: number) => void
  signal?: AbortSignal
}

/**
 * Embed a list of texts. Returns normalized vectors in the same order.
 */
export async function embedTexts(
  texts: string[],
  { taskType, onRateLimit, signal }: EmbedOptions,
): Promise<number[][]> {
  const model = google.embedding(env.EMBED_MODEL)
  const output: number[][] = []

  for (let offset = 0; offset < texts.length; offset += EMBED_BATCH_SIZE) {
    const batch = texts.slice(offset, offset + EMBED_BATCH_SIZE)

    let attempt = 0
    for (;;) {
      try {
        const result = await embedMany({
          model,
          values: batch,
          maxRetries: 0, // retries are handled below, with backoff + jitter
          maxParallelCalls: 1,
          abortSignal: signal,
          providerOptions: {
            google: {
              outputDimensionality: env.EMBED_DIMS,
              taskType,
            },
          },
        })
        for (const embedding of result.embeddings) {
          output.push(l2Normalize(embedding))
        }
        break
      } catch (error) {
        if (!isRateLimited(error) || attempt >= MAX_ATTEMPTS - 1) throw error
        const delayMs = backoffDelay(attempt)
        onRateLimit?.(attempt + 1, delayMs)
        attempt += 1
        await new Promise((resolve) => setTimeout(resolve, delayMs))
      }
    }
  }

  return output
}
