'use client'

import type { CitationDataPart } from '@virallens/shared'
import {
  Source,
  Sources,
  SourcesContent,
  SourcesTrigger,
} from '@/components/ai-elements/sources'
import { BookIcon } from 'lucide-react'

/**
 * The sources an answer was built from (R1). Every entry points at the
 * document, the page range and the heading of the cited chunk.
 */
export function ChatSources({ citations }: { citations: CitationDataPart[] }) {
  if (citations.length === 0) return null

  return (
    <Sources>
      <SourcesTrigger count={citations.length} />
      <SourcesContent>
        {citations.map((citation) => (
          <Source
            key={citation.marker}
            href={`/documents?document=${citation.documentId}`}
            title={citation.documentTitle}
            target="_self"
          >
            <BookIcon className="size-4 shrink-0" />
            <span className="min-w-0">
              <span className="block font-medium">
                {citation.marker}. {citation.documentTitle}
              </span>
              <span className="text-muted-foreground block text-xs tabular-nums">
                {citation.pageStart === citation.pageEnd
                  ? `page ${citation.pageStart}`
                  : `pages ${citation.pageStart}-${citation.pageEnd}`}
                {citation.headingPath ? ` · ${citation.headingPath}` : ''}
              </span>
            </span>
          </Source>
        ))}
      </SourcesContent>
    </Sources>
  )
}
