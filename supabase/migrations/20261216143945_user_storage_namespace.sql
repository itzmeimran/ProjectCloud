begin;

-- reserve() has already locked the owner and created the transfer in this transaction.
-- Existing reservations, including interrupted uploads, retain their original locator.
create function cloud_private.assign_upload_locator() returns trigger
language plpgsql set search_path = '' as $$
declare transfer_owner uuid;
begin
  select t.user_id into strict transfer_owner
    from public.cloud_transfers t where t.id = new.transfer_id and t.direction = 'upload';
  if new.filename <> btrim(new.filename) or new.filename in ('.','..') or
      strpos(new.filename,'/') > 0 or strpos(new.filename,chr(92)) > 0 then
    raise exception 'Invalid filename';
  end if;
  if exists(select from public.cloud_items i where i.owner_id = transfer_owner
      and i.parent_id is not distinct from new.parent_id and i.trashed_at is null
      and lower(i.name) = lower(new.filename)) then
    raise unique_violation using message = 'Filename already exists';
  end if;
  new.object_key := 'users/' || transfer_owner::text || '/objects/' || new.transfer_id::text;
  return new;
end $$;

revoke all on function cloud_private.assign_upload_locator() from public, anon, authenticated;
alter table cloud_private.uploads alter column object_key drop default;
create trigger assign_upload_locator before insert on cloud_private.uploads
  for each row execute function cloud_private.assign_upload_locator();
create or replace function cloud_private.finish(subject uuid,request uuid,locator text,version_id text,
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
  -- The destination can change between reservation and the verifier receipt.
  if session.parent_id is not null and not exists(select from public.cloud_items
      where id=session.parent_id and owner_id=subject and kind='folder' and trashed_at is null) then
    perform cloud_private.progress(subject,request,'failed',0);
    return false;
  end if;
  insert into public.cloud_items(id,owner_id,parent_id,name,kind,size_bytes)
    values(request,subject,session.parent_id,session.filename,session.kind,job.total_bytes)
    on conflict (owner_id,parent_id,(lower(name))) where trashed_at is null do nothing;
  if not found then
    perform cloud_private.progress(subject,request,'failed',0);
    return false;
  end if;
  insert into public.cloud_objects(item_id,provider,object_key,b2_version,stored_bytes,verified_at)
    values(request,'b2',locator,version_id,observed,clock_timestamp());
  update cloud_private.uploads set verified_version=version_id where transfer_id=request;
  update public.cloud_transfers set status='complete',transferred_bytes=total_bytes,item_id=request where id=request;
  perform cloud_private.notify_usage(subject);
  return true;
end $$;

commit;
