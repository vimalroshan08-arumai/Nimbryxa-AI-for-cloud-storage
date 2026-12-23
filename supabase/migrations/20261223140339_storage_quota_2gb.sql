create schema if not exists private;
revoke all on schema private from public, anon, authenticated;
grant usage on schema private to authenticated;

create or replace function private.storage_quota_allows(
  p_user_id uuid,
  p_name text,
  p_size bigint
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_used_bytes bigint;
begin
  if p_user_id is null
    or p_user_id is distinct from (select auth.uid())
    or p_name is null
    or p_size is null
    or p_size < 0
  then
    return false;
  end if;

  perform 1
  from auth.users as u
  where u.id = p_user_id
  for update;

  if not found then
    return false;
  end if;

  select coalesce(sum((o.metadata ->> 'size')::bigint), 0)
  into v_used_bytes
  from storage.objects as o
  where o.bucket_id = 'nimbryxa-files'
    and (storage.foldername(o.name))[1] = p_user_id::text
    and o.name <> p_name;

  return p_size <= 2147483648
    and v_used_bytes <= 2147483648 - p_size;
exception
  when invalid_text_representation or numeric_value_out_of_range then
    return false;
end;
$$;

revoke all on function private.storage_quota_allows(uuid, text, bigint) from public, anon;
grant execute on function private.storage_quota_allows(uuid, text, bigint) to authenticated;

drop policy if exists "Users upload files in their storage folder" on storage.objects;
create policy "Users upload files in their storage folder"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'nimbryxa-files'
    and (storage.foldername(name))[1] = (select auth.uid()::text)
    and private.storage_quota_allows(
      (select auth.uid()),
      name,
      (metadata ->> 'size')::bigint
    )
  );

drop policy if exists "Users update files in their storage folder" on storage.objects;
create policy "Users update files in their storage folder"
  on storage.objects for update to authenticated
  using (
    bucket_id = 'nimbryxa-files'
    and (storage.foldername(name))[1] = (select auth.uid()::text)
  )
  with check (
    bucket_id = 'nimbryxa-files'
    and (storage.foldername(name))[1] = (select auth.uid()::text)
    and private.storage_quota_allows(
      (select auth.uid()),
      name,
      (metadata ->> 'size')::bigint
    )
  );

drop function if exists public.get_storage_usage();

create function public.get_storage_usage()
returns table (
  file_count bigint,
  storage_bytes bigint,
  trash_count bigint,
  folder_count bigint,
  indexed_count bigint,
  storage_limit_bytes bigint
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
    (select coalesce(sum((o.metadata ->> 'size')::bigint), 0)::bigint
     from storage.objects as o
     where o.bucket_id = 'nimbryxa-files'
       and (storage.foldername(o.name))[1] = (select auth.uid()::text)),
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
       and indexed_at is not null),
    2147483648::bigint;
$$;

grant execute on function public.get_storage_usage() to authenticated;
revoke all on function public.get_storage_usage() from public, anon;