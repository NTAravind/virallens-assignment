'use client'

import { createContext, useContext, useMemo, type ReactNode } from 'react'
import type { ChatUsageMetadata } from '@virallens/shared'
import { cn } from 'cn'
import { Button } from '@/components/ui/button'
import {
  HoverCard,
  HoverCardContent,
  HoverCardTrigger,
} from '@/components/ui/hover-card'
import { Progress } from '@/components/ui/progress'

/**
 * AI Elements — Context.
 *
 * Shows how much of the model's context window the last answer used. The
 * registry version also prices the call with `tokenlens`; the free tier has
 * no price, so the cost is left out on purpose — the numbers that matter
 * here are the tokens.
 */

type ContextValue = {
  usedTokens: number
  maxTokens: number
  usage?: ChatUsageMetadata
  modelId?: string
}

const ContextContext = createContext<ContextValue | null>(null)

function useContextValue(): ContextValue {
  const context = useContext(ContextContext)
  if (!context) {
    throw new Error('the context components must be used inside <Context>')
  }
  return context
}

export function Context({
  usedTokens,
  maxTokens,
  usage,
  modelId,
  children,
}: ContextValue & { children?: ReactNode }) {
  const value = useMemo(
    () => ({ usedTokens, maxTokens, usage, modelId }),
    [usedTokens, maxTokens, usage, modelId],
  )

  return (
    <ContextContext.Provider value={value}>
      <HoverCard>{children}</HoverCard>
    </ContextContext.Provider>
  )
}

const ICON_RADIUS = 10
const ICON_VIEWBOX = 24
const ICON_CENTER = 12
const ICON_STROKE_WIDTH = 2

function ContextIcon() {
  const { usedTokens, maxTokens } = useContextValue()
  const circumference = 2 * Math.PI * ICON_RADIUS
  const usedPercent = maxTokens > 0 ? Math.min(1, usedTokens / maxTokens) : 0
  const dashOffset = circumference * (1 - usedPercent)

  return (
    <svg
      aria-label="Context usage"
      height="16"
      role="img"
      style={{ color: 'currentcolor' }}
      viewBox={`0 0 ${ICON_VIEWBOX} ${ICON_VIEWBOX}`}
      width="16"
    >
      <circle
        cx={ICON_CENTER}
        cy={ICON_CENTER}
        fill="none"
        opacity="0.25"
        r={ICON_RADIUS}
        stroke="currentColor"
        strokeWidth={ICON_STROKE_WIDTH}
      />
      <circle
        cx={ICON_CENTER}
        cy={ICON_CENTER}
        fill="none"
        opacity="0.7"
        r={ICON_RADIUS}
        stroke="currentColor"
        strokeDasharray={`${circumference} ${circumference}`}
        strokeDashoffset={dashOffset}
        strokeLinecap="round"
        strokeWidth={ICON_STROKE_WIDTH}
        style={{ transform: 'rotate(-90deg)', transformOrigin: 'center' }}
      />
    </svg>
  )
}

export function ContextTrigger({ children }: { children?: ReactNode }) {
  const { usedTokens, maxTokens } = useContextValue()
  const usedPercent = maxTokens > 0 ? Math.min(1, usedTokens / maxTokens) : 0
  const renderedPercent = new Intl.NumberFormat('en-US', {
    maximumFractionDigits: 1,
    style: 'percent',
  }).format(usedPercent)

  return (
    <HoverCardTrigger
      render={
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label={`Context usage: ${renderedPercent}`}
          className="size-7"
        >
          {children ?? (
            <>
              <span className="text-muted-foreground text-xs font-medium">
                {renderedPercent}
              </span>
              <ContextIcon />
            </>
          )}
        </Button>
      }
    />
  )
}

export function ContextContent({
  className,
  children,
}: {
  className?: string
  children?: ReactNode
}) {
  const { usedTokens, maxTokens } = useContextValue()
  const usedPercent = maxTokens > 0 ? Math.min(1, usedTokens / maxTokens) : 0
  const displayPct = new Intl.NumberFormat('en-US', {
    maximumFractionDigits: 1,
    style: 'percent',
  }).format(usedPercent)
  const used = new Intl.NumberFormat('en-US', {
    notation: 'compact',
  }).format(usedTokens)
  const total = new Intl.NumberFormat('en-US', {
    notation: 'compact',
  }).format(maxTokens)

  return (
    <HoverCardContent
      className={cn('min-w-60 divide-y overflow-hidden p-0', className)}
    >
      <div className="w-full space-y-2 p-3">
        <div className="flex items-center justify-between gap-3 text-xs">
          <p>{displayPct}</p>
          <p className="text-muted-foreground font-mono">
            {used} / {total}
          </p>
        </div>
        <Progress className="bg-muted" value={usedPercent * 100} />
      </div>
      {children}
    </HoverCardContent>
  )
}

export function ContextUsage() {
  const { usage } = useContextValue()
  if (!usage) return null

  const rows: { label: string; value: number }[] = [
    { label: 'Input', value: usage.inputTokens ?? 0 },
    { label: 'Output', value: usage.outputTokens ?? 0 },
  ]
  if (usage.reasoningTokens) {
    rows.push({ label: 'Reasoning', value: usage.reasoningTokens })
  }

  return (
    <div className="w-full space-y-1 p-3 text-xs">
      {rows.map((row) => (
        <div
          key={row.label}
          className="flex items-center justify-between gap-3"
        >
          <span className="text-muted-foreground">{row.label}</span>
          <span>
            {new Intl.NumberFormat('en-US', {
              notation: 'compact',
            }).format(row.value)}
          </span>
        </div>
      ))}
    </div>
  )
}
