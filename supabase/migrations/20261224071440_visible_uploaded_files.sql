create function public.cloud_missing_uploads(file_ids uuid[]) returns jsonb
language sql stable security invoker set search_path='' as $$
 with recursive hidden(id) as (
   select id from public.cloud_items where owner_id=(select auth.uid()) and trashed_at is not null
   union select i.id from public.cloud_items i join hidden h on i.parent_id=h.id where i.owner_id=(select auth.uid())
 )
 select coalesce(jsonb_agg(f.id),'[]'::jsonb) from unnest(file_ids) f(id)
 where not exists(select from public.cloud_items i where i.id=f.id and i.owner_id=(select auth.uid())
   and not exists(select from hidden h where h.id=i.id))
$$;
revoke all on function public.cloud_missing_uploads(uuid[]) from public,anon;
grant execute on function public.cloud_missing_uploads(uuid[]) to authenticated;
