set local lock_timeout = '3s';
-- A durable cursor lets a returning device detect missed changes without
-- downloading the library. No names, file contents or recipient grants.
create table public.cloud_library_changes (
  owner_id uuid primary key references auth.users(id) on delete cascade,
  items bigint not null default 0,
  photos bigint not null default 0,
  paths bigint not null default 0,
  accesses bigint not null default 0,
  parents jsonb
);
alter table public.cloud_library_changes enable row level security;
revoke all on public.cloud_library_changes from public, anon, authenticated;
grant select on public.cloud_library_changes to authenticated;
create policy read_library_changes on public.cloud_library_changes for select to authenticated
  using (owner_id = (select auth.uid()) and (select cloud_private.session_allowed()));
alter publication supabase_realtime add table public.cloud_library_changes;

-- One update per affected owner per statement, even for a large trash/restore.
-- Only the last change needs parent IDs. Gaps in the counter invalidate all folders.
create function cloud_private.library_items_changed() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  origins jsonb;
begin
  if tg_op = 'UPDATE' then
    -- A move also changes the source folder, including moves out of root.
    select jsonb_object_agg(src.owner_id, src.parents) into origins
    from (
      select p.owner_id, jsonb_agg(distinct p.parent_id) as parents
        from previous p join affected a using(id)
        where p.parent_id is distinct from a.parent_id
        group by p.owner_id having count(*) <= 64
    ) src;
  end if;
  insert into public.cloud_library_changes as c(owner_id, items, photos, paths, parents)
  select a.owner_id, 1, bool_or(a.kind in ('image','video'))::int,
         bool_or(a.kind = 'folder')::int,
         case when count(*) <= 64 then
           jsonb_agg(distinct a.parent_id) || coalesce(origins -> a.owner_id::text, '[]'::jsonb)
         end
    from affected a join auth.users u on u.id = a.owner_id
    group by a.owner_id order by a.owner_id
  on conflict (owner_id) do update set
    items = c.items + 1, photos = c.photos + excluded.photos,
    paths = c.paths + excluded.paths, parents = excluded.parents;
  return null;
end $$;
revoke all on function cloud_private.library_items_changed() from public, anon, authenticated, service_role;
create trigger library_inserted after insert on public.cloud_items
  referencing new table as affected for each statement execute function cloud_private.library_items_changed();
create trigger library_updated after update on public.cloud_items
  referencing old table as previous new table as affected for each statement execute function cloud_private.library_items_changed();
create trigger library_deleted after delete on public.cloud_items
  referencing old table as affected for each statement execute function cloud_private.library_items_changed();

-- Opening a preview only affects access-ordered lists. A favorite also
-- changes the star shown in the item's folder and possibly in Photos.
create function cloud_private.library_state_changed() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  starred boolean := coalesce(old.favorite,false) is distinct from coalesce(new.favorite,false);
  viewed boolean := old.accessed_at is distinct from new.accessed_at;
begin
  if not (starred or viewed) then return null; end if;
  insert into public.cloud_library_changes as c(owner_id, items, photos, accesses, parents)
  select i.owner_id, starred::int, (starred and i.kind in ('image','video'))::int,
         viewed::int, jsonb_build_array(i.parent_id)
    from public.cloud_items i
    where i.id = coalesce(new.item_id, old.item_id) and i.owner_id = coalesce(new.user_id, old.user_id)
      and exists (select from auth.users u where u.id = i.owner_id)
  on conflict (owner_id) do update set
    items = c.items + excluded.items, photos = c.photos + excluded.photos,
    accesses = c.accesses + excluded.accesses,
    parents = case when starred then excluded.parents else c.parents end;
  return null;
end $$;
revoke all on function cloud_private.library_state_changed() from public, anon, authenticated, service_role;
create trigger library_state_changed after insert or update or delete on public.cloud_item_state
  for each row execute function cloud_private.library_state_changed();
