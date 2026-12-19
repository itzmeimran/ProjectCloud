begin;
alter table public.cloud_shares add column updated_at timestamptz not null default now();
alter table public.cloud_shares add column editor_actions text[] not null default '{}'
 check (editor_actions <@ array['rename','create_folder','upload'] and array_position(editor_actions,null) is null and (permission='editor' or cardinality(editor_actions)=0));
create table cloud_private.share_barriers (
 item_id uuid primary key references public.cloud_items(id) on delete cascade,
 restored_at timestamptz not null
);
create table cloud_private.share_events (
 id bigint generated always as identity primary key,
 actor uuid, owner_id uuid not null, item_id uuid not null, recipient_id uuid not null,
 operation text not null, previous_permission text, permission text,
 previous_actions text[], actions text[], previous_expiry timestamptz, expires_at timestamptz, occurred_at timestamptz not null default clock_timestamp()
);
alter table cloud_private.share_events enable row level security;
alter table cloud_private.share_barriers enable row level security;
revoke all on cloud_private.share_events,cloud_private.share_barriers from public, anon, authenticated;
create index share_events_recipient on cloud_private.share_events(recipient_id,occurred_at);
create function cloud_private.log_share_change() returns trigger language plpgsql security definer set search_path='' as $$
declare grant_row public.cloud_shares; event_name text;
begin
 if tg_op='UPDATE' and (old.permission,old.expires_at,old.editor_actions) is not distinct from (new.permission,new.expires_at,new.editor_actions) then return null; end if;
 if tg_op='DELETE' then grant_row:=old; event_name:=case when not exists(select from public.cloud_items where id=old.item_id and trashed_at is null) then 'resource_removed' else 'revoked' end;
 elsif tg_op='INSERT' then grant_row:=new; event_name:='shared';
 else grant_row:=new; event_name:='changed'; end if;
 insert into cloud_private.share_events(actor,owner_id,item_id,recipient_id,operation,previous_permission,permission,previous_actions,actions,previous_expiry,expires_at)
 values(auth.uid(),grant_row.owner_id,grant_row.item_id,grant_row.recipient_id,event_name,old.permission,new.permission,old.editor_actions,new.editor_actions,old.expires_at,new.expires_at);
 if exists(select from auth.users where id=grant_row.recipient_id) then
 insert into public.cloud_notifications(user_id,message) values(grant_row.recipient_id,
 case event_name when 'resource_removed' then 'A shared item was removed' when 'revoked' then 'Shared access removed' when 'shared' then 'A new item is available in Shared with me' else 'Shared access updated' end);
 end if;
 return null;
end $$;
create trigger record_share after insert or update or delete on public.cloud_shares for each row execute function cloud_private.log_share_change();

create function cloud_private.share_lifecycle() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.trashed_at is not null then
 delete from public.cloud_shares where item_id=new.id and owner_id=new.owner_id;
 else
 insert into cloud_private.share_barriers values(new.id,clock_timestamp())
 on conflict(item_id) do update set restored_at=excluded.restored_at;
 end if;
 return null;
end $$;
create trigger share_lifecycle after update of trashed_at on public.cloud_items for each row
when(old.trashed_at is distinct from new.trashed_at) execute function cloud_private.share_lifecycle();
revoke all on function cloud_private.share_lifecycle(), cloud_private.log_share_change() from public,anon,authenticated;

-- Each descent follows the live logical hierarchy. Equal overlapping grants collapse
-- before the caller sees a row. A restore requires a fresh grant for the restored item.
create or replace function cloud_private.received_items() returns setof public.cloud_items
language sql stable security definer set search_path='' as $$
 with recursive accessible(id,owner_id,issued) as (
 select i.id,i.owner_id,s.updated_at from public.cloud_shares s join public.cloud_items i on (i.owner_id,i.id)=(s.owner_id,s.item_id)
 left join cloud_private.share_barriers b on b.item_id=i.id
 where s.recipient_id=(select auth.uid()) and (select cloud_private.session_allowed()) and i.trashed_at is null
 and (b.restored_at is null or b.restored_at<=s.updated_at) and (s.expires_at is null or s.expires_at>statement_timestamp())
 union select c.id,c.owner_id,a.issued from accessible a join public.cloud_items c on (c.owner_id,c.parent_id)=(a.owner_id,a.id)
 left join cloud_private.share_barriers b on b.item_id=c.id
 where c.trashed_at is null and (b.restored_at is null or b.restored_at<=a.issued)
 ), ids as (select distinct id from accessible)
 select i.id,i.owner_id,p.id,i.name,i.kind,i.size_bytes,i.mime_type,i.created_at,i.modified_at,i.trashed_at,i.trash_group
 from ids join public.cloud_items i using(id) left join ids p on p.id=i.parent_id
$$;
-- Service-only scalar for the existing, receipt-bound Edge read path.
create function cloud_private.share_read_ttl(subject uuid,item uuid,owner uuid,capability text default null) returns integer
language sql stable security definer set search_path='' as $$
 with recursive path(id,parent_id,barrier,trashed) as (
 select i.id,i.parent_id,b.restored_at,i.trashed_at is not null from public.cloud_items i
 left join cloud_private.share_barriers b on b.item_id=i.id where i.id=item and i.owner_id=owner
 union all select p.id,p.parent_id,greatest(path.barrier,b.restored_at),p.trashed_at is not null from path
 join public.cloud_items p on p.id=path.parent_id and p.owner_id=owner left join cloud_private.share_barriers b on b.item_id=p.id
 ) select case when exists(select from path where trashed) then 0 else
 coalesce(floor(max(least(180,extract(epoch from s.expires_at-statement_timestamp())))),0)::int end
 from path join public.cloud_shares s on s.item_id=path.id and s.owner_id=owner
 where s.recipient_id=subject and (capability is null or (s.permission='editor' and capability=any(s.editor_actions))) and (path.barrier is null or s.updated_at>=path.barrier)
 and (s.expires_at is null or s.expires_at>statement_timestamp())
$$;
revoke all on function cloud_private.share_read_ttl(uuid,uuid,uuid,text) from public,anon,authenticated;
grant execute on function cloud_private.share_read_ttl(uuid,uuid,uuid,text) to service_role;

-- The account UUID is an exact contact code. It confers no resource access.
create function public.cloud_set_share(resource uuid, recipients uuid[], permission_level text, expiry timestamptz default null, actions text[] default '{}')
returns void language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid();
begin
 if actor is null or not cloud_private.session_allowed() then raise insufficient_privilege; end if;
 perform cloud_private.lock_owner(actor);
 if not exists(select from public.cloud_items where owner_id=actor and id=resource and trashed_at is null) then raise log 'sharing denied actor=% item=%',actor,resource; raise exception 'Item unavailable'; end if;
 if coalesce(cardinality(recipients),0) not between 1 and 25 or permission_level is null or permission_level not in ('editor','viewer')
 or expiry<=clock_timestamp() then raise exception 'Invalid recipients, permission or expiration'; end if;
 if exists(select from unnest(recipients) r where r=actor or not exists(select from auth.users u where u.id=r and u.email_confirmed_at is not null
 and (u.banned_until is null or u.banned_until<=now()))) then raise exception 'Recipient unavailable'; end if;
 if (actions && array['upload','create_folder']) and not exists(select from public.cloud_items where id=resource and kind='folder') then raise exception 'Select a folder for these permissions'; end if;
 insert into public.cloud_shares(owner_id,item_id,recipient_id,permission,expires_at,updated_at,editor_actions)
 select distinct actor,resource,r,permission_level,expiry,statement_timestamp(),actions from unnest(recipients) r
 on conflict(owner_id,item_id,recipient_id) do update set permission=excluded.permission,expires_at=excluded.expires_at,updated_at=excluded.updated_at,editor_actions=excluded.editor_actions
 where (cloud_shares.permission,cloud_shares.expires_at,cloud_shares.editor_actions) is distinct from (excluded.permission,excluded.expires_at,excluded.editor_actions);
end $$;
create function public.cloud_revoke_share(resource uuid, recipient uuid, revoke_all boolean default false)
returns void language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid();
begin
 if actor is null or not cloud_private.session_allowed() then raise insufficient_privilege; end if;
 perform cloud_private.lock_owner(actor);
 if not exists(select from public.cloud_items where owner_id=actor and id=resource) then raise exception 'Item unavailable'; end if;
 if (recipient is null) is distinct from revoke_all then raise exception 'Select recipients'; end if;
 delete from public.cloud_shares where owner_id=actor and item_id=resource and (revoke_all or recipient_id=recipient);
end $$;
revoke all on function public.cloud_set_share(uuid,uuid[],text,timestamptz,text[]),public.cloud_revoke_share(uuid,uuid,boolean) from public,anon,service_role;
grant execute on function public.cloud_set_share(uuid,uuid[],text,timestamptz,text[]),public.cloud_revoke_share(uuid,uuid,boolean) to authenticated;
create table cloud_private.share_lookup_limits (
 actor uuid primary key references auth.users on delete cascade, since_at timestamptz not null, attempts int not null
);
alter table cloud_private.share_lookup_limits enable row level security;
revoke all on cloud_private.share_lookup_limits from public,anon,authenticated;
create function public.cloud_find_recipient(contact uuid) returns uuid
language plpgsql security definer set search_path='' as $$
declare caller uuid:=auth.uid(); attempts_now int;
begin
 if caller is null or not cloud_private.session_allowed() then raise insufficient_privilege; end if;
 insert into cloud_private.share_lookup_limits values(auth.uid(),statement_timestamp(),1)
 on conflict(actor) do update set attempts=case when share_lookup_limits.since_at<=statement_timestamp()-interval '1 minute' then 1 else least(31,share_lookup_limits.attempts+1) end,
 since_at=case when share_lookup_limits.since_at<=statement_timestamp()-interval '1 minute' then statement_timestamp() else share_lookup_limits.since_at end
 returning attempts into attempts_now;
 if attempts_now>30 then return null; end if;
 return (select u.id from auth.users u where u.id=contact and u.id<>caller and u.email_confirmed_at is not null and (u.banned_until is null or u.banned_until<=statement_timestamp()));
end $$;
revoke all on function public.cloud_find_recipient(uuid) from public,anon,service_role;
grant execute on function public.cloud_find_recipient(uuid) to authenticated;
-- Authenticated, minimal projection for the management sheet and private app links.
create function public.cloud_shared_detail(resource uuid) returns table (
 item_id uuid, owner_id uuid, name text, kind text, size_bytes bigint, mime_type text,
 created_at timestamptz, modified_at timestamptz, permission text, inherited boolean,
 shared_at timestamptz, expires_at timestamptz
) language sql stable security definer set search_path='' as $$
 with recursive path(id,parent_id,barrier,trashed) as (
 select i.id,i.parent_id,b.restored_at,i.trashed_at is not null from public.cloud_items i
 left join cloud_private.share_barriers b on b.item_id=i.id where i.id=resource
 union all select p.id,p.parent_id,greatest(path.barrier,b.restored_at),p.trashed_at is not null
 from path join public.cloud_items p on p.id=path.parent_id left join cloud_private.share_barriers b on b.item_id=p.id
 ), valid as (
 select s.* from path join public.cloud_shares s on s.item_id=path.id
 where s.recipient_id=auth.uid() and (s.expires_at is null or s.expires_at>statement_timestamp())
 and (path.barrier is null or s.updated_at>=path.barrier)
 order by (s.permission='editor') desc,s.expires_at desc nulls first,(s.item_id=resource) desc,s.item_id limit 1
 )
 select i.id,i.owner_id,i.name,i.kind,i.size_bytes,i.mime_type,i.created_at,i.modified_at,
 v.permission,v.item_id<>resource,v.created_at,v.expires_at from public.cloud_items i cross join valid v
 where i.id=resource and i.owner_id=v.owner_id and (select cloud_private.session_allowed()) and not exists(select from path where trashed)
$$;
revoke all on function public.cloud_shared_detail(uuid) from public,anon,service_role;
grant execute on function public.cloud_shared_detail(uuid) to authenticated;
create table cloud_private.hidden_shared_items (
 recipient_id uuid not null references auth.users on delete cascade,
 item_id uuid not null references public.cloud_items on delete cascade,
 primary key(recipient_id,item_id)
);
alter table cloud_private.hidden_shared_items enable row level security;
revoke all on cloud_private.hidden_shared_items from public,anon,authenticated;
create function public.cloud_hide_shared(resource uuid) returns void
language plpgsql security definer set search_path='' as $$
begin
 if not exists(select from public.cloud_shared_detail(resource)) then raise exception 'Item unavailable'; end if;
 insert into cloud_private.hidden_shared_items values(auth.uid(),resource) on conflict do nothing;
end $$;
create function public.cloud_shared_browse(scope text, parent uuid default null, term text default '', category text default null,
 ordering text default 'Modified', page_start int default 0,page_size int default 50,min_bytes bigint default 0,since_at timestamptz default null,until_at timestamptz default null)
returns table(item public.cloud_items,favorite boolean,accessed_at timestamptz,children bigint,received boolean,deletion_pending boolean,
 permission text,inherited boolean,recipient_count bigint,shared_at timestamptz,expires_at timestamptz)
language sql stable security definer set search_path='' as $$
 with recursive tree(id,owner_id,grant_id,role,issued,shared,expiry) as (
 select i.id,i.owner_id,i.id,s.permission,s.updated_at,s.created_at,s.expires_at from public.cloud_shares s join public.cloud_items i on (i.owner_id,i.id)=(s.owner_id,s.item_id)
 left join cloud_private.share_barriers b on b.item_id=i.id
 where scope in ('received','received_folder') and s.recipient_id=auth.uid() and i.trashed_at is null
 and (s.expires_at is null or s.expires_at>statement_timestamp()) and (b.restored_at is null or b.restored_at<=s.updated_at)
 union all select c.id,c.owner_id,t.grant_id,t.role,t.issued,t.shared,t.expiry from tree t join public.cloud_items c on (c.owner_id,c.parent_id)=(t.owner_id,t.id)
 left join cloud_private.share_barriers b on b.item_id=c.id where c.trashed_at is null and (b.restored_at is null or b.restored_at<=t.issued)
 ), best as (
 select distinct on(id) id,role,grant_id,shared,expiry from tree order by id,(role='editor') desc,expiry desc nulls first,(id=grant_id) desc,grant_id
 ), visible as (
 select b.id,b.role,b.id<>b.grant_id inherited,0::bigint n,b.shared,b.expiry from best b where not exists
 (select from cloud_private.hidden_shared_items h where h.recipient_id=auth.uid() and h.item_id=b.id)
 union all select s.item_id,case when min(s.permission)=max(s.permission) then min(s.permission) else 'mixed' end,false,count(*),min(s.created_at),
 case when count(s.expires_at)=count(*) then max(s.expires_at) end from public.cloud_shares s
 where scope='sent' and s.owner_id=auth.uid() and (s.expires_at is null or s.expires_at>statement_timestamp()) group by s.item_id
 )
 select row(i.id,i.owner_id,case when scope='sent' or exists(select from best p where p.id=i.parent_id) then i.parent_id end,
 i.name,i.kind,i.size_bytes,i.mime_type,i.created_at,i.modified_at,i.trashed_at,i.trash_group)::public.cloud_items,
 false,null::timestamptz,case when i.kind='folder' then (select count(*) from public.cloud_items c where c.parent_id=i.id and c.trashed_at is null
 and (scope='sent' or exists(select from best cb where cb.id=c.id))) end,scope<>'sent',false,v.role,v.inherited,v.n,v.shared,v.expiry
 from visible v join public.cloud_items i on i.id=v.id where (select cloud_private.session_allowed()) and i.trashed_at is null
 and (scope='sent' or (scope='received_folder' and i.parent_id=parent and exists(select from best p where p.id=parent))
 or (scope='received' and (term<>'' or not exists(select from best p where p.id=i.parent_id))))
 and (category is null or i.kind=category) and strpos(lower(i.name),lower(coalesce(term,'')))>0 and i.size_bytes>=min_bytes
 and (since_at is null or i.modified_at>=since_at) and (until_at is null or i.modified_at<until_at)
 order by case when ordering='Name' then lower(i.name) end,case when ordering='Name descending' then lower(i.name) end desc,
 case when ordering='Created' then i.created_at end desc,case when ordering='Oldest' then i.created_at end,
 case when ordering='Type' then i.kind end,case when ordering='Size' then i.size_bytes end desc,i.modified_at desc,i.id
 limit greatest(1,least(101,page_size)) offset greatest(0,page_start)
$$;
revoke all on function public.cloud_hide_shared(uuid),public.cloud_shared_browse(text,uuid,text,text,text,int,int,bigint,timestamptz,timestamptz) from public,anon,service_role;
grant execute on function public.cloud_hide_shared(uuid),public.cloud_shared_browse(text,uuid,text,text,text,int,int,bigint,timestamptz,timestamptz) to authenticated;
create function cloud_private.record_shared_read(subject uuid,owner uuid,resource uuid,purpose text)
returns void language plpgsql security definer set search_path='' as $$
begin
 if purpose not in ('read','thumbnailRead') or subject=owner then raise exception 'Invalid read event'; end if;
 insert into cloud_private.share_events(actor,owner_id,item_id,recipient_id,operation) values(subject,owner,resource,subject,purpose);
end $$;
revoke all on function cloud_private.record_shared_read(uuid,uuid,uuid,text) from public,anon,authenticated;
grant execute on function cloud_private.record_shared_read(uuid,uuid,uuid,text) to service_role;
-- Maintenance may publish expiry notifications later. Reads independently check expiry.
alter table public.cloud_shares add column expiry_notified_at timestamptz;
create index cloud_share_expirations on public.cloud_shares(expires_at) where expires_at is not null;
create function cloud_private.publish_share_expirations(batch_size int) returns int language plpgsql security definer set search_path='' as $$
declare expired public.cloud_shares; processed int:=0;
begin
 for expired in select * from public.cloud_shares where expires_at<=statement_timestamp()
 and expiry_notified_at is distinct from expires_at order by expires_at limit greatest(1,least(100,batch_size)) for update skip locked
 loop
 update public.cloud_shares set expiry_notified_at=expired.expires_at where (owner_id,item_id,recipient_id)=(expired.owner_id,expired.item_id,expired.recipient_id);
 insert into cloud_private.share_events(owner_id,item_id,recipient_id,operation,expires_at) values(expired.owner_id,expired.item_id,expired.recipient_id,'expired',expired.expires_at);
 insert into public.cloud_notifications(user_id,message) values(expired.recipient_id,'Shared access expired');
 processed:=processed+1;
 end loop;
 return processed;
end $$;
revoke all on function cloud_private.publish_share_expirations(int) from public,anon,authenticated;
grant execute on function cloud_private.publish_share_expirations(int) to service_role;
create function public.cloud_editor_actions(resource uuid) returns text[] language sql stable security definer set search_path='' as $$
 select array(select capability from public.cloud_items i cross join unnest(array['rename','create_folder','upload']) capability
 where i.id=resource and (select cloud_private.session_allowed()) and cloud_private.share_read_ttl(auth.uid(),resource,i.owner_id,capability)>0
 and (capability='rename' or i.kind='folder'))
$$;
create function public.cloud_editor_change(resource uuid, operation text, label text) returns uuid
language plpgsql security definer set search_path='' as $$
declare owner uuid; result uuid:=resource;
begin
 if auth.uid() is null or not cloud_private.session_allowed() or operation is null or operation not in ('rename','create_folder') then raise insufficient_privilege; end if;
 select i.owner_id into owner from public.cloud_items i where i.id=resource;
 if owner is null then raise exception 'Item unavailable'; end if;
 perform cloud_private.lock_owner(owner);
 if cloud_private.share_read_ttl(auth.uid(),resource,owner,operation)<1 then raise insufficient_privilege; end if;
 if operation='rename' then update public.cloud_items set name=btrim(label) where id=resource and owner_id=owner;
 else result:=gen_random_uuid(); perform cloud_private.create_folder(owner,result,resource,btrim(label)); end if;
 insert into cloud_private.share_events(actor,owner_id,item_id,recipient_id,operation) values(auth.uid(),owner,result,auth.uid(),operation);
 return result;
end $$;
revoke all on function public.cloud_editor_actions(uuid),public.cloud_editor_change(uuid,text,text) from public,anon,service_role;
grant execute on function public.cloud_editor_actions(uuid),public.cloud_editor_change(uuid,text,text) to authenticated;

create table cloud_private.share_contributions (
 transfer_id uuid primary key references public.cloud_transfers(id) on delete cascade,
 contributor uuid not null references auth.users on delete cascade,
 folder uuid not null references public.cloud_items on delete cascade
);
alter table cloud_private.share_contributions enable row level security;
revoke all on cloud_private.share_contributions from public,anon,authenticated;
grant select,insert on cloud_private.share_contributions to service_role;
create function cloud_private.contribution_owner(subject uuid,folder_id uuid,transfer uuid) returns uuid
language plpgsql security definer set search_path='' as $$
declare owner uuid;
begin
 select i.owner_id into owner from public.cloud_items i where i.id=folder_id and i.kind='folder' and i.trashed_at is null;
 if owner is null then raise exception 'Folder unavailable'; end if;
 if owner<>subject then
 perform cloud_private.lock_owner(owner);
 if cloud_private.share_read_ttl(subject,folder_id,owner,'upload')<1 or
 (exists(select from public.cloud_transfers t where t.id=transfer) and not exists(select from cloud_private.share_contributions c
 where c.transfer_id=transfer and c.contributor=subject and c.folder=folder_id)) then raise insufficient_privilege; end if;
 end if;
 return owner;
end $$;
revoke all on function cloud_private.contribution_owner(uuid,uuid,uuid) from public,anon,authenticated;
grant execute on function cloud_private.contribution_owner(uuid,uuid,uuid) to service_role;
commit;
