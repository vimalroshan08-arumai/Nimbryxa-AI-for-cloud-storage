alter table public.files
  add column indexing_status text not null default 'pending'
    check (indexing_status in ('pending', 'queued', 'processing', 'completed', 'failed')),
  add column indexing_attempts integer not null default 0 check (indexing_attempts >= 0),
  add column indexing_error text,
  add column indexing_updated_at timestamptz not null default now();

update public.files
set indexing_status = 'completed',
    indexing_updated_at = coalesce(indexed_at, updated_at)
where indexed_at is not null;

create table public.document_processing_jobs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  file_id uuid not null,
  content_sha256 text not null check (content_sha256 ~ '^[a-fA-F0-9]{64}$'),
  embedding_model text not null check (char_length(embedding_model) between 1 and 200),
  source_pages jsonb not null check (jsonb_typeof(source_pages) = 'array'),
  status text not null default 'queued'
    check (status in ('queued', 'processing', 'completed', 'failed')),
  attempt_count integer not null default 0 check (attempt_count >= 0),
  last_error text,
  available_at timestamptz not null default now(),
  dispatched_at timestamptz,
  locked_at timestamptz,
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (file_id, user_id)
    references public.files (id, user_id) on delete cascade,
  unique (file_id, content_sha256, embedding_model)
);

create index document_processing_jobs_dispatch_idx
  on public.document_processing_jobs (available_at, created_at)
  where status = 'queued' and dispatched_at is null;

create index document_processing_jobs_owner_file_idx
  on public.document_processing_jobs (user_id, file_id, created_at desc);

alter table public.document_processing_jobs enable row level security;
revoke all on public.document_processing_jobs from public, anon, authenticated;
grant select, insert, update, delete on public.document_processing_jobs to service_role;

create or replace function public.claim_document_processing_job(p_job_id uuid)
returns setof public.document_processing_jobs
language sql
security invoker
set search_path = ''
as $$
  update public.document_processing_jobs as j
  set status = 'processing',
      attempt_count = j.attempt_count + 1,
      dispatched_at = null,
      locked_at = now(),
      updated_at = now()
  where j.id = p_job_id
    and (
      (j.status = 'queued' and j.available_at <= now())
      or (j.status = 'processing' and j.locked_at < now() - interval '20 minutes')
    )
  returning j.*;
$$;

create or replace function public.finish_document_processing_job(
  p_job_id uuid,
  p_attempt_count integer,
  p_error text default null,
  p_retry_delay_seconds integer default 30,
  p_permanent_failure boolean default false
)
returns setof public.document_processing_jobs
language sql
security invoker
set search_path = ''
as $$
  update public.document_processing_jobs as j
  set status = case
        when p_error is null then 'completed'
        when p_permanent_failure or j.attempt_count >= 5 then 'failed'
        else 'queued'
      end,
      last_error = case when p_error is null then null else left(p_error, 400) end,
      available_at = case
        when p_error is null or p_permanent_failure or j.attempt_count >= 5 then j.available_at
        else now() + make_interval(secs => least(greatest(p_retry_delay_seconds, 1), 3600))
      end,
      dispatched_at = null,
      locked_at = null,
      completed_at = case when p_error is null then now() else null end,
      updated_at = now()
  where j.id = p_job_id
    and j.status = 'processing'
    and j.attempt_count = p_attempt_count
  returning j.*;
$$;

create or replace function public.retry_document_processing_job(
  p_file_id uuid,
  p_user_id uuid
)
returns setof public.document_processing_jobs
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_job public.document_processing_jobs;
begin
  update public.document_processing_jobs as j
  set status = 'queued',
      attempt_count = 0,
      last_error = null,
      available_at = now(),
      dispatched_at = null,
      locked_at = null,
      completed_at = null,
      updated_at = now()
  where j.id = (
      select candidate.id
      from public.document_processing_jobs as candidate
      where candidate.file_id = p_file_id
        and candidate.user_id = p_user_id
        and candidate.status = 'failed'
      order by candidate.created_at desc
      limit 1
    )
  returning j.* into v_job;

  if found then
    update public.files as f
    set indexing_status = 'queued',
        indexing_attempts = 0,
        indexing_error = null,
        indexing_updated_at = now()
    where f.id = p_file_id
      and f.user_id = p_user_id
      and f.deleted_at is null;
    return next v_job;
  end if;
  return;
end;
$$;

revoke all on function public.claim_document_processing_job(uuid) from public, anon, authenticated;
revoke all on function public.finish_document_processing_job(uuid, integer, text, integer, boolean) from public, anon, authenticated;
revoke all on function public.retry_document_processing_job(uuid, uuid) from public, anon, authenticated;
grant execute on function public.claim_document_processing_job(uuid) to service_role;
grant execute on function public.finish_document_processing_job(uuid, integer, text, integer, boolean) to service_role;
grant execute on function public.retry_document_processing_job(uuid, uuid) to service_role;