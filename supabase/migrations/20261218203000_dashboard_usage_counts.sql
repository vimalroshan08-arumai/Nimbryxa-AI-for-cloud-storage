drop function if exists public.get_storage_usage();

create function public.get_storage_usage()
returns table (
  file_count bigint,
  storage_bytes bigint,
  trash_count bigint,
  folder_count bigint,
  indexed_count bigint
)
language sql
stable
security invoker
set search_path = ''
as $$
  select
    (select count(*)::bigint
     from public.files
     where user_id = (select auth.uid()) and deleted_at is null),
    (select coalesce(sum(size_bytes), 0)::bigint
     from public.files
     where user_id = (select auth.uid()) and deleted_at is null),
    (select count(*)::bigint
     from public.files
     where user_id = (select auth.uid()) and deleted_at is not null),
    (select count(*)::bigint
     from public.folders
     where user_id = (select auth.uid())),
    (select count(*)::bigint
     from public.files
     where user_id = (select auth.uid())
       and deleted_at is null
       and indexed_at is not null);
$$;

grant execute on function public.get_storage_usage() to authenticated;
revoke all on function public.get_storage_usage() from public, anon;
