import { describe, expect, it } from 'vitest'
import { safeNext } from './safe-next'

describe('safeNext (open-redirect guard)', () => {
  it('keeps same-origin paths', () => {
    expect(safeNext('/documents')).toBe('/documents')
    expect(safeNext('/chat?next=1')).toBe('/chat?next=1')
  })

  it('falls back for external or malformed destinations', () => {
    expect(safeNext(null)).toBe('/chat')
    expect(safeNext('')).toBe('/chat')
    expect(safeNext('https://evil.example')).toBe('/chat')
    expect(safeNext('//evil.example')).toBe('/chat')
    expect(safeNext('/\\evil.example')).toBe('/chat')
    expect(safeNext('javascript:alert(1)')).toBe('/chat')
  })

  it('honours a custom fallback', () => {
    expect(safeNext(null, '/usage')).toBe('/usage')
  })
})
