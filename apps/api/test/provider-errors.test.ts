import { describe, expect, it } from 'vitest'
import {
  errorChain,
  errorMessages,
  isAbort,
  isDailyQuotaExceeded,
  isRateLimited,
  statusCodeOf,
} from '../src/lib/provider-errors.js'

/**
 * The free tier answers 429 for a burst limit *and* for an exhausted daily
 * quota. The status code is the same; only the message tells them apart —
 * and the AI SDK wraps the provider error in its own retry error, so the
 * useful information lives in the `cause` chain.
 */
describe('provider errors', () => {
  it('finds the status code through the cause chain', () => {
    const cause = Object.assign(new Error('Quota exceeded'), {
      statusCode: 429,
    })
    const wrapped = Object.assign(new Error('Failed after 3 attempts'), {
      cause,
    })
    expect(statusCodeOf(wrapped)).toBe(429)
    expect(isRateLimited(wrapped)).toBe(true)
  })

  it('recognises a 503 as a temporary failure', () => {
    expect(isRateLimited({ statusCode: 503 })).toBe(true)
    expect(isRateLimited({ statusCode: 500 })).toBe(false)
    expect(isRateLimited(new Error('boom'))).toBe(false)
  })

  it('detects the exhausted daily quota', () => {
    const error = new Error(
      'Quota exceeded for metric: generativelanguage.googleapis.com/' +
        'generate_content_free_tier_requests, limit: 20, description: ' +
        'Generate content requests per day limit exceeded on Free Tier.',
    )
    expect(isDailyQuotaExceeded(error)).toBe(true)
  })

  it('does not mistake a burst limit for the daily quota', () => {
    const error = new Error(
      'Resource has been exhausted (e.g. check quota). per minute limit exceeded',
    )
    expect(isDailyQuotaExceeded(error)).toBe(false)
  })

  it('sees the daily quota through the cause chain', () => {
    const cause = new Error(
      'Quota exceeded for metric: generate_content_free_tier_requests: ' +
        'Generate content requests per day limit exceeded',
    )
    const wrapped = new Error('Failed after 3 attempts')
    wrapped.cause = cause
    expect(isDailyQuotaExceeded(wrapped)).toBe(true)
  })

  it('collects every message of the chain', () => {
    const inner = new Error('inner')
    const outer = new Error('outer')
    outer.cause = inner
    expect(errorMessages(outer)).toEqual(['outer', 'inner'])
    expect(errorChain(outer)).toHaveLength(2)
  })

  it('survives a cause cycle', () => {
    const first = new Error('first') as Error & { cause?: unknown }
    const second = new Error('second') as Error & { cause?: unknown }
    first.cause = second
    second.cause = first
    expect(errorChain(first).length).toBeLessThanOrEqual(5)
  })

  it('recognises an abort', () => {
    const abort = new Error('aborted')
    abort.name = 'AbortError'
    expect(isAbort(abort)).toBe(true)
    expect(isAbort(new Error('boom'))).toBe(false)
  })
})
