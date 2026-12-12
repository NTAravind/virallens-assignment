import {
  RPD_SOFT_LIMIT,
  usageResponseSchema,
  type UsageDay,
  type UsageModel,
  type UsageTotals,
} from '@virallens/shared'
import { Router } from 'express'
import { auth, requireAuth } from '../middleware/auth.js'

/**
 * Usage API.
 *
 * The `usage_events` table holds **ids and numbers only** — a model id, a
 * token count, a latency, a status. Never a prompt, an answer or a fragment
 * of a document (R2). The aggregation therefore cannot leak content: it only
 * counts rows.
 *
 * The events are read through the caller's own Supabase client, so the RLS
 * policy (`user_id = auth.uid()`) decides what is visible.
 */

export const usageRouter = Router()

/** How many days the screen shows. */
const WINDOW_DAYS = 30

type UsageRow = {
  kind: string
  model_id: string
  input_tokens: number
  output_tokens: number
  status: string
  created_at: string
}

/** The UTC day of an ISO timestamp. */
function dayOf(iso: string): string {
  return iso.slice(0, 10)
}

usageRouter.get('/usage', requireAuth, async (req, res, next) => {
  try {
    const { supabase } = auth(req)

    const since = new Date(
      Date.now() - WINDOW_DAYS * 24 * 60 * 60 * 1000,
    ).toISOString()

    const { data, error } = await supabase
      .from('usage_events')
      .select('kind, model_id, input_tokens, output_tokens, status, created_at')
      .gte('created_at', since)
      .order('created_at', { ascending: true })
      .limit(5000)

    if (error) {
      res.status(500).json({ error: 'could_not_load_usage' })
      return
    }

    const rows = (data ?? []) as UsageRow[]

    const totals: UsageTotals = {
      events: rows.length,
      inputTokens: 0,
      outputTokens: 0,
      refused: 0,
      rateLimited: 0,
      errors: 0,
    }
    const days = new Map<string, UsageDay>()
    const models = new Map<string, UsageModel>()

    for (const row of rows) {
      const input = row.input_tokens ?? 0
      const output = row.output_tokens ?? 0

      totals.inputTokens += input
      totals.outputTokens += output
      if (row.status === 'refused') totals.refused += 1
      if (row.status === 'rate_limited') totals.rateLimited += 1
      if (row.status === 'error') totals.errors += 1

      const day = dayOf(row.created_at)
      const dayEntry = days.get(day) ?? {
        date: day,
        events: 0,
        inputTokens: 0,
        outputTokens: 0,
        refused: 0,
      }
      dayEntry.events += 1
      dayEntry.inputTokens += input
      dayEntry.outputTokens += output
      if (row.status === 'refused') dayEntry.refused += 1
      days.set(day, dayEntry)

      const modelEntry = models.get(row.model_id) ?? {
        modelId: row.model_id,
        events: 0,
        inputTokens: 0,
        outputTokens: 0,
      }
      modelEntry.events += 1
      modelEntry.inputTokens += input
      modelEntry.outputTokens += output
      models.set(row.model_id, modelEntry)
    }

    const daily = [...days.values()].sort((a, b) =>
      a.date.localeCompare(b.date),
    )

    res.json(
      usageResponseSchema.parse({
        totals,
        days: daily,
        models: [...models.values()].sort(
          (a, b) => b.events - a.events || a.modelId.localeCompare(b.modelId),
        ),
        dailyLimit: RPD_SOFT_LIMIT,
      }),
    )
  } catch (err) {
    next(err)
  }
})
