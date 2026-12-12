import express, {
  type NextFunction,
  type Request,
  type Response,
} from 'express'
import cors from 'cors'
import { env } from './env.js'
import { meRouter } from './routes/me.js'
import { modelsRouter } from './routes/models.js'
import { documentsRouter } from './routes/documents.js'
import { chatRouter } from './routes/chat.js'
import { conversationsRouter } from './routes/conversations.js'
import { usageRouter } from './routes/usage.js'

export function createApp() {
  const app = express()

  // JSON bodies for API calls; uploads are multipart and handled by dedicated
  // routes in phase 6.
  app.use(express.json({ limit: '2mb' }))

  // CORS locked to the web origin (spec section 7) — no other site may call
  // this API with a user's browser credentials.
  const allowedOrigins = new Set(
    [
      env.WEB_ORIGIN,
      process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : null,
      process.env.VERCEL_PROJECT_PRODUCTION_URL
        ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
        : null,
    ].filter((value): value is string => Boolean(value)),
  )

  app.use(
    cors({
      origin: (origin, callback) => {
        callback(null, !origin || allowedOrigins.has(origin))
      },
      methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    }),
  )

  // Trust the first proxy hop so `req.ip` stays correct behind a reverse
  // proxy in production (used by rate limiting).
  app.set('trust proxy', 1)

  // Liveness probe used by docker-compose / hosting health checks.
  app.get('/health', (_req, res) => {
    res.json({ status: 'ok', uptime: process.uptime() })
  })

  app.use('/api/v1', meRouter)
  app.use('/api/v1', modelsRouter)
  app.use('/api/v1', documentsRouter)
  app.use('/api/v1', chatRouter)
  app.use('/api/v1', conversationsRouter)
  app.use('/api/v1', usageRouter)

  app.use((_req: Request, res: Response) => {
    res.status(404).json({ error: 'not_found' })
  })

  // Central error handler — never leaks stack traces or SQL to clients.
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    // Log ids and timings only — never document text, prompts or answers (R2).
    console.error('[api] error:', err instanceof Error ? err.message : err)
    res.status(500).json({ error: 'internal_error' })
  })

  return app
}
