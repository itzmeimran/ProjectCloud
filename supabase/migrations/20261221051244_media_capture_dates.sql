begin;

alter table cloud_private.uploads add column captured_at timestamptz;
grant update(captured_at) on cloud_private.uploads to service_role;
alter table public.cloud_items add column captured_at timestamptz;

-- The verified item receives capture metadata from the original upload reservation.
create or replace function cloud_private.classify_verified_media() returns trigger
language plpgsql set search_path = '' as $$
declare detected text;
        captured timestamptz;
begin
  if new.kind <> 'folder' then
    select u.verified_mime,u.captured_at into detected,captured from cloud_private.uploads u
      join public.cloud_transfers t on t.id=u.transfer_id
      where u.transfer_id=new.id and t.user_id=new.owner_id;
    if not found then return new; end if;
    if detected is not null then
      new.mime_type := detected;
      case
        when detected in ('image/png','image/jpeg','image/gif','image/webp','image/heic','image/avif') then new.kind := 'image';
        when detected in ('audio/flac','audio/wav','audio/mp4') then new.kind := 'audio';
        when detected = 'video/mp4' then new.kind := 'video';
        when detected = 'application/pdf' then new.kind := 'document';
        else null;
      end case;
    end if;
    if new.kind in ('image','video') and captured is not null then
      new.captured_at := captured;
    end if;
  end if;
  return new;
end $$;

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
 select i.id,i.owner_id,p.id,i.name,i.kind,i.size_bytes,i.mime_type,i.created_at,i.modified_at,i.trashed_at,i.trash_group,i.captured_at
 from ids join public.cloud_items i using(id) left join ids p on p.id=i.parent_id
$$;

create or replace function public.cloud_browse(scope text default 'folder', parent uuid default null, term text default '',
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
 when 'recent_photos' then s.accessed_at is not null and i.kind in ('image','video')
 when 'photos' then i.kind in ('image','video') else false end
 and (category is null or i.kind=category) and lower(i.name) like '%' || replace(replace(replace(lower(term),'!','!!'),'%','!%'),'_','!_') || '%' escape '!'
 and i.size_bytes>=min_bytes and (since_at is null or i.modified_at>=since_at) and (until_at is null or i.modified_at<until_at)
 order by case when scope='folder' then i.kind='folder' end desc,
 case when ordering in ('Name','Name A to Z') then lower(i.name) end, case when ordering in ('Name descending','Name Z to A') then lower(i.name) end desc,
 case when ordering='Oldest' then i.created_at end,case when ordering='Created' then i.created_at end desc,
 case when ordering='Date taken (newest)' then i.captured_at end desc nulls last,
 case when ordering='Date taken (oldest)' then i.captured_at end nulls last,
 case when ordering='Smallest first' then i.size_bytes end,
 case when ordering='Largest first' then i.size_bytes end desc,
 case when ordering='Accessed' then s.accessed_at end desc nulls last,case when ordering='Type' then i.kind end,
 case when ordering='Size' then i.size_bytes end desc, i.modified_at desc,i.id
 limit greatest(1,least(101,page_size)) offset greatest(0,page_start)
$$;

create or replace function public.cloud_shared_browse(scope text, parent uuid default null, term text default '', category text default null,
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
 i.name,i.kind,i.size_bytes,i.mime_type,i.created_at,i.modified_at,i.trashed_at,i.trash_group,i.captured_at)::public.cloud_items,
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

commit;
