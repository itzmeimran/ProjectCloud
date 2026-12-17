begin;

create or replace function cloud_private.assign_upload_locator() returns trigger
language plpgsql set search_path = '' as $$
declare transfer_owner uuid; parent_path text;
begin
  select t.user_id into strict transfer_owner
    from public.cloud_transfers t where t.id = new.transfer_id and t.direction = 'upload';
  if new.filename <> btrim(new.filename) or new.filename in ('.','..','.bzEmpty') or new.filename ~ '[[:cntrl:]]' or (new.parent_id is null and lower(new.filename)='.projectcloud') or
      strpos(new.filename,'/') > 0 or strpos(new.filename,chr(92)) > 0 then
    raise exception 'Invalid filename';
  end if;
  if exists(select from public.cloud_items i where i.owner_id = transfer_owner
      and i.parent_id is not distinct from new.parent_id and i.trashed_at is null
      and lower(i.name) = lower(new.filename)) then
    raise unique_violation using message = 'Filename already exists';
  end if;
  if new.parent_id is not null then
    select left(destination,-length('/.bzEmpty')) into strict parent_path from cloud_private.bucket_paths
      where id=new.parent_id and owner_id=transfer_owner and kind='folder' and destination is not null;
  end if;
  if octet_length(coalesce(parent_path,transfer_owner::text)||'/'||new.filename)>1024 then
    raise exception 'Folder path exceeds 1024 bytes';
  end if;
  new.object_key := transfer_owner::text || '/.projectcloud/uploads/' || new.transfer_id::text;
  return new;
end $$;

alter table cloud_private.media_derivatives alter column object_key drop expression;
create function cloud_private.thumbnail_locator() returns trigger language plpgsql set search_path='' as $$
begin
  new.object_key:=new.owner_id::text||'/.projectcloud/thumbnails/'||new.id::text||'.enc';
  return new;
end $$;
create trigger thumbnail_locator before insert on cloud_private.media_derivatives
  for each row execute function cloud_private.thumbnail_locator();
-- The upload key stays unique throughout multipart upload and verification. Only a
-- verified immutable version is published at a user-chosen (and reusable) path.
alter table public.cloud_objects drop constraint cloud_objects_provider_object_key_key;
create unique index cloud_object_receipt on public.cloud_objects(provider,object_key,b2_version);
alter table cloud_private.uploads drop constraint uploads_object_key_key;
create unique index cloud_pending_upload_key on cloud_private.uploads(object_key) where verified_version is null;

create table cloud_private.folder_markers (
  item_id uuid primary key, owner_id uuid not null, object_key text not null, receipt text not null
);
create table cloud_private.path_jobs (
  id uuid primary key default gen_random_uuid(), owner_id uuid not null, item_id uuid unique not null,
  kind text not null, source text, receipt text, destination text unique, bytes bigint not null,
  retry_after timestamptz not null default now()
);
create table cloud_private.retired_versions (
  object_key text not null, receipt text not null, after_time timestamptz not null default now()+interval '5 minutes',
  primary key(object_key,receipt)
);
create view cloud_private.bucket_paths as
with recursive tree as (
  select id,owner_id,kind,owner_id::text||'/'||name as path,trashed_at is not null as trashed
    from public.cloud_items where parent_id is null
  union all
  select c.id,c.owner_id,c.kind,p.path||'/'||c.name,p.trashed or c.trashed_at is not null
    from tree p join public.cloud_items c on c.parent_id=p.id and c.owner_id=p.owner_id
) select id,owner_id,kind,case when kind='folder' then
    case when not trashed then path||'/.bzEmpty' end
  when trashed then owner_id::text||'/.projectcloud/trash/'||id::text else path end as destination
from tree;

do $$
begin
  if exists(select from public.cloud_items where name='.bzEmpty' or name ~ '[[:cntrl:]]'
      or (parent_id is null and lower(name)='.projectcloud'))
    or exists(select from cloud_private.bucket_paths where octet_length(destination)>1024)
    then raise exception 'Resolve incompatible existing bucket paths before migration'; end if;
end $$;

-- Check the whole affected subtree, including when just an ancestor changes.
create function cloud_private.check_bucket_path() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if (new.parent_id is null and lower(new.name)='.projectcloud') or new.name='.bzEmpty' or new.name ~ '[[:cntrl:]]' then raise exception 'Unsupported storage name'; end if;
  if exists(with recursive children(id) as (
    select new.id union all select c.id from children p join public.cloud_items c on c.parent_id=p.id
  ) select from children c join cloud_private.bucket_paths b on b.id=c.id where octet_length(b.destination)>1024)
    then raise exception 'Folder path exceeds 1024 bytes'; end if;
  return null;
end $$;
create trigger check_bucket_path after insert or update of name,parent_id,trashed_at on public.cloud_items
  for each row execute function cloud_private.check_bucket_path();

create view cloud_private.path_changes as
select i.owner_id,i.id as item_id,'file'::text as kind,o.object_key as source,o.b2_version as receipt,
       i.destination,o.stored_bytes as bytes
from cloud_private.bucket_paths i join public.cloud_objects o on o.item_id=i.id
where o.provider='b2' and o.b2_version is not null and o.stored_bytes is not null and o.deleting_at is null
  and o.object_key<>i.destination
union all
select coalesce(p.owner_id,m.owner_id),coalesce(p.id,m.item_id),'folder',m.object_key,m.receipt,p.destination,0
from (select * from cloud_private.bucket_paths where kind='folder') p
full join cloud_private.folder_markers m on m.item_id=p.id
where m.object_key is distinct from p.destination
union all
select owner_id,id,'thumbnail',object_key,provider_version,
  owner_id::text||'/.projectcloud/thumbnails/'||id::text||'.enc',stored_bytes
from cloud_private.media_derivatives where status='ready' and object_key like 'users/%';

-- A persisted intent survives a crash between the B2 copy and the SQL commit.
create function cloud_private.queue_path_change() returns boolean
language plpgsql security definer set search_path='' as $$
begin
  insert into cloud_private.path_jobs(owner_id,item_id,kind,source,receipt,destination,bytes)
  select c.* from cloud_private.path_changes c where not exists(
    select from cloud_private.path_jobs j where j.item_id=c.item_id or j.destination=c.destination)
    order by c.item_id limit 1 on conflict do nothing;
  return found;
end $$;

create function cloud_private.publish_path(job uuid, copied text) returns void
language plpgsql security definer set search_path='' as $$
declare j cloud_private.path_jobs; published boolean;
begin
  select * into strict j from cloud_private.path_jobs where id=job for update;
  if (j.destination is null) <> (copied is null) then raise exception 'Invalid copy receipt'; end if;
  if j.kind='folder' then
    delete from cloud_private.folder_markers where item_id=j.item_id;
    if copied is not null then
      insert into cloud_private.folder_markers values(j.item_id,j.owner_id,j.destination,copied);
    end if;
    published:=true;
  elsif j.kind='thumbnail' then
    update cloud_private.media_derivatives set object_key=j.destination,provider_version=copied
      where id=j.item_id and object_key=j.source and provider_version=j.receipt;
    published:=found;
  else
    update public.cloud_objects set object_key=j.destination,b2_version=copied
      where item_id=j.item_id and object_key=j.source and b2_version=j.receipt and deleting_at is null;
    published:=found;
    if published then
      update cloud_private.uploads set object_key=j.destination,verified_version=copied
        where transfer_id=j.item_id and object_key=j.source and verified_version=j.receipt;
      update cloud_private.file_envelopes set candidate_version=copied where version_id=j.item_id;
      update cloud_private.media_derivatives set source_version=copied
        where item_id=j.item_id and source_version=j.receipt;
    end if;
  end if;
  if published and j.receipt is not null then
    insert into cloud_private.retired_versions(object_key,receipt) values(j.source,j.receipt) on conflict do nothing;
  elsif not published and copied is not null then
    insert into cloud_private.retired_versions(object_key,receipt) values(j.destination,copied) on conflict do nothing;
  end if;
  delete from cloud_private.path_jobs where id=job;
end $$;
revoke all on cloud_private.folder_markers,cloud_private.path_jobs,cloud_private.retired_versions,
  cloud_private.bucket_paths,cloud_private.path_changes from public,anon,authenticated;
revoke all on function cloud_private.thumbnail_locator(),cloud_private.check_bucket_path(),cloud_private.queue_path_change(),cloud_private.publish_path(uuid,text)
  from public,anon,authenticated;
grant execute on function cloud_private.queue_path_change(),cloud_private.publish_path(uuid,text) to service_role;
grant select,update(retry_after),delete on cloud_private.path_jobs to service_role;
grant select,delete on cloud_private.retired_versions to service_role;
commit;


