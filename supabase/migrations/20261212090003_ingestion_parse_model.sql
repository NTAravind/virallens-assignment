-- Ingestion needs to know which parser model the user chose in the settings
-- dialog (the choice lives in the browser, not in a settings table).

alter table public.document_versions
  add column if not exists parse_model text;

alter table public.ingestion_jobs
  add column if not exists parse_model text;
