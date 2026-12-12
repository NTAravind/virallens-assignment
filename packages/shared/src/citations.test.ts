import { describe, expect, it } from 'vitest'
import { extractCitationMarkers, validateCitations } from './citations.js'

describe('extractCitationMarkers', () => {
  it('finds the markers in the answer, in order and without duplicates', () => {
    const text =
      'The launch is on 3 May [2]. The budget is 10k [1] and was approved [2].'
    expect(extractCitationMarkers(text)).toEqual([2, 1])
  })

  it('ignores numbers that are not citations', () => {
    expect(extractCitationMarkers('Section [A] and [x] and []')).toEqual([])
  })

  it('ignores a marker with more than two digits', () => {
    expect(extractCitationMarkers('a [123] b')).toEqual([])
  })
})

describe('validateCitations', () => {
  const sources = [{ marker: 1 }, { marker: 2 }]

  it('accepts an answer whose markers all point at a source', () => {
    const result = validateCitations(
      'It costs 10k [1] and ships in May [2].',
      sources,
    )
    expect(result.valid).toBe(true)
    expect(result.unknownMarkers).toEqual([])
    expect(result.unusedSources).toEqual([])
  })

  it('rejects a marker the model invented', () => {
    const result = validateCitations('It ships in May [7].', sources)
    expect(result.valid).toBe(false)
    expect(result.unknownMarkers).toEqual([7])
  })

  it('reports sources that were retrieved but never cited', () => {
    const result = validateCitations('It ships in May [1].', sources)
    expect(result.valid).toBe(true)
    expect(result.unusedSources).toEqual([2])
  })

  it('treats an answer without markers as valid but uncited', () => {
    const result = validateCitations('No numbers here.', sources)
    expect(result.valid).toBe(true)
    expect(result.markers).toEqual([])
    expect(result.unusedSources).toEqual([1, 2])
  })
})
