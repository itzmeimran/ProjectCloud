set local lock_timeout = '3s';
create trigger screen_guard after insert or update or delete on cloud_private.device_guard
 for each row execute function cloud_private.screen_changed('devices','owner');
create trigger screen_checks after insert or update or delete on cloud_private.device_checks
 for each row execute function cloud_private.screen_changed('devices','owner');
create trigger screen_profile after update on public.cloud_profiles
 for each row execute function cloud_private.screen_changed('settings','user_id');

-- Changes to an original-download limit affect inherited grants too.
create function cloud_private.original_access_changed() returns trigger
language plpgsql security definer set search_path = '' as $$
declare accounts uuid[];
begin
  with recursive ancestors(id) as (
    select coalesce(new.item,old.item) union
    select i.parent_id from public.cloud_items i join ancestors a on a.id=i.id where i.parent_id is not null
  )
  select array_agg(distinct s.recipient_id) into accounts from public.cloud_shares s
  join ancestors a on a.id=s.item_id where s.expires_at is null or s.expires_at>now();
  perform cloud_private.bump_screen(array_append(accounts,coalesce(new.owner,old.owner)),'shares');
  return null;
end $$;
revoke all on function cloud_private.original_access_changed() from public, anon, authenticated, service_role;
create trigger screen_original after insert or delete on public.cloud_original_limits
 for each row execute function cloud_private.original_access_changed();
