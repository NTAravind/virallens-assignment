'use client'

import type { ComponentProps } from 'react'
import { Button } from '@/components/ui/button'
import { ScrollArea } from '@/components/ui/scroll-area'
import { cn } from 'cn'

/**
 * AI Elements — Suggestion.
 *
 * A horizontal row of clickable suggestions. The document screen uses it
 * for the questions the parser extracted from an uploaded file; the chat
 * screen uses it for the starter prompts.
 *
 * Source: https://ai-sdk.dev/elements/suggestion
 */

export type SuggestionProps = Omit<ComponentProps<typeof Button>, 'onClick'> & {
  /** The suggestion string to display and emit on click. */
  suggestion: string
  /** Called with the suggestion text when the button is pressed. */
  onClick?: (suggestion: string) => void
}

export function Suggestion({
  suggestion,
  onClick,
  className,
  variant = 'outline',
  size = 'sm',
  ...props
}: SuggestionProps) {
  return (
    <Button
      variant={variant}
      size={size}
      className={cn(
        'h-auto max-w-72 rounded-full px-3 py-1.5 text-xs',
        className,
      )}
      onClick={() => onClick?.(suggestion)}
      {...props}
    >
      <span className="truncate">{suggestion}</span>
    </Button>
  )
}

export type SuggestionsProps = ComponentProps<typeof ScrollArea>

export function Suggestions({
  className,
  children,
  ...props
}: SuggestionsProps) {
  return (
    <ScrollArea className={cn('w-full', className)} {...props}>
      <div className="flex w-max gap-2 px-1 py-1">{children}</div>
    </ScrollArea>
  )
}
