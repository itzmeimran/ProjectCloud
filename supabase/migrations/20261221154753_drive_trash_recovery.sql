begin;
-- Every trashed item gets a deadline. Only an explicit removal from Trash
-- sets deleted_at. The signed worker already polls retry_after every minute.
lock table public.cloud_items in share row exclusive mode;
update cloud_private.settings set trash_retention_days=30;
alter table cloud_private.library_purges
  add column deleted_at timestamptz,
  add column purge_at timestamptz;

-- Backfill from the original Trash time, preserving any earlier clear request.
update cloud_private.library_purges q set deleted_at=q.requested_at,
  purge_at=i.trashed_at+interval '720 hours',
  retry_after=greatest(q.retry_after,i.trashed_at+interval '720 hours')
  from public.cloud_items i where i.id=q.item_id and i.owner_id=q.owner_id;
insert into cloud_private.library_purges(item_id,owner_id,requested_at,purge_at,retry_after)
  select id,owner_id,trashed_at,trashed_at+interval '720 hours',trashed_at+interval '720 hours'
  from public.cloud_items where trashed_at is not null on conflict do nothing;
alter table cloud_private.library_purges alter column purge_at set not null,
  add constraint library_minimum_retention check (retry_after >= purge_at);
create index library_purge_due on cloud_private.library_purges(retry_after,item_id);
create index library_purge_owner on cloud_private.library_purges(owner_id,purge_at);

create function cloud_private.schedule_trash() returns trigger
language plpgsql security definer set search_path='' as $$
declare deadline timestamptz;
begin
  if new.trashed_at is null then
    if tg_op='UPDATE' and old.trashed_at is not null then
      delete from cloud_private.library_purges where item_id=new.id;
    end if;
  elsif tg_op='INSERT' or old.trashed_at is null then
    deadline:=new.trashed_at+interval '720 hours';
    insert into cloud_private.library_purges(item_id,owner_id,requested_at,purge_at,retry_after)
      values(new.id,new.owner_id,new.trashed_at,deadline,deadline);
  end if;
  return null;
end $$;
revoke all on function cloud_private.schedule_trash() from public,anon,authenticated,service_role;
create trigger schedule_trash after insert or update of trashed_at on public.cloud_items
  for each row execute function cloud_private.schedule_trash();

-- Hide cleared and expired items even from direct reads and before pagination.
create or replace function cloud_private.pending_library_purge(item_id uuid) returns boolean
language sql stable security definer set search_path='' as $$
  select exists(select from cloud_private.library_purges q
    where q.item_id=$1 and q.owner_id=auth.uid() and (q.deleted_at is not null or q.purge_at<=now())
      and cloud_private.session_allowed())
$$;
create policy retained_trash on public.cloud_items as restrictive for select to authenticated
  using (trashed_at is null or not cloud_private.pending_library_purge(id));

-- Do not cascade a folder removal into a file or a separately retained child.
create or replace function cloud_private.sweep_library_trash(subject uuid) returns void
language plpgsql security definer set search_path='' as $$
begin
  perform cloud_private.lock_owner(subject);
  loop
    delete from public.cloud_items i using cloud_private.library_purges q
      where q.item_id=i.id and q.owner_id=subject and i.owner_id=subject and q.purge_at<=now()
        and i.trashed_at is not null and i.kind='folder'
        and not exists(select from public.cloud_items c where c.owner_id=subject and c.parent_id=i.id)
        and not exists(select from public.cloud_objects o where o.item_id=i.id);
    exit when not found;
  end loop;
end $$;

create or replace function cloud_private.queue_library_purge(subject uuid, roots uuid[]) returns void
language plpgsql set search_path='' as $$
begin
  if cardinality(roots)=0 then
    -- finish_library_purge calls this after the provider confirms removal.
    perform cloud_private.sweep_library_trash(subject);
    return;
  end if;
  if exists(select from public.cloud_items where owner_id=subject and id=any(roots) and trashed_at is null)
    then raise exception 'Trash items first'; end if;
  with recursive tree as (
    select id from public.cloud_items where owner_id=subject and id=any(roots) and trashed_at is not null
    union select c.id from public.cloud_items c join tree t on c.parent_id=t.id
      where c.owner_id=subject and c.trashed_at is not null
  )
  update cloud_private.library_purges q set deleted_at=now() from tree t
    where q.item_id=t.id and q.owner_id=subject and q.deleted_at is null and q.purge_at>now();
end $$;

-- Empty Trash needs no recursive traversal. The deadline never moves.
create or replace function public.cloud_empty_trash() returns void
language plpgsql security definer set search_path='' as $$
declare subject uuid:=auth.uid();
begin
  if subject is null or not cloud_private.session_allowed() then raise insufficient_privilege; end if;
  perform cloud_private.lock_owner(subject);
  update cloud_private.library_purges set deleted_at=now()
    where owner_id=subject and deleted_at is null and purge_at>now();
end $$;

-- The same parent-first restore handles owner and administrator requests.
-- A separately trashed subtree keeps its independent deadline and share barriers.
create function cloud_private.restore_trash(subject uuid, roots uuid[], administrator boolean)
returns void language plpgsql set search_path='' as $$
declare entry record; original text; label text; new_parent uuid; suffix int;
begin
  perform cloud_private.lock_owner(subject);
  for entry in with recursive tree as (
    select id,trash_group,0 depth from public.cloud_items
      where owner_id=subject and id=any(roots) and trashed_at is not null
    union all select c.id,c.trash_group,t.depth+1 from public.cloud_items c join tree t on c.parent_id=t.id
      where c.owner_id=subject and c.trashed_at is not null and c.trash_group=t.trash_group
  ) select id,max(depth) depth from tree group by id order by max(depth),id loop
    if not exists(select from cloud_private.library_purges q where q.item_id=entry.id and q.owner_id=subject
        and q.purge_at>statement_timestamp() and (administrator or q.deleted_at is null))
      or exists(select from public.cloud_objects where item_id=entry.id and deleting_at is not null)
      then raise exception 'Recovery unavailable' using errcode='22023'; end if;
    select i.name,p.id into original,new_parent from public.cloud_items i
      left join public.cloud_items p on p.id=i.parent_id and p.trashed_at is null where i.id=entry.id;
    label:=original; suffix:=0;
    while exists(select from public.cloud_items i where i.owner_id=subject and i.parent_id is not distinct from new_parent
        and i.trashed_at is null and lower(i.name)=lower(label)) loop
      suffix:=suffix+1; label:=left(original,230)||' (restored '||suffix||')';
    end loop;
    update public.cloud_items set name=label,parent_id=new_parent,trashed_at=null,trash_group=null where id=entry.id;
  end loop;
end $$;
revoke all on function cloud_private.restore_trash(uuid,uuid[],boolean) from public,anon,authenticated,service_role;

-- Preserve the deployed owner authorization and all unrelated operations.
do $migration$
declare
  definition text:=replace(pg_get_functiondef('public.cloud_manage(text,uuid[],uuid,text,boolean)'::regprocedure),chr(13),'');
  start_at int:=strpos(definition,'elsif op=''restore'' then');
  end_at int:=strpos(definition,'elsif op=''purge'' then');
begin
  if start_at=0 or end_at<=start_at or strpos(definition,'Permanent deletion already requested')=0
    then raise exception 'Unrecognized drive restore branch'; end if;
  execute overlay(definition placing $branch$elsif op='restore' then
    perform cloud_private.restore_trash(subject,ids,false);
  $branch$ from start_at for end_at-start_at);
end $migration$;

-- The existing worker invokes this on every idle pass. A folder-only account
-- needs a sweep even if there is no physical file to claim.
create or replace function cloud_private.claim_library_purge()
returns table(subject uuid, file_id uuid, locator text, receipt text)
language plpgsql security definer set search_path='' as $$
declare candidate record; folder_owner uuid;
begin
  select q.owner_id,q.item_id into candidate from cloud_private.library_purges q
    join public.cloud_items i on i.id=q.item_id and i.owner_id=q.owner_id
    join cloud_private.file_envelopes e on e.version_id=i.id
    where i.kind<>'folder' and i.trashed_at is not null and q.retry_after<=now() and q.purge_at<=now()
      and e.last_lease+interval '5 minutes'<=now()
    order by q.retry_after,q.item_id limit 1;
  if not found then
    select q.owner_id into folder_owner from cloud_private.library_purges q
      join public.cloud_items i on i.id=q.item_id and i.owner_id=q.owner_id
      where q.retry_after<=now() and i.kind='folder' and i.trashed_at is not null
        and not exists(select from public.cloud_items c where c.owner_id=q.owner_id and c.parent_id=i.id)
        and not exists(select from public.cloud_objects o where o.item_id=i.id)
      order by q.retry_after,q.item_id limit 1;
    if found then perform cloud_private.sweep_library_trash(folder_owner); end if;
    return;
  end if;
  perform cloud_private.lock_owner(candidate.owner_id);
  update cloud_private.library_purges set retry_after=now()+interval '5 minutes'
    where item_id=candidate.item_id and retry_after<=now() and purge_at<=now();
  if not found then return; end if;
  select i.owner_id,i.id,o.object_key,o.b2_version into subject,file_id,locator,receipt
    from public.cloud_items i join public.cloud_objects o on o.item_id=i.id
    join cloud_private.uploads u on u.transfer_id=i.id
    where i.id=candidate.item_id and i.owner_id=candidate.owner_id and i.trashed_at is not null
      and o.provider='b2' and o.verified_at is not null and o.object_key=u.object_key and o.b2_version=u.verified_version;
  if not found then return; end if;
  perform cloud_private.purge(subject,file_id,null);
  return next;
end $$;

-- Add recovery information only to the existing, permission-checked, audited
-- console listing. The grant to read files does not grant recovery access.
do $migration$
declare
  definition text:=replace(pg_get_functiondef('cloud_private.console_request(text,jsonb)'::regprocedure),chr(13),'');
  fields constant text:='select id,name,parent_id,kind,size_bytes,trashed_at from public.cloud_items';
  payload constant text:='else i.size_bytes end)';
  source constant text:='into result from page_items i;';
begin
  if strpos(definition,fields)=0 or strpos(definition,payload)=0 or strpos(definition,source)=0
    then raise exception 'Unrecognized console file listing'; end if;
  definition:=replace(definition,fields,'select id,name,parent_id,kind,size_bytes,trashed_at,trash_group from public.cloud_items');
  definition:=replace(definition,payload,$json$else i.size_bytes end)
        || case when i.trashed_at is null then '{}'::jsonb else jsonb_build_object(
          'trashedAt',i.trashed_at,'trashGroup',i.trash_group,'deletedAt',q.deleted_at,'purgeAt',q.purge_at) end$json$);
  execute replace(definition,source,'into result from page_items i left join cloud_private.library_purges q on q.item_id=i.id and q.owner_id=target;');
end $migration$;

alter table cloud_private.console_actions add column restored_item uuid;
do $migration$
declare
  definition text:=replace(pg_get_functiondef('cloud_private.console_action(text,jsonb)'::regprocedure),chr(13),'');
  allowed constant text:=$sql$operation not in ('create','freeze','block','renew','delete','quota')$sql$;
  prior_check constant text:='if prior.actor<>who or prior.operation<>operation';
  branch constant text:=$sql$if operation='create' then
    if not can_quota$sql$;
begin
  if strpos(definition,allowed)=0 or strpos(definition,prior_check)=0 or strpos(definition,branch)=0
    or strpos(definition,'if not admin.may_manage then')=0 or strpos(definition,'perform cloud_private.console_verify(false);')=0
    then raise exception 'Unrecognized console action checks'; end if;
  definition:=replace(definition,allowed,$sql$operation not in ('create','freeze','block','renew','delete','quota','restore')$sql$);
  definition:=replace(definition,prior_check,prior_check||$sql$
      or (operation='restore' and prior.restored_item is distinct from (params->>'item')::uuid)$sql$);
  execute replace(definition,branch,$sql$if operation='restore' then
    if not admin.may_list_files or target is null or target=who
      or exists(select from cloud_private.console_access where subject=target and state='Deleting')
      then raise insufficient_privilege; end if;
    perform cloud_private.lock_owner(target);
    if not exists(select from public.cloud_items where owner_id=target and id=(params->>'item')::uuid
        and trashed_at is not null and trash_group=(params->>'trashGroup')::uuid)
      then raise invalid_parameter_value; end if;
    perform cloud_private.restore_trash(target,array[(params->>'item')::uuid],true);
    insert into cloud_private.console_actions(request,actor,subject,operation,restored_item)
      values(token,who,target,operation,(params->>'item')::uuid);
    return jsonb_build_object('id',target);
  end if;
  $sql$||branch);
end $migration$;
commit;

