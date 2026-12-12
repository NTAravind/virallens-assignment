-- Chat With Your Documents — initial schema (phase 2)
--
-- Privacy (R2): every table carries `user_id uuid not null references auth.users
-- on delete cascade`, has RLS enabled, and a policy of `user_id = auth.uid()`.
-- There is no table without RLS — including usage_events.
--
-- Versioning (R3): chunks belong to a document_version. Retrieval only ever
-- joins through `documents.current_version_id`, so superseded versions are
-- never returned. The FK is added after both tables exist (circular reference).

create extension if not exists vector with schema public;

-- ---------------------------------------------------------------------------
-- Documents and versions
-- ---------------------------------------------------------------------------

create table public.documents (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  title text not null,
  current_version_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.document_versions (
  id uuid primary key default gen_random_uuid(),
  document_id uuid not null references public.documents (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  version_number integer not null,
  file_name text not null,
  mime_type text not null,
  size_bytes bigint not null,
  storage_path text not null,
  page_count integer,
  -- lifecycle: queued -> parsing -> embedding -> ready | failed
  status text not null default 'queued'
    check (status in ('queued', 'parsing', 'embedding', 'ready', 'failed')),
  progress integer not null default 0 check (progress between 0 and 100),
  error text,
  -- auto-generated overview (R5): what it is, key topics, notable dates/figures
  summary text,
  -- 3..5 suggested questions shown as Suggestion chips in chat (R5)
  suggested_questions jsonb,
  -- e.g. {"prompt_injection_suspected": true} (R5)
  flags jsonb,
  created_at timestamptz not null default now(),
  unique (document_id, version_number)
);

-- Circular FK documents -> document_versions (R3 atomic swap pointer).
alter table public.documents
  add constraint documents_current_version_id_fkey
  foreign key (current_version_id) references public.document_versions (id)
  on delete set null;

-- ---------------------------------------------------------------------------
-- Chunks (retrieval unit, one row per version)
-- ---------------------------------------------------------------------------

create table public.chunks (
  id uuid primary key default gen_random_uuid(),
  version_id uuid not null references public.document_versions (id) on delete cascade,
  document_id uuid not null references public.documents (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  chunk_index integer not null,
  content text not null,
  -- content prefixed with `Document: {title} | Section: {heading_path}`; this is
  -- the text that actually gets embedded (R4)
  embed_text text not null,
  page_start integer not null,
  page_end integer not null,
  heading_path text,
  content_type text not null default 'text' check (content_type in ('text', 'table')),
  token_count integer,
  -- null until the embed stage fills it (EMBED_DIMS = 768, L2-normalized)
  embedding vector(768),
  -- generated full-text column (R4): exact numbers/codes found by Postgres FTS
  fts tsvector generated always as (to_tsvector('english', content)) stored,
  unique (version_id, chunk_index)
);

-- ---------------------------------------------------------------------------
-- Conversations, messages, citations
-- ---------------------------------------------------------------------------

create table public.conversations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  title text not null default 'New chat',
  -- last model selected for this conversation (catalog id)
  model_id text,
  -- empty array = "All documents"
  scope_document_ids uuid[] not null default '{}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  role text not null check (role in ('user', 'assistant')),
  -- AI SDK UI message parts (text, plus citation/status data parts)
  parts jsonb not null,
  -- model that produced this message; earlier messages keep theirs after a
  -- model switch in the same conversation
  model_id text,
  latency_ms integer,
  -- set when the source document was deleted (R6 redaction)
  redacted boolean not null default false,
  created_at timestamptz not null default now()
);

create table public.message_citations (
  id uuid primary key default gen_random_uuid(),
  message_id uuid not null references public.messages (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  -- null after the referenced version's chunks were purged post-flip (R3);
  -- document/version/marker below keep the historical record
  chunk_id uuid references public.chunks (id) on delete set null,
  document_id uuid not null references public.documents (id) on delete cascade,
  version_id uuid not null references public.document_versions (id) on delete cascade,
  marker integer not null,
  unique (message_id, marker)
);

-- ---------------------------------------------------------------------------
-- Ingestion queue (Postgres-backed, no Redis — see README trade-offs)
-- ---------------------------------------------------------------------------

create table public.ingestion_jobs (
  id uuid primary key default gen_random_uuid(),
  version_id uuid not null references public.document_versions (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  status text not null default 'queued'
    check (status in ('queued', 'running', 'succeeded', 'failed')),
  attempts integer not null default 0,
  -- set while a worker holds the row (FOR UPDATE SKIP LOCKED)
  locked_at timestamptz,
  last_error text,
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Usage (R2): ids and numbers only — never document text, prompts or answers.
-- Aggregate rows survive document deletion; account deletion cascades them.
-- ---------------------------------------------------------------------------

create table public.usage_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  kind text not null check (kind in ('chat', 'embed', 'parse', 'rewrite')),
  model_id text not null,
  input_tokens integer not null default 0,
  output_tokens integer not null default 0,
  latency_ms integer,
  status text not null check (status in ('ok', 'error', 'rate_limited', 'refused')),
  conversation_id uuid references public.conversations (id) on delete set null,
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Indexes (spec section 5)
-- ---------------------------------------------------------------------------

-- hybrid retrieval: ANN vector search (cosine) ...
create index if not exists chunks_embedding_hnsw_idx
  on public.chunks using hnsw (embedding vector_cosine_ops);
-- ... and full-text search
create index if not exists chunks_fts_idx on public.chunks using gin (fts);

create index if not exists chunks_user_version_idx on public.chunks (user_id, version_id);
create index if not exists chunks_document_idx on public.chunks (document_id);
create index if not exists documents_user_created_idx on public.documents (user_id, created_at desc);
create index if not exists document_versions_document_idx
  on public.document_versions (document_id, version_number desc);
create index if not exists conversations_user_updated_idx
  on public.conversations (user_id, updated_at desc);
create index if not exists messages_conversation_idx on public.messages (conversation_id, created_at);
create index if not exists message_citations_message_idx on public.message_citations (message_id);
create index if not exists message_citations_document_idx on public.message_citations (document_id);
create index if not exists ingestion_jobs_claim_idx on public.ingestion_jobs (status, created_at);
create index if not exists usage_events_user_created_idx
  on public.usage_events (user_id, created_at desc);

-- ---------------------------------------------------------------------------
-- updated_at maintenance (documents, conversations)
-- ---------------------------------------------------------------------------

create or replace function public.touch_updated_at() returns trigger
language plpgsql
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

create trigger documents_touch_updated_at
  before update on public.documents
  for each row execute function public.touch_updated_at();

create trigger conversations_touch_updated_at
  before update on public.conversations
  for each row execute function public.touch_updated_at();

-- ---------------------------------------------------------------------------
-- Row Level Security — every table, no exceptions (R2)
-- `for all` covers select/insert/update/delete: USING filters reads and
-- deletes, WITH CHECK validates inserts and updates. Both are
-- `user_id = auth.uid()`, so a user can never see another user's rows.
-- ---------------------------------------------------------------------------

alter table public.documents enable row level security;
alter table public.document_versions enable row level security;
alter table public.chunks enable row level security;
alter table public.conversations enable row level security;
alter table public.messages enable row level security;
alter table public.message_citations enable row level security;
alter table public.ingestion_jobs enable row level security;
alter table public.usage_events enable row level security;

create policy "documents_owner" on public.documents
  for all using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "document_versions_owner" on public.document_versions
  for all using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "chunks_owner" on public.chunks
  for all using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "conversations_owner" on public.conversations
  for all using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "messages_owner" on public.messages
  for all using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "message_citations_owner" on public.message_citations
  for all using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "ingestion_jobs_owner" on public.ingestion_jobs
  for all using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "usage_events_owner" on public.usage_events
  for all using (user_id = auth.uid()) with check (user_id = auth.uid());

-- ---------------------------------------------------------------------------
-- Grants for the Data API roles. Row safety comes from RLS above; grants only
-- decide which roles may attempt queries at all. `anon` gets NOTHING: every
-- request that touches data carries a user JWT (role `authenticated`).
-- ---------------------------------------------------------------------------

grant usage on schema public to authenticated, service_role;

grant select, insert, update, delete on
  public.documents,
  public.document_versions,
  public.chunks,
  public.conversations,
  public.messages,
  public.message_citations,
  public.ingestion_jobs,
  public.usage_events
to authenticated, service_role;

-- Supabase's default privileges hand `anon` (and `authenticated`) TRUNCATE,
-- REFERENCES and TRIGGER on every new table in `public`. TRUNCATE is not
-- row-scoped: RLS does not filter it, so with the grant a session could wipe
-- every user's rows (verified against this database — `anon` could truncate).
-- Row-level SELECT/INSERT/UPDATE/DELETE above is all these roles ever get.
revoke truncate, references, trigger on
  public.documents,
  public.document_versions,
  public.chunks,
  public.conversations,
  public.messages,
  public.message_citations,
  public.ingestion_jobs,
  public.usage_events
from anon, authenticated;

-- ... and stop the leak for tables created by future migrations.
alter default privileges in schema public
  revoke truncate, references, trigger on tables from anon, authenticated;
