-- Per-recipient controls. A grant's options disappear when its owner revokes it.
create table cloud_private.share_options (
  owner_id uuid not null, item_id uuid not null, recipient_id uuid not null,
  starts_at timestamptz, paused boolean not null default false,
  view_limit int check(view_limit between 2 and 999),
  duration_seconds int check(duration_seconds between 10 and 14400),
  allow_download boolean not null default true, watermark boolean not null default false,
  alerts boolean not null default false, note text check(length(note)<=400),
  views int not null default 0, primary key(item_id,recipient_id),
  foreign key(owner_id,item_id,recipient_id) references public.cloud_shares on delete cascade
);
create table cloud_private.share_sessions (
  source uuid primary key, item_id uuid not null, recipient_id uuid not null,
  ends_at timestamptz not null, closed boolean default false,
  foreign key(item_id,recipient_id) references cloud_private.share_options on delete cascade
);
create index share_sessions_lookup on cloud_private.share_sessions(item_id,recipient_id);
create table cloud_private.share_history (
  id bigint generated always as identity primary key, owner_id uuid not null,
  item_id uuid not null references public.cloud_items on delete cascade, recipient_id uuid not null,
  event text not null, occurred_at timestamptz not null default clock_timestamp()
);
create index share_history_lookup on cloud_private.share_history(item_id,recipient_id,occurred_at desc);
create table cloud_private.share_blocks (
  recipient uuid references auth.users on delete cascade, sender uuid references auth.users on delete cascade,
  primary key(recipient,sender)
);
create table cloud_private.share_messages (
  id uuid primary key default gen_random_uuid(), item_id uuid not null references public.cloud_items on delete cascade,
  author uuid not null references auth.users on delete cascade, kind text not null, content text not null check(length(content) between 1 and 500),
  created_at timestamptz default now(), decision text
);
create index share_messages_item on cloud_private.share_messages(item_id,created_at desc);
create unique index share_pending on cloud_private.share_messages(item_id,author,kind)
 where decision is null and kind in ('edit','extend','again','report','reaction');
create table cloud_private.share_saved (
  account uuid references auth.users on delete cascade, kind text check(kind in ('group','preset')),
  label text check(length(label) between 1 and 40), value jsonb not null check(pg_column_size(value)<8192),
  primary key(account,kind,label)
);
do $$ declare t text; begin
 foreach t in array array['share_options','share_sessions','share_history','share_blocks','share_messages','share_saved'] loop
  execute format('alter table cloud_private.%I enable row level security',t);
  execute format('revoke all on cloud_private.%I from public,anon,authenticated,service_role',t);
 end loop;
end $$;
-- Reports are available only to the trusted moderation service.
grant select on cloud_private.share_messages to service_role;

create view cloud_private.active_grants as
 select g.* from public.cloud_shares g
 where not exists(select from cloud_private.share_blocks b where b.recipient=g.recipient_id and b.sender=g.owner_id)
 and not exists(select from cloud_private.share_options o where o.item_id=g.item_id and o.recipient_id=g.recipient_id
  and (o.paused or o.starts_at>now()));
revoke all on cloud_private.active_grants from public,anon,authenticated,service_role;

-- Also honor blocks for older clients and outstanding invitation links.
create function cloud_private.reject_blocked_grant() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if exists(select from cloud_private.share_blocks where recipient=new.recipient_id and sender=new.owner_id)
 then raise exception 'Recipient unavailable'; end if;
 return new;
end $$;
revoke all on function cloud_private.reject_blocked_grant() from public,anon,authenticated,service_role;
create trigger respect_blocks before insert on public.cloud_shares
 for each row execute function cloud_private.reject_blocked_grant();


create function cloud_private.close_share_requests() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 update cloud_private.share_messages set decision='Access removed'
  where item_id=old.item_id and author=old.recipient_id and kind in ('edit','extend','again') and decision is null;
 return old;
end $$;
revoke all on function cloud_private.close_share_requests() from public,anon,authenticated,service_role;
create trigger close_share_requests after delete on public.cloud_shares
 for each row execute function cloud_private.close_share_requests();
create or replace function cloud_private.share_read_ttl(subject uuid,item uuid,owner uuid,capability text default null) returns integer
language sql stable security definer set search_path='' as $$
 with recursive path(id,parent_id,barrier,trashed) as (
 select i.id,i.parent_id,b.restored_at,i.trashed_at is not null from public.cloud_items i
 left join cloud_private.share_barriers b on b.item_id=i.id where i.id=item and i.owner_id=owner
 union all select p.id,p.parent_id,greatest(path.barrier,b.restored_at),p.trashed_at is not null from path
 join public.cloud_items p on p.id=path.parent_id and p.owner_id=owner left join cloud_private.share_barriers b on b.item_id=p.id
 ) select case when exists(select from path where trashed) then 0 else
 coalesce(floor(max(least(180,extract(epoch from s.expires_at-statement_timestamp())))),0)::int end
 from path join cloud_private.active_grants s on s.item_id=path.id and s.owner_id=owner
 where s.recipient_id=subject and (capability is null or (s.permission='editor' and capability=any(s.editor_actions))) and (path.barrier is null or s.updated_at>=path.barrier)
 and (s.expires_at is null or s.expires_at>statement_timestamp())
$$;

create or replace function public.cloud_shared_detail(resource uuid) returns table (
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
 select s.* from path join cloud_private.active_grants s on s.item_id=path.id
 where s.recipient_id=auth.uid() and (s.expires_at is null or s.expires_at>statement_timestamp())
 and (path.barrier is null or s.updated_at>=path.barrier)
 order by (s.permission='editor') desc,s.expires_at desc nulls first,(s.item_id=resource) desc,s.item_id limit 1
 )
 select i.id,i.owner_id,i.name,i.kind,i.size_bytes,i.mime_type,i.created_at,i.modified_at,
 v.permission,v.item_id<>resource,v.created_at,v.expires_at from public.cloud_items i cross join valid v
 where i.id=resource and i.owner_id=v.owner_id and (select cloud_private.session_allowed()) and not exists(select from path where trashed)
$$;

create or replace function cloud_private.received_items() returns setof public.cloud_items
language sql stable security definer set search_path='' as $$
 with recursive accessible(id,owner_id,issued) as (
 select i.id,i.owner_id,s.updated_at from cloud_private.active_grants s join public.cloud_items i on (i.owner_id,i.id)=(s.owner_id,s.item_id)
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

create or replace function public.cloud_shared_browse(scope text, parent uuid default null, term text default '', category text default null,
 ordering text default 'Modified', page_start int default 0,page_size int default 50,min_bytes bigint default 0,since_at timestamptz default null,until_at timestamptz default null)
returns table(item public.cloud_items,favorite boolean,accessed_at timestamptz,children bigint,received boolean,deletion_pending boolean,
 permission text,inherited boolean,recipient_count bigint,shared_at timestamptz,expires_at timestamptz)
language sql stable security definer set search_path='' as $$
 with recursive tree(id,owner_id,grant_id,role,issued,shared,expiry) as (
 select i.id,i.owner_id,i.id,s.permission,s.updated_at,s.created_at,s.expires_at from cloud_private.active_grants s join public.cloud_items i on (i.owner_id,i.id)=(s.owner_id,s.item_id)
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

-- Deduplicate native range renewals by source. A download event means an
-- original read was authorized without a preview, not that a transfer finished.
alter function cloud_private.record_shared_read(uuid,uuid,uuid,text) rename to checked_share_read;
revoke all on function cloud_private.checked_share_read(uuid,uuid,uuid,text) from public,authenticated,anon,service_role;
create function cloud_private.record_shared_read(subject uuid,owner uuid,resource uuid,purpose text)
returns void language plpgsql security definer set search_path='' as $$
declare src uuid:=nullif(current_setting('projectcloud.preview_id',true),'')::uuid;
 opt cloud_private.share_options; session_row cloud_private.share_sessions; fresh boolean:=false;
 event_name text;
begin
 perform pg_advisory_xact_lock(hashtextextended(resource::text,341));
 if cloud_private.share_read_ttl(subject,resource,owner)<1 then raise insufficient_privilege; end if;
 select * into opt from cloud_private.share_options where item_id=resource and recipient_id=subject for update;
 if found then
   if opt.paused or opt.starts_at>clock_timestamp() then raise insufficient_privilege; end if;
   if (purpose<>'read' or src is null) and (not opt.allow_download or opt.watermark or opt.view_limit is not null or opt.duration_seconds is not null)
     then raise insufficient_privilege; end if;
   if purpose='read' and src is not null then
     select * into session_row from cloud_private.share_sessions where source=src;
     if found then
       if session_row.item_id<>resource or session_row.recipient_id<>subject or session_row.closed or session_row.ends_at<=clock_timestamp()
         then raise insufficient_privilege; end if;
     else
       if opt.views>=opt.view_limit then raise exception 'View limit reached'; end if;
       insert into cloud_private.share_sessions(source,item_id,recipient_id,ends_at)
         values(src,resource,subject,clock_timestamp()+make_interval(secs=>coalesce(opt.duration_seconds,14400)));
       update cloud_private.share_options set views=views+1 where item_id=resource and recipient_id=subject;
       fresh:=true;
     end if;
   end if;
 elsif src is not null then
   fresh:=not exists(select from cloud_private.view_sources where preview=src);
 end if;
 perform cloud_private.checked_share_read(subject,owner,resource,purpose);
 if purpose='read' and (src is null or fresh) then
   event_name:=case when src is null then 'Download authorized' else 'Opened' end;
   insert into cloud_private.share_history(owner_id,item_id,recipient_id,event) values(owner,resource,subject,event_name);
   if opt.alerts and fresh then
     insert into public.cloud_notifications(user_id,message)
       select owner,'Shared file opened by '||upper(left(replace(subject::text,'-',''),12))||' · '||name from public.cloud_items where id=resource;
   end if;
 end if;
end $$;
revoke all on function cloud_private.record_shared_read(uuid,uuid,uuid,text) from public,anon,authenticated;
grant execute on function cloud_private.record_shared_read(uuid,uuid,uuid,text) to service_role;

create or replace function cloud_private.release_preview(resource uuid, source_id uuid, state text)
returns void language sql security definer set search_path='' as $$
  update cloud_private.share_sessions set closed=true where state='closed' and source=$2 and item_id=resource and recipient_id=auth.uid();
  delete from cloud_private.password_previews s using cloud_private.file_passwords p
    where state='closed' and s.revision=p.revision and p.item_id=resource and p.recipient_id=auth.uid() and s.source_id=$2
$$;

create or replace function cloud_private.shared_download_allowed(resource uuid)
returns boolean language sql stable security definer set search_path='' as $$
 select not exists(select from public.cloud_original_limits l where l.item=d.item_id and l.owner=d.owner_id)
  and not exists(select from public.cloud_single_views v where v.item_id=d.item_id and v.recipient_id=auth.uid())
  and not exists(select from cloud_private.file_passwords p where p.item_id=d.item_id and p.recipient_id=auth.uid())
  and not exists(select from cloud_private.share_options o where o.item_id=d.item_id and o.recipient_id=auth.uid()
    and (not o.allow_download or o.watermark or o.view_limit is not null or o.duration_seconds is not null or o.paused or o.starts_at>now()))
 from public.cloud_shared_detail(resource) d where auth.uid() is not null and d.kind<>'folder'
$$;

create function cloud_private.share_batch(resources uuid[], recipients uuid[], settings jsonb, passphrase text)
returns void language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); r uuid; person uuid; item public.cloud_items;
 begins timestamptz:=(settings->>'start')::timestamptz;
 deadline timestamptz:=(settings->>'expiry')::timestamptz;
 cap int:=(settings->>'limit')::int; duration int:=(settings->>'seconds')::int;
 mark boolean:=coalesce((settings->>'watermark')::boolean,false);
 allow_export boolean:=coalesce((settings->>'download')::boolean,true);
 role_name text:=settings->>'role'; perms text[]:=array(select jsonb_array_elements_text(settings->'actions'));
 pw text:=coalesce(settings->>'password','keep'); note_text text:=nullif(btrim(settings->>'note'),'');
begin
 if actor is null or not coalesce(cloud_private.session_allowed(),false) then raise insufficient_privilege; end if;
 if coalesce(cardinality(resources),0) not between 1 and 500 or coalesce(cardinality(recipients),0) not between 1 and 25
   or begins>=deadline or cap not between 1 and 999 or duration not between 10 and 14400 or length(note_text)>400
   then raise exception 'Check dates, recipients and viewing limits.'; end if;
 if exists(select from cloud_private.share_blocks where sender=actor and recipient=any(recipients))
   then raise exception 'Recipient unavailable'; end if;
 -- Acquire storage locks before the owner lock, always in the same order.
 for r in select distinct unnest(resources) order by 1 loop
   perform pg_advisory_xact_lock(hashtextextended(r::text,341));
 end loop;
 for r in select distinct unnest(resources) order by 1 loop
   select * into strict item from public.cloud_items where owner_id=actor and id=r and trashed_at is null;
   if mark and item.kind='audio' then raise exception 'Watermarks require a visual file.'; end if;
   if (cap is not null or duration is not null or mark or not allow_export) and
     not (item.kind in ('image','video','audio') or (item.kind<>'folder' and (coalesce(lower(item.mime_type),'')='application/pdf' or lower(item.name) like '%.pdf')))
     then raise exception 'Preview restrictions require photos, videos, audio or PDFs.'; end if;
   if (cap is not null or duration is not null or mark or not allow_export) and
     exists(select from public.cloud_original_limits l where l.item=r) then raise exception 'Enable original access for restricted previews.'; end if;
   if (cap is not null or duration is not null or mark or not allow_export or pw='set') and exists(
     with recursive parents(id) as (select item.parent_id union all select i.parent_id from public.cloud_items i join parents p on p.id=i.id)
     select from parents join public.cloud_shares s on s.item_id=parents.id where s.recipient_id=any(recipients)
       and (s.expires_at is null or s.expires_at>now())) then raise exception 'Remove shared parent folder access first.'; end if;
   perform cloud_private.save_protected_share(r,recipients,role_name,deadline,perms,coalesce(cap=1,false),pw,passphrase);
   foreach person in array recipients loop
     insert into cloud_private.share_options(owner_id,item_id,recipient_id,starts_at,view_limit,duration_seconds,allow_download,watermark,alerts,note)
       values(actor,r,person,begins,nullif(cap,1),duration,allow_export,mark,coalesce((settings->>'alerts')::boolean,false),note_text)
       on conflict(item_id,recipient_id) do update set starts_at=excluded.starts_at,view_limit=excluded.view_limit,
         duration_seconds=excluded.duration_seconds,allow_download=excluded.allow_download,watermark=excluded.watermark,
         alerts=excluded.alerts,note=excluded.note;
     if note_text is not null then
       insert into public.cloud_notifications(user_id,message) values(person,'Shared with you · '||item.name||' — '||note_text);
     end if;
   end loop;
 end loop;
end $$;

-- One authenticated interface for sharing tools. Never return private hashes,
-- session credentials, other recipients' requests or report contents.
create function cloud_private.share_tools(op text, resource uuid, args jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare me uuid:=auth.uid(); item public.cloud_items; person uuid:=(args->>'person')::uuid;
 k text:=args->>'kind'; body text:=btrim(args->>'text'); req cloud_private.share_messages;
 own boolean; direct boolean; live boolean;
begin
 if me is null or not coalesce(cloud_private.session_allowed(),false) then raise insufficient_privilege; end if;
 if op='contacts' then
   return jsonb_build_object('recent',(select jsonb_agg(r) from (select recipient_id as id,max(updated_at) as last_used
     from public.cloud_shares where owner_id=me group by recipient_id order by max(updated_at) desc limit 8) r),
     'saved',(select jsonb_agg(jsonb_build_object('label',label,'value',value,'kind',kind) order by label)
      from cloud_private.share_saved where account=me),
     'blocked',(select jsonb_agg(sender) from cloud_private.share_blocks where recipient=me));
 elsif op='save' then
   if k='group' and (jsonb_typeof(args->'value')<>'array' or jsonb_array_length(args->'value') not between 1 and 25)
      then raise exception 'Select up to 25 recipients'; end if;
   insert into cloud_private.share_saved values(me,k,body,args->'value')
    on conflict(account,kind,label) do update set value=excluded.value;
   return 'true';
 elsif op='forget' then
   delete from cloud_private.share_saved where account=me and kind=k and label=body; return 'true';
 elsif op='unblock' then
   delete from cloud_private.share_blocks where recipient=me and sender=person; return 'true';
 elsif op='expired' then
   return (select coalesce(jsonb_agg(t),'[]') from (select s.item_id,s.owner_id,s.recipient_id,s.expires_at,
      case when s.owner_id=me then i.name end as name from public.cloud_shares s join public.cloud_items i on s.item_id=i.id
      where s.expires_at<=now() and i.trashed_at is null and
       ((k='sent' and s.owner_id=me) or (k='received' and s.recipient_id=me and not exists(select from cloud_private.share_blocks b where b.sender=s.owner_id and b.recipient=me)))
      order by s.expires_at desc limit 100) t);
 elsif op='flags' then
   return (select coalesce(jsonb_agg(t),'[]') from (
    select s.item_id,s.recipient_id, s.expires_at, o.view_limit,o.duration_seconds,o.starts_at,o.paused,o.views,o.watermark,
      (p.item_id is not null) as password,(v.item_id is not null) as once_only,
      (v.opened_at is not null or f.id is not null) as opened,
      (f.active_until>now()) as watching,
      (p.item_id is not null or v.item_id is not null or o.view_limit is not null or o.duration_seconds is not null
       or coalesce(o.watermark or not o.allow_download,false) or l.item is not null) as restricted
    from public.cloud_shares s left join cloud_private.share_options o using(item_id,recipient_id)
     left join cloud_private.file_passwords p using(item_id,recipient_id)
     left join public.cloud_single_views v using(item_id,recipient_id)
     left join public.cloud_file_views f using(item_id,recipient_id)
     left join public.cloud_original_limits l on l.item=s.item_id
    where (s.owner_id=me or s.recipient_id=me) and s.item_id in (select jsonb_array_elements_text(args->'ids')::uuid)
      and (s.expires_at is null or s.expires_at>now())) t);
 end if;
 select * into strict item from public.cloud_items where id=resource and trashed_at is null;
 own:=item.owner_id=me;
 direct:=exists(select from public.cloud_shares where item_id=resource and recipient_id=me);
 live:=own or exists(select from public.cloud_shared_detail(resource));
 if not own and exists(select from cloud_private.share_blocks where recipient=me and sender=item.owner_id) then raise insufficient_privilege; end if;
 if not live and not direct then raise insufficient_privilege; end if;
 if op='options' then
   return (select coalesce(jsonb_agg(to_jsonb(o)),'[]') from cloud_private.share_options o
     where o.item_id=resource and (own or o.recipient_id=me));
 elsif own and op='history' then
   return jsonb_build_object('people',(select jsonb_agg(t) from (
     select s.recipient_id,coalesce(h.n,case when v.id is null then 0 else 1 end) as opens,
       v.last_seen,v.active_until from public.cloud_shares s
     left join public.cloud_file_views v using(item_id,recipient_id)
     left join (select recipient_id,count(*) n from cloud_private.share_history
       where item_id=resource and event='Opened' group by recipient_id) h on h.recipient_id=s.recipient_id
     where s.item_id=resource order by v.last_seen desc nulls last) t),
     'events',(select jsonb_agg(t) from (
       select recipient_id,event,occurred_at from cloud_private.share_history where item_id=resource
       union all select recipient_id,initcap(operation),occurred_at from cloud_private.share_events where item_id=resource and operation not in ('read','thumbnailRead')
       union all select recipient_id,'Expired',expires_at from public.cloud_shares where item_id=resource and expires_at<=now()
       order by occurred_at desc limit 100) t));
 elsif op='feed' then
   return (select coalesce(jsonb_agg(t),'[]') from (select id,case when own or author=me then author::text else left(replace(author::text,'-',''),12) end as author,kind,content,created_at,decision
    from cloud_private.share_messages where item_id=resource and kind<>'report'
      and (own or author=me or (live and kind in ('comment','reaction')))
      and not exists(select from cloud_private.share_blocks where recipient=me and sender=author)
    order by (decision is null and kind in ('edit','extend','again')) desc,created_at desc limit 100) t);
 elsif op='pause' and own then
   insert into cloud_private.share_options(owner_id,item_id,recipient_id,paused)
    values(me,resource,person,(args->>'paused')::boolean)
    on conflict(item_id,recipient_id) do update set paused=excluded.paused;
   insert into cloud_private.share_history(owner_id,item_id,recipient_id,event)
    values(me,resource,person,case when (args->>'paused')::boolean then 'Paused' else 'Resumed' end);
 elsif op='leave' and direct then
   delete from public.cloud_shares where item_id=resource and recipient_id=me;
 elsif op='block' and not own then
   insert into cloud_private.share_blocks values(me,item.owner_id) on conflict do nothing;
 elsif op='post' and ((live and k in ('comment','reaction')) or (not own and (k='report' or (direct and k in ('edit','extend','again'))))) then
   if k='reaction' and body not in ('👍','❤️','👏','✅') then raise insufficient_privilege; end if;
   if k='reaction' then
     delete from cloud_private.share_messages where item_id=resource and author=me and kind='reaction';
   end if;
   if k='again' and not exists(select from public.cloud_single_views where item_id=resource and recipient_id=me and opened_at is not null)
      and not exists(select from cloud_private.share_options where item_id=resource and recipient_id=me and views>=view_limit)
     then raise exception 'You still have views left.'; end if;
   if k='extend' and not exists(select from public.cloud_shares where item_id=resource and recipient_id=me and expires_at is not null)
     then raise exception 'Access has no expiry.'; end if;
   if (select count(*) from cloud_private.share_messages where author=me and created_at>now()-interval '1 minute')>=20 then raise exception 'Try again in a minute.'; end if;
   -- Generate request labels here so the approver always sees the actual change.
   body:=case k when 'edit' then 'Allow renaming' when 'extend' then 'Extend access by 7 days'
     when 'again' then 'Allow one more view' else body end;
   insert into cloud_private.share_messages(item_id,author,kind,content) values(resource,me,k,body);
   if k in ('edit','extend','again') then
     insert into public.cloud_notifications(user_id,message) values(item.owner_id,'Access request · '||item.name||' · Open Comments and requests to review.');
   end if;
 elsif op='decide' and own then
   perform pg_advisory_xact_lock(hashtextextended(resource::text,341));
   select * into strict req from cloud_private.share_messages where id=(args->>'id')::uuid and item_id=resource and decision is null
     and kind in ('edit','extend','again') for update;
   if not exists(select from public.cloud_shares where item_id=resource and recipient_id=req.author) then raise exception 'Access was removed.'; end if;
   if (args->>'approve')::boolean then
     if exists(select from cloud_private.share_blocks where recipient=req.author and sender=me) then raise exception 'Recipient unavailable'; end if;
     if req.kind='edit' then
       if exists(select from public.cloud_single_views where item_id=resource and recipient_id=req.author) then raise exception 'Disable View once before granting edit access.'; end if;
       update public.cloud_shares set permission='editor',editor_actions=array['rename'],updated_at=now()
        where item_id=resource and recipient_id=req.author and permission='viewer';
     elsif req.kind='extend' then
       update public.cloud_shares set expires_at=greatest(now(),expires_at)+interval '7 days',updated_at=now()
        where item_id=resource and recipient_id=req.author and expires_at is not null;
     else
       update public.cloud_single_views set opened_at=null,preview_id=null where item_id=resource and recipient_id=req.author;
       update cloud_private.share_options set views=greatest(0,views-1) where item_id=resource and recipient_id=req.author and view_limit is not null;
     end if;
   end if;
   update cloud_private.share_messages set decision=case when (args->>'approve')::boolean then 'Approved' else 'Declined' end
    where id=req.id returning decision into body;
   insert into public.cloud_notifications(user_id,message) values(req.author,'Access request · '||item.name||' · '||body);
 else raise insufficient_privilege; end if;
 return 'true';
exception when unique_violation then raise exception 'Already submitted.';
end $$;

create function public.cloud_share_tools(op text,resource uuid default null,args jsonb default '{}')
returns jsonb language sql security invoker set search_path='' as $$
 select cloud_private.share_tools(op,resource,args)
$$;
create function public.cloud_share_batch(resources uuid[],recipients uuid[],settings jsonb,passphrase text default null)
returns void language sql security invoker set search_path='' as $$
 select cloud_private.share_batch(resources,recipients,settings,passphrase)
$$;
revoke all on function public.cloud_share_tools(text,uuid,jsonb),cloud_private.share_tools(text,uuid,jsonb),
 public.cloud_share_batch(uuid[],uuid[],jsonb,text),cloud_private.share_batch(uuid[],uuid[],jsonb,text) from public,anon,service_role;
grant execute on function public.cloud_share_tools(text,uuid,jsonb),cloud_private.share_tools(text,uuid,jsonb),
 public.cloud_share_batch(uuid[],uuid[],jsonb,text),cloud_private.share_batch(uuid[],uuid[],jsonb,text) to authenticated;
create or replace function cloud_private.filtered_shares(filter_name text,scope text, parent uuid default null, term text default '', category text default null,
 ordering text default 'Modified', page_start int default 0,page_size int default 50,min_bytes bigint default 0,since_at timestamptz default null,until_at timestamptz default null)
returns table(item public.cloud_items,favorite boolean,accessed_at timestamptz,children bigint,received boolean,deletion_pending boolean,
 permission text,inherited boolean,recipient_count bigint,shared_at timestamptz,expires_at timestamptz)
language sql stable security definer set search_path='' as $$
 with recursive tree(id,owner_id,grant_id,role,issued,shared,expiry) as (
 select i.id,i.owner_id,i.id,s.permission,s.updated_at,s.created_at,s.expires_at from cloud_private.active_grants s join public.cloud_items i on (i.owner_id,i.id)=(s.owner_id,s.item_id)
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
 and exists(
    select 1 from public.cloud_shares g
    left join cloud_private.share_options o using(item_id,recipient_id)
    left join public.cloud_file_views f using(item_id,recipient_id)
    left join cloud_private.file_passwords pw using(item_id,recipient_id)
    left join public.cloud_single_views sv using(item_id,recipient_id)
    where g.item_id=i.id and (g.expires_at is null or g.expires_at>now())
    and ((scope='sent' and g.owner_id=auth.uid()) or (scope='received' and g.recipient_id=auth.uid()))
    and case filter_name
      when 'Unopened' then f.id is null and sv.opened_at is null
      when 'Viewing now' then f.active_until>now()
      when 'Expiring soon' then g.expires_at<=now()+interval '7 days'
      when 'Protected' then pw.item_id is not null or sv.item_id is not null or o.watermark or o.view_limit is not null
        or o.duration_seconds is not null or not o.allow_download or exists(select from public.cloud_original_limits l where l.item=i.id)
      when 'Requests' then exists(select from cloud_private.share_messages m where m.item_id=i.id and m.author=g.recipient_id
         and m.kind in ('edit','again','extend') and m.decision is null)
      else false end)
 order by case when ordering='Name' then lower(i.name) end,case when ordering='Name descending' then lower(i.name) end desc,
 case when ordering='Created' then i.created_at end desc,case when ordering='Oldest' then i.created_at end,
 case when ordering='Type' then i.kind end,case when ordering='Size' then i.size_bytes end desc,i.modified_at desc,i.id
 limit greatest(1,least(101,page_size)) offset greatest(0,page_start)
$$;
create or replace function public.cloud_filtered_shares(filter_name text,scope text, parent uuid default null, term text default '', category text default null,
 ordering text default 'Modified', page_start int default 0,page_size int default 50,min_bytes bigint default 0,since_at timestamptz default null,until_at timestamptz default null)
returns table(item public.cloud_items,favorite boolean,accessed_at timestamptz,children bigint,received boolean,deletion_pending boolean,
 permission text,inherited boolean,recipient_count bigint,shared_at timestamptz,expires_at timestamptz)
language sql stable security invoker set search_path='' as $$
 select * from cloud_private.filtered_shares($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
$$;
revoke all on function public.cloud_filtered_shares(text,text,uuid,text,text,text,int,int,bigint,timestamptz,timestamptz),cloud_private.filtered_shares(text,text,uuid,text,text,text,int,int,bigint,timestamptz,timestamptz) from public,anon,service_role;
grant execute on function public.cloud_filtered_shares(text,text,uuid,text,text,text,int,int,bigint,timestamptz,timestamptz),cloud_private.filtered_shares(text,text,uuid,text,text,text,int,int,bigint,timestamptz,timestamptz) to authenticated;
