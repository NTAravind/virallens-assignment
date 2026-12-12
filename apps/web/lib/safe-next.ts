/**
 * Only same-origin absolute paths are accepted as post-login destinations.
 * Blocks `//evil.com`, `https://evil.com`, backslash tricks and empty values.
 */
export function safeNext(
  raw: string | null | undefined,
  fallback = '/chat',
): string {
  if (!raw) return fallback
  if (!raw.startsWith('/') || raw.startsWith('//') || raw.startsWith('/\\'))
    return fallback
  return raw
}
