-- Relevance signal for the retrieval gate (R1).
--
-- The RRF score only says *where* a chunk is ranked (a chunk found by both
-- rankings at the top scores `2 / 61 ≈ 0.033`); it says nothing about how
-- well the chunk actually matches the question. With a single document every
-- question "matches" the only chunk, so the gate never refused anything.
--
-- The function now also returns the two raw signals:
--
-- * `vector_distance` — the cosine distance of the chunk to the query
--   embedding (`0` = identical, `2` = opposite). The API turns it into a
--   similarity: `1 - distance / 2`.
-- * `fts_rank` — the full-text rank of the chunk (null when the query terms
--   do not appear in the chunk at all).
--
-- The ranking itself stays hybrid (RRF); the gate uses the relevance.

drop function if exists public.match_chunks(vector, text, integer, uuid[]);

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
  vector_distance double precision,
  fts_rank double precision,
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
    select id, dist, row_number() over (order by dist) as rkn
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
    select id, rank_score, row_number() over (order by rank_score desc) as rkn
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
    v.dist,
    f.rank_score,
    c.document_id,
    d.title as document_title,
    c.version_id,
    v2.version_number,
    v2.file_name
  from rrf r
  join public.chunks c on c.id = r.id
  join public.documents d on d.id = c.document_id
  join public.document_versions v2 on v2.id = c.version_id
  left join vector_ranked v on v.id = r.id
  left join fts_ranked f on f.id = r.id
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
