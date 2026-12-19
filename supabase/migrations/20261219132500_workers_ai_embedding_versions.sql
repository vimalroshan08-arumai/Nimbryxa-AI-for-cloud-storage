alter table public.files
  add column embedding_model text,
  add column embedding_sha256 text,
  add column embedding_version uuid,
  add column summary_model text;

alter table public.document_chunks
  add column embedding_model text not null default 'legacy:untracked',
  add column embedding_version uuid not null default '00000000-0000-0000-0000-000000000000';

alter table public.document_chunks
  drop constraint document_chunks_file_id_chunk_index_key,
  add constraint document_chunks_file_model_version_chunk_key
    unique (file_id, embedding_model, embedding_version, chunk_index);

create index document_chunks_owner_model_file_idx
  on public.document_chunks (user_id, embedding_model, file_id, embedding_version);

drop function public.search_document_chunks(extensions.vector, integer, uuid);

create function public.search_document_chunks(
  query_embedding extensions.vector(1024),
  match_count integer,
  match_user_id uuid,
  match_embedding_model text
)
returns table (
  file_id uuid,
  file_name text,
  content text,
  page_number integer,
  similarity real
)
language sql
stable
security invoker
set search_path = ''
as $$
  select dc.file_id, f.name, dc.content, dc.page_number,
    (1 - (dc.embedding operator(extensions.<=>) query_embedding))::real
  from public.document_chunks as dc
  join public.files as f on f.id = dc.file_id and f.user_id = dc.user_id
  where dc.user_id = (select auth.uid())
    and dc.user_id = match_user_id
    and f.deleted_at is null
    and f.embedding_model = match_embedding_model
    and dc.embedding_model = match_embedding_model
    and dc.embedding_version = f.embedding_version
  order by dc.embedding operator(extensions.<=>) query_embedding
  limit least(greatest(match_count, 1), 30);
$$;

revoke all on function public.search_document_chunks(extensions.vector, integer, uuid, text) from public, anon;
grant execute on function public.search_document_chunks(extensions.vector, integer, uuid, text) to authenticated;

create or replace function public.keyword_search_documents(
  search_query text,
  match_count integer,
  match_user_id uuid
)
returns table (
  file_id uuid,
  file_name text,
  content text,
  page_number integer,
  similarity real
)
language sql
stable
security invoker
set search_path = ''
as $$
  select dc.file_id, f.name, dc.content, dc.page_number, 0::real
  from public.document_chunks as dc
  join public.files as f on f.id = dc.file_id and f.user_id = dc.user_id
  where dc.user_id = (select auth.uid())
    and dc.user_id = match_user_id
    and f.deleted_at is null
    and dc.embedding_model = coalesce(f.embedding_model, 'legacy:untracked')
    and dc.embedding_version = coalesce(
      f.embedding_version,
      '00000000-0000-0000-0000-000000000000'::uuid
    )
    and (
      to_tsvector('simple', dc.content) @@ plainto_tsquery('simple', search_query)
      or position(lower(search_query) in lower(f.name)) > 0
    )
  order by case when position(lower(search_query) in lower(f.name)) > 0 then 0 else 1 end,
    dc.file_id, dc.chunk_index
  limit least(greatest(match_count, 1), 30);
$$;

revoke all on function public.keyword_search_documents(text, integer, uuid) from public, anon;
grant execute on function public.keyword_search_documents(text, integer, uuid) to authenticated;
