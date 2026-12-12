-- Chat RLS hardening (R2).
--
-- The owner policies only checked `user_id = auth.uid()` on the row itself.
-- A user could therefore attach a message to *another* user's conversation:
-- the foreign key is checked as the table owner, so RLS does not apply to it.
-- The row was readable by its owner — the other user — and polluted their
-- thread. Found by the phase 6 isolation test
-- (apps/api/test/rls-isolation.test.ts, "keeps conversations and their
-- messages private").
--
-- The policies below also require that every referenced row belongs to the
-- caller: a message must live in one of the caller's conversations, a
-- citation must point at one of the caller's messages and documents, and a
-- usage event may only reference one of the caller's conversations.

drop policy if exists "messages_owner" on public.messages;
create policy "messages_owner" on public.messages
  for all
  using (user_id = auth.uid())
  with check (
    user_id = auth.uid()
    and exists (
      select 1
      from public.conversations c
      where c.id = conversation_id
        and c.user_id = auth.uid()
    )
  );

drop policy if exists "message_citations_owner" on public.message_citations;
create policy "message_citations_owner" on public.message_citations
  for all
  using (user_id = auth.uid())
  with check (
    user_id = auth.uid()
    and exists (
      select 1
      from public.messages m
      where m.id = message_id
        and m.user_id = auth.uid()
    )
    and exists (
      select 1
      from public.documents d
      where d.id = document_id
        and d.user_id = auth.uid()
    )
  );

drop policy if exists "usage_events_owner" on public.usage_events;
create policy "usage_events_owner" on public.usage_events
  for all
  using (user_id = auth.uid())
  with check (
    user_id = auth.uid()
    and (
      conversation_id is null
      or exists (
        select 1
        from public.conversations c
        where c.id = conversation_id
          and c.user_id = auth.uid()
      )
    )
  );
