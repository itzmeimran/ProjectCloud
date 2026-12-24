create function cloud_private.live_photos() returns table(id uuid,name text,digest text,bytes bigint,created timestamptz)
language sql stable security invoker set search_path='' as $$
 with recursive hidden(id) as (
   select i.id from public.cloud_items i where i.owner_id=(select auth.uid()) and i.trashed_at is not null
   union select i.id from public.cloud_items i join hidden h on i.parent_id=h.id where i.owner_id=(select auth.uid())
 )
 select i.id,i.name,e.source_sha256,i.size_bytes,i.created_at from public.cloud_items i
 join cloud_private.file_envelopes e on e.version_id=i.id
 join public.cloud_objects o on o.item_id=i.id and o.verified_at is not null and o.deleting_at is null
 where i.owner_id=(select auth.uid()) and i.kind='image' and not exists(select from hidden where hidden.id=i.id)
$$;
revoke all on function cloud_private.live_photos() from public,anon,authenticated;

create function public.cloud_photo_matches(hashes text[]) returns jsonb
language sql stable security definer set search_path='' as $$
 select coalesce(jsonb_agg(jsonb_build_object('position',pos,'name',name,'id',id)),'[]'::jsonb)
 from (select distinct on (q.pos) q.pos,p.name,p.id from unnest(hashes[1:500]) with ordinality q(hash,pos)
 join cloud_private.live_photos() p on p.digest=q.hash
 where (select cloud_private.session_allowed()) order by q.pos,p.created,p.id) m
$$;

create function public.cloud_photo_duplicates(remove_ids uuid[] default null) returns jsonb
language plpgsql security definer set search_path='' as $$
declare extras uuid[]; start_at int;
begin
 if auth.uid() is null or not cloud_private.session_allowed() then raise insufficient_privilege; end if;
 if remove_ids is not null then perform cloud_private.lock_owner(auth.uid()); end if;
 select coalesce(array_agg(id order by id),'{}') into extras from (
   select id,row_number() over(partition by digest,bytes order by created,id) as rank
   from cloud_private.live_photos()
 ) ranked where rank>1;
 if remove_ids is null then return to_jsonb(extras); end if;
 if cardinality(remove_ids)=0 or array_position(remove_ids,null) is not null or not (remove_ids <@ extras)
 then raise exception 'Photos changed. Refresh and review again.'; end if;
 for start_at in 1..cardinality(remove_ids) by 500 loop
   perform public.cloud_manage('trash',remove_ids[start_at:start_at+499]);
 end loop;
 return to_jsonb(cardinality(remove_ids));
end $$;
revoke all on function public.cloud_photo_matches(text[]),public.cloud_photo_duplicates(uuid[]) from public,anon;
grant execute on function public.cloud_photo_matches(text[]),public.cloud_photo_duplicates(uuid[]) to authenticated;
