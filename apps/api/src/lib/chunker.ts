import type { ParsedSection } from '@virallens/shared'

/**
 * Turns the parser's sections into retrieval chunks.
 *
 * Rules:
 * * Text sections are split on paragraph boundaries and packed into chunks of
 *   roughly `CHUNK_TARGET_TOKENS` tokens with a small overlap so a sentence
 *   that straddles a boundary is still retrievable.
 * * Tables stay one chunk (markdown rows) — splitting a table breaks the
 *   column context that makes exact numbers findable. A huge table is split
 *   by rows, repeating the header row in every part.
 * * Every chunk carries its heading path and page range so the answer can
 *   cite "page 4, Quarterly Results > Revenue".
 *
 * The function is pure: no I/O, no model calls — that makes it cheap to
 * unit-test and safe to run on parsed output only.
 */

export const CHUNK_TARGET_TOKENS = 800
export const CHUNK_OVERLAP_TOKENS = 100

/** Rough token estimate: ~4 characters per token for English prose. */
export function estimateTokens(text: string): number {
  if (!text) return 0
  return Math.max(1, Math.ceil(text.length / 4))
}

export type Chunk = {
  chunkIndex: number
  content: string
  /** What actually gets embedded: content prefixed with its context. */
  embedText: string
  pageStart: number
  pageEnd: number
  headingPath: string
  contentType: 'text' | 'table'
  tokenCount: number
}

function splitParagraphs(content: string): string[] {
  return content
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean)
}

function splitTableRows(content: string): string[] {
  const lines = content.split('\n').filter((l) => l.trim().length > 0)
  if (lines.length === 0) return []
  const [header, ...rows] = lines
  return [header, ...rows]
}

/** Split a long paragraph on sentence boundaries so chunks stay readable. */
function splitSentences(paragraph: string): string[] {
  return paragraph
    .split(/(?<=[.!?])\s+(?=[A-Z0-9"'(])/)
    .map((s) => s.trim())
    .filter(Boolean)
}

function packTextChunks(
  units: string[],
  target: number,
  overlap: number,
): string[] {
  const chunks: string[] = []
  let current: string[] = []
  let currentTokens = 0

  const flush = () => {
    if (current.length === 0) return
    chunks.push(current.join('\n\n'))
    if (overlap <= 0) {
      current = []
      currentTokens = 0
      return
    }
    // Keep trailing units that fit into the overlap budget.
    const kept: string[] = []
    let keptTokens = 0
    for (let i = current.length - 1; i >= 0; i--) {
      const tokens = estimateTokens(current[i]!)
      if (keptTokens + tokens > overlap) break
      kept.unshift(current[i]!)
      keptTokens += tokens
    }
    current = kept
    currentTokens = keptTokens
  }

  for (const unit of units) {
    const tokens = estimateTokens(unit)
    if (currentTokens + tokens > target && current.length > 0) flush()
    current.push(unit)
    currentTokens += tokens
  }
  if (current.length > 0) chunks.push(current.join('\n\n'))

  return chunks
}

/**
 * Build the chunks for one parsed document.
 * `title` is the document title used in the embedded-text prefix.
 */
export function chunkDocument(
  title: string,
  sections: ParsedSection[],
): Chunk[] {
  const chunks: Chunk[] = []
  let chunkIndex = 0

  for (const section of sections) {
    const content = section.content.trim()
    if (!content) continue

    if (section.contentType === 'table') {
      const lines = splitTableRows(content)
      if (lines.length === 0) continue
      const header = lines[0]!
      const rows = lines.slice(1)
      // One chunk per table unless it is big; repeat the header in each part.
      let currentRows: string[] = []
      let currentTokens = estimateTokens(header)
      const flush = () => {
        if (currentRows.length === 0) return
        const body = [header, ...currentRows].join('\n')
        chunks.push({
          chunkIndex: chunkIndex++,
          content: body,
          embedText: `Document: ${title} | Section: ${section.heading}\n${body}`,
          pageStart: section.pageStart,
          pageEnd: section.pageEnd,
          headingPath: section.heading,
          contentType: 'table',
          tokenCount: estimateTokens(body),
        })
        currentRows = []
        currentTokens = estimateTokens(header)
      }
      for (const row of rows) {
        const tokens = estimateTokens(row)
        if (
          currentTokens + tokens > CHUNK_TARGET_TOKENS &&
          currentRows.length > 0
        ) {
          flush()
        }
        currentRows.push(row)
        currentTokens += tokens
      }
      flush()
      continue
    }

    const units = splitParagraphs(content).flatMap((paragraph) => {
      const tokens = estimateTokens(paragraph)
      if (tokens <= CHUNK_TARGET_TOKENS) return [paragraph]
      return splitSentences(paragraph)
    })

    for (const body of packTextChunks(
      units,
      CHUNK_TARGET_TOKENS,
      CHUNK_OVERLAP_TOKENS,
    )) {
      chunks.push({
        chunkIndex: chunkIndex++,
        content: body,
        embedText: `Document: ${title} | Section: ${section.heading}\n${body}`,
        pageStart: section.pageStart,
        pageEnd: section.pageEnd,
        headingPath: section.heading,
        contentType: 'text',
        tokenCount: estimateTokens(body),
      })
    }
  }

  return chunks
}
