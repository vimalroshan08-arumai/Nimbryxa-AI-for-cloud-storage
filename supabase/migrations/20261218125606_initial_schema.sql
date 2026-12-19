create extension if not exists pgcrypto;
create extension if not exists vector with schema extensions;

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.folders (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 80),
  color text not null default '#0c8b7b' check (color ~ '^#[0-9a-fA-F]{6}$'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, name)
);

create index folders_user_name_idx on public.folders (user_id, name);

create table public.files (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  folder_id uuid references public.folders (id) on delete set null,
  name text not null check (char_length(btrim(name)) between 1 and 255),
  storage_path text not null unique,
  mime_type text not null check (mime_type in (
    'application/pdf', 'text/plain', 'image/jpeg', 'image/png', 'image/gif',
    'image/webp', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  )),
  size_bytes bigint not null check (size_bytes between 1 and 26214400),
  sha256 text not null check (sha256 ~ '^[a-fA-F0-9]{64}$'),
  category text check (category is null or char_length(category) <= 80),
  indexed_at timestamptz,
  summary_short text,
  summary_detailed text,
  summary_language text check (summary_language is null or summary_language in ('en', 'ta')),
  summary_sha256 text check (summary_sha256 is null or summary_sha256 ~ '^[a-fA-F0-9]{64}$'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  unique (id, user_id),
  check (storage_path like user_id::text || '/%' and position('..' in storage_path) = 0)
);

create index files_owner_created_idx on public.files (user_id, created_at desc, id desc);
create index files_owner_folder_idx on public.files (user_id, folder_id);
create index files_owner_deleted_idx on public.files (user_id, deleted_at, created_at desc);
create index files_owner_name_idx on public.files (user_id, lower(name));
create unique index files_owner_sha256_active_idx on public.files (user_id, sha256)
  where deleted_at is null;

create table public.document_chunks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  file_id uuid not null,
  chunk_index integer not null check (chunk_index >= 0),
  page_number integer check (page_number is null or page_number > 0),
  content text not null check (char_length(content) between 1 and 1200),
  embedding extensions.vector(1024) not null,
  created_at timestamptz not null default now(),
  foreign key (file_id, user_id) references public.files (id, user_id) on delete cascade,
  unique (file_id, chunk_index)
);

create index document_chunks_owner_file_idx on public.document_chunks (user_id, file_id, chunk_index);
create index document_chunks_content_fts_idx
  on public.document_chunks using gin (to_tsvector('simple', content));
create index document_chunks_embedding_hnsw_idx
  on public.document_chunks using hnsw (embedding extensions.vector_cosine_ops);

create table public.shared_links (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  file_id uuid not null,
  token_hash text not null unique check (token_hash ~ '^[a-f0-9]{64}$'),
  expires_at timestamptz not null,
  revoked_at timestamptz,
  created_at timestamptz not null default now(),
  foreign key (file_id, user_id) references public.files (id, user_id) on delete cascade
);

create index shared_links_owner_created_idx on public.shared_links (user_id, created_at desc);
create index shared_links_expiry_idx on public.shared_links (expires_at)
  where revoked_at is null;

create table public.activity_logs (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  action text not null check (char_length(action) between 1 and 80),
  file_id uuid,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index activity_logs_owner_created_idx on public.activity_logs (user_id, created_at desc);

alter table public.profiles enable row level security;
alter table public.folders enable row level security;
alter table public.files enable row level security;
alter table public.document_chunks enable row level security;
alter table public.shared_links enable row level security;
alter table public.activity_logs enable row level security;

create policy "Profiles are private to their owner"
  on public.profiles for select to authenticated
  using ((select auth.uid()) = id);
create policy "Users can create their profile"
  on public.profiles for insert to authenticated
  with check ((select auth.uid()) = id);
create policy "Users can update their profile"
  on public.profiles for update to authenticated
  using ((select auth.uid()) = id)
  with check ((select auth.uid()) = id);

create policy "Users own their folders"
  on public.folders for select to authenticated
  using ((select auth.uid()) = user_id);
create policy "Users create their folders"
  on public.folders for insert to authenticated
  with check ((select auth.uid()) = user_id);
create policy "Users update their folders"
  on public.folders for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);
create policy "Users delete their folders"
  on public.folders for delete to authenticated
  using ((select auth.uid()) = user_id);

create policy "Users read their files"
  on public.files for select to authenticated
  using ((select auth.uid()) = user_id);
create policy "Users create their files"
  on public.files for insert to authenticated
  with check ((select auth.uid()) = user_id);
create policy "Users update their files"
  on public.files for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy "Users read their document chunks"
  on public.document_chunks for select to authenticated
  using ((select auth.uid()) = user_id);
create policy "Users create their document chunks"
  on public.document_chunks for insert to authenticated
  with check ((select auth.uid()) = user_id);
create policy "Users update their document chunks"
  on public.document_chunks for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);
create policy "Users delete their document chunks"
  on public.document_chunks for delete to authenticated
  using ((select auth.uid()) = user_id);

create policy "Users read their share links"
  on public.shared_links for select to authenticated
  using ((select auth.uid()) = user_id);
create policy "Users create their share links"
  on public.shared_links for insert to authenticated
  with check ((select auth.uid()) = user_id);
create policy "Users revoke their share links"
  on public.shared_links for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy "Users read their activity"
  on public.activity_logs for select to authenticated
  using ((select auth.uid()) = user_id);
create policy "Users create their activity"
  on public.activity_logs for insert to authenticated
  with check ((select auth.uid()) = user_id);

grant select, insert, update on public.profiles to authenticated;
grant select, insert, update, delete on public.folders to authenticated;
grant select, insert, update on public.files to authenticated;
grant select, insert, update, delete on public.document_chunks to authenticated;
grant select, insert, update on public.shared_links to authenticated;
grant select, insert on public.activity_logs to authenticated;

create or replace function public.search_document_chunks(
  query_embedding extensions.vector(1024),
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
  select dc.file_id, f.name, dc.content, dc.page_number,
    (1 - (dc.embedding operator(extensions.<=>) query_embedding))::real
  from public.document_chunks as dc
  join public.files as f on f.id = dc.file_id and f.user_id = dc.user_id
  where dc.user_id = (select auth.uid())
    and dc.user_id = match_user_id
    and f.deleted_at is null
  order by dc.embedding operator(extensions.<=>) query_embedding
  limit least(greatest(match_count, 1), 30);
$$;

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
    and (
      to_tsvector('simple', dc.content) @@ plainto_tsquery('simple', search_query)
      or position(lower(search_query) in lower(f.name)) > 0
    )
  order by case when position(lower(search_query) in lower(f.name)) > 0 then 0 else 1 end,
    dc.file_id, dc.chunk_index
  limit least(greatest(match_count, 1), 30);
$$;

create or replace function public.get_storage_usage()
returns table (file_count bigint, storage_bytes bigint)
language sql
stable
security invoker
set search_path = ''
as $$
  select count(*)::bigint, coalesce(sum(size_bytes), 0)::bigint
  from public.files
  where user_id = (select auth.uid())
    and deleted_at is null;
$$;

create or replace function public.get_shared_file(p_token_hash text)
returns table (
  storage_path text,
  file_name text,
  mime_type text,
  expires_at timestamptz
)
language sql
stable
security definer
set search_path = ''
as $$
  select f.storage_path, f.name, f.mime_type, s.expires_at
  from public.shared_links as s
  join public.files as f on f.id = s.file_id and f.user_id = s.user_id
  where s.token_hash = p_token_hash
    and s.revoked_at is null
    and s.expires_at > now()
    and f.deleted_at is null
  limit 1;
$$;

revoke all on function public.search_document_chunks(extensions.vector, integer, uuid) from public, anon;
revoke all on function public.keyword_search_documents(text, integer, uuid) from public, anon;
revoke all on function public.get_storage_usage() from public, anon;
grant execute on function public.search_document_chunks(extensions.vector, integer, uuid) to authenticated;
grant execute on function public.keyword_search_documents(text, integer, uuid) to authenticated;
grant execute on function public.get_storage_usage() to authenticated;
revoke all on function public.get_shared_file(text) from public, anon, authenticated;
grant execute on function public.get_shared_file(text) to service_role;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'nimbryxa-files',
  'nimbryxa-files',
  false,
  26214400,
  array[
    'application/pdf',
    'text/plain',
    'image/jpeg',
    'image/png',
    'image/gif',
    'image/webp',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  ]
)
on conflict (id) do update
set public = false,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

create policy "Users read files in their storage folder"
  on storage.objects for select to authenticated
  using (
    bucket_id = 'nimbryxa-files'
    and (storage.foldername(name))[1] = (select auth.uid()::text)
  );
create policy "Users upload files in their storage folder"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'nimbryxa-files'
    and (storage.foldername(name))[1] = (select auth.uid()::text)
  );