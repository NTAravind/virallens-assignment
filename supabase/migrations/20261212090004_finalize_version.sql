-- Atomic version swap (R3).
--
-- Storing the chunks, marking the version `ready` and pointing
-- `documents.current_version_id` at it must happen in ONE transaction: a
-- reader must never see a version that is announced as current but whose
-- chunks are missing (or chunks that exist for a version that is not
-- reachable yet).
--
-- The function is `security invoker` and is only executable by `service_role`
-- (the ingestion worker), so a user cannot promote a half-ingested version
-- themselves.

create or replace function public.finalize_document_version(
  p_version_id uuid,
  p_document_id uuid,
  p_user_id uuid,
  p_summary text,
  p_suggested_questions jsonb,
  p_flags jsonb,
  p_page_count integer,
  p_chunks jsonb
) returns integer
language plpgsql
security invoker
set search_path = public
as $$
declare
  inserted integer;
begin
  -- Re-runs replace the previous attempt's chunks (the version is unique
  -- per chunk_index).
  delete from public.chunks
   where version_id = p_version_id
     and user_id = p_user_id;

  insert into public.chunks (
    version_id,
    document_id,
    user_id,
    chunk_index,
    content,
    embed_text,
    page_start,
    page_end,
    heading_path,
    content_type,
    token_count,
    embedding
  )
  select
    p_version_id,
    p_document_id,
    p_user_id,
    x.chunk_index,
    x.content,
    x.embed_text,
    x.page_start,
    x.page_end,
    x.heading_path,
    x.content_type,
    x.token_count,
    x.embedding::vector
  from jsonb_to_recordset(p_chunks) as x(
    chunk_index integer,
    content text,
    embed_text text,
    page_start integer,
    page_end integer,
    heading_path text,
    content_type text,
    token_count integer,
    embedding text
  );

  get diagnostics inserted = row_count;

  update public.document_versions
     set status = 'ready',
         progress = 100,
         error = null,
         summary = p_summary,
         suggested_questions = p_suggested_questions,
         flags = p_flags,
         page_count = p_page_count
   where id = p_version_id
     and document_id = p_document_id
     and user_id = p_user_id;

  if not found then
    raise exception 'version % not found for user %', p_version_id, p_user_id;
  end if;

  -- The pointer swap: from now on `match_chunks` can reach these chunks.
  update public.documents
     set current_version_id = p_version_id
   where id = p_document_id
     and user_id = p_user_id;

  if not found then
    raise exception 'document % not found for user %', p_document_id, p_user_id;
  end if;

  return inserted;
end;
$$;

revoke execute on function public.finalize_document_version(
  uuid, uuid, uuid, text, jsonb, jsonb, integer, jsonb
) from public, anon, authenticated;

grant execute on function public.finalize_document_version(
  uuid, uuid, uuid, text, jsonb, jsonb, integer, jsonb
) to service_role;
