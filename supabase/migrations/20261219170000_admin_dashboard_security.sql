create or replace function public.admin_dashboard_summary()
returns table (
  total_users bigint,
  active_files bigint,
  trashed_files bigint,
  indexed_files bigint,
  active_share_links bigint,
  storage_bytes bigint
)
language sql
stable
security definer
set search_path = ''
as $$
  select
    (select count(*)::bigint from auth.users),
    (select count(*)::bigint from public.files where deleted_at is null),
    (select count(*)::bigint from public.files where deleted_at is not null),
    (select count(*)::bigint from public.files where deleted_at is null and indexed_at is not null),
    (select count(*)::bigint
      from public.shared_links as s
      join public.files as f on f.id = s.file_id and f.user_id = s.user_id
      where s.revoked_at is null and s.expires_at > now() and f.deleted_at is null),
    (select coalesce(sum(size_bytes), 0)::bigint from public.files where deleted_at is null);
$$;

revoke all on function public.admin_dashboard_summary() from public, anon, authenticated;
grant execute on function public.admin_dashboard_summary() to service_role;
