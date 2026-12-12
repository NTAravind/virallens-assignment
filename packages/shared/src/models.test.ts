import { describe, expect, it } from 'vitest'
import {
  defaultChatModel,
  normalizeModelId,
  parseModelCatalog,
} from './models.js'

const providerPayload = {
  models: [
    {
      name: 'models/gemini-2.5-flash',
      displayName: 'Gemini 2.5 Flash',
      description: 'Mid-size multimodal model.',
      inputTokenLimit: 1_048_576,
      outputTokenLimit: 65_536,
      supportedGenerationMethods: ['generateContent', 'countTokens'],
      thinking: true,
    },
    {
      name: 'models/gemini-2.5-pro',
      displayName: 'Gemini 2.5 Pro',
      inputTokenLimit: 1_048_576,
      outputTokenLimit: 65_536,
      supportedGenerationMethods: ['generateContent'],
    },
    {
      // Advertises generateContent but is not a text chat model.
      name: 'models/gemini-2.5-flash-preview-tts',
      displayName: 'Gemini 2.5 Flash Preview TTS',
      inputTokenLimit: 8_192,
      outputTokenLimit: 16_384,
      supportedGenerationMethods: ['generateContent'],
    },
    {
      name: 'models/gemini-3-pro-image',
      displayName: 'Nano Banana Pro',
      inputTokenLimit: 131_072,
      outputTokenLimit: 32_768,
      supportedGenerationMethods: ['generateContent'],
    },
    {
      name: 'models/lyria-3',
      displayName: 'Lyria 3',
      inputTokenLimit: 1_048_576,
      outputTokenLimit: 65_536,
      supportedGenerationMethods: ['generateContent'],
    },
    {
      name: 'models/gemini-3.5-transcribe',
      displayName: 'Gemini 3.5 Transcribe',
      inputTokenLimit: 98_304,
      outputTokenLimit: 32_768,
      supportedGenerationMethods: ['generateContent'],
    },
    {
      // Not a chat model at all.
      name: 'models/gemini-embedding-001',
      displayName: 'Embedding 001',
      supportedGenerationMethods: ['embedContent'],
    },
  ],
}

describe('parseModelCatalog (provider allowlist)', () => {
  it('keeps only text chat models', () => {
    const result = parseModelCatalog(providerPayload)
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.catalog.map((m) => m.id)).toEqual([
      'gemini-2.5-flash',
      'gemini-2.5-pro',
    ])
  })

  it('maps provider fields onto catalog entries', () => {
    const result = parseModelCatalog(providerPayload)
    expect(result.ok).toBe(true)
    if (!result.ok) return
    const flash = result.catalog.find((m) => m.id === 'gemini-2.5-flash')
    expect(flash).toMatchObject({
      label: 'Gemini 2.5 Flash',
      tier: 'free',
      contextWindow: 1_048_576,
      maxOutputTokens: 65_536,
      supportsThinking: true,
    })
    // No description on the record -> empty string, not undefined.
    const pro = result.catalog.find((m) => m.id === 'gemini-2.5-pro')
    expect(pro?.description).toBe('')
  })

  it('sorts entries by display name', () => {
    const result = parseModelCatalog(providerPayload)
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.catalog.map((m) => m.label)).toEqual([
      'Gemini 2.5 Flash',
      'Gemini 2.5 Pro',
    ])
  })

  it('ranks full-featured chat models above specialised previews', () => {
    const result = parseModelCatalog({
      models: [
        {
          // Alphabetically first, but a specialised preview: no context
          // caching / batching, so it must not become the default.
          name: 'models/antigravity-preview-latest',
          displayName: 'Antigravity Preview Latest',
          inputTokenLimit: 1024,
          outputTokenLimit: 512,
          supportedGenerationMethods: ['generateContent', 'countTokens'],
        },
        {
          name: 'models/gemini-2.5-flash',
          displayName: 'Gemini 2.5 Flash',
          inputTokenLimit: 1024,
          outputTokenLimit: 512,
          supportedGenerationMethods: [
            'generateContent',
            'countTokens',
            'batchGenerateContent',
            'createCachedContent',
          ],
        },
      ],
    })
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.catalog.map((m) => m.id)).toEqual([
      'gemini-2.5-flash',
      'antigravity-preview-latest',
    ])
    // The default chat model is the full-featured one.
    expect(defaultChatModel(result.catalog)?.id).toBe('gemini-2.5-flash')
  })

  it('rejects a malformed provider payload', () => {
    expect(parseModelCatalog(null)).toEqual({
      ok: false,
      error: 'provider returned a malformed model list',
    })
    expect(parseModelCatalog({ models: 'nope' }).ok).toBe(false)
    expect(parseModelCatalog({}).ok).toBe(false)
  })

  it('rejects a payload with no usable chat models', () => {
    const result = parseModelCatalog({ models: [] })
    expect(result).toEqual({
      ok: false,
      error: 'provider returned no chat models',
    })
  })

  it('drops records the provider described incompletely', () => {
    const result = parseModelCatalog({
      models: [
        {
          name: 'models/mystery-model',
          supportedGenerationMethods: ['generateContent'],
        },
      ],
    })
    expect(result).toEqual({
      ok: false,
      error: 'provider returned no chat models',
    })
  })

  it('picks the first sorted entry as the default chat model', () => {
    const result = parseModelCatalog(providerPayload)
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(defaultChatModel(result.catalog)?.id).toBe('gemini-2.5-flash')
    expect(defaultChatModel([])).toBeNull()
  })
})

describe('normalizeModelId', () => {
  it('strips the provider prefix', () => {
    expect(normalizeModelId('models/gemini-2.5-flash')).toBe('gemini-2.5-flash')
    expect(normalizeModelId('gemini-2.5-flash')).toBe('gemini-2.5-flash')
  })
})
