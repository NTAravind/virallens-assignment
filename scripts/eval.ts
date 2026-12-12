/**
 * The evaluation harness.
 *
 * It asks the golden set (`scripts/golden-set.json`) against a running API
 * and checks what the app does with each question:
 *
 * * a question the corpus answers has to be answered, with the right facts
 *   and with a source;
 * * a question the corpus does not answer has to be **refused without a
 *   model call**;
 * * a marker in the answer that points at nothing fails the case.
 *
 * Usage:
 *
 *   pnpm eval                      # live run against http://localhost:4000
 *   pnpm eval -- --dry-run         # validate the set, call nothing
 *   pnpm eval -- --record out.json # also write the raw observations
 *   pnpm eval -- --score out.json  # re-score a recorded run, offline
 *
 * The raw observations are recorded so a run can be inspected (and re-scored)
 * without spending the free tier's quota again.
 */
import { readFile, writeFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { config } from 'dotenv'
import {
  evalCaseSchema,
  evalObservationSchema,
  meetsThresholds,
  scoreEvalSet,
  type EvalCase,
  type EvalObservation,
  type EvalReport,
} from '@virallens/shared'

const HERE = dirname(fileURLToPath(import.meta.url))
const ROOT = resolve(HERE, '..')

// The repository `.env` holds the database values, the API `.env` the rest.
// Neither overrides a value that is already in the environment.
config({ path: join(ROOT, '.env'), quiet: true })
config({ path: join(ROOT, 'apps/api/.env'), quiet: true })

const DEFAULT_SET = join(HERE, 'golden-set.json')
const DEFAULT_CORPUS = join(HERE, 'eval-corpus')

type Options = {
  apiUrl: string
  setPath: string
  corpusPath: string
  recordPath: string | null
  scorePath: string | null
  dryRun: boolean
  email: string
  password: string
  keepUser: boolean
  timeoutMs: number
}

function parseArgs(argv: string[]): Options {
  const options: Options = {
    apiUrl: process.env.API_URL ?? 'http://localhost:4000',
    setPath: DEFAULT_SET,
    corpusPath: DEFAULT_CORPUS,
    recordPath: null,
    scorePath: null,
    dryRun: false,
    email: process.env.EVAL_EMAIL ?? `eval-${Date.now()}@example.com`,
    password: process.env.EVAL_PASSWORD ?? 'eval-pass-123456',
    keepUser: false,
    timeoutMs: 120_000,
  }

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index]!
    const next = () => {
      const value = argv[index + 1]
      if (value === undefined) throw new Error(`${arg} needs a value`)
      index += 1
      return value
    }
    switch (arg) {
      case '--':
        // The separator some package managers pass through.
        break
      case '--api-url':
        options.apiUrl = next()
        break
      case '--set':
        options.setPath = resolve(next())
        break
      case '--corpus':
        options.corpusPath = resolve(next())
        break
      case '--record':
        options.recordPath = resolve(next())
        break
      case '--score':
        options.scorePath = resolve(next())
        break
      case '--email':
        options.email = next()
        break
      case '--password':
        options.password = next()
        break
      case '--dry-run':
        options.dryRun = true
        break
      case '--keep-user':
        options.keepUser = true
        break
      case '--timeout':
        options.timeoutMs = Number(next()) * 1000
        break
      default:
        throw new Error(`unknown argument: ${arg}`)
    }
  }

  return options
}

/** The golden set, validated. */
async function loadCases(path: string): Promise<EvalCase[]> {
  const raw = JSON.parse(await readFile(path, 'utf-8')) as unknown
  if (!Array.isArray(raw)) throw new Error('the golden set must be an array')
  return raw.map((entry, index) => {
    const parsed = evalCaseSchema.safeParse(entry)
    if (!parsed.success) {
      throw new Error(
        `case ${index} is invalid: ${parsed.error.issues
          .map((issue) => `${issue.path.join('.')}: ${issue.message}`)
          .join('; ')}`,
      )
    }
    return parsed.data
  })
}

/** A tiny JSON client for the Supabase REST API (no SDK needed here). */
async function supabaseRequest(
  path: string,
  init: RequestInit & { serviceKey?: string } = {},
): Promise<{ status: number; body: unknown }> {
  const url = process.env.SUPABASE_URL
  if (!url) throw new Error('SUPABASE_URL is not set')
  const key =
    init.serviceKey ??
    process.env.SUPABASE_PUBLISHABLE_KEY ??
    process.env.SUPABASE_ANON_KEY
  if (!key) throw new Error('SUPABASE_PUBLISHABLE_KEY is not set')

  const response = await fetch(`${url}${path}`, {
    ...init,
    headers: {
      apikey: key,
      Authorization: `Bearer ${key}`,
      'Content-Type': 'application/json',
      ...init.headers,
    },
  })
  const text = await response.text()
  let body: unknown = null
  try {
    body = text ? JSON.parse(text) : null
  } catch {
    body = text
  }
  return { status: response.status, body }
}

async function createUser(email: string, password: string): Promise<string> {
  const { status, body } = await supabaseRequest('/auth/v1/admin/users', {
    method: 'POST',
    serviceKey: process.env.SUPABASE_SERVICE_ROLE_KEY,
    body: JSON.stringify({ email, password, email_confirm: true }),
  })
  if (status !== 200 && status !== 201) {
    throw new Error(
      `could not create the test user: ${status} ${JSON.stringify(body)}`,
    )
  }
  const id = (body as { id?: string }).id
  if (!id) throw new Error('the created user has no id')
  return id
}

async function deleteUser(id: string): Promise<void> {
  await supabaseRequest(`/auth/v1/admin/users/${id}`, {
    method: 'DELETE',
    serviceKey: process.env.SUPABASE_SERVICE_ROLE_KEY,
  })
}

async function signIn(email: string, password: string): Promise<string> {
  const { status, body } = await supabaseRequest(
    '/auth/v1/token?grant_type=password',
    {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    },
  )
  if (status !== 200) {
    throw new Error(`could not sign in: ${status} ${JSON.stringify(body)}`)
  }
  const token = (body as { access_token?: string }).access_token
  if (!token) throw new Error('the sign-in returned no token')
  return token
}

/** Upload one corpus file. */
async function uploadDocument(
  token: string,
  apiUrl: string,
  filePath: string,
  fileName: string,
): Promise<string> {
  const content = await readFile(filePath)
  const response = await fetch(`${apiUrl}/api/v1/documents`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'text/markdown',
      'x-file-name': fileName,
      'x-document-title': fileName.replace(/\.[^.]+$/, ''),
    },
    body: content,
  })
  const text = await response.text()
  if (response.status !== 201) {
    throw new Error(`could not upload ${fileName}: ${response.status} ${text}`)
  }
  const id = (JSON.parse(text) as { document?: { id?: string } }).document?.id
  if (!id) throw new Error(`the upload of ${fileName} returned no id`)
  return id
}

/** Wait until the document is ready (or failed). */
async function waitForReady(
  token: string,
  apiUrl: string,
  documentId: string,
  timeoutMs: number,
): Promise<string> {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    const response = await fetch(`${apiUrl}/api/v1/documents/${documentId}`, {
      headers: { Authorization: `Bearer ${token}` },
    })
    const body = (await response.json()) as {
      document?: { status?: string; error?: string | null }
    }
    const status = body.document?.status
    if (status === 'ready') return 'ready'
    if (status === 'failed') {
      throw new Error(
        `the document could not be ingested: ${body.document?.error ?? 'unknown error'}`,
      )
    }
    await new Promise((resolve) => setTimeout(resolve, 2_000))
  }
  throw new Error('the document was not ready in time')
}

/** Ask one question and read the stream. */
async function ask(
  token: string,
  apiUrl: string,
  question: string,
): Promise<EvalObservation> {
  const response = await fetch(`${apiUrl}/api/v1/chat`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'text/event-stream',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      messages: [
        {
          id: crypto.randomUUID(),
          role: 'user',
          parts: [{ type: 'text', text: question }],
        },
      ],
    }),
  })

  if (!response.ok || !response.body) {
    const text = await response.text()
    return evalObservationSchema.parse({
      status: 'error',
      modelCalled: false,
      answer: `the request failed (${response.status}): ${text}`,
      citations: [],
    })
  }

  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  let answer = ''
  const statuses: string[] = []
  const citations: EvalObservation['citations'] = []

  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    buffer += decoder.decode(value, { stream: true })

    let newline = buffer.indexOf('\n')
    while (newline !== -1) {
      const line = buffer.slice(0, newline).trim()
      buffer = buffer.slice(newline + 1)
      newline = buffer.indexOf('\n')

      if (!line.startsWith('data: ')) continue
      const payload = line.slice(6).trim()
      if (payload === '[DONE]') continue

      let chunk: { type?: string; delta?: string; data?: unknown }
      try {
        chunk = JSON.parse(payload) as typeof chunk
      } catch {
        continue
      }

      if (chunk.type === 'text-delta' && typeof chunk.delta === 'string') {
        answer += chunk.delta
      }
      if (chunk.type === 'data-status') {
        const data = chunk.data as { status?: string }
        if (data?.status) statuses.push(data.status)
      }
      if (chunk.type === 'data-citation') {
        citations.push(chunk.data as EvalObservation['citations'][number])
      }
    }
  }

  const modelCalled = statuses.includes('answering')
  const status = statuses.includes('gate_refused')
    ? 'refused'
    : modelCalled
      ? 'answered'
      : 'error'

  return evalObservationSchema.parse({
    status,
    modelCalled,
    answer,
    citations,
  })
}

/** The files of the corpus. */
async function corpusFiles(corpusPath: string): Promise<string[]> {
  const { readdir } = await import('node:fs/promises')
  const entries = await readdir(corpusPath)
  return entries
    .filter((entry) => /\.(md|txt|pdf)$/i.test(entry))
    .sort()
    .map((entry) => join(corpusPath, entry))
}

function printReport(report: EvalReport): void {
  console.log('')
  console.log('  case                  expected     result      detail')
  console.log(
    '  ---------------------------------------------------------------',
  )
  for (const result of report.results) {
    const expected = result.answerable ? 'answer' : 'refuse'
    const status = result.passed ? 'PASS' : 'FAIL'
    const detail = result.passed
      ? `${result.citations} source(s), ${result.markers.length} marker(s)`
      : result.reasons.join('; ')
    console.log(
      `  ${result.id.padEnd(20)} ${expected.padEnd(12)} ${status.padEnd(11)} ${detail}`,
    )
  }
  console.log('')
  console.log(
    `  ${report.passed}/${report.total} passed — ` +
      `answerable ${report.answerablePassed}/${report.answerable}, ` +
      `refused ${report.unanswerablePassed}/${report.unanswerable}, ` +
      `leaked ${report.leaked}`,
  )
}

async function main(): Promise<number> {
  const options = parseArgs(process.argv.slice(2))
  const cases = await loadCases(options.setPath)

  if (options.scorePath) {
    const raw = JSON.parse(await readFile(options.scorePath, 'utf-8')) as {
      cases?: unknown[]
      observations?: unknown[]
    }
    // The recorded cases are parsed through the schema again so the defaults
    // (`contains`, `forbids`) are in place.
    const recordedCases = (raw.cases ?? cases).map((entry, index) => {
      const parsed = evalCaseSchema.safeParse(entry)
      if (!parsed.success) {
        throw new Error(`the recorded case ${index} is invalid`)
      }
      return parsed.data
    })
    const recordedObservations = (raw.observations ?? []).map((entry) =>
      evalObservationSchema.parse(entry),
    )
    const report = scoreEvalSet(recordedCases, recordedObservations)
    printReport(report)
    return meetsThresholds(report) ? 0 : 1
  }

  if (options.dryRun) {
    console.log(`The golden set has ${cases.length} cases:`)
    for (const evalCase of cases) {
      console.log(
        `  ${evalCase.id.padEnd(22)} ${evalCase.answerable ? 'answer' : 'refuse'}  ${evalCase.question}`,
      )
    }
    const files = await corpusFiles(options.corpusPath)
    console.log(`\nThe corpus has ${files.length} file(s):`)
    for (const file of files) console.log(`  ${file}`)
    console.log('\nNothing was called.')
    return 0
  }

  const userId = await createUser(options.email, options.password)
  console.log(`The test user is ${options.email} (${userId})`)

  try {
    const token = await signIn(options.email, options.password)

    for (const file of await corpusFiles(options.corpusPath)) {
      const name = file.split('/').pop()!
      const id = await uploadDocument(token, options.apiUrl, file, name)
      console.log(`Uploaded ${name}…`)
      const status = await waitForReady(
        token,
        options.apiUrl,
        id,
        options.timeoutMs,
      )
      console.log(`  ${name} is ${status}`)
    }

    const observations: EvalObservation[] = []
    for (const evalCase of cases) {
      const observation = await ask(token, options.apiUrl, evalCase.question)
      observations.push(observation)
      const answer = observation.answer.replace(/\s+/g, ' ').slice(0, 120)
      console.log(`\n${evalCase.id}: ${observation.status}\n  ${answer}`)
    }

    if (options.recordPath) {
      await writeFile(
        options.recordPath,
        `${JSON.stringify({ cases, observations }, null, 2)}\n`,
        'utf-8',
      )
      console.log(`\nThe raw run was written to ${options.recordPath}`)
    }

    const report = scoreEvalSet(cases, observations)
    printReport(report)
    return meetsThresholds(report) ? 0 : 1
  } finally {
    if (!options.keepUser) {
      await deleteUser(userId)
      console.log('\nThe test user was deleted.')
    }
  }
}

main()
  .then((code) => {
    process.exitCode = code
  })
  .catch((error: unknown) => {
    console.error('the evaluation failed:', error)
    process.exitCode = 1
  })
