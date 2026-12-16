begin;

-- Folders are created transactionally. Each file becomes a separately verified upload.
create function public.cloud_prepare_copy(ids uuid[], destination uuid default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 subject uuid:=auth.uid(); r record; target uuid; parent uuid;
 required_bytes numeric:=0; mapped jsonb:='{}'; jobs jsonb:='[]'; names text[]:='{}';
begin
 if subject is null or not cloud_private.session_allowed() then raise insufficient_privilege; end if;
 if coalesce(cardinality(ids),0) not between 1 and 500 then raise exception 'Invalid selection'; end if;
 perform cloud_private.lock_owner(subject);
 if destination is not null and not exists(select from public.cloud_items
    where owner_id=subject and id=destination and kind='folder' and trashed_at is null)
 then raise exception 'Destination unavailable'; end if;
 if exists(select from unnest(ids) v where not exists(select from public.cloud_items
    where id=v and owner_id=subject and trashed_at is null))
 then raise exception 'Item unavailable'; end if;

 for r in with recursive tree as (
   select id,parent_id,0 depth from public.cloud_items where owner_id=subject and id=any(ids)
   union all select i.id,i.parent_id,t.depth+1 from tree t join public.cloud_items i on i.parent_id=t.id
     where i.owner_id=subject and i.trashed_at is null
 ), selected as (select id,max(depth) depth from tree group by id)
 select i.*,s.depth from selected s join public.cloud_items i on i.id=s.id order by s.depth,i.id loop
   if destination=r.id then raise exception 'Destination is inside the selection'; end if;
   parent:=case when r.depth=0 then destination else (mapped->>r.parent_id::text)::uuid end;
   if r.depth=0 then
     if lower(r.name)=any(names) or exists(select from public.cloud_items i where i.owner_id=subject
         and i.parent_id is not distinct from destination and i.trashed_at is null and lower(i.name)=lower(r.name))
     then raise unique_violation using message='That name already exists here.'; end if;
     names:=array_append(names,lower(r.name));
   end if;
   if r.kind='folder' then
     target:=gen_random_uuid();
     perform cloud_private.create_folder(subject,target,parent,r.name);
     mapped:=mapped||jsonb_build_object(r.id::text,target);
   else
     if not exists(select from public.cloud_objects o join cloud_private.file_envelopes e on e.version_id=o.item_id
       join cloud_private.uploads u on u.transfer_id=e.version_id
       where o.item_id=r.id and o.provider='b2' and o.deleting_at is null
         and o.object_key=u.object_key and o.b2_version=u.verified_version)
     then raise exception 'Source requires verified encrypted storage'; end if;
     required_bytes:=required_bytes+r.size_bytes;
     jobs:=jobs||jsonb_build_array(jsonb_build_object('id',r.id,'parent',parent,'name',r.name,
       'owner',subject,'kind',r.kind,'size',r.size_bytes));
   end if;
 end loop;
 -- A preflight rolls the folder plan back early. The upload reservation is authoritative.
 if required_bytes>0 and not exists(select from cloud_private.usage
     where user_id=subject and available_bytes>=required_bytes)
 then raise exception 'Insufficient storage for this copy'; end if;
 return jobs;
end $$;
revoke all on function public.cloud_prepare_copy from public,anon,service_role;
grant execute on function public.cloud_prepare_copy to authenticated;

-- Keep the original mapping charged until the provider confirms the pinned version is gone.
alter table cloud_private.library_purges add column retry_after timestamptz not null default now();
create function cloud_private.claim_library_purge()
returns table(subject uuid, file_id uuid, locator text, receipt text)
language plpgsql security definer set search_path='' as $$
declare candidate record;
begin
 select q.owner_id,q.item_id into candidate from cloud_private.library_purges q
 join public.cloud_items i on i.id=q.item_id and i.owner_id=q.owner_id
 join cloud_private.file_envelopes e on e.version_id=i.id
 where i.kind<>'folder' and i.trashed_at is not null and q.retry_after<=now()
   and e.last_lease + interval '5 minutes' <= now()
 order by q.retry_after,q.item_id limit 1;
 if not found then return; end if;
 perform cloud_private.lock_owner(candidate.owner_id);
 update cloud_private.library_purges set retry_after=now()+interval '5 minutes'
 where item_id=candidate.item_id and retry_after<=now();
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

create function cloud_private.finish_library_purge(subject uuid,file_id uuid,locator text,receipt text)
returns void language plpgsql security definer set search_path='' as $$
begin
 perform cloud_private.lock_owner(subject);
 if not exists(select from cloud_private.library_purges q join public.cloud_objects o on o.item_id=q.item_id
   where q.owner_id=subject and q.item_id=file_id and o.object_key=locator and o.b2_version=receipt
     and o.deleting_at is not null) then raise exception 'Invalid cleanup receipt'; end if;
 if not cloud_private.purge(subject,file_id,receipt) then raise exception 'Cleanup rejected'; end if;
 -- erase_purged_envelope and enqueue_media_cleanup run with the verified deletion.
 perform cloud_private.queue_library_purge(subject,'{}'::uuid[]);
end $$;
revoke all on function cloud_private.claim_library_purge,cloud_private.finish_library_purge from public,anon,authenticated;
grant execute on function cloud_private.claim_library_purge,cloud_private.finish_library_purge to service_role;
commit;
