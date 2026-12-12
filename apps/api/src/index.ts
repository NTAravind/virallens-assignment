import 'dotenv/config'
import { createApp } from './app.js'
import { env } from './env.js'
import { startIngestionWorker } from './lib/ingestion.js'

const app = createApp()

app.listen(env.PORT, () => {
  console.log(`[api] listening on http://localhost:${env.PORT}`)
})

// The ingestion worker runs inside the API process and polls the job queue.
const stopWorker = startIngestionWorker()

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    stopWorker()
    process.exit(0)
  })
}
