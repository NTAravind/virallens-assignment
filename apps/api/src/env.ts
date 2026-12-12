import { z } from 'zod'

/**
 * Environment for apps/api. Parsed once at import time so a misconfigured
 * server fails fast at boot instead of on the first request. `.env` values
 * are loaded by `dotenv/config` in the entry point before this module runs.
 */
const schema = z
  .object({
    NODE_ENV: z
      .enum(['development', 'test', 'production'])
      .default('development'),
    PORT: z.coerce.number().int().positive().default(4000),
    /** Browser origin allowed by CORS — the web app, nothing else. */
    WEB_ORIGIN: z.url().default('http://localhost:3000'),

    SUPABASE_URL: z.url(),
    /** Browser-safe key used for per-request clients (anon or publishable). */
    SUPABASE_PUBLISHABLE_KEY: z.string().min(1).optional(),
    SUPABASE_ANON_KEY: z.string().min(1).optional(),
    /** Ingestion worker ONLY. Never used for user-facing queries (R2). */
    SUPABASE_SERVICE_ROLE_KEY: z.string().min(1),

    /** Google AI (Gemini free tier). */
    GOOGLE_GENERATIVE_AI_API_KEY: z.string().default(''),
    /** Gemini REST root used to list models (override for proxies/tests). */
    GOOGLE_API_BASE: z
      .url()
      .default('https://generativelanguage.googleapis.com/v1beta'),
    /** Gemini Files API root used to upload documents for parsing. */
    GOOGLE_UPLOAD_BASE: z
      .url()
      .default('https://generativelanguage.googleapis.com/upload/v1beta'),
    /**
     * Optional comma-separated allowlist. Empty (the default) means "every
     * text chat model the provider lists" — the catalog itself is never
     * hard-coded or stored in the database.
     */
    CHAT_MODELS: z.string().default(''),
    REWRITE_MODEL: z.string().default(''),
    PARSE_MODEL: z.string().default(''),
    EMBED_MODEL: z.string().default('gemini-embedding-001'),
    EMBED_DIMS: z.coerce.number().int().positive().default(768),

    /**
     * Retrieval gate: the best relevance on a 0..1 scale (the cosine
     * similarity to the query, or an exact full-text match) below this
     * refuses the LLM (R1). Measured with `gemini-embedding-001`: a question
     * the document answers scores ≈ 0.74, an unrelated one ≈ 0.48.
     */
    GATE_MIN_SCORE: z.coerce.number().min(0).max(1).default(0.6),
    MAX_UPLOAD_MB: z.coerce.number().int().positive().default(25),
    MAX_PAGES: z.coerce.number().int().positive().default(300),
  })
  .refine((e) => Boolean(e.SUPABASE_PUBLISHABLE_KEY || e.SUPABASE_ANON_KEY), {
    message: 'Set SUPABASE_PUBLISHABLE_KEY or SUPABASE_ANON_KEY',
  })

const parsed = schema.safeParse(process.env)
if (!parsed.success) {
  console.error(
    '[api] invalid environment:',
    parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`),
  )
  throw new Error('Invalid environment variables')
}

export const env = {
  ...parsed.data,
  /** Key handed to per-request clients; RLS, not the key, is the protection. */
  supabaseKey:
    parsed.data.SUPABASE_PUBLISHABLE_KEY ?? parsed.data.SUPABASE_ANON_KEY!,
}
