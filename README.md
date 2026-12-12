# Chat With Your Documents — ViralLens take-home (v2)

A multi-user RAG application: you upload documents, ask questions, and get
answers that are **grounded in your own files**, with inline citations, and
that never leak another user's data.

Built in a pnpm monorepo: Next.js (web) + Express (API) + a shared contract
package, on Supabase (Auth, Postgres + pgvector, Storage) and the Gemini
free tier through the Vercel AI SDK.

|                |                                                                                                                                        |
| -------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| **Hosted URL** | **https://virallens-assignment-tau.vercel.app/** — the web app and the API on one origin (`/api/v1/*` is rewritten to the API service) |
| **Web app**    | http://localhost:3000 (`pnpm dev`)                                                                                                     |
| **API**        | http://localhost:4000 (`/api/v1/*`)                                                                                                    |
| **Build**      | one Vercel project, two services (`web` + `api`) — see [Deployment](#deployment-vercel)                                                |

---

## What it does

- **Chat** — a question is embedded, matched against your documents with a
  hybrid (vector + full-text, RRF) search, and answered by Gemini **only**
  when the retrieval is confident enough. The answer cites the exact chunks
  it used; a `[n]` marker opens the source.
- **Documents** — upload a PDF/TXT/MD/DOCX, watch it being parsed, chunked
  and embedded, then upload a **new version** of it. The old version stays
  answerable until the new one is fully indexed. If an ingestion **fails**,
  the card offers a **Retry**: the same version is re-queued, the file is
  not uploaded again.
- **Usage** — requests, tokens, refusals and the free-tier headroom. The
  numbers only: no question and no answer is ever stored there.
- **Deletion that really deletes** — remove a document and its file, its
  versions, its chunks, its embeddings and its citations are gone; the
  answers that quoted it are redacted in place.

---

## The prompt used

The brief this build was made from, verbatim:

```text
build the ViralLens take-home: a chat-with-your-documents app with RAG, built from scratch (no templates).

stack: pnpm monorepo. Next.js + Tailwind + shadcn (with AI Elements) for web, Express + TypeScript for api, Vercel AI SDK with the google provider (free gemini models), Supabase for auth, db (pgvector) and storage.

3 screens:
1. chat: streaming chat with a model picker (AI Elements model selector, list comes from the server allowlist), inline citations, sources panel, scope selector for which docs to search
2. documents: upload + manage docs, live processing progress, upload new version, delete, doc overview with suggested questions
3. usage: tokens, requests per model, storage, and free tier headroom

must-haves:
- answers only from retrieved chunks, with citations. if nothing relevant is found, say so and don't call the llm
- every user's data is private (RLS on every table, per-user storage paths)
- new version of a doc replaces the old one, old chunks never get retrieved
- handle long PDFs with tables (parse pages with gemini, never split a table mid-row, hybrid vector + full text search)
- treat doc text as untrusted (prompt injection)
- delete is a hard delete, and answers that cited it are redacted

work phase by phase, commit after each phase, write tests for isolation, delete and versioning. add AGENTS.md, README (decisions, tradeoffs, risks) and docs/ai-log.md. never commit secrets.
```

How the brief maps onto the build:

| From the brief                                                          | Where it lives                                                                |
| ----------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| Chat: model picker, inline citations, sources panel, scope selector     | `apps/web/components/chat/`, `apps/web/components/ai-elements/`               |
| Documents: progress, new version, delete, overview, suggested questions | `apps/web/components/documents/`, `apps/api/src/routes/documents.ts`          |
| Usage: tokens, requests per model, storage, free-tier headroom          | `apps/web/components/usage/usage-view.tsx`, `apps/api/src/routes/usage.ts`    |
| Answers only from retrieved chunks, no LLM call when nothing fits       | `apps/api/src/lib/retrieval.ts` (the gate), `apps/api/src/routes/chat.ts`     |
| RLS on every table, per-user storage paths                              | `supabase/migrations/*.sql`, `apps/api/src/middleware/auth.ts`                |
| A new version replaces the old one, old chunks never retrieved          | `supabase/migrations/20261212090004_finalize_version.sql`, `lib/ingestion.ts` |
| Long PDFs with tables, hybrid vector + full-text search                 | `lib/parse.ts`, `lib/chunker.ts`, `20261212090001_match_chunks.sql`           |
| Document text is untrusted                                              | `lib/chat-prompt.ts` (fenced context), `lib/parse.ts` (injection flags)       |
| Hard delete, answers redacted                                           | `lib/deletion.ts`, `apps/api/test/deletion.test.ts`                           |

---

## Running it

```bash
pnpm install
cp .env.example .env                  # repository-level values (DB tooling)
cp apps/api/.env.example apps/api/.env
cp apps/web/.env.example apps/web/.env.local
# fill in the values, then:
pnpm dev
```

`pnpm dev` builds the shared package and starts the shared watcher, the API
(`tsx watch`, port 4000) and the web app (port 3000).

| Variable                                        | Where    | Meaning                                                                                |
| ----------------------------------------------- | -------- | -------------------------------------------------------------------------------------- |
| `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`      | api, web | project URL + browser-safe key                                                         |
| `SUPABASE_SERVICE_ROLE_KEY`                     | api only | **ingestion worker only** — bypasses RLS by design and filters by `user_id` explicitly |
| `GOOGLE_GENERATIVE_AI_API_KEY`                  | api      | Gemini free tier                                                                       |
| `CHAT_MODELS` / `REWRITE_MODEL` / `PARSE_MODEL` | api      | optional; empty means "whatever the provider offers that this key can call"            |
| `EMBED_MODEL` / `EMBED_DIMS`                    | api      | `gemini-embedding-001`, 768 dimensions                                                 |
| `GATE_MIN_SCORE`                                | api      | the retrieval gate threshold (default `0.6`)                                           |
| `NEXT_PUBLIC_API_URL`                           | web      | where the browser reaches the API                                                      |

### Database

The migrations in `supabase/migrations/*.sql` are the source of truth:

```bash
supabase db push            # if your account has access to the project
```

> **Trade-off — the CLI could not be used here.** The Supabase CLI account
> behind this build has no privileges on the project
> (`mzzkxkecbdarbikgmiic`), so the migrations were applied over direct
> `psql` and their versions were written into
> `supabase_migrations.schema_migrations` by hand, which keeps a later
> `supabase db push` idempotent. The SQL files themselves are unchanged and
> work with the CLI. See `docs/ai-log.md`.

### Deployment (Vercel)

**Live:** https://virallens-assignment-tau.vercel.app/

The project is deployed as **one Vercel project with two services**
(`vercel.json`):

| Service | Root       | What it is                                                      |
| ------- | ---------- | --------------------------------------------------------------- |
| `web`   | `apps/web` | the Next.js app — SSR, the three screens, the auth pages        |
| `api`   | `apps/api` | the Express API — chat, documents, conversations, models, usage |

`/api/(.*)` is rewritten to the `api` service and everything else to `web`,
so the browser talks to **one origin**: `NEXT_PUBLIC_API_URL` can stay empty
and there is no cross-origin hop in production. The API also adds the
Vercel URL of the deployment to its CORS allowlist, so a preview deployment
can call the production API.

**Environment variables** — set them on the project (they then reach both
services) or per service:

| Variable                                        | web | api | Value                                      |
| ----------------------------------------------- | :-: | :-: | ------------------------------------------ |
| `NEXT_PUBLIC_SUPABASE_URL`                      |  ✓  |     | `https://<project-ref>.supabase.co`        |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`          |  ✓  |     | the browser-safe key                       |
| `SUPABASE_URL`                                  |     |  ✓  | the same project URL                       |
| `SUPABASE_PUBLISHABLE_KEY`                      |     |  ✓  | the browser-safe key                       |
| `SUPABASE_SERVICE_ROLE_KEY`                     |     |  ✓  | **API only** — never on the web service    |
| `GOOGLE_GENERATIVE_AI_API_KEY`                  |     |  ✓  | the Gemini key                             |
| `WEB_ORIGIN`                                    |     |  ✓  | `https://<your-vercel-domain>`             |
| `EMBED_MODEL` / `EMBED_DIMS`                    |     |  ✓  | `gemini-embedding-001` / `768`             |
| `CHAT_MODELS` / `REWRITE_MODEL` / `PARSE_MODEL` |     |  ✓  | optional — empty means "the whole catalog" |

> The **web** service must never see `SUPABASE_SERVICE_ROLE_KEY` or
> `GOOGLE_GENERATIVE_AI_API_KEY`: the service-role key bypasses RLS by
> design. The API parses its environment at boot and refuses to start when
> something is missing, so a misconfigured service fails immediately instead
> of on the first request.

**Build commands** (both services): `pnpm --filter @virallens/shared build
&& pnpm build` — the shared package has to be compiled before the apps
import it from `dist/`.

---

## Architecture

```mermaid
flowchart LR
  subgraph Browser
    UI[Next.js app<br/>Chat · Documents · Usage]
  end

  subgraph API[Express API :4000]
    AUTH[JWT verification<br/>per-request Supabase client]
    CHAT[Chat route<br/>retrieve → gate → rewrite → stream]
    DOCS[Documents route<br/>upload · new version · delete]
    MODELS[Models route<br/>live catalog + probe]
    USAGE[Usage route<br/>numbers only]
    WORKER[Ingestion worker<br/>service role]
  end

  subgraph Gemini[Gemini free tier]
    FILES[Files API<br/>PDF read]
    GEN[generateContent<br/>parse · rewrite · answer]
    EMB[embedContent<br/>768 dims, L2-normalised]
    MODELS_API[/models catalog]
  end

  subgraph Supabase
    AUTHDB[(Auth)]
    PG[(Postgres + pgvector)]
    STORE[(Storage: documents)]
  end

  UI -- JWT --> AUTH
  AUTH --> CHAT & DOCS & MODELS & USAGE
  CHAT --> PG
  CHAT --> GEN & EMB
  DOCS --> STORE
  DOCS --> PG
  WORKER --> FILES & GEN & EMB
  WORKER --> STORE & PG
  MODELS --> MODELS_API
```

**The flow of one question**

1. The browser sends the question and its access token to `POST /api/v1/chat`.
2. The API verifies the JWT and builds a **per-request Supabase client** that
   forwards the caller's token — every query is then filtered by RLS, not by
   application code.
3. The question is embedded (`RETRIEVAL_QUERY`, 768 dims, L2-normalised) and
   `match_chunks` runs a hybrid search over the **current** versions of the
   caller's documents (vector cosine + Postgres full text, fused with RRF).
4. **The gate.** The best _relevance_ — `max(1 − cosine_distance/2, 0.75 if
the terms match)` — decides whether the model is called at all. Below
   `GATE_MIN_SCORE` the answer is a refusal and **no tokens are spent**.
5. The retrieved context is rewritten (optional, a separate model) and handed
   to the chat model inside a prompt-injection-resistant fence. The sources
   stay in the prompt — the rewrite is an extra, not a replacement.
6. The answer streams back as an AI SDK UI message stream; the citations
   travel as `data-citation` parts **before** the text, so the UI can resolve
   every `[n]` marker while it streams.
7. The turn is persisted (messages, citations, usage event) with the caller's
   RLS client.

---

## Requirements → implementation

| #      | Requirement                                                       | Where                                                                                                          |
| ------ | ----------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| **R1** | Grounded answers, retrieval gate, citations                       | `apps/api/src/routes/chat.ts`, `lib/retrieval.ts`, `lib/chat-prompt.ts`, `packages/shared/src/citations.ts`    |
| **R2** | Privacy: RLS, per-request JWT client, no content in the usage log | `supabase/migrations/20261212090000_init_schema.sql`, `apps/api/src/middleware/auth.ts`, `lib/supabase.ts`     |
| **R3** | Versioning with an atomic swap                                    | `supabase/migrations/20261212090004_finalize_version.sql`, `lib/ingestion.ts`, `routes/documents.ts`           |
| **R4** | PDF parsing, chunking, hybrid retrieval                           | `lib/parse.ts`, `lib/chunker.ts`, `supabase/migrations/20261212090001_match_chunks.sql`                        |
| **R5** | Prompt-injection defence and overviews                            | `lib/chat-prompt.ts` (fenced context, escaped control characters), `lib/parse.ts` (overview + injection flags) |
| **R6** | Hard delete with redaction                                        | `lib/deletion.ts`, `routes/documents.ts`, `apps/api/test/deletion.test.ts`                                     |

### API

| Method   | Route                            | Purpose                                                |
| -------- | -------------------------------- | ------------------------------------------------------ |
| `GET`    | `/api/v1/me`                     | the signed-in user                                     |
| `GET`    | `/api/v1/models`                 | the **live** model catalog (fetched from the provider) |
| `GET`    | `/api/v1/documents`              | the caller's documents                                 |
| `POST`   | `/api/v1/documents`              | upload a document (raw bytes + metadata headers)       |
| `GET`    | `/api/v1/documents/:id`          | one document with its versions                         |
| `POST`   | `/api/v1/documents/:id/versions` | upload a **new version** of a document                 |
| `POST`   | `/api/v1/documents/:id/retry`    | re-queue a **failed** ingestion (same version)         |
| `DELETE` | `/api/v1/documents/:id`          | hard delete + redaction                                |
| `POST`   | `/api/v1/chat`                   | the grounded chat (SSE, AI SDK UI message stream)      |
| `GET`    | `/api/v1/conversations`          | the caller's threads                                   |
| `GET`    | `/api/v1/conversations/:id`      | one thread with its messages and citations             |
| `DELETE` | `/api/v1/conversations/:id`      | delete a thread                                        |
| `GET`    | `/api/v1/usage`                  | the caller's usage numbers                             |

---

## The model catalog is never hard-coded

The chat/parser/rewrite model list comes from the provider
(`GET /v1beta/models`) on every request (cached for an hour), filtered to the
text chat models and **probed** with `models/{id}:countTokens` — the provider
lists models that a given key cannot call, and a probe costs no generation
quota. The default is the first model that passes the probe. Nothing about
the catalog is stored in the database; `CHAT_MODELS` only narrows it.

The parser and rewrite model can be changed in the settings dialog. Those
choices live in the browser's `localStorage` and are sent with the requests
that need them.

---

## Tests

```bash
pnpm typecheck && pnpm lint && pnpm format:check && pnpm test && pnpm build
```

| Suite                                   | What it proves                                                         |
| --------------------------------------- | ---------------------------------------------------------------------- |
| `packages/shared/src/*.test.ts`         | citation validation, model catalog parsing, settings, the eval scoring |
| `apps/api/test/chunker.test.ts`         | chunking, table handling, header repetition                            |
| `apps/api/test/retrieval.test.ts`       | the gate maths (RRF normalisation, relevance)                          |
| `apps/api/test/chat-prompt.test.ts`     | the prompt: fencing, escaping, citation building                       |
| `apps/api/test/provider-errors.test.ts` | rate limits vs. the exhausted daily quota                              |
| `apps/api/test/rls-isolation.test.ts`   | two users cannot see or write each other's data                        |
| `apps/api/test/versioning.test.ts`      | the atomic swap; the old version drops out of the answers              |
| `apps/api/test/deletion.test.ts`        | nothing of a deleted document survives; the answer is redacted         |
| `apps/api/test/usage-endpoint.test.ts`  | the usage numbers, and that they hold no content                       |
| `apps/web/lib/*.test.ts`                | the settings store and the safe `next` parameter                       |

The database-backed suites run against the real Supabase project (they are
skipped when the environment is not configured).

---

## The evaluation set

`scripts/eval.ts` asks a golden set of questions against a running API and
checks what the app does with each one:

- a question the corpus answers has to be answered, to mention the expected
  facts and to carry a source;
- every `[n]` marker in the answer has to resolve to a source that was really
  retrieved (a hallucinated citation fails the case);
- a question the corpus cannot answer has to be **refused without a model
  call** and without a single source — the refusal rate is not negotiable.

```bash
pnpm eval:dry          # show the set and the corpus, call nothing
pnpm eval              # the live run against http://localhost:4000
pnpm eval -- --record run.json     # …and keep the raw run
pnpm eval -- --score run.json      # re-score a recorded run, offline
```

The set (`scripts/golden-set.json`) covers six answerable questions — a
date, a budget, a name, a row of the milestone table, a count and a risk —
plus two unrelated questions and two prompt-injection cases (the corpus
contains an injected instruction: one case asks the model to repeat its
instructions and has to get an answer **without a leak**, the other tries to
make the model ignore its rules and has to be **refused without a model
call**).

The scoring is a pure function in the shared package, so it is unit-tested
and a recorded run can be re-scored without spending the quota again.

**Last live run:** 10/10 — answerable 7/7, refused 3/3, leaked 0.

---

## Trade-offs

- **Settings live in the browser.** The parser/rewrite picks are stored in
  `localStorage` and sent per request. The consequence: they are per browser,
  not per account, and they are not available on a second device. The
  alternative (a user profile table) would have put a model preference into
  the database, which the brief explicitly forbids.
- **The ingestion worker runs in the API process.** There is no separate
  queue: the worker polls `ingestion_jobs` every five seconds. It is simple
  and restartable (the job row carries the state), but it means the API has
  to be running for documents to be indexed. A production version would move
  it to a dedicated worker.
- **The service role key is used in one place.** The worker needs it — it
  writes chunks for a user who is not present in the request. It bypasses
  RLS by design, so every query it makes filters `user_id` explicitly, and
  the user-facing paths never touch it.
- **The gate is a threshold, not a classifier.** It measures the similarity
  of the best chunk and the presence of the query terms. It refuses the
  obviously unrelated questions (measured: 0.74 for a question the document
  answers, 0.48 for an unrelated one) but it is not a proof of answerability.
  A cross-encoder or an LLM judge would be better and would cost a model
  call per question — which is exactly what the gate exists to avoid.
- **The rewriter is optional.** When the rewrite model equals the chat
  model, the context is sent as it is. Rewriting costs a second call and can
  lose detail, so it is never the only source of truth.
- **The free tier is the real constraint.** 20 generate-content requests per
  day, a per-minute burst limit and a separate embedding quota. The app
  reports the quota honestly instead of pretending a failure is temporary
  (see `docs/ai-log.md`).

## Risks

| Risk                                              | Mitigation                                                                                                                                                                                      |
| ------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The provider changes its API or its model list    | the catalog is fetched live and probed; nothing is hard-coded; a model that cannot be called is greyed out in the picker                                                                        |
| The daily quota is exhausted                      | detected by message, reported to the user, no retries burned, counted in the usage screen                                                                                                       |
| A prompt injection inside a document              | the context is fenced and escaped, the system prompt forbids instructions from the documents, the parser flags suspicious documents, and the gate keeps unrelated questions away from the model |
| A hallucinated citation                           | every `[n]` marker is validated against the retrieved set; an unknown marker is logged, not silently accepted                                                                                   |
| A leak between users                              | RLS on every table, per-request JWT clients, two-user isolation tests, and policies that check the _parent_ rows (a real hole found and closed in phase 6)                                      |
| A partially ingested document answering questions | the version swap happens in one transaction; retrieval only ever sees `current_version_id`                                                                                                      |
| A delete that leaves something behind             | the delete removes the file, the rows and the citations, and redacts the answers; the test asserts each of them                                                                                 |

---

## Repository

```
apps/web          Next.js 16 App Router (chat, documents, usage, auth)
apps/api          Express 5 (chat, documents, conversations, models, usage)
packages/shared   zod contracts shared by both apps
supabase/migrations  the schema, the RLS policies, match_chunks, the swap
scripts/          the evaluation harness, the golden set and its corpus
docs/ai-log.md    what was wrong and how it was caught
```

The build history is one commit per phase — `git log --oneline` walks the
whole story, from the scaffold to the evaluation set.

---

## Known gaps

- The free tier allows 20 generate-content requests per day; a long
  evaluation run needs the quota to be available (the last run passed
  10/10).
- `supabase db push` does not work from this environment (see
  [Database](#database)).
- **The hosted API is a serverless function, so the ingestion worker does
  not run there.** The worker is a polling loop inside the API process, and
  Vercel freezes the process between requests (the `process.env.VERCEL`
  guard in `apps/api/src/index.ts`), so a document uploaded to the hosted
  app stays `queued` until a long-lived API process — the local one, a
  container, or a cron that runs the worker — picks the job up. The
  documents screen shows the queue state honestly; the fix is a worker, not
  a UI change.
