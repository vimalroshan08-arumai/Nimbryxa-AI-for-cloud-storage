alter table public.files add column is_favorite boolean not null default false;
create index files_owner_favorite_created_idx on public.files (user_id, created_at desc, id desc)
  where is_favorite and deleted_at is null;
