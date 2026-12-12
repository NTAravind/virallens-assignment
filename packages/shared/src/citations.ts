import { z } from 'zod'

/**
 * Citation validation (R1).
 *
 * The model writes `[n]` markers in the answer; every marker has to point at
 * a source that was actually retrieved. The validator checks both directions:
 *
 * * a marker without a source is a **hallucinated citation** (the model made
 *   the number up) — the answer points at nothing;
 * * a source without a marker is simply unused context — not an error, but
 *   worth knowing (the answer ignored a chunk it was given).
 */

/** The markers `[1]`, `[2]`, … in an answer, in the order they appear. */
export function extractCitationMarkers(text: string): number[] {
  const markers: number[] = []
  const pattern = /\[(\d{1,2})\]/g
  let match = pattern.exec(text)
  while (match) {
    const marker = Number(match[1])
    if (!markers.includes(marker)) markers.push(marker)
    match = pattern.exec(text)
  }
  return markers
}

export const citationValidationSchema = z.object({
  /** True when every marker in the answer points at a retrieved source. */
  valid: z.boolean(),
  /** The markers found in the answer. */
  markers: z.array(z.number().int().positive()),
  /** Markers the model invented (no source with that number). */
  unknownMarkers: z.array(z.number().int().positive()),
  /** Sources that were retrieved but never cited. */
  unusedSources: z.array(z.number().int().positive()),
})

export type CitationValidation = z.infer<typeof citationValidationSchema>

/**
 * Validate the markers of an answer against the sources it was given.
 *
 * `sources` only needs the marker numbers; a full `CitationDataPart` works
 * as well.
 */
export function validateCitations(
  text: string,
  sources: readonly { marker: number }[],
): CitationValidation {
  const markers = extractCitationMarkers(text)
  const available = new Set(sources.map((source) => source.marker))
  const unknownMarkers = markers.filter((marker) => !available.has(marker))
  const used = new Set(markers)
  const unusedSources = [...available].filter((marker) => !used.has(marker))

  return citationValidationSchema.parse({
    valid: unknownMarkers.length === 0,
    markers,
    unknownMarkers,
    unusedSources: unusedSources.sort((a, b) => a - b),
  })
}
