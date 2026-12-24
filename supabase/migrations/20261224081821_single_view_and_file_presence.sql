-- One row per direct grant. Revocation removes the session with the grant.
create table public.cloud_single_views (
  owner_id uuid not null, item_id uuid not null, recipient_id uuid not null,
  opened_at timestamptz, preview_id uuid,
  primary key (item_id,recipient_id),
  foreign key (owner_id,item_id,recipient_id)
    references public.cloud_shares(owner_id,item_id,recipient_id) on delete cascade
);
alter table public.cloud_single_views enable row level security;
revoke all on public.cloud_single_views from public,anon,authenticated;
grant select (item_id,recipient_id,opened_at) on public.cloud_single_views to authenticated;
create policy single_view_participants on public.cloud_single_views for select to authenticated
  using ((select cloud_private.session_allowed()) and
    (owner_id=(select auth.uid()) or recipient_id=(select auth.uid())));

create function cloud_private.save_file_access(resource uuid, recipients uuid[], permission_level text,
  expiry timestamptz, actions text[], once_only boolean)
returns void language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid();
begin
  if actor is null or once_only is null or not cloud_private.session_allowed() then raise insufficient_privilege; end if;
  perform pg_advisory_xact_lock(hashtextextended(resource::text,341));
  perform public.cloud_set_share(resource,recipients,permission_level,expiry,actions);
  if once_only then
    if permission_level <> 'viewer' or cardinality(actions) <> 0 or not exists (
      select from public.cloud_items i where i.id=resource and i.owner_id=actor
      and (i.kind in ('image','video','audio') or (i.kind <> 'folder' and
        (lower(i.mime_type)='application/pdf' or (coalesce(i.mime_type,'application/octet-stream')='application/octet-stream' and lower(i.name) like '%.pdf'))))
    ) then raise exception 'View once requires a photo, video, audio file or PDF with viewer access.'; end if;
    if exists(select from public.cloud_original_limits where item=resource and owner=actor)
      then raise exception 'Allow originals before enabling View once.'; end if;
    if exists (
      with recursive parents(id) as (
        select parent_id from public.cloud_items where id=resource
        union all select i.parent_id from public.cloud_items i join parents p on p.id=i.id
      ) select from parents p join public.cloud_shares s on s.item_id=p.id
        where s.recipient_id=any(recipients) and (s.expires_at is null or s.expires_at>now())
    ) then raise exception 'Remove shared parent folder access before using View once.'; end if;
    insert into public.cloud_single_views(owner_id,item_id,recipient_id)
      select distinct actor,resource,r from unnest(recipients) r on conflict do nothing;
  else
    delete from public.cloud_single_views where owner_id=actor and item_id=resource and recipient_id=any(recipients);
  end if;
end $$;
create function public.cloud_save_file_access(resource uuid, recipients uuid[], permission_level text,
  expiry timestamptz, actions text[], once_only boolean)
returns void language sql security invoker set search_path='' as $$
  select cloud_private.save_file_access(resource,recipients,permission_level,expiry,actions,once_only)
$$;

-- Only the owner can subscribe. Store initials, never a profile URL or full name.
create table public.cloud_file_views (
  id bigint generated always as identity primary key,
  owner_id uuid not null,
  item_id uuid not null,
  recipient_id uuid not null references auth.users(id) on delete cascade,
  initials text not null,
  last_seen timestamptz not null default clock_timestamp(),
  active_until timestamptz not null,
  unique(item_id,recipient_id),
  foreign key(owner_id,item_id) references public.cloud_items(owner_id,id) on delete cascade
);
create index cloud_views_owner on public.cloud_file_views(owner_id,item_id);
alter table public.cloud_file_views enable row level security;
revoke all on public.cloud_file_views from public,anon,authenticated;
grant select on public.cloud_file_views to authenticated;
create policy owner_viewers on public.cloud_file_views for select to authenticated
  using (owner_id=(select auth.uid()) and (select cloud_private.session_allowed()));
alter publication supabase_realtime add table public.cloud_file_views;

create table cloud_private.view_sources (
  preview uuid primary key,
  view_id bigint not null references public.cloud_file_views(id) on delete cascade,
  active_until timestamptz not null
);
create index view_source_activity on cloud_private.view_sources(view_id,active_until);
alter table cloud_private.view_sources enable row level security;
revoke all on cloud_private.view_sources from public,anon,authenticated;

-- The storage service calls this inside the grant transaction, before returning a signed URL.
-- The same private Android source can reopen descriptors or renew a range request.
create or replace function cloud_private.record_shared_read(subject uuid,owner uuid,resource uuid,purpose text)
returns void language plpgsql security definer set search_path='' as $$
declare preview uuid:=nullif(current_setting('projectcloud.preview_id',true),'')::uuid;
  viewer bigint;
  until_at timestamptz;
begin
  if purpose not in ('read','thumbnailRead') or subject=owner then raise exception 'Invalid read event'; end if;
  if exists(select from public.cloud_single_views where item_id=resource and recipient_id=subject) then
    if purpose <> 'read' or preview is null then raise insufficient_privilege; end if;
    update public.cloud_single_views v
      set opened_at=coalesce(v.opened_at,clock_timestamp()),preview_id=preview
      where v.item_id=resource and v.recipient_id=subject and v.owner_id=owner
        and (v.opened_at is null or (v.preview_id=preview and v.opened_at>now()-interval '4 hours'))
        and exists(select from public.cloud_shares s where s.item_id=resource and s.owner_id=owner
          and s.recipient_id=subject and (s.expires_at is null or s.expires_at>clock_timestamp()));
    if not found then raise insufficient_privilege; end if;
  end if;
  if preview is not null and purpose='read' then
    until_at:=clock_timestamp()+interval '35 seconds';
    insert into public.cloud_file_views(owner_id,item_id,recipient_id,initials,active_until)
      select owner,resource,subject,coalesce((
        select upper(left(parts[1],1)||coalesce(left(parts[2],1),''))
        from (select regexp_split_to_array(trim(display_name),'[[:space:]]+') parts
              from public.cloud_profiles where user_id=subject) p
      ),'?'),until_at
      on conflict(item_id,recipient_id) do update set active_until=excluded.active_until,
        initials=excluded.initials,last_seen=clock_timestamp()
      returning id into viewer;
    delete from cloud_private.view_sources where view_id=viewer and active_until<now()-interval '4 hours';
    insert into cloud_private.view_sources as src values(preview,viewer,until_at)
      on conflict(preview) do update set active_until=excluded.active_until where src.view_id=viewer;
    if not found then raise insufficient_privilege; end if;
  end if;
  insert into cloud_private.share_events(actor,owner_id,item_id,recipient_id,operation)
    values(subject,owner,resource,subject,purpose);
end $$;

create function cloud_private.view_presence(resource uuid, source_id uuid, state text)
returns void language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); viewer bigint; until_at timestamptz;
begin
  if actor is null or state not in ('active','idle','closed') or not cloud_private.session_allowed()
    then raise insufficient_privilege; end if;
  perform pg_advisory_xact_lock(hashtextextended(resource::text,341));
  select v.id into viewer from public.cloud_file_views v join cloud_private.view_sources s on s.view_id=v.id
    where v.item_id=resource and v.recipient_id=actor and s.preview=source_id;
  if viewer is null then return; end if;
  if state='closed' then
    update public.cloud_single_views set preview_id=null where item_id=resource
      and recipient_id=actor and preview_id=source_id;
    delete from cloud_private.view_sources where preview=source_id;
  else
    until_at:=clock_timestamp();
    if state='active' and exists(select from public.cloud_shared_detail(resource)) then
      until_at:=until_at+interval '35 seconds';
    end if;
    update cloud_private.view_sources set active_until=until_at where preview=source_id;
  end if;
  update public.cloud_file_views set active_until=coalesce(
    (select max(s.active_until) from cloud_private.view_sources s where s.view_id=viewer),clock_timestamp())
    where id=viewer;
end $$;
create function public.cloud_view_presence(resource uuid, source_id uuid, state text)
returns void language sql security invoker set search_path='' as $$
  select cloud_private.view_presence(resource,source_id,state)
$$;
revoke all on function cloud_private.save_file_access(uuid,uuid[],text,timestamptz,text[],boolean),
  public.cloud_save_file_access(uuid,uuid[],text,timestamptz,text[],boolean),
  cloud_private.view_presence(uuid,uuid,text), public.cloud_view_presence(uuid,uuid,text) from public,anon,service_role;
grant execute on function cloud_private.save_file_access(uuid,uuid[],text,timestamptz,text[],boolean),
  public.cloud_save_file_access(uuid,uuid[],text,timestamptz,text[],boolean),
  cloud_private.view_presence(uuid,uuid,text), public.cloud_view_presence(uuid,uuid,text) to authenticated;

create or replace function cloud_private.shared_download_allowed(resource uuid)
returns boolean language sql stable security definer set search_path='' as $$
  select not exists (select from public.cloud_original_limits l where l.item=d.item_id and l.owner=d.owner_id)
     and not exists (select from public.cloud_single_views v where v.item_id=d.item_id and v.recipient_id=auth.uid())
  from public.cloud_shared_detail(resource) d where auth.uid() is not null and d.kind<>'folder'
$$;
