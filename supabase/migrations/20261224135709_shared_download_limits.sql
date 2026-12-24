alter table public.shared_links
  add column max_downloads integer check (max_downloads between 1 and 1000000),
  add column download_count bigint not null default 0 check (download_count >= 0),
  add constraint shared_links_download_limit_check check (max_downloads is null or download_count <= max_downloads);

-- A request ID can authorize only one response, including after network retries.
create table public.shared_download_attempts (
  link_id uuid not null references public.shared_links(id) on delete cascade,
  request_id uuid not null,
  started_at timestamptz not null default now(),
  primary key (link_id, request_id)
);
alter table public.shared_download_attempts enable row level security;
revoke all on public.shared_download_attempts from public, anon, authenticated;

-- Owners can create links and revoke them, but cannot reset counts or un-revoke.
revoke all on public.shared_links from public, anon;
revoke insert, update on public.shared_links from authenticated;
grant insert (user_id, file_id, token_hash, expires_at, max_downloads) on public.shared_links to authenticated;
grant update (revoked_at) on public.shared_links to authenticated;
drop policy "Users revoke their share links" on public.shared_links;
create policy "Users revoke their share links" on public.shared_links for update to authenticated
  using ((select auth.uid()) = user_id and revoked_at is null)
  with check ((select auth.uid()) = user_id and revoked_at is not null);

create function public.get_shared_link_preview(p_token_hash text)
returns table(storage_path text, file_name text, mime_type text, expires_at timestamptz,
  max_downloads integer, download_count bigint)
language sql stable security definer set search_path = ''
as $$
  select f.storage_path, f.name, f.mime_type, s.expires_at, s.max_downloads, s.download_count
  from public.shared_links s
  join public.files f on f.id = s.file_id and f.user_id = s.user_id
  where s.token_hash = p_token_hash and s.revoked_at is null
    and s.expires_at > now() and f.deleted_at is null
  limit 1;
$$;

create function public.claim_shared_download(p_token_hash text, p_request_id uuid)
returns text
language plpgsql security definer set search_path = ''
as $$
declare
  link public.shared_links%rowtype;
begin
  select * into link from public.shared_links where token_hash = p_token_hash for update;
  if not found or link.revoked_at is not null or link.expires_at <= clock_timestamp()
    or not exists (select 1 from public.files f where f.id = link.file_id
      and f.user_id = link.user_id and f.deleted_at is null) then
    return 'invalid';
  end if;
  if exists (select 1 from public.shared_download_attempts
    where link_id = link.id and request_id = p_request_id) then
    return 'duplicate';
  end if;
  if link.max_downloads is not null and link.download_count >= link.max_downloads then
    return 'limit';
  end if;
  insert into public.shared_download_attempts(link_id, request_id) values (link.id, p_request_id);
  update public.shared_links set download_count = download_count + 1 where id = link.id;
  return 'ok';
end;
$$;

revoke all on function public.get_shared_link_preview(text) from public, anon, authenticated;
revoke all on function public.claim_shared_download(text, uuid) from public, anon, authenticated;
grant execute on function public.get_shared_link_preview(text) to service_role;
grant execute on function public.claim_shared_download(text, uuid) to service_role;
