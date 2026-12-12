import 'dotenv/config'
import { describe, expect, it } from 'vitest'
import {
  normalizeRrfScore,
  relevanceOf,
  RRF_MAX_SCORE,
  TEXT_MATCH_RELEVANCE,
} from '../src/lib/retrieval.js'

/**
 * The gate works on a 0..1 scale, but RRF scores are small by construction:
 * a chunk found by both rankings at the top scores `2 / 61 ≈ 0.0328`.
 */
describe('normalizeRrfScore', () => {
  it('maps the theoretical maximum to 1', () => {
    expect(normalizeRrfScore(RRF_MAX_SCORE)).toBe(1)
  })

  it('maps a single top hit to 0.5', () => {
    expect(normalizeRrfScore(1 / 61)).toBeCloseTo(0.5, 10)
  })

  it('maps zero, negative and broken scores to 0', () => {
    expect(normalizeRrfScore(0)).toBe(0)
    expect(normalizeRrfScore(-1)).toBe(0)
    expect(normalizeRrfScore(Number.NaN)).toBe(0)
  })

  it('never goes above 1', () => {
    expect(normalizeRrfScore(10)).toBe(1)
  })

  it('keeps the order of the raw scores', () => {
    const low = normalizeRrfScore(1 / 80)
    const high = normalizeRrfScore(1 / 61)
    expect(low).toBeLessThan(high)
  })
})

/**
 * The relevance is what the gate looks at: the cosine similarity of the
 * chunk to the query, or an exact full-text match.
 */
describe('relevanceOf', () => {
  it('turns the cosine distance into a similarity', () => {
    expect(relevanceOf({ vector_distance: 0, fts_rank: null })).toBe(1)
    expect(relevanceOf({ vector_distance: 1, fts_rank: null })).toBe(0.5)
    expect(relevanceOf({ vector_distance: 2, fts_rank: null })).toBe(0)
  })

  it('clamps the similarity to 0..1', () => {
    expect(relevanceOf({ vector_distance: -1, fts_rank: null })).toBe(1)
    expect(relevanceOf({ vector_distance: 4, fts_rank: null })).toBe(0)
  })

  it('counts a full-text match as strong evidence', () => {
    expect(relevanceOf({ vector_distance: 1.5, fts_rank: 0.8 })).toBe(
      TEXT_MATCH_RELEVANCE,
    )
  })

  it('takes the stronger of the two signals', () => {
    expect(relevanceOf({ vector_distance: 0.5, fts_rank: 0.1 })).toBeCloseTo(
      0.875,
      10,
    )
    expect(relevanceOf({ vector_distance: 0.9, fts_rank: 0.1 })).toBe(
      TEXT_MATCH_RELEVANCE,
    )
  })

  it('is zero when the chunk did not rank at all', () => {
    expect(relevanceOf({ vector_distance: null, fts_rank: null })).toBe(0)
  })

  it('separates an answered question from an unrelated one', () => {
    // Measured with gemini-embedding-001 on the test document (L2 distance on unit vectors).
    const answered = relevanceOf({ vector_distance: 0.527, fts_rank: 0.4 })
    const paraphrased = relevanceOf({ vector_distance: 0.825, fts_rank: null })
    const unrelated = relevanceOf({ vector_distance: 1.044, fts_rank: null })
    expect(answered).toBeGreaterThan(0.6)
    expect(paraphrased).toBeGreaterThan(0.6)
    expect(unrelated).toBeLessThan(0.6)
  })
})
