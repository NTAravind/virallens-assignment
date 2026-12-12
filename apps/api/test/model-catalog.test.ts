/**
 * Model catalog: provider fetch, filtering, caching and settings defaults.
 * The provider HTTP call is mocked — no network needed.
 */
import 'dotenv/config'
import { afterEach, describe, expect, it, vi } from 'vitest'

const providerPayload = {
  models: [
    {
      name: 'models/gemini-2.5-flash',
      displayName: 'Gemini 2.5 Flash',
      inputTokenLimit: 1024,
      outputTokenLimit: 512,
      supportedGenerationMethods: ['generateContent'],
      thinking: true,
    },
    {
      name: 'models/gemini-2.5-flash-lite',
      displayName: 'Gemini 2.5 Flash Lite',
      inputTokenLimit: 1024,
      outputTokenLimit: 256,
      supportedGenerationMethods: ['generateContent'],
    },
    {
      name: 'models/gemini-2.5-pro-preview-tts',
      displayName: 'Gemini 2.5 Pro Preview TTS',
      inputTokenLimit: 8192,
      outputTokenLimit: 16384,
      supportedGenerationMethods: ['generateContent'],
    },
  ],
}

type Module = typeof import('../src/lib/model-catalog.js')

/** Fresh module instance so env stubs and the cache start clean. */
async function loadModule(env: Record<string, string> = {}): Promise<Module> {
  vi.resetModules()
  vi.unstubAllEnvs()
  vi.stubEnv('GOOGLE_GENERATIVE_AI_API_KEY', 'test-key')
  vi.stubEnv('GOOGLE_API_BASE', 'https://google.test/v1beta')
  for (const [key, value] of Object.entries(env)) vi.stubEnv(key, value)
  return import('../src/lib/model-catalog.js')
}

function mockFetchOnce(
  body: unknown,
  init: { ok?: boolean; status?: number } = {},
) {
  const mock = vi.fn(
    async (_input: string | URL, _init?: unknown) =>
      new Response(init.ok === false ? 'boom' : JSON.stringify(body), {
        status: init.status ?? (init.ok === false ? 429 : 200),
      }),
  )
  vi.stubGlobal('fetch', mock)
  return mock
}

afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

describe('fetchChatModels', () => {
  it('fetches from the provider and returns filtered chat models', async () => {
    const mod = await loadModule()
    const fetchMock = mockFetchOnce(providerPayload)

    const catalog = await mod.fetchChatModels()

    expect(catalog.map((m) => m.id)).toEqual([
      'gemini-2.5-flash',
      'gemini-2.5-flash-lite',
    ])
    expect(catalog[0]).toMatchObject({
      label: 'Gemini 2.5 Flash',
      tier: 'free',
      contextWindow: 1024,
      maxOutputTokens: 512,
      supportsThinking: true,
    })

    // The key travels in the query string and never to the browser.
    const url = String(fetchMock.mock.calls[0]![0])
    expect(url).toContain('https://google.test/v1beta/models')
    expect(url).toContain('key=test-key')
  })

  it('caches the catalog and refetches only when forced', async () => {
    const mod = await loadModule()
    const fetchMock = mockFetchOnce(providerPayload)

    await mod.fetchChatModels()
    await mod.fetchChatModels()
    expect(fetchMock).toHaveBeenCalledTimes(1)

    await mod.fetchChatModels(true)
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('honours the optional CHAT_MODELS allowlist', async () => {
    const mod = await loadModule({ CHAT_MODELS: 'gemini-2.5-flash-lite' })
    mockFetchOnce(providerPayload)

    const catalog = await mod.fetchChatModels()
    expect(catalog.map((m) => m.id)).toEqual(['gemini-2.5-flash-lite'])
  })

  it('fails with 503 when no API key is configured', async () => {
    const mod = await loadModule({ GOOGLE_GENERATIVE_AI_API_KEY: '' })
    const fetchMock = mockFetchOnce(providerPayload)

    await expect(mod.fetchChatModels()).rejects.toMatchObject({ status: 503 })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('maps provider errors to 502', async () => {
    const mod = await loadModule()
    mockFetchOnce(null, { ok: false, status: 429 })
    await expect(mod.fetchChatModels()).rejects.toMatchObject({ status: 502 })
  })

  it('rejects a malformed provider payload', async () => {
    const mod = await loadModule()
    mockFetchOnce({ nope: true })
    await expect(mod.fetchChatModels()).rejects.toMatchObject({ status: 502 })
  })
})

describe('defaultSettings', () => {
  const catalog = [
    {
      id: 'gemini-2.5-flash',
      label: 'Gemini 2.5 Flash',
      description: '',
      tier: 'free' as const,
      contextWindow: 1024,
      maxOutputTokens: 512,
      supportsThinking: false,
      rpdSoftLimit: 50,
    },
    {
      id: 'gemini-2.5-pro',
      label: 'Gemini 2.5 Pro',
      description: '',
      tier: 'free' as const,
      contextWindow: 1024,
      maxOutputTokens: 512,
      supportsThinking: true,
      rpdSoftLimit: 50,
    },
  ]

  it('falls back to the resolved chat model when env picks are empty', async () => {
    const mod = await loadModule({
      PARSE_MODEL: '',
      REWRITE_MODEL: '',
      EMBED_MODEL: 'gemini-embedding-001',
      GATE_MIN_SCORE: '0.42',
    })
    expect(mod.defaultSettings(catalog, 'gemini-2.5-pro')).toEqual({
      chatModel: 'gemini-2.5-pro',
      parseModel: 'gemini-2.5-pro',
      rewriteModel: 'gemini-2.5-pro',
      embedModel: 'gemini-embedding-001',
      gateMinScore: 0.42,
    })
  })

  it('keeps env picks that exist in the catalog', async () => {
    const mod = await loadModule({
      PARSE_MODEL: 'gemini-2.5-flash-lite-not-listed',
      REWRITE_MODEL: 'gemini-2.5-pro',
    })
    const settings = mod.defaultSettings(catalog, 'gemini-2.5-flash')
    // Unknown id (provider dropped it) -> fallback; valid id -> kept.
    expect(settings.parseModel).toBe('gemini-2.5-flash')
    expect(settings.rewriteModel).toBe('gemini-2.5-pro')
    expect(settings.chatModel).toBe('gemini-2.5-flash')
  })
})

describe('availability probing', () => {
  const catalog = [
    {
      id: 'gemini-2.5-flash',
      label: 'Gemini 2.5 Flash',
      description: '',
      tier: 'free' as const,
      contextWindow: 1024,
      maxOutputTokens: 512,
      supportsThinking: false,
      rpdSoftLimit: 50,
    },
    {
      id: 'gemini-3.5-flash-lite',
      label: 'Gemini 3.5 Flash Lite',
      description: '',
      tier: 'free' as const,
      contextWindow: 1024,
      maxOutputTokens: 512,
      supportsThinking: true,
      rpdSoftLimit: 50,
    },
  ]

  it('marks a model unavailable when the provider rejects it', async () => {
    const mod = await loadModule()
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async (_input: string | URL, _init?: unknown) =>
          new Response(
            JSON.stringify({
              error: {
                message:
                  'This model models/gemini-2.5-flash is no longer available to new users.',
              },
            }),
            { status: 404 },
          ),
      ),
    )

    const result = await mod.probeModelAvailability('gemini-2.5-flash')
    expect(result.available).toBe(false)
    expect(result.reason).toContain('no longer available')
  })

  it('picks the first model the key can actually call', async () => {
    const mod = await loadModule()
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string | URL, _init?: unknown) => {
        const url = String(input)
        if (url.includes('gemini-2.5-flash')) {
          return new Response(
            JSON.stringify({ error: { message: 'no longer available' } }),
            { status: 404 },
          )
        }
        return new Response(JSON.stringify({ totalTokens: 2 }), { status: 200 })
      }),
    )

    const resolved = await mod.resolveDefaultModel(catalog)
    expect(resolved.id).toBe('gemini-3.5-flash-lite')
    expect(resolved.available).toBe(true)
  })

  it('caches the probe result instead of re-probing', async () => {
    const mod = await loadModule()
    const fetchMock = vi.fn(async () => new Response('{}', { status: 200 }))
    vi.stubGlobal('fetch', fetchMock)

    await mod.probeModelAvailability('gemini-3.5-flash-lite')
    await mod.probeModelAvailability('gemini-3.5-flash-lite')
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('annotates probed models in the catalog', async () => {
    const mod = await loadModule()
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string | URL, _init?: unknown) => {
        const url = String(input)
        if (url.includes('gemini-2.5-flash')) {
          return new Response('{}', { status: 404 })
        }
        return new Response(JSON.stringify({ totalTokens: 2 }), { status: 200 })
      }),
    )

    await mod.probeModelAvailability('gemini-2.5-flash')
    await mod.probeModelAvailability('gemini-3.5-flash-lite')

    const annotated = mod.annotateAvailability(catalog)
    expect(annotated.find((m) => m.id === 'gemini-2.5-flash')?.available).toBe(
      false,
    )
    expect(
      annotated.find((m) => m.id === 'gemini-3.5-flash-lite')?.available,
    ).toBe(true)
  })
})
