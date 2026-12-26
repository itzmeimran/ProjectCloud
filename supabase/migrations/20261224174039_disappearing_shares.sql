-- Disappearing grants are new, read-only shares. Never retroactively erase
-- another grant's activity, or silently downgrade on older servers.
alter table public.cloud_shares add column disappearing boolean not null default false;
alter table cloud_private.share_options add column disappearing boolean not null default false;
alter table cloud_private.share_sessions add column final_preview boolean not null default false;
create index final_share_sources on cloud_private.share_sessions(item_id,recipient_id) where final_preview;

create function cloud_private.mark_disappearing() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if tg_op='UPDATE' then
   if old.disappearing or current_setting('projectcloud.disappearing',true)='yes' then
     raise exception 'Remove existing access before changing a disappearing share.';
   end if;
   return new;
 end if;
 if exists(select from public.cloud_shares g where g.item_id=new.item_id and g.recipient_id=new.recipient_id
   and (g.disappearing or current_setting('projectcloud.disappearing',true)='yes')) then
   raise exception 'Remove existing access before changing a disappearing share.';
 end if;
 if current_setting('projectcloud.disappearing',true)='yes' then
   new.disappearing:=true;
   new.expiry_notified_at:=new.expires_at;
 end if;
 return new;
end $$;
create trigger mark_disappearing before insert or update on public.cloud_shares
 for each row execute function cloud_private.mark_disappearing();

create function cloud_private.disappearing_batch(resources uuid[],recipients uuid[],settings jsonb,passphrase text)
returns void language plpgsql security definer set search_path='' as $$
begin
 if settings->>'limit' is null or settings->>'role' is distinct from 'viewer'
   or coalesce((settings->>'alerts')::boolean,false) or nullif(settings->>'note','') is not null
   then raise exception 'Choose a view limit and turn off messages and alerts.'; end if;
 perform set_config('projectcloud.disappearing','yes',true);
 perform cloud_private.share_batch(resources,recipients,settings,passphrase);
 perform set_config('projectcloud.disappearing','no',true);
 if exists(select from public.cloud_shares where owner_id=auth.uid() and item_id=any(resources)
   and recipient_id=any(recipients) and not disappearing) then raise exception 'Existing access detected.'; end if;
 update cloud_private.share_options set disappearing=true
 where owner_id=auth.uid() and item_id=any(resources) and recipient_id=any(recipients);
end $$;
create function public.cloud_disappearing_batch(resources uuid[],recipients uuid[],settings jsonb,passphrase text default null)
returns void language sql security invoker set search_path='' as $$
 select cloud_private.disappearing_batch($1,$2,$3,$4)
$$;

-- Ordinary sharing continues to use the original activity and notification trigger.
-- Private storage authorization events remain available for security auditing.
drop trigger record_share on public.cloud_shares;
create trigger record_share after insert on public.cloud_shares for each row
 when (not new.disappearing) execute function cloud_private.log_share_change();
create trigger record_share_update after update on public.cloud_shares for each row
 when (not old.disappearing) execute function cloud_private.log_share_change();
create trigger record_share_delete after delete on public.cloud_shares for each row
 when (not old.disappearing) execute function cloud_private.log_share_change();

create function cloud_private.disappearing_activity() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if tg_table_name='share_messages' then
   if new.kind<>'report' and exists(select from public.cloud_shares
     where item_id=new.item_id and recipient_id=new.author and disappearing) then
     raise exception 'Comments and requests are off for disappearing shares.';
   end if;
   return new;
 end if;
 if exists(select from public.cloud_shares where item_id=new.item_id and recipient_id=new.recipient_id and disappearing)
   then return null; end if;
 return new;
end $$;
create trigger quiet_activity before insert on cloud_private.share_history for each row execute function cloud_private.disappearing_activity();
create trigger quiet_messages before insert on cloud_private.share_messages for each row execute function cloud_private.disappearing_activity();

-- Remember the exact final preview. Closing a different tab must not end it.
create function cloud_private.mark_final_preview() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.disappearing and new.views>old.views and
   (new.views>=new.view_limit or exists(select from public.cloud_single_views
    where item_id=new.item_id and recipient_id=new.recipient_id)) then
    update cloud_private.share_sessions set final_preview=true
     where source=nullif(current_setting('projectcloud.preview_id',true),'')::uuid
       and item_id=new.item_id and recipient_id=new.recipient_id;
    if not found then raise exception 'Missing final preview session'; end if;
 end if;
 return new;
end $$;
create trigger disappearing_final before update of views on cloud_private.share_options
 for each row execute function cloud_private.mark_final_preview();

create function cloud_private.clear_disappearing_viewer() returns trigger language plpgsql security definer set search_path='' as $$
begin
 delete from public.cloud_file_views where item_id=old.item_id and recipient_id=old.recipient_id;
 return old;
end $$;
create trigger disappearing_viewer after delete on public.cloud_shares for each row
 when (old.disappearing) execute function cloud_private.clear_disappearing_viewer();

create or replace function cloud_private.release_preview(resource uuid, source_id uuid, state text)
returns void language plpgsql security definer set search_path='' as $$
begin
 if state is distinct from 'closed' then return; end if;
 update cloud_private.share_sessions set closed=true where source=source_id and item_id=resource and recipient_id=auth.uid();
 delete from cloud_private.password_previews s using cloud_private.file_passwords p
   where s.revision=p.revision and p.item_id=resource and p.recipient_id=auth.uid() and s.source_id=$2;
 delete from public.cloud_shares g using cloud_private.share_sessions o
   where g.item_id=resource and g.recipient_id=auth.uid() and g.disappearing
   and o.item_id=g.item_id and o.recipient_id=g.recipient_id and o.final_preview and o.source=$2;
end $$;

-- A killed or disconnected client may never deliver the close event.
create function cloud_private.sweep_disappearing() returns void language sql security definer set search_path='' as $$
 delete from public.cloud_shares g using cloud_private.share_options o
 where g.disappearing and g.item_id=o.item_id and g.recipient_id=o.recipient_id and
 (g.expires_at<=now() or exists(
   select from cloud_private.share_sessions s left join cloud_private.view_sources v on v.preview=s.source
   where s.item_id=o.item_id and s.recipient_id=o.recipient_id and s.final_preview
     and (s.closed or s.ends_at<=now() or v.preview is null or v.active_until<now()-interval '1 minute')))
$$;
revoke all on function cloud_private.mark_disappearing(),cloud_private.disappearing_activity(),
 cloud_private.mark_final_preview(),cloud_private.clear_disappearing_viewer(),cloud_private.sweep_disappearing(),
 cloud_private.disappearing_batch(uuid[],uuid[],jsonb,text),public.cloud_disappearing_batch(uuid[],uuid[],jsonb,text)
 from public,anon,authenticated,service_role;
grant execute on function cloud_private.disappearing_batch(uuid[],uuid[],jsonb,text),public.cloud_disappearing_batch(uuid[],uuid[],jsonb,text) to authenticated;
do $$ begin
 if exists(select from pg_extension where extname='pg_cron') then
   perform cron.schedule('projectcloud-disappearing-shares','* * * * *','select cloud_private.sweep_disappearing()');
 end if;
end $$;
