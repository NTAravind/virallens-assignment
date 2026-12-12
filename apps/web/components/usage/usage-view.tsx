'use client'

import { useEffect, useMemo, useState } from 'react'
import type { UsageResponse } from '@virallens/shared'
import { apiFetch } from '@/lib/api'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'

function formatTokens(value: number): string {
  if (value < 1000) return String(value)
  if (value < 1_000_000) return `${(value / 1000).toFixed(1)}k`
  return `${(value / 1_000_000).toFixed(1)}M`
}

/**
 * The usage screen.
 *
 * Everything here comes from the `usage_events` table, which holds ids and
 * numbers only — a prompt or an answer is never stored in it (R2).
 */
export function UsageView() {
  const [usage, setUsage] = useState<UsageResponse | null>(null)
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading')
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    async function load() {
      const { data, error: loadError } =
        await apiFetch<UsageResponse>('/api/v1/usage')
      if (cancelled) return
      if (loadError || !data) {
        setStatus('error')
        setError(loadError ?? 'Could not load the usage')
        return
      }
      setUsage(data)
      setStatus('ready')
    }
    void load()
    return () => {
      cancelled = true
    }
  }, [])

  const maxEvents = useMemo(
    () => Math.max(1, ...(usage?.days ?? []).map((day) => day.events)),
    [usage],
  )

  if (status === 'loading') {
    return (
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {Array.from({ length: 4 }).map((_, index) => (
          <Skeleton key={index} className="h-28 rounded-xl" />
        ))}
      </div>
    )
  }

  if (status === 'error' || !usage) {
    return (
      <p className="text-destructive text-sm" role="alert">
        Could not load your usage: {error}
      </p>
    )
  }

  const { totals } = usage
  const refusalRate =
    totals.events > 0 ? Math.round((totals.refused / totals.events) * 100) : 0

  return (
    <div className="flex flex-col gap-6">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          title="Requests"
          value={String(totals.events)}
          hint={`${usage.dailyLimit} per day on the free tier`}
        />
        <StatCard
          title="Input tokens"
          value={formatTokens(totals.inputTokens)}
          hint="Prompts and context sent to the model"
        />
        <StatCard
          title="Output tokens"
          value={formatTokens(totals.outputTokens)}
          hint="Answers written by the model"
        />
        <StatCard
          title="Refused"
          value={`${totals.refused}`}
          hint={`${refusalRate}% of the requests found no confident match`}
        />
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-sm">Requests per day</CardTitle>
        </CardHeader>
        <CardContent>
          {usage.days.length === 0 ? (
            <p className="text-muted-foreground text-sm">
              No requests yet — ask a question about one of your documents.
            </p>
          ) : (
            <div className="flex h-40 items-end gap-1">
              {usage.days.map((day) => (
                <div
                  key={day.date}
                  className="group relative flex h-full flex-1 flex-col justify-end"
                  title={`${day.date}: ${day.events} requests, ${day.refused} refused`}
                >
                  <div
                    className="bg-primary/80 hover:bg-primary w-full rounded-t transition-[background-color] duration-150"
                    style={{
                      height: `${Math.max(4, (day.events / maxEvents) * 100)}%`,
                    }}
                  />
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-sm">Models</CardTitle>
        </CardHeader>
        <CardContent>
          {usage.models.length === 0 ? (
            <p className="text-muted-foreground text-sm">No model calls yet.</p>
          ) : (
            <ul className="flex flex-col gap-2">
              {usage.models.map((model) => (
                <li
                  key={model.modelId}
                  className="flex items-center justify-between gap-4 text-sm"
                >
                  <span className="truncate font-medium">{model.modelId}</span>
                  <span className="text-muted-foreground shrink-0 tabular-nums">
                    {model.events} requests · {formatTokens(model.inputTokens)}{' '}
                    in · {formatTokens(model.outputTokens)} out
                  </span>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  )
}

function StatCard({
  title,
  value,
  hint,
}: {
  title: string
  value: string
  hint: string
}) {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-muted-foreground text-xs font-medium">
          {title}
        </CardTitle>
      </CardHeader>
      <CardContent>
        <p className="text-2xl font-semibold tracking-tight tabular-nums">
          {value}
        </p>
        <p className="text-muted-foreground mt-1 text-xs text-pretty tabular-nums">
          {hint}
        </p>
      </CardContent>
    </Card>
  )
}
