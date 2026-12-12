import 'dotenv/config'
import cors from 'cors'
import express, {
  type NextFunction,
  type Request,
  type Response,
} from 'express'

const app = express()

app.use(express.json({ limit: '1mb' }))
app.use(
  cors({
    // Locked to the web origin (spec section 7).
    origin: process.env.WEB_ORIGIN ?? 'http://localhost:3000',
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  }),
)

// Liveness probe used by docker-compose / hosting health checks.
app.get('/health', (_req, res) => {
  res.json({ status: 'ok', uptime: process.uptime() })
})

app.use((_req, res) => {
  res.status(404).json({ error: 'not_found' })
})

// Central error handler. Log ids and timings only — never document text,
// prompts or answers (R2).
app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
  const message = err instanceof Error ? err.message : 'internal_error'
  console.error('[api] error:', message)
  res.status(500).json({ error: 'internal_error' })
})

const port = Number(process.env.PORT ?? 4000)
app.listen(port, () => {
  console.log(`[api] listening on http://localhost:${port}`)
})
