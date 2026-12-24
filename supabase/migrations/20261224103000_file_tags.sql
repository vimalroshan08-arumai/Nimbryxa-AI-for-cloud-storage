alter table public.files add column tags text[] not null default '{}'
  check (cardinality(tags) <= 10 and char_length(array_to_string(tags, '')) <= 400);
create index files_active_tags_idx on public.files using gin (tags) where deleted_at is null;
