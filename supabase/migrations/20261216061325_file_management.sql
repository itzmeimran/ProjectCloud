begin;
alter table public.cloud_items add column trash_group uuid;
-- Older clients could trash a folder without marking its descendants. Preserve each
-- independently trashed root, including a root already nested inside another deletion.
alter table public.cloud_items disable trigger cloud_tree;
with recursive legacy as (
 select i.id,i.trashed_at,i.id batch from public.cloud_items i where i.trashed_at is not null
 union all select c.id,p.trashed_at,p.batch from legacy p join public.cloud_items c on c.parent_id=p.id
 where c.trashed_at is null
) update public.cloud_items i set trashed_at=l.trashed_at,trash_group=l.batch from legacy l where i.id=l.id;
alter table public.cloud_items enable trigger cloud_tree;
alter table public.cloud_preferences add column file_mode text, add column photo_mode text;
alter table cloud_private.settings add column trash_retention_days integer check(trash_retention_days > 0);
create index cloud_library_name on public.cloud_items(owner_id,lower(name),id) where trashed_at is null;
create index cloud_trash_group on public.cloud_items(owner_id,trash_group) where trash_group is not null;

-- Supabase provides pg_trgm. Minimal PostgreSQL test builds may omit the extension.
do $$
declare ext_schema text;
begin
 if exists(select from pg_available_extensions where name='pg_trgm') then
   create schema if not exists extensions;
   create extension if not exists pg_trgm with schema extensions;
   select n.nspname into ext_schema from pg_extension e join pg_namespace n on n.oid=e.extnamespace where e.extname='pg_trgm';
   execute format('create index cloud_library_substring on public.cloud_items using gin (lower(name) %I.gin_trgm_ops) where trashed_at is null',ext_schema);
 end if;
end $$;

-- Existing recipient grants authorize metadata for the named item only. Hide
-- an ungranted parent's identity and leave object authorization to storage.
create function cloud_private.received_items() returns setof public.cloud_items
language sql stable security definer set search_path='' as $$
 select i.id,i.owner_id,
   case when exists(select from public.cloud_shares p where p.item_id=i.parent_id and p.recipient_id=auth.uid()
     and (p.expires_at is null or p.expires_at>now())) then i.parent_id end,
   i.name,i.kind,i.size_bytes,i.mime_type,i.created_at,i.modified_at,i.trashed_at,i.trash_group
 from public.cloud_shares s join public.cloud_items i on i.id=s.item_id and i.owner_id=s.owner_id
 where s.recipient_id=(select auth.uid()) and (select cloud_private.session_allowed())
 and (s.expires_at is null or s.expires_at>now()) and i.trashed_at is null
$$;
revoke all on function cloud_private.received_items from public,anon,service_role;
grant execute on function cloud_private.received_items to authenticated;
-- The worker owns provider cleanup. A queued file retains its mappings and quota.
create table cloud_private.library_purges (
 item_id uuid primary key references public.cloud_items(id) on delete cascade,
 owner_id uuid not null, requested_at timestamptz not null default now()
);
alter table cloud_private.library_purges enable row level security;
revoke all on cloud_private.library_purges from public,anon,authenticated,service_role;
grant select on cloud_private.library_purges to service_role;

create function cloud_private.pending_library_purge(item_id uuid) returns boolean language sql stable security definer set search_path='' as $$
 select exists(select from cloud_private.library_purges p where p.item_id=$1 and p.owner_id=auth.uid() and cloud_private.session_allowed())
$$;
revoke all on function cloud_private.pending_library_purge from public,anon,service_role;
grant execute on function cloud_private.pending_library_purge to authenticated;

create function public.cloud_browse(scope text default 'folder', parent uuid default null, term text default '',
 category text default null, ordering text default 'Modified', page_start int default 0, page_size int default 50,
 min_bytes bigint default 0, since_at timestamptz default null, until_at timestamptz default null)
returns table(item public.cloud_items, favorite boolean, accessed_at timestamptz, children bigint, received boolean, deletion_pending boolean)
language sql stable security invoker set search_path='' as $$
 select i::public.cloud_items,coalesce(s.favorite,false),s.accessed_at,
   case when i.kind='folder' then (select count(*) from public.cloud_items c where c.owner_id=i.owner_id and c.parent_id=i.id and c.trashed_at is null) end, i.owner_id<>auth.uid(), case when scope='trash' then cloud_private.pending_library_purge(i.id) else false end
 from (
   select owned.* from public.cloud_items owned where owned.owner_id=auth.uid() and scope not in ('received','received_folder')
   union all select r.* from cloud_private.received_items() r where scope in ('accessible','received','received_folder')
 ) i left join public.cloud_item_state s on s.user_id=i.owner_id and s.item_id=i.id
 where (i.trashed_at is not null)=(scope='trash')
 and case scope when 'trash' then not exists(select from public.cloud_items p where p.id=i.parent_id and p.trashed_at is not null)
 when 'folder' then i.parent_id is not distinct from parent when 'all' then true when 'accessible' then true when 'received' then true
 when 'received_folder' then i.parent_id=parent when 'sent' then exists(select from public.cloud_shares g where g.owner_id=i.owner_id and g.item_id=i.id and (g.expires_at is null or g.expires_at>now())) when 'favorites' then s.favorite
 when 'recent' then s.accessed_at is not null and i.kind<>'folder' when 'uploads' then i.kind<>'folder'
 when 'screenshots' then i.kind in ('video','image') and lower(i.name) like '%screenshot%'
 when 'album' then i.parent_id is not distinct from parent and i.kind in ('image','video')
 when 'favorite_photos' then s.favorite and i.kind in ('image','video')
 when 'photos' then i.kind in ('image','video') else false end
 and (category is null or i.kind=category) and lower(i.name) like '%' || replace(replace(replace(lower(term),'!','!!'),'%','!%'),'_','!_') || '%' escape '!'
 and i.size_bytes>=min_bytes and (since_at is null or i.modified_at>=since_at) and (until_at is null or i.modified_at<until_at)
 order by case when scope='folder' then i.kind='folder' end desc,
 case when ordering='Name' then lower(i.name) end, case when ordering='Name descending' then lower(i.name) end desc,
 case when ordering='Oldest' then i.created_at end,case when ordering='Created' then i.created_at end desc,
 case when ordering='Accessed' then s.accessed_at end desc nulls last,case when ordering='Type' then i.kind end,
 case when ordering='Size' then i.size_bytes end desc, i.modified_at desc,i.id
 limit greatest(1,least(101,page_size)) offset greatest(0,page_start)
$$;

create function public.cloud_breadcrumbs(item_id uuid) returns table(id uuid,name text)
language sql stable security invoker set search_path='' as $$
 with recursive path as (
 select i.id,i.parent_id,i.name,0 depth from public.cloud_items i where i.id=item_id and i.owner_id=auth.uid()
 union all select p.id,p.parent_id,p.name,path.depth+1 from path join public.cloud_items p on p.id=path.parent_id
 ) select path.id,path.name from path order by depth desc
$$;

create function public.cloud_folder_size(item_id uuid) returns bigint language sql stable security invoker set search_path='' as $$
 with recursive tree as (select id,size_bytes from public.cloud_items where owner_id=auth.uid() and id=item_id and trashed_at is null
 union all select c.id,c.size_bytes from public.cloud_items c join tree on c.parent_id=tree.id where c.trashed_at is null)
 select sum(size_bytes)::bigint from tree
$$;

create function cloud_private.queue_library_purge(subject uuid, roots uuid[]) returns void
language plpgsql set search_path='' as $$
begin
 if exists(select from public.cloud_items where owner_id=subject and id=any(roots) and trashed_at is null)
 then raise exception 'Trash items first'; end if;
 with recursive tree as (
   select i.id from public.cloud_items i where i.owner_id=subject and i.id=any(roots)
   union select c.id from public.cloud_items c join tree on c.parent_id=tree.id where c.owner_id=subject
 ) insert into cloud_private.library_purges(item_id,owner_id) select id,subject from tree on conflict do nothing;
 -- Empty folders have no physical object. Drain leaves without cascading over files.
 loop
   delete from public.cloud_items i using cloud_private.library_purges q where q.item_id=i.id and q.owner_id=subject
     and i.kind='folder' and not exists(select from public.cloud_items c where c.parent_id=i.id)
     and not exists(select from public.cloud_objects o where o.item_id=i.id);
   exit when not found;
 end loop;
end $$;
revoke all on function cloud_private.queue_library_purge from public,anon,authenticated,service_role;
-- Run after verified file cleanup and from the retention scheduler.
create function cloud_private.sweep_library_trash(subject uuid) returns void language plpgsql security definer set search_path='' as $$
declare days int;
begin
 perform cloud_private.lock_owner(subject);
 select trash_retention_days into days from cloud_private.settings;
 perform cloud_private.queue_library_purge(subject,array(select id from public.cloud_items
 where owner_id=subject and trashed_at<=now()-make_interval(days=>days)));
end $$;
revoke all on function cloud_private.sweep_library_trash from public,anon,authenticated;
grant execute on function cloud_private.sweep_library_trash to service_role;
create function public.cloud_empty_trash() returns void language plpgsql security definer set search_path='' as $$
declare subject uuid:=auth.uid();
begin
 if subject is null or not cloud_private.session_allowed() then raise insufficient_privilege; end if;
 perform cloud_private.lock_owner(subject);
 perform cloud_private.queue_library_purge(subject,array(select id from public.cloud_items where owner_id=subject and trashed_at is not null));
end $$;
revoke all on function public.cloud_empty_trash from public,anon,service_role;
grant execute on function public.cloud_empty_trash to authenticated;

create function public.cloud_manage(op text, ids uuid[], destination uuid default null, label text default null, starred boolean default null)
returns void language plpgsql security definer set search_path='' as $$
declare subject uuid:=auth.uid(); row_data record; target uuid; new_parent uuid; original text; suffix int;
 group_id uuid:=gen_random_uuid(); mapped jsonb:='{}';
begin
 if subject is null or not cloud_private.session_allowed() then raise insufficient_privilege; end if;
 if op='create' and cardinality(ids)=0 then ids:=array[gen_random_uuid()]; end if;
 if op not in ('create','rename','move','copy','trash','restore','purge','favorite','access') or op is null
 or coalesce(cardinality(ids),0) not between 1 and 500 or array_position(ids,null) is not null then raise exception 'Invalid operation'; end if;
 perform cloud_private.lock_owner(subject);
 if destination is not null and not exists(select from public.cloud_items where id=destination and owner_id=subject and kind='folder' and trashed_at is null)
 then raise exception 'Destination unavailable'; end if;
 if op='create' and cardinality(ids)=1 then
   perform cloud_private.create_folder(subject,ids[1],destination,btrim(label)); return;
 end if;
 if exists(select from unnest(ids) v where not exists(select from public.cloud_items i where i.id=v and i.owner_id=subject))
 and op<>'purge' then raise exception 'Item unavailable'; end if;
 if op in ('move','copy','rename','favorite','access') and exists(select from public.cloud_items where id=any(ids) and trashed_at is not null)
 then raise exception 'Item is in trash'; end if;
 if op='rename' and cardinality(ids)=1 then update public.cloud_items set name=btrim(label) where id=ids[1];
 elsif op='favorite' then insert into public.cloud_item_state(user_id,item_id,favorite) select distinct subject,v,starred from unnest(ids) v
 on conflict(user_id,item_id) do update set favorite=excluded.favorite;
 elsif op='access' then insert into public.cloud_item_state(user_id,item_id,accessed_at) select distinct subject,v,now() from unnest(ids) v
 on conflict(user_id,item_id) do update set accessed_at=excluded.accessed_at;
 elsif op='move' then
   -- Walk the selected items' ancestors only. A folder's size is irrelevant to a move.
   with recursive ancestors as (
     select id root,parent_id from public.cloud_items where owner_id=subject and id=any(ids)
     union all select a.root,i.parent_id from ancestors a join public.cloud_items i on i.id=a.parent_id
   ) update public.cloud_items i set parent_id=destination where i.owner_id=subject and i.id=any(ids)
     and i.parent_id is distinct from destination
     and not exists(select from ancestors a where a.root=i.id and a.parent_id=any(ids));
 elsif op in ('copy','trash') then
   for row_data in with recursive walk as (
     select i.id,i.parent_id,i.kind,i.name,0 depth from public.cloud_items i where i.owner_id=subject and i.id=any(ids) and i.trashed_at is null
     union all select i.id,i.parent_id,i.kind,i.name,w.depth+1 from walk w join public.cloud_items i on i.parent_id=w.id where i.trashed_at is null
   ) select id,parent_id,kind,name,max(depth) depth from walk group by id,parent_id,kind,name
   order by case when op='trash' then -max(depth) else max(depth) end,id loop
     if op='trash' then
       update public.cloud_items set trashed_at=now(),trash_group=group_id where id=row_data.id;
       delete from public.cloud_shares where owner_id=subject and item_id=row_data.id;
     elsif op='copy' then
       if destination=row_data.id then raise exception 'Destination is inside the selection'; end if;
       if row_data.kind<>'folder' then raise exception 'Independent file copy requires the secure storage service'; end if;
       target:=gen_random_uuid();
       new_parent:=case when row_data.depth=0 then destination else (mapped->>row_data.parent_id::text)::uuid end;
       perform cloud_private.create_folder(subject,target,new_parent,row_data.name);
       mapped:=mapped||jsonb_build_object(row_data.id::text,target);
     end if;
   end loop;
 elsif op='restore' then
   for row_data in with recursive tree as (
     select id,parent_id,trash_group,0 depth from public.cloud_items where owner_id=subject and id=any(ids) and trashed_at is not null
     union all select c.id,c.parent_id,c.trash_group,t.depth+1 from public.cloud_items c join tree t on c.parent_id=t.id
     where c.trashed_at is not null and c.trash_group=t.trash_group
   ) select id,max(depth) depth from tree group by id order by max(depth),id loop
     if exists(select from cloud_private.library_purges where item_id=row_data.id) then raise exception 'Permanent deletion already requested'; end if;
     select i.name,p.id into original,new_parent from public.cloud_items i left join public.cloud_items p on p.id=i.parent_id and p.trashed_at is null where i.id=row_data.id;
     label:=original; suffix:=0;
     while exists(select from public.cloud_items i where i.owner_id=subject and i.parent_id is not distinct from new_parent and i.trashed_at is null and lower(i.name)=lower(label)) loop
       suffix:=suffix+1; label:=left(original,230)||' (restored '||suffix||')';
     end loop;
     update public.cloud_items set name=label,parent_id=new_parent,trashed_at=null,trash_group=null where id=row_data.id;
   end loop;
 elsif op='purge' then
   perform cloud_private.queue_library_purge(subject,ids);
 else raise exception 'Invalid selection'; end if;
end $$;
revoke all on function public.cloud_browse,public.cloud_breadcrumbs,public.cloud_folder_size,public.cloud_manage from public,anon,service_role;
grant execute on function public.cloud_browse,public.cloud_breadcrumbs,public.cloud_folder_size,public.cloud_manage to authenticated;
create function public.cloud_existing_names(parent uuid, names text[]) returns setof text language sql stable security invoker set search_path='' as $$
 select i.name from public.cloud_items i where i.owner_id=auth.uid() and i.parent_id is not distinct from parent
 and i.trashed_at is null and lower(i.name) in (select lower(n) from unnest(names[1:500]) n)
$$;
revoke all on function public.cloud_existing_names from public,anon,service_role;
grant execute on function public.cloud_existing_names to authenticated;
create function public.cloud_add_folder(parent uuid,label text) returns uuid language plpgsql set search_path='' as $$
declare folder uuid:=gen_random_uuid();
begin
 perform public.cloud_manage('create',array[folder],parent,label);
 return folder;
end $$;
revoke all on function public.cloud_add_folder from public,anon,service_role;
grant execute on function public.cloud_add_folder to authenticated;
commit;
