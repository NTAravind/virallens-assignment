/**
 * Provider error helpers.
 *
 * The Gemini API answers 429 for two very different situations: a burst
 * limit (retry in a few seconds) and an exhausted **daily** quota of the
 * free tier (retry tomorrow). The status code is the same; only the message
 * tells them apart. The AI SDK also wraps the provider error in its own
 * retry error, so the useful information lives in the `cause` chain — every
 * helper here walks that chain.
 */

/** How deep the `cause` chain is followed. */
const MAX_CAUSE_DEPTH = 5

/** The error and its causes, outermost first. */
export function errorChain(error: unknown): unknown[] {
  const chain: unknown[] = []
  let current: unknown = error
  for (let depth = 0; depth < MAX_CAUSE_DEPTH; depth += 1) {
    if (current === null || current === undefined) break
    chain.push(current)
    const next = (current as { cause?: unknown }).cause
    if (next === current) break
    current = next
  }
  return chain
}

/** Every message of the error chain. */
export function errorMessages(error: unknown): string[] {
  return errorChain(error).map((entry) => {
    if (entry instanceof Error) return entry.message
    if (typeof entry === 'string') return entry
    try {
      return JSON.stringify(entry)
    } catch {
      return String(entry)
    }
  })
}

/** The HTTP status code of the error, if the chain carries one. */
export function statusCodeOf(error: unknown): number | undefined {
  for (const entry of errorChain(error)) {
    const candidate = entry as {
      statusCode?: unknown
      status?: unknown
    }
    if (typeof candidate.statusCode === 'number') return candidate.statusCode
    if (typeof candidate.status === 'number') return candidate.status
  }
  return undefined
}

/**
 * True for the status codes the provider uses for rate limits (429) and for
 * a temporarily unavailable backend (503).
 */
export function isRateLimited(error: unknown): boolean {
  const status = statusCodeOf(error)
  return status === 429 || status === 503
}

/**
 * True when the free tier's **daily** quota is used up.
 *
 * The provider says "quota exceeded … per day" and names the time of the
 * next reset. Retrying immediately is pointless — the request has to wait
 * for tomorrow — so the ingestion marks the version as failed with a clear
 * message instead of burning its retries.
 */
export function isDailyQuotaExceeded(error: unknown): boolean {
  const message = errorMessages(error).join('\n')
  return /quota exceeded/i.test(message) && /per day|daily/i.test(message)
}

/**
 * True when the error is an abort (the browser closed the connection).
 * An aborted request is not a failure worth reporting.
 */
export function isAbort(error: unknown): boolean {
  return errorChain(error).some(
    (entry) =>
      (entry as { name?: string })?.name === 'AbortError' ||
      (entry as { name?: string })?.name === 'AI_AbortError',
  )
}
