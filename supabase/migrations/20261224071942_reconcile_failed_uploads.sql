-- Only return a disposition per input, never another file's fingerprint or metadata.
create function public.cloud_check_failed_uploads(items jsonb) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare subject uuid:=auth.uid(); result jsonb;
begin
 if subject is null or not cloud_private.session_allowed() then raise insufficient_privilege; end if;
 if jsonb_typeof(items) is distinct from 'array' or jsonb_array_length(items)>500 then raise exception 'Invalid batch'; end if;
 with recursive hidden(id) as (
   select id from public.cloud_items where owner_id=subject and trashed_at is not null
   union select c.id from public.cloud_items c join hidden h on h.id=c.parent_id where c.owner_id=subject
 ), live as materialized (
   select i.id,i.kind,i.parent_id,lower(i.name) as name,e.source_sha256 as digest,o.verified_at
   from public.cloud_items i left join cloud_private.file_envelopes e on e.version_id=i.id
   left join public.cloud_objects o on o.item_id=i.id and o.deleting_at is null
   where i.owner_id=subject and not exists(select from hidden h where h.id=i.id)
 ), inputs as (
   select pos,(j->>'version')::uuid as id,(j->>'parent')::uuid as parent,
     lower(j->>'name') as name,j->>'digest' as digest
   from jsonb_array_elements(items) with ordinality as a(j,pos)
 ), matches as (
   select distinct digest from live where verified_at is not null and digest is not null
 )
 select coalesce(jsonb_agg(case
   when h.id is not null or exact.verified_at is not null or m.digest is not null then 'resolved'
   when q.parent is not null and folder.id is null then 'destination'
   when conflict.id is not null then 'conflict'
   else 'retry' end order by q.pos),'[]'::jsonb) into result
 from inputs q left join hidden h on h.id=q.id
 left join live exact on exact.id=q.id
 left join matches m on m.digest=q.digest
 left join live folder on folder.id=q.parent and folder.kind='folder'
 left join live conflict on conflict.parent_id is not distinct from q.parent and conflict.name=q.name;
 return result;
end $$;
revoke all on function public.cloud_check_failed_uploads(jsonb) from public,anon,service_role;
grant execute on function public.cloud_check_failed_uploads(jsonb) to authenticated;
