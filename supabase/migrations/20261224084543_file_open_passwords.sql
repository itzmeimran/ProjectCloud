-- A password belongs to the direct recipient grant. Only a particular viewer
-- source is unlocked, never the whole account or the registered-user link.
create table cloud_private.file_passwords (
  owner_id uuid not null, item_id uuid not null, recipient_id uuid not null,
  revision uuid not null default gen_random_uuid() unique,
  password_hash text not null, failures integer not null default 0, retry_after timestamptz,
  primary key(item_id, recipient_id),
  foreign key(owner_id,item_id,recipient_id) references public.cloud_shares(owner_id,item_id,recipient_id) on delete cascade
);
create table cloud_private.password_previews (
  source_id uuid primary key,
  revision uuid not null references cloud_private.file_passwords(revision) on delete cascade,
  valid_until timestamptz not null
);
create index password_preview_revision on cloud_private.password_previews(revision);
alter table cloud_private.file_passwords enable row level security;
alter table cloud_private.password_previews enable row level security;
revoke all on cloud_private.file_passwords, cloud_private.password_previews from public, anon, authenticated, service_role;

create function cloud_private.password_status(resources uuid[])
returns table(item_id uuid,recipient_id uuid,revision uuid)
language sql stable security definer set search_path='' as $$
  select p.item_id,p.recipient_id,p.revision from cloud_private.file_passwords p
  where p.item_id=any(resources) and (p.owner_id=auth.uid() or p.recipient_id=auth.uid())
    and cloud_private.session_allowed()
$$;
create function public.cloud_password_status(resources uuid[])
returns table(item_id uuid,recipient_id uuid,revision uuid)
language sql stable security invoker set search_path='' as $$
  select * from cloud_private.password_status(resources)
$$;

create function cloud_private.save_protected_share(resource uuid, recipients uuid[], permission_level text,
  expiry timestamptz, actions text[], once_only boolean, password_change text, passphrase text)
returns void language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); hashed text;
begin
  if actor is null or not coalesce(cloud_private.session_allowed(),false) or
     password_change is null or password_change not in ('keep','set','remove') then raise insufficient_privilege; end if;
  perform cloud_private.save_file_access(resource,recipients,permission_level,expiry,actions,once_only);
  if password_change='keep' then return; end if;
  if password_change='set' then
    if coalesce(length(btrim(passphrase)),0)<12 or octet_length(passphrase)>72 then
      raise exception 'Use at least 12 characters and no more than 72 bytes.'; end if;
    if not exists(select from public.cloud_items i where i.id=resource and i.owner_id=actor
      and (i.kind in ('image','audio','video') or (i.kind <> 'folder' and (lower(i.mime_type)='application/pdf'
        or (coalesce(i.mime_type,'application/octet-stream')='application/octet-stream' and lower(i.name) like '%.pdf')))))
      then raise exception 'Password protection requires a photo, video, audio file or PDF.'; end if;
    if exists(select from public.cloud_original_limits where item=resource and owner=actor)
      then raise exception 'Allow original previews before setting a password.'; end if;
    hashed:=extensions.crypt(passphrase,extensions.gen_salt('bf',11));
  end if;
  delete from cloud_private.file_passwords where item_id=resource and owner_id=actor and recipient_id=any(recipients);
  if password_change='set' then
    insert into cloud_private.file_passwords(owner_id,item_id,recipient_id,password_hash)
      select distinct actor,resource,r,hashed from unnest(recipients) r;
  end if;
end $$;
create function public.cloud_save_protected_share(resource uuid, recipients uuid[], permission_level text,
  expiry timestamptz, actions text[], once_only boolean, password_change text, passphrase text)
returns void language sql security invoker set search_path='' as $$
  select cloud_private.save_protected_share(resource,recipients,permission_level,expiry,actions,once_only,password_change,passphrase)
$$;

create function cloud_private.unlock_preview(resource uuid, source_id uuid, passphrase text)
returns text language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); p cloud_private.file_passwords;
begin
  if actor is null or source_id is null or not coalesce(cloud_private.session_allowed(),false)
    then raise insufficient_privilege; end if;
  perform pg_advisory_xact_lock(hashtextextended(resource::text,341));
  select * into p from cloud_private.file_passwords where item_id=resource and recipient_id=actor for update;
  if not found or not exists(select from public.cloud_shared_detail(resource))
    or exists(select from public.cloud_single_views where item_id=resource and recipient_id=actor and opened_at is not null)
    then return 'unavailable'; end if;
  if p.retry_after>clock_timestamp() then return 'wait'; end if;
  if passphrase is null or octet_length(passphrase)>72 or
    extensions.crypt(passphrase,p.password_hash) is distinct from p.password_hash then
    update cloud_private.file_passwords set failures=(failures+1)%5,
      retry_after=case when failures>=4 then clock_timestamp()+interval '5 minutes' end where revision=p.revision;
    return case when p.failures>=4 then 'wait' else 'incorrect' end;
  end if;
  update cloud_private.file_passwords set failures=0,retry_after=null where revision=p.revision;
  delete from cloud_private.password_previews where revision=p.revision and valid_until<=now();
  insert into cloud_private.password_previews values(source_id,p.revision,clock_timestamp()+interval '4 hours');
  return 'ok';
end $$;
create function public.cloud_unlock_preview(resource uuid, source_id uuid, passphrase text)
returns text language sql security invoker set search_path='' as $$
  select cloud_private.unlock_preview(resource,source_id,passphrase)
$$;

-- Keep the existing one-view and presence logic behind the password check.
alter function cloud_private.record_shared_read(uuid,uuid,uuid,text) rename to record_authorized_read;
revoke all on function cloud_private.record_authorized_read(uuid,uuid,uuid,text) from public,anon,authenticated,service_role;
create function cloud_private.record_shared_read(subject uuid,owner uuid,resource uuid,purpose text)
returns void language plpgsql security definer set search_path='' as $$
declare preview uuid:=nullif(current_setting('projectcloud.preview_id',true),'')::uuid;
begin
  if exists(select from cloud_private.file_passwords p where p.item_id=resource and p.recipient_id=subject
    and (purpose<>'read' or not exists(select from cloud_private.password_previews s
      where s.revision=p.revision and s.source_id=preview and s.valid_until>clock_timestamp())))
    then raise insufficient_privilege; end if;
  perform cloud_private.record_authorized_read(subject,owner,resource,purpose);
end $$;
revoke all on function cloud_private.record_shared_read(uuid,uuid,uuid,text) from public,anon,authenticated;
grant execute on function cloud_private.record_shared_read(uuid,uuid,uuid,text) to service_role;

create function cloud_private.release_preview(resource uuid, source_id uuid, state text)
returns void language sql security definer set search_path='' as $$
  delete from cloud_private.password_previews s using cloud_private.file_passwords p
    where state='closed' and s.revision=p.revision and p.item_id=resource and p.recipient_id=auth.uid() and s.source_id=$2
$$;

create or replace function public.cloud_view_presence(resource uuid, source_id uuid, state text)
returns void language sql security invoker set search_path='' as $$
  select cloud_private.view_presence(resource,source_id,state);
  select cloud_private.release_preview(resource,source_id,state)
$$;

create or replace function cloud_private.shared_download_allowed(resource uuid)
returns boolean language sql stable security definer set search_path='' as $$
  select not exists(select from public.cloud_original_limits l where l.item=d.item_id and l.owner=d.owner_id)
    and not exists(select from public.cloud_single_views v where v.item_id=d.item_id and v.recipient_id=auth.uid())
    and not exists(select from cloud_private.file_passwords p where p.item_id=d.item_id and p.recipient_id=auth.uid())
  from public.cloud_shared_detail(resource) d where auth.uid() is not null and d.kind<>'folder'
$$;
revoke all on function cloud_private.password_status(uuid[]), public.cloud_password_status(uuid[]),
  cloud_private.save_protected_share(uuid,uuid[],text,timestamptz,text[],boolean,text,text),
  public.cloud_save_protected_share(uuid,uuid[],text,timestamptz,text[],boolean,text,text),
  cloud_private.unlock_preview(uuid,uuid,text),public.cloud_unlock_preview(uuid,uuid,text),
  cloud_private.release_preview(uuid,uuid,text) from public,anon,service_role;
grant execute on function cloud_private.password_status(uuid[]), public.cloud_password_status(uuid[]),
  cloud_private.save_protected_share(uuid,uuid[],text,timestamptz,text[],boolean,text,text),
  public.cloud_save_protected_share(uuid,uuid[],text,timestamptz,text[],boolean,text,text),
  cloud_private.unlock_preview(uuid,uuid,text),public.cloud_unlock_preview(uuid,uuid,text),
  cloud_private.release_preview(uuid,uuid,text) to authenticated;
