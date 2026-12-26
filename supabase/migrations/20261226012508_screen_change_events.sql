set local lock_timeout = '3s';

-- Extend the existing owner-only RLS cursor. Never publish grants or names.
alter table public.cloud_library_changes
  add column shares bigint not null default 0,
  add column inbox bigint not null default 0,
  add column devices bigint not null default 0,
  add column settings bigint not null default 0;

create function cloud_private.bump_screen(accounts uuid[], topic text) returns void
language sql security definer set search_path = '' as $$
  insert into public.cloud_library_changes as c(owner_id, shares, inbox, devices, settings)
  select id, (topic='shares')::int, (topic='inbox')::int, (topic='devices')::int, (topic='settings')::int
  from auth.users where id = any(accounts) order by id
  on conflict(owner_id) do update set shares=c.shares+excluded.shares,
    inbox=c.inbox+excluded.inbox, devices=c.devices+excluded.devices, settings=c.settings+excluded.settings
$$;

create function cloud_private.screen_changed() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  before_row jsonb := to_jsonb(old);
  after_row jsonb := to_jsonb(new);
  accounts uuid[];
begin
  if before_row is not distinct from after_row then return null; end if;
  select array_agg(distinct account) into accounts from (
    select (r->>k)::uuid account from unnest(array[before_row,after_row]) r
    cross join unnest(tg_argv[1:tg_nargs-1]) k where r->>k is not null
  ) ids;
  perform cloud_private.bump_screen(accounts,tg_argv[0]);
  return null;
end $$;

create trigger screen_grant after insert or update or delete on public.cloud_shares
 for each row execute function cloud_private.screen_changed('shares','owner_id','recipient_id');
create trigger screen_single after insert or update or delete on public.cloud_single_views
 for each row execute function cloud_private.screen_changed('shares','owner_id','recipient_id');
create trigger screen_options after insert or update or delete on cloud_private.share_options
 for each row execute function cloud_private.screen_changed('shares','owner_id','recipient_id');
create trigger screen_password after insert or update of revision or delete on cloud_private.file_passwords
 for each row execute function cloud_private.screen_changed('shares','owner_id','recipient_id');
create trigger screen_hidden after insert or update or delete on cloud_private.hidden_shared_items
 for each row execute function cloud_private.screen_changed('shares','recipient_id');
create trigger screen_blocks after insert or update or delete on cloud_private.share_blocks
 for each row execute function cloud_private.screen_changed('shares','recipient','sender');
create trigger screen_history after insert on cloud_private.share_history
 for each row execute function cloud_private.screen_changed('shares','owner_id','recipient_id');
create trigger screen_saved after insert or update or delete on cloud_private.share_saved
 for each row execute function cloud_private.screen_changed('shares','account');
create trigger screen_inbox after insert or update or delete on public.cloud_notifications
 for each row execute function cloud_private.screen_changed('inbox','user_id');
create trigger screen_devices after insert or delete on cloud_private.login_activity
 for each row execute function cloud_private.screen_changed('devices','user_id');
create trigger screen_settings after insert or update or delete on public.cloud_preferences
 for each row execute function cloud_private.screen_changed('settings','user_id');

-- Follow both sides of moves. Recipients must not see activity in unrelated folders.
create function cloud_private.shared_tree_changed() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  roots uuid[];
  accounts uuid[];
begin
  if tg_table_name = 'share_messages' then
    roots := array[old.item_id,new.item_id];
  elsif tg_op = 'UPDATE' then
    select array_agg(distinct id) into roots from (
      select id from touched union select parent_id from touched union select parent_id from prior
    ) ids;
  else
    select array_agg(distinct id) into roots from (
      select id from touched union select parent_id from touched
    ) ids;
  end if;
  if roots is null then return null; end if;
  with recursive ancestors(id) as (
    select unnest(roots) union
    select i.parent_id from public.cloud_items i join ancestors a on i.id=a.id where i.parent_id is not null
  )
  select array_agg(distinct participant) into accounts from public.cloud_shares s
  join ancestors a on s.item_id=a.id
  cross join lateral unnest(array[s.owner_id,s.recipient_id]) participant
  where s.expires_at is null or s.expires_at > now();
  if accounts is not null then perform cloud_private.bump_screen(accounts,'shares'); end if;
  return null;
end $$;
create trigger screen_added after insert on public.cloud_items referencing new table as touched
 for each statement execute function cloud_private.shared_tree_changed();
create trigger screen_moved after update on public.cloud_items referencing old table as prior new table as touched
 for each statement execute function cloud_private.shared_tree_changed();
create trigger screen_removed after delete on public.cloud_items referencing old table as touched
 for each statement execute function cloud_private.shared_tree_changed();
create trigger screen_messages after insert or update or delete on cloud_private.share_messages
 for each row execute function cloud_private.shared_tree_changed();

-- Time passing emits no WAL. Return one server-relative deadline, including
-- scheduled grants that are not yet visible and expiries beyond page one.
create function cloud_private.next_share_change() returns bigint
language sql stable security definer set search_path = '' as $$
  select ceil(extract(epoch from (min(boundary)-now()))*1000)::bigint
  from public.cloud_shares s left join cloud_private.share_options o using(owner_id,item_id,recipient_id)
  cross join lateral unnest(array[s.expires_at,o.starts_at]) boundary
  where (s.owner_id=auth.uid() or s.recipient_id=auth.uid())
    and cloud_private.session_allowed() and boundary>now()
$$;
create function public.cloud_next_share_change() returns bigint
language sql stable security invoker set search_path = '' as $$
  select cloud_private.next_share_change()
$$;
revoke all on function cloud_private.bump_screen(uuid[],text), cloud_private.screen_changed(),
 cloud_private.shared_tree_changed(), cloud_private.next_share_change(), public.cloud_next_share_change()
 from public, anon, authenticated, service_role;
grant execute on function cloud_private.next_share_change(), public.cloud_next_share_change() to authenticated;
