import { describe, expect, it } from 'vitest'
import type { AiSettings, ModelCatalog } from '@virallens/shared'
import { mergeSettings, resolveSettings } from './ai-settings'

const catalog: ModelCatalog = [
  {
    id: 'gemini-2.5-flash',
    label: 'Gemini 2.5 Flash',
    description: '',
    tier: 'free',
    contextWindow: 1024,
    maxOutputTokens: 512,
    supportsThinking: false,
    rpdSoftLimit: 50,
  },
  {
    id: 'gemini-2.5-pro',
    label: 'Gemini 2.5 Pro',
    description: '',
    tier: 'free',
    contextWindow: 1024,
    maxOutputTokens: 512,
    supportsThinking: true,
    rpdSoftLimit: 50,
  },
]

const defaults = {
  chatModel: 'gemini-2.5-flash',
  parseModel: 'gemini-2.5-flash',
  rewriteModel: 'gemini-2.5-flash',
  embedModel: 'gemini-embedding-001',
  gateMinScore: 0.35,
}

describe('resolveSettings', () => {
  it('uses server defaults when nothing is stored', () => {
    expect(resolveSettings(null, catalog, defaults)).toEqual({
      parseModel: 'gemini-2.5-flash',
      rewriteModel: 'gemini-2.5-flash',
    })
  })

  it('keeps stored picks that are still in the catalog', () => {
    const stored: Partial<AiSettings> = {
      parseModel: 'gemini-2.5-pro',
      rewriteModel: 'gemini-2.5-flash',
    }
    expect(resolveSettings(stored, catalog, defaults)).toEqual(stored)
  })

  it('drops stored picks the provider no longer lists', () => {
    const stored = {
      parseModel: 'gemini-2.5-retired',
      rewriteModel: 'gemini-2.5-pro',
    }
    expect(resolveSettings(stored, catalog, defaults)).toEqual({
      parseModel: 'gemini-2.5-flash',
      rewriteModel: 'gemini-2.5-pro',
    })
  })

  it('ignores junk stored values', () => {
    const stored = {
      parseModel: 42,
      rewriteModel: null,
    } as unknown as Partial<AiSettings>
    expect(resolveSettings(stored, catalog, defaults)).toEqual({
      parseModel: 'gemini-2.5-flash',
      rewriteModel: 'gemini-2.5-flash',
    })
  })
})

describe('mergeSettings', () => {
  it('applies only the patched keys', () => {
    const current: AiSettings = {
      parseModel: 'gemini-2.5-flash',
      rewriteModel: 'gemini-2.5-flash',
    }
    expect(mergeSettings(current, { rewriteModel: 'gemini-2.5-pro' })).toEqual({
      parseModel: 'gemini-2.5-flash',
      rewriteModel: 'gemini-2.5-pro',
    })
  })
})
