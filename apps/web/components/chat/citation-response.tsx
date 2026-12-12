'use client'

import type { CitationDataPart } from '@virallens/shared'
import { MessageResponse } from '@/components/ai-elements/message'
import {
  InlineCitation,
  InlineCitationCard,
  InlineCitationCardBody,
  InlineCitationQuote,
  InlineCitationSource,
} from '@/components/ai-elements/inline-citation'
import { Badge } from '@/components/ui/badge'
import { HoverCardTrigger } from '@/components/ui/hover-card'
import { remarkCitations } from '@/lib/remark-citations'

/**
 * The assistant's answer.
 *
 * The model writes `[n]` markers; a remark plugin turns them into
 * `citation` elements and the component below renders them as an inline
 * badge that opens the source (document, page and excerpt) on hover.
 */
export function CitationResponse({
  text,
  citations,
  isAnimating = false,
}: {
  text: string
  citations: CitationDataPart[]
  isAnimating?: boolean
}) {
  return (
    <MessageResponse
      isAnimating={isAnimating}
      className="leading-relaxed"
      remarkPlugins={[remarkCitations]}
      allowedTags={{ citation: ['marker'] }}
      components={{
        citation: (props) => {
          const marker = Number(
            (props as { marker?: unknown }).marker ??
              (props as { children?: unknown }).children,
          )
          const citation = citations.find((item) => item.marker === marker)
          if (!citation) {
            return <span className="text-muted-foreground">[{marker}]</span>
          }
          return <CitationBadge citation={citation} />
        },
      }}
    >
      {text}
    </MessageResponse>
  )
}

function CitationBadge({ citation }: { citation: CitationDataPart }) {
  const pages =
    citation.pageStart === citation.pageEnd
      ? `page ${citation.pageStart}`
      : `pages ${citation.pageStart}-${citation.pageEnd}`

  return (
    <InlineCitation className="align-super">
      <InlineCitationCard>
        <HoverCardTrigger
          render={
            <Badge
              variant="secondary"
              className="mx-0.5 h-4 min-w-4 px-1 text-[10px] leading-none tabular-nums"
            >
              {citation.marker}
            </Badge>
          }
        />
        <InlineCitationCardBody>
          <InlineCitationSource title={citation.documentTitle}>
            <p className="text-muted-foreground text-xs">
              {pages}
              {citation.headingPath ? ` · ${citation.headingPath}` : ''}
            </p>
            <InlineCitationQuote>{citation.excerpt}</InlineCitationQuote>
          </InlineCitationSource>
        </InlineCitationCardBody>
      </InlineCitationCard>
    </InlineCitation>
  )
}
