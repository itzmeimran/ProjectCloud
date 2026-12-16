-- Applied to ProjectCloud as 20261216031703 (verified_storage).
begin;
-- New files enter the tree only at verified completion. Keep old rows intact.
alter table public.cloud_objects
  add column b2_version text,
  add column stored_bytes bigint check(stored_bytes>=0),
  add column verified_at timestamptz,
  add column deleting_at timestamptz;
create index cloud_delete_retry on public.cloud_objects(deleting_at) where deleting_at is not null;

create table cloud_private.uploads (
  transfer_id uuid primary key references public.cloud_transfers(id) on delete cascade,
  object_key text unique not null default ('uploads/' || gen_random_uuid()::text),
  parent_id uuid, -- untrusted destination until revalidated by cloud_tree
  filename text not null check(length(filename) between 1 and 255),
  kind text not null check(kind in ('document','image','video','audio','other')),
  expected_stored_bytes bigint not null check(expected_stored_bytes>=0),
  multipart_id text,
  expires_at timestamptz not null,
  cleanup_pending boolean not null default false,
  verified_version text
);
create index cloud_upload_expiry on cloud_private.uploads(expires_at) where verified_version is null;
create index cloud_cleanup on cloud_private.uploads(transfer_id) where cleanup_pending;
create table cloud_private.parts (
  transfer_id uuid references cloud_private.uploads(transfer_id) on delete cascade,
  part_no integer check(part_no between 1 and 10000),
  stored_bytes bigint not null check(stored_bytes>0),
  etag text not null check(length(etag)>0),
  primary key(transfer_id,part_no)
);
alter table cloud_private.uploads enable row level security;
alter table cloud_private.parts enable row level security;
revoke all on cloud_private.uploads,cloud_private.parts from public,anon,authenticated,service_role;
grant select on cloud_private.uploads,cloud_private.parts to service_role;
grant update(multipart_id) on cloud_private.uploads to service_role;
grant insert,update(stored_bytes,etag) on cloud_private.parts to service_role;

-- Remove bypass paths for ordinary backend DML. No change to authenticated SELECT.
revoke all on public.cloud_items,public.cloud_objects,public.cloud_transfers from service_role;
grant select on public.cloud_items,public.cloud_objects,public.cloud_transfers to service_role;
grant update(parent_id,name,trashed_at) on public.cloud_items to service_role;

-- These totals describe the ledger, not the provider bill. Sum returns numeric
-- in PostgreSQL. Cast explicitly so overflow fails instead of losing precision.
create view cloud_private.platform_usage as
select (select sum(quota_bytes)::bigint from public.cloud_profiles) as allocated_bytes,
  (select coalesce(sum(size_bytes),0)::bigint from public.cloud_items where kind<>'folder') as committed_bytes,
  (select coalesce(sum(total_bytes),0)::bigint from public.cloud_transfers
    where direction='upload' and status in ('queued','running','paused')) as reserved_bytes,
  (select coalesce(sum(stored_bytes),0)::bigint from public.cloud_objects) as known_object_bytes,
  (select count(*) from public.cloud_objects where stored_bytes is null) as unmeasured_objects,
  (select coalesce(sum(expected_stored_bytes),0)::bigint from cloud_private.uploads s
    join public.cloud_transfers t on t.id=s.transfer_id
    where cleanup_pending or t.status in ('queued','running','paused')) as pending_provider_bytes;
revoke all on cloud_private.platform_usage from public,anon,authenticated,service_role;
grant select on cloud_private.platform_usage to service_role;

create function cloud_private.lock_owner(subject uuid) returns void language plpgsql set search_path='' as $$
begin
  if current_setting('transaction_isolation')<>'read committed' then raise exception 'Use read committed'; end if;
  perform 1 from public.cloud_profiles where user_id=subject for update;
  if not found then raise exception 'Missing profile'; end if;
end $$;

create function cloud_private.create_folder(subject uuid,folder_id uuid,parent uuid,label text)
returns void language plpgsql security definer set search_path='' as $$
begin
  perform cloud_private.lock_owner(subject);
  insert into public.cloud_items(id,owner_id,parent_id,name,kind)
    values(folder_id,subject,parent,label,'folder') on conflict(id) do nothing;
  if not found and not exists(select from public.cloud_items i where i.id=folder_id
      and i.owner_id=subject and i.parent_id is not distinct from parent and i.name=label and i.kind='folder')
    then raise exception 'Folder id conflict'; end if;
end $$;

-- The request UUID is also the immutable transfer id. Return only to the signer.
create function cloud_private.reserve(subject uuid,request uuid,parent uuid,filename text,kind text,
    logical_size bigint,stored_size bigint) returns text
language plpgsql security definer set search_path='' as $$
declare prior cloud_private.uploads; job public.cloud_transfers; u cloud_private.usage; locator text;
begin
  perform cloud_private.lock_owner(subject);
  perform 1 from cloud_private.settings where uploads_enabled for share;
  if not found then raise exception 'Uploads suspended'; end if;
  select * into strict u from cloud_private.usage where user_id=subject;
  if u.over_limit then raise exception 'Quota exceeded'; end if;
  select * into job from public.cloud_transfers where id=request;
  if found then
    select * into strict prior from cloud_private.uploads where transfer_id=request;
    if (subject,parent,filename,kind,logical_size,stored_size) is distinct from
       (job.user_id,prior.parent_id,prior.filename,prior.kind,job.total_bytes,prior.expected_stored_bytes)
      then raise exception 'Request id conflict'; end if;
    if job.status not in ('queued','running') or prior.expires_at<=clock_timestamp()
      then raise exception 'Inactive upload'; end if;
    return prior.object_key;
  end if;
  if logical_size>u.available_bytes or stored_size<logical_size then raise exception 'Quota or size invalid'; end if;
  if parent is not null and not exists(select from public.cloud_items i where i.owner_id=subject and i.id=parent
    and i.kind='folder' and i.trashed_at is null) then raise exception 'Invalid destination'; end if;
  insert into public.cloud_transfers(id,user_id,direction,status,total_bytes)
    values(request,subject,'upload','queued',logical_size);
  insert into cloud_private.uploads(transfer_id,parent_id,filename,kind,expected_stored_bytes,expires_at)
    values(request,parent,filename,kind,stored_size,clock_timestamp()+interval '24 hours')
    returning object_key into locator;
  perform cloud_private.notify_usage(subject);
  return locator;
end $$;

-- Progress is logical bytes from reconciled parts. Terminal failure releases the reservation.
create function cloud_private.progress(subject uuid,request uuid,next_status text,done bigint)
returns void language plpgsql security definer set search_path='' as $$
declare job public.cloud_transfers; deadline timestamptz;
begin
  perform cloud_private.lock_owner(subject);
  select * into strict job from public.cloud_transfers where id=request and user_id=subject and direction='upload';
  select expires_at into strict deadline from cloud_private.uploads where transfer_id=request;
  if next_status not in ('paused','running','cancelled','failed') then raise exception 'Invalid status'; end if;
  if job.status in ('complete','cancelled','failed') then
    if job.status=next_status then return; end if;
    raise exception 'Terminal transfer';
  end if;
  if next_status in ('cancelled','failed') then
    update cloud_private.uploads set cleanup_pending=true where transfer_id=request;
    done:=job.transferred_bytes;
  elsif deadline<=clock_timestamp() then raise exception 'Expired upload';
  end if;
  update public.cloud_transfers set status=next_status,transferred_bytes=done where id=request;
  perform cloud_private.notify_usage(subject);
end $$;

-- Called ONLY by the server after checking provider identity, immutable version,
-- observed length and integrity. False means quarantine and clean up, not retry success.
create function cloud_private.finish(subject uuid,request uuid,locator text,version_id text,
  observed bigint,integrity_ok boolean) returns boolean
language plpgsql security definer set search_path='' as $$
declare job public.cloud_transfers; session cloud_private.uploads;
begin
  perform cloud_private.lock_owner(subject);
  select * into strict job from public.cloud_transfers where user_id=subject and id=request and direction='upload';
  select * into strict session from cloud_private.uploads where transfer_id=request;
  if locator is distinct from session.object_key then raise exception 'Locator mismatch'; end if;
  if job.status='complete' then
    if session.verified_version is distinct from version_id or observed is distinct from session.expected_stored_bytes
       or integrity_ok is not true then raise exception 'Conflicting receipt'; end if;
    return true;
  end if;
  if job.status in ('cancelled','failed') then return false; end if;
  if session.expires_at<=clock_timestamp() or observed is distinct from session.expected_stored_bytes
      or integrity_ok is not true or nullif(btrim(version_id),'') is null
      or (select over_limit from cloud_private.usage where user_id=subject) then
    perform cloud_private.progress(subject,request,'failed',0);
    return false;
  end if;
  if job.status='paused' then raise exception 'Paused upload'; end if;
  insert into public.cloud_items(id,owner_id,parent_id,name,kind,size_bytes)
    values(request,subject,session.parent_id,session.filename,session.kind,job.total_bytes);
  insert into public.cloud_objects(item_id,provider,object_key,b2_version,stored_bytes,verified_at)
    values(request,'b2',locator,version_id,observed,clock_timestamp());
  update cloud_private.uploads set verified_version=version_id where transfer_id=request;
  update public.cloud_transfers set status='complete',transferred_bytes=total_bytes,item_id=request where id=request;
  perform cloud_private.notify_usage(subject);
  return true;
end $$;

-- Step one persists a deletion intent. Step two requires a worker-confirmed
-- absence of the version. The transfer receipt survives deletion for retries.
create function cloud_private.purge(subject uuid,file_id uuid,confirmed_version text default null)
returns boolean language plpgsql security definer set search_path='' as $$
declare obj public.cloud_objects;
begin
  perform cloud_private.lock_owner(subject);
  select o.* into obj from public.cloud_objects o join public.cloud_items i on i.id=o.item_id
    where i.owner_id=subject and i.id=file_id and i.kind<>'folder' for update of i,o;
  if not found then
    return exists(select from cloud_private.uploads s join public.cloud_transfers t on t.id=s.transfer_id
      where t.user_id=subject and t.id=file_id and t.status='complete' and t.item_id is null
        and s.verified_version=confirmed_version);
  end if;
  if obj.provider<>'b2' or obj.b2_version is null then raise exception 'Reconcile legacy mapping'; end if;
  if confirmed_version is null then
    update public.cloud_objects set deleting_at=coalesce(deleting_at,clock_timestamp()) where item_id=file_id;
    return false;
  end if;
  if obj.deleting_at is null or confirmed_version<>obj.b2_version then raise exception 'Invalid deletion receipt'; end if;
  delete from public.cloud_objects where item_id=file_id;
  delete from public.cloud_items where id=file_id;
  perform cloud_private.notify_usage(subject);
  return true;
end $$;

create function cloud_private.cleanup_done(request uuid,locator text) returns void
language sql security definer set search_path='' as $$
  update cloud_private.uploads set cleanup_pending=false where transfer_id=request and object_key=locator
    and cleanup_pending and verified_version is null
$$;
-- Prevent auth cascades from erasing the provider locators before offboarding.
create function cloud_private.before_offboard() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  perform 1 from public.cloud_profiles where user_id=old.id for update;
  if exists(select from public.cloud_items where owner_id=old.id and kind<>'folder')
    or exists(select from public.cloud_transfers t left join cloud_private.uploads u on u.transfer_id=t.id
      where t.user_id=old.id and (u.cleanup_pending or (t.direction='upload' and t.status in ('queued','running','paused'))))
    then raise exception 'Complete storage cleanup first'; end if;
  return old;
end $$;
create trigger cloud_offboard before delete on auth.users for each row execute function cloud_private.before_offboard();

revoke all on all functions in schema cloud_private from public,anon,authenticated;
revoke all on function cloud_private.lock_owner,cloud_private.before_offboard from service_role;
grant execute on function cloud_private.create_folder,cloud_private.reserve,cloud_private.progress,cloud_private.finish,
  cloud_private.purge,cloud_private.cleanup_done to service_role;
commit;
