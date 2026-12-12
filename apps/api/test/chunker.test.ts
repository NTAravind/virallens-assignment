import { describe, expect, it } from 'vitest'
import type { ParsedSection } from '@virallens/shared'
import { chunkDocument, estimateTokens } from '../src/lib/chunker.js'

const section = (over: Partial<ParsedSection> = {}): ParsedSection => ({
  heading: 'Intro',
  pageStart: 1,
  pageEnd: 1,
  content: 'Hello world.',
  contentType: 'text',
  ...over,
})

describe('estimateTokens', () => {
  it('counts roughly four characters per token', () => {
    expect(estimateTokens('')).toBe(0)
    expect(estimateTokens('abcd')).toBe(1)
    expect(estimateTokens('abcde')).toBe(2)
  })
})

describe('chunkDocument', () => {
  it('returns one chunk per short section', () => {
    const chunks = chunkDocument('Doc', [section()])
    expect(chunks).toHaveLength(1)
    expect(chunks[0]).toMatchObject({
      chunkIndex: 0,
      contentType: 'text',
      headingPath: 'Intro',
      pageStart: 1,
      pageEnd: 1,
    })
    expect(chunks[0]!.embedText).toBe(
      'Document: Doc | Section: Intro\nHello world.',
    )
  })

  it('indexes chunks consecutively across sections', () => {
    const chunks = chunkDocument('Doc', [
      section({ heading: 'A' }),
      section({ heading: 'B' }),
      section({ heading: 'C' }),
    ])
    expect(chunks.map((c) => c.chunkIndex)).toEqual([0, 1, 2])
    expect(chunks.map((c) => c.headingPath)).toEqual(['A', 'B', 'C'])
  })

  it('splits long text into chunks of about the target size', () => {
    const long = Array.from(
      { length: 60 },
      (_, i) => `Paragraph ${i}. ${'word '.repeat(60)}`,
    ).join('\n\n')
    const chunks = chunkDocument('Doc', [
      section({ content: long, heading: 'Long' }),
    ])
    expect(chunks.length).toBeGreaterThan(1)
    for (const chunk of chunks) {
      expect(chunk.tokenCount).toBeLessThanOrEqual(1000)
      expect(chunk.content.length).toBeGreaterThan(0)
    }
  })

  it('keeps a paragraph together when it fits', () => {
    const content = 'One.\n\nTwo.\n\nThree.'
    const chunks = chunkDocument('Doc', [section({ content })])
    expect(chunks).toHaveLength(1)
    expect(chunks[0]!.content).toBe(content)
  })

  it('splits a long paragraph on sentence boundaries', () => {
    const content = `${'Sentence one is here. '.repeat(200)}${'Sentence two is here. '.repeat(200)}`
    const chunks = chunkDocument('Doc', [section({ content })])
    expect(chunks.length).toBeGreaterThan(1)
    expect(chunks[0]!.content).not.toContain('Sentence two')
  })

  it('keeps a table as a table chunk and repeats the header when split', () => {
    const header = '| Region | Revenue |'
    const rows = Array.from(
      { length: 200 },
      (_, i) => `| North ${i} | ${i * 1000} |`,
    )
    const table = [header, ...rows].join('\n')
    const chunks = chunkDocument('Doc', [
      section({ content: table, contentType: 'table', heading: 'Revenue' }),
    ])
    expect(chunks.length).toBeGreaterThan(1)
    expect(chunks.every((c) => c.contentType === 'table')).toBe(true)
    for (const chunk of chunks) {
      expect(chunk.content.startsWith(header)).toBe(true)
      // The header is repeated, never counted as a data row.
      expect(chunk.content.split('\n').length).toBeGreaterThan(1)
    }
    const totalRows = chunks.reduce(
      (sum, chunk) => sum + chunk.content.split('\n').length - 1,
      0,
    )
    expect(totalRows).toBe(rows.length)
  })

  it('skips empty sections', () => {
    const chunks = chunkDocument('Doc', [section({ content: '   ' })])
    expect(chunks).toHaveLength(0)
  })

  it('records the page range of the section it came from', () => {
    const chunks = chunkDocument('Doc', [
      section({ pageStart: 3, pageEnd: 5, content: 'Body.' }),
    ])
    expect(chunks[0]).toMatchObject({ pageStart: 3, pageEnd: 5 })
  })
})
