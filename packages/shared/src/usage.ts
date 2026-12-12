import { z } from 'zod'

/**
 * Usage contracts.
 *
 * The usage events hold **ids and numbers only** — never a prompt, an answer
 * or a document fragment (R2). The screen shows how much of the free tier is
 * gone and how often the gate refused a question.
 */

export const usageKindSchema = z.enum(['chat', 'embed', 'parse', 'rewrite'])
export type UsageKind = z.infer<typeof usageKindSchema>

export const usageStatusSchema = z.enum([
  'ok',
  'error',
  'rate_limited',
  'refused',
])
export type UsageStatus = z.infer<typeof usageStatusSchema>

/** One day of usage. */
export const usageDaySchema = z.object({
  /** ISO date (YYYY-MM-DD) in UTC. */
  date: z.string(),
  events: z.number().int().nonnegative(),
  inputTokens: z.number().int().nonnegative(),
  outputTokens: z.number().int().nonnegative(),
  /** Answers the gate refused — the model was not called. */
  refused: z.number().int().nonnegative(),
})

export type UsageDay = z.infer<typeof usageDaySchema>

/** Usage of one model. */
export const usageModelSchema = z.object({
  modelId: z.string(),
  events: z.number().int().nonnegative(),
  inputTokens: z.number().int().nonnegative(),
  outputTokens: z.number().int().nonnegative(),
})

export type UsageModel = z.infer<typeof usageModelSchema>

export const usageTotalsSchema = z.object({
  events: z.number().int().nonnegative(),
  inputTokens: z.number().int().nonnegative(),
  outputTokens: z.number().int().nonnegative(),
  refused: z.number().int().nonnegative(),
  rateLimited: z.number().int().nonnegative(),
  errors: z.number().int().nonnegative(),
})

export type UsageTotals = z.infer<typeof usageTotalsSchema>

export const usageResponseSchema = z.object({
  totals: usageTotalsSchema,
  days: z.array(usageDaySchema),
  models: z.array(usageModelSchema),
  /** Daily request limit of the free tier, when it is known. */
  dailyLimit: z.number().int().positive(),
})

export type UsageResponse = z.infer<typeof usageResponseSchema>
