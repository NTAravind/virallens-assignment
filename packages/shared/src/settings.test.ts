import { describe, expect, it } from 'vitest'
import { aiSettingsSchema, modelsResponseSchema } from './settings.js'
import { parseModelCatalog } from './models.js'

const catalog = (() => {
  const result = parseModelCatalog({
    models: [
      {
        name: 'models/gemini-2.5-flash',
        displayName: 'Gemini 2.5 Flash',
        inputTokenLimit: 1024,
        outputTokenLimit: 512,
        supportedGenerationMethods: ['generateContent'],
      },
    ],
  })
  if (!result.ok) throw new Error('fixture catalog failed')
  return result.catalog
})()

describe('aiSettingsSchema', () => {
  it('accepts both model choices', () => {
    expect(
      aiSettingsSchema.parse({
        parseModel: 'gemini-2.5-flash-lite',
        rewriteModel: 'gemini-2.5-pro',
      }),
    ).toEqual({
      parseModel: 'gemini-2.5-flash-lite',
      rewriteModel: 'gemini-2.5-pro',
    })
  })

  it('rejects empty model ids', () => {
    expect(
      aiSettingsSchema.safeParse({ parseModel: '', rewriteModel: 'x' }).success,
    ).toBe(false)
    expect(aiSettingsSchema.safeParse({ parseModel: 'x' }).success).toBe(false)
  })
})

describe('modelsResponseSchema', () => {
  it('validates a full catalog + defaults payload', () => {
    const payload = {
      models: catalog,
      defaults: {
        chatModel: 'gemini-2.5-flash',
        parseModel: 'gemini-2.5-flash-lite',
        rewriteModel: 'gemini-2.5-flash',
        embedModel: 'gemini-embedding-001',
        gateMinScore: 0.35,
      },
    }
    expect(modelsResponseSchema.safeParse(payload).success).toBe(true)
  })

  it('rejects a gate outside 0..1', () => {
    const payload = {
      models: catalog,
      defaults: {
        chatModel: 'a',
        parseModel: 'a',
        rewriteModel: 'b',
        embedModel: 'c',
        gateMinScore: 1.5,
      },
    }
    expect(modelsResponseSchema.safeParse(payload).success).toBe(false)
  })
})
