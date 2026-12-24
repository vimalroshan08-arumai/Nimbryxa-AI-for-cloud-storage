alter table public.folders add column parent_id uuid;
alter table public.folders add constraint folders_id_owner_key unique (id, user_id);
alter table public.files add constraint files_folder_owner_fk
  foreign key (folder_id, user_id) references public.folders (id, user_id)
  deferrable initially deferred;
alter table public.folders add constraint folders_parent_owner_fk
  foreign key (parent_id, user_id) references public.folders (id, user_id) on delete restrict;
alter table public.folders drop constraint folders_user_id_name_key;
create unique index folders_root_name_key on public.folders (user_id, name) where parent_id is null;
create unique index folders_child_name_key on public.folders (user_id, parent_id, name) where parent_id is not null;

create function public.guard_folder_tree() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  perform pg_advisory_xact_lock(hashtextextended(new.user_id::text, 0));
  if new.parent_id is null then return new; end if;
  if new.parent_id = new.id or exists (
    with recursive ancestors as (
      select id, parent_id from public.folders where id = new.parent_id and user_id = new.user_id
      union
      select f.id, f.parent_id from public.folders f join ancestors a on f.id = a.parent_id
        where f.user_id = new.user_id
    ) select 1 from ancestors where id = new.id
  ) then raise exception 'Folder cannot be moved into itself or a descendant.' using errcode = '23514'; end if;
  return new;
end;
$$;
create trigger folders_guard_tree before insert or update of parent_id, user_id on public.folders
  for each row execute function public.guard_folder_tree();

create function public.guard_nonempty_folder_delete() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  perform pg_advisory_xact_lock(hashtextextended(old.user_id::text, 0));
  if exists (select 1 from public.files where folder_id = old.id)
     or exists (select 1 from public.folders where parent_id = old.id) then
    raise exception 'Move files and subfolders before deleting this folder.' using errcode = '23514';
  end if;
  return old;
end;
$$;
create trigger folders_guard_delete before delete on public.folders
  for each row execute function public.guard_nonempty_folder_delete();
