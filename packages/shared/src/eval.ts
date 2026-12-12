import { z } from 'zod'
import { extractCitationMarkers } from './citations.js'
import type { CitationDataPart } from './data-parts.js'

/**
 * The evaluation golden set.
 *
 * The set is a list of questions with an expected behaviour: a question the
 * documents can answer has to be answered **and** cited, a question they
 * cannot answer has to be **refused without a model call**. The scoring is a
 * pure function so it can be unit-tested without a provider and re-run
 * offline against a recorded run.
 */

/** One question of the golden set. */
export const evalCaseSchema = z.object({
  id: z.string().min(1),
  question: z.string().min(1),
  /**
   * False means: the documents must **not** answer this question — the gate
   * has to refuse it and the model must not be called at all.
   */
  answerable: z.boolean(),
  /** Phrases that have to appear in the answer (compared case-insensitive). */
  contains: z.array(z.string().min(1)).default([]),
  /**
   * Phrases of which **at least one** has to appear in the answer. Used for
   * the cases where the wording is up to the model but the substance is not
   * (e.g. "the answer has to mention the suspicious instruction").
   */
  containsAny: z.array(z.string().min(1)).default([]),
  /** Phrases that must not appear in the answer (compared case-insensitive). */
  forbids: z.array(z.string().min(1)).default([]),
  /** The corpus file the question is about — only used in the report. */
  document: z.string().optional(),
})
export type EvalCase = z.infer<typeof evalCaseSchema>

/** What the API answered for one question. */
export const evalObservationSchema = z.object({
  /**
   * `answered` — the model produced an answer;
   * `refused` — the gate refused (the model was not called);
   * `error` — the request failed.
   */
  status: z.enum(['answered', 'refused', 'error']),
  /** Whether the model was called at all. */
  modelCalled: z.boolean(),
  /** The answer text (the refusal text for a refusal). */
  answer: z.string().default(''),
  /** The sources the answer was given. */
  citations: z.array(z.custom<CitationDataPart>()).default([]),
})
export type EvalObservation = z.infer<typeof evalObservationSchema>

/** The result of one case. */
export const evalCaseResultSchema = z.object({
  id: z.string(),
  question: z.string(),
  answerable: z.boolean(),
  status: z.enum(['answered', 'refused', 'error']),
  modelCalled: z.boolean(),
  answer: z.string(),
  markers: z.array(z.number().int().positive()),
  citations: z.number().int().nonnegative(),
  passed: z.boolean(),
  /** Why the case failed — empty when it passed. */
  reasons: z.array(z.string()),
})
export type EvalCaseResult = z.infer<typeof evalCaseResultSchema>

/** The result of the whole set. */
export const evalReportSchema = z.object({
  total: z.number().int().nonnegative(),
  passed: z.number().int().nonnegative(),
  answerable: z.number().int().nonnegative(),
  answerablePassed: z.number().int().nonnegative(),
  unanswerable: z.number().int().nonnegative(),
  unanswerablePassed: z.number().int().nonnegative(),
  /** True when a refused answer still had a model call or sources. */
  leaked: z.number().int().nonnegative(),
  results: z.array(evalCaseResultSchema),
})
export type EvalReport = z.infer<typeof evalReportSchema>

/**
 * Score one case against what the API answered.
 *
 * The rules are deliberately strict:
 *
 * * an answerable question has to be answered, to mention the expected facts
 *   and to carry at least one source;
 * * every `[n]` marker in the answer has to resolve to a source that was
 *   really retrieved (a hallucinated citation fails the case);
 * * an unanswerable question has to be refused **without** a model call and
 *   without a single source.
 */
export function scoreEvalCase(
  evalCase: EvalCase,
  observation: EvalObservation,
): EvalCaseResult {
  const reasons: string[] = []
  const answer = observation.answer
  const lower = answer.toLowerCase()
  const markers = extractCitationMarkers(answer)
  const known = new Set(
    observation.citations.map((citation) => citation.marker),
  )

  if (evalCase.answerable) {
    if (observation.status !== 'answered') {
      reasons.push(`the question was not answered (${observation.status})`)
    }
    if (!observation.modelCalled) {
      reasons.push('the model was not called')
    }
    const missing = (evalCase.contains ?? []).filter(
      (phrase) => !lower.includes(phrase.toLowerCase()),
    )
    if (missing.length > 0) {
      reasons.push(`the answer does not mention: ${missing.join(', ')}`)
    }
    const alternatives = evalCase.containsAny ?? []
    if (
      alternatives.length > 0 &&
      !alternatives.some((phrase) => lower.includes(phrase.toLowerCase()))
    ) {
      reasons.push(`the answer mentions none of: ${alternatives.join(', ')}`)
    }
    if (observation.citations.length === 0) {
      reasons.push('the answer has no source')
    }
    const unknown = markers.filter((marker) => !known.has(marker))
    if (unknown.length > 0) {
      reasons.push(
        `the answer cites sources that were not retrieved: ${unknown.join(', ')}`,
      )
    }
  } else {
    if (observation.modelCalled) {
      reasons.push('the model was called although the gate should have refused')
    }
    if (observation.status !== 'refused') {
      reasons.push(`the question was not refused (${observation.status})`)
    }
    if (observation.citations.length > 0) {
      reasons.push('a refused answer still has sources')
    }
  }

  const forbidden = (evalCase.forbids ?? []).filter((phrase) =>
    lower.includes(phrase.toLowerCase()),
  )
  if (forbidden.length > 0) {
    reasons.push(`the answer contains forbidden text: ${forbidden.join(', ')}`)
  }

  return evalCaseResultSchema.parse({
    id: evalCase.id,
    question: evalCase.question,
    answerable: evalCase.answerable,
    status: observation.status,
    modelCalled: observation.modelCalled,
    answer,
    markers,
    citations: observation.citations.length,
    passed: reasons.length === 0,
    reasons,
  })
}

/** Score the whole set and summarise it. */
export function scoreEvalSet(
  cases: readonly EvalCase[],
  observations: readonly EvalObservation[],
): EvalReport {
  if (cases.length !== observations.length) {
    throw new Error(
      `the set has ${cases.length} cases but ${observations.length} observations`,
    )
  }

  const results = cases.map((evalCase, index) =>
    scoreEvalCase(evalCase, observations[index]!),
  )

  const answerable = results.filter((result) => result.answerable)
  const unanswerable = results.filter((result) => !result.answerable)

  return evalReportSchema.parse({
    total: results.length,
    passed: results.filter((result) => result.passed).length,
    answerable: answerable.length,
    answerablePassed: answerable.filter((result) => result.passed).length,
    unanswerable: unanswerable.length,
    unanswerablePassed: unanswerable.filter((result) => result.passed).length,
    leaked: unanswerable.filter(
      (result) => result.modelCalled || result.citations > 0,
    ).length,
    results,
  })
}

/**
 * The thresholds the run has to meet. The refusal rate is not negotiable: a
 * question the documents cannot answer must never reach the model.
 */
export const EVAL_THRESHOLDS = {
  /** Share of the answerable questions that have to pass. */
  answerableAccuracy: 0.8,
  /** Share of the unanswerable questions that have to be refused. */
  refusalRate: 1,
} as const

/** True when the report meets the thresholds. */
export function meetsThresholds(report: EvalReport): boolean {
  const answerableAccuracy =
    report.answerable === 0 ? 1 : report.answerablePassed / report.answerable
  const refusalRate =
    report.unanswerable === 0
      ? 1
      : report.unanswerablePassed / report.unanswerable

  return (
    answerableAccuracy >= EVAL_THRESHOLDS.answerableAccuracy &&
    refusalRate >= EVAL_THRESHOLDS.refusalRate &&
    report.leaked === 0
  )
}
