-- Publish one claimed generation atomically. A stale worker cannot replace newer content.
alter table public.files add column indexing_pipeline_version integer not null default 1
  check (indexing_pipeline_version > 0);

create or replace function public.publish_document_processing_job(
  p_job_id uuid, p_attempt integer, p_version uuid, p_model text, p_chunks jsonb
) returns boolean
language plpgsql security invoker set search_path = '' as $$
declare
  j public.document_processing_jobs;
  f public.files;
begin
  select * into j from public.document_processing_jobs
    where id = p_job_id and status = 'processing' and attempt_count = p_attempt for update;
  if not found then return false; end if;
  if p_model <> j.embedding_model and p_model <> 'local:lexical-v1' then
    raise exception 'Invalid embedding model';
  end if;
  select * into f from public.files where id = j.file_id and user_id = j.user_id for update;
  if not found or f.deleted_at is not null or f.sha256 <> j.content_sha256 then
    update public.document_processing_jobs set status = 'failed', last_error = 'File changed or was removed.',
      source_pages = '[]', locked_at = null, updated_at = now() where id = j.id;
    return false;
  end if;
  if jsonb_typeof(p_chunks) <> 'array' or jsonb_array_length(p_chunks) = 0 then
    raise exception 'Invalid chunks';
  end if;
  insert into public.document_chunks (user_id, file_id, chunk_index, page_number, content, embedding, embedding_model, embedding_version)
  select j.user_id, j.file_id, (x->>'chunk_index')::integer, (x->>'page_number')::integer,
    x->>'content', (x->'embedding')::text::extensions.vector(1024), p_model, p_version
  from jsonb_array_elements(p_chunks) as x;
  update public.files set indexed_at = now(), embedding_model = p_model,
    embedding_sha256 = j.content_sha256, embedding_version = p_version,
    indexing_status = 'completed', indexing_error = null, indexing_attempts = p_attempt,
    indexing_updated_at = now(), indexing_pipeline_version = 2 where id = j.file_id and user_id = j.user_id;
  delete from public.document_chunks where file_id = j.file_id and user_id = j.user_id
    and (embedding_model <> p_model or embedding_version <> p_version);
  update public.document_processing_jobs set status = 'completed', source_pages = '[]',
    completed_at = now(), locked_at = null, last_error = null, updated_at = now() where id = j.id;
  return true;
end;
$$;

revoke all on function public.publish_document_processing_job(uuid, integer, uuid, text, jsonb) from public, anon, authenticated;
grant execute on function public.publish_document_processing_job(uuid, integer, uuid, text, jsonb) to service_role;

create function public.enqueue_document_processing_job(
  p_file_id uuid, p_user_id uuid, p_sha text, p_model text, p_pages jsonb
) returns uuid language plpgsql security invoker set search_path = '' as $$
declare v_id uuid;
begin
  perform 1 from public.files where id = p_file_id and user_id = p_user_id
    and sha256 = p_sha and deleted_at is null;
  if not found then raise exception 'File not available'; end if;
  insert into public.document_processing_jobs (user_id, file_id, content_sha256, embedding_model, source_pages)
    values (p_user_id, p_file_id, p_sha, p_model, p_pages)
    on conflict (file_id, content_sha256, embedding_model) do nothing returning id into v_id;
  if v_id is null then
    select id into v_id from public.document_processing_jobs
      where file_id = p_file_id and content_sha256 = p_sha and embedding_model = p_model;
    update public.document_processing_jobs set status = 'queued', attempt_count = 0,
      source_pages = p_pages, last_error = null, available_at = now(), locked_at = null,
      dispatched_at = null, completed_at = null, updated_at = now()
      where id = v_id and (status = 'failed' or (status = 'completed' and exists (
        select 1 from public.files f where f.id = p_file_id and f.user_id = p_user_id
          and f.embedding_model = 'local:lexical-v1'
      )));
  end if;
  update public.files f set indexing_status = 'queued', indexing_attempts = 0,
    indexing_error = null, indexing_updated_at = now()
    where f.id = p_file_id and f.user_id = p_user_id
      and exists (select 1 from public.document_processing_jobs j where j.id = v_id and j.status = 'queued');
  return v_id;
end;
$$;

create function public.claim_next_document_processing_job()
returns setof public.document_processing_jobs language plpgsql security invoker set search_path = '' as $$
declare j public.document_processing_jobs;
begin
  select * into j from public.document_processing_jobs
    where (status = 'queued' and available_at <= now())
       or (status = 'processing' and locked_at < now() - interval '20 minutes')
    order by available_at, created_at for update skip locked limit 1;
  if not found then return; end if;
  if j.attempt_count >= 5 then
    update public.document_processing_jobs set status = 'failed', last_error = 'Processing timed out.',
      locked_at = null, updated_at = now() where id = j.id;
    update public.files set indexing_status = 'failed', indexing_error = 'Processing timed out.',
      indexing_updated_at = now() where id = j.file_id and user_id = j.user_id;
    return;
  end if;
  update public.document_processing_jobs set status = 'processing', attempt_count = attempt_count + 1,
    locked_at = now(), updated_at = now() where id = j.id returning * into j;
  update public.files set indexing_status = 'processing', indexing_attempts = j.attempt_count,
    indexing_updated_at = now() where id = j.file_id and user_id = j.user_id
      and sha256 = j.content_sha256 and deleted_at is null;
  return next j;
end;
$$;

create function public.fail_document_processing_job(p_job_id uuid, p_attempt integer)
returns void language plpgsql security invoker set search_path = '' as $$
declare j public.document_processing_jobs;
begin
  update public.document_processing_jobs set
    status = case when attempt_count >= 5 then 'failed' else 'queued' end,
    last_error = 'Processing failed. Please retry if the problem persists.',
    available_at = now() + make_interval(secs => least(3600, 30 * (2 ^ (attempt_count - 1))::integer)),
    locked_at = null, updated_at = now()
    where id = p_job_id and status = 'processing' and attempt_count = p_attempt returning * into j;
  if found then
    update public.files set indexing_status = j.status, indexing_error = j.last_error,
      indexing_updated_at = now() where id = j.file_id and user_id = j.user_id
      and sha256 = j.content_sha256 and deleted_at is null;
  end if;
end;
$$;

revoke all on function public.enqueue_document_processing_job(uuid, uuid, text, text, jsonb) from public, anon, authenticated;
revoke all on function public.claim_next_document_processing_job() from public, anon, authenticated;
revoke all on function public.fail_document_processing_job(uuid, integer) from public, anon, authenticated;
grant execute on function public.enqueue_document_processing_job(uuid, uuid, text, text, jsonb) to service_role;
grant execute on function public.claim_next_document_processing_job() to service_role;
grant execute on function public.fail_document_processing_job(uuid, integer) to service_role;
