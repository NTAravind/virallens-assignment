-- Hybrid retrieval — Reciprocal Rank Fusion over cosine + full-text (R4).
--
-- * `security invoker`: RLS of the calling role applies to every query inside.
-- * The function NEVER accepts a user id (R2). Ownership is enforced twice:
--   by the chunks RLS policy (`user_id = auth.uid()`) and by an explicit
--   `c.user_id = auth.uid()` filter, so even a bypassing role gets nothing
--   without a session.
-- * Only chunks of `documents.current_version_id` are joined (R3): after a new
--   version flips to `ready`, superseded chunks are unreachable.
-- * `document_ids` narrows the scope when the user picked specific documents;
--   null means "all documents".
--
-- RRF (k = 60): score = Σ 1 / (60 + rank) over both rankings. Embeddings find
-- paraphrases; full-text finds exact numbers and codes inside tables that
-- embeddings miss.

create or replace function public.match_chunks(
  query_embedding vector(768),
  query_text text,
  match_count integer default 8,
  document_ids uuid[] default null
)
returns table (
  id uuid,
  chunk_index integer,
  content text,
  page_start integer,
  page_end integer,
  heading_path text,
  content_type text,
  token_count integer,
  score double precision,
  document_id uuid,
  document_title text,
  version_id uuid,
  version_number integer,
  file_name text
)
language sql
stable
security invoker
as $$
  with params as (
    select websearch_to_tsquery('english', coalesce(query_text, '')) as tsq
  ),
  vector_top as (
    select c.id, c.embedding <-> query_embedding as dist
    from public.chunks c
    join public.documents d on d.id = c.document_id
    where c.user_id = auth.uid()
      and d.current_version_id = c.version_id
      and c.embedding is not null
      and (document_ids is null or c.document_id = any (document_ids))
    order by c.embedding <-> query_embedding
    limit 100
  ),
  vector_ranked as (
    select id, row_number() over (order by dist) as rkn
    from vector_top
  ),
  fts_top as (
    select c.id, ts_rank_cd(c.fts, p.tsq) as rank_score
    from public.chunks c
    join public.documents d on d.id = c.document_id
    cross join params p
    where c.user_id = auth.uid()
      and d.current_version_id = c.version_id
      and c.fts @@ p.tsq
      and (document_ids is null or c.document_id = any (document_ids))
    order by ts_rank_cd(c.fts, p.tsq) desc
    limit 100
  ),
  fts_ranked as (
    select id, row_number() over (order by rank_score desc) as rkn
    from fts_top
  ),
  rrf as (
    select id, sum(1.0 / (60.0 + rkn)) as score
    from (
      select id, rkn from vector_ranked
      union all
      select id, rkn from fts_ranked
    ) both_rankings
    group by id
  )
  select
    c.id,
    c.chunk_index,
    c.content,
    c.page_start,
    c.page_end,
    c.heading_path,
    c.content_type,
    c.token_count,
    r.score,
    c.document_id,
    d.title as document_title,
    c.version_id,
    v.version_number,
    v.file_name
  from rrf r
  join public.chunks c on c.id = r.id
  join public.documents d on d.id = c.document_id
  join public.document_versions v on v.id = c.version_id
  order by r.score desc
  limit match_count;
$$;

-- Postgres grants EXECUTE to PUBLIC by default. Tighten it: only the roles
-- that ever call this are `authenticated` (per-request user client) and
-- `service_role` (never used for search, granted for symmetry). `anon` cannot
-- execute it at all — there is no session to filter by.
revoke execute on function public.match_chunks(vector, text, integer, uuid[]) from public;
revoke execute on function public.match_chunks(vector, text, integer, uuid[]) from anon;
grant execute on function public.match_chunks(vector, text, integer, uuid[]) to authenticated, service_role;
