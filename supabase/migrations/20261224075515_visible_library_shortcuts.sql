-- Quick access and search need one coherent, account-scoped view of a batch.
-- Walk only the requested paths. A hidden or missing ancestor cannot reach a root.
create function public.cloud_visible_entries(file_ids uuid[])
returns table(item jsonb, favorite boolean)
language sql stable security invoker set search_path='' as $$
  with recursive requested as (
    select i.id,i.owner_id,i.parent_id,i.name,i.kind,i.size_bytes,i.mime_type,
      i.created_at,i.captured_at,i.modified_at,i.trashed_at
    from public.cloud_items i
    where i.owner_id=(select auth.uid()) and i.id=any(file_ids[1:100]) and i.trashed_at is null
  ), ancestors(subject,parent_id) as (
    select r.id,r.parent_id from requested r
    union
    select a.subject,p.parent_id from ancestors a
    join public.cloud_items p on p.id=a.parent_id
      and p.owner_id=(select auth.uid()) and p.trashed_at is null
  )
  select to_jsonb(r),coalesce(s.favorite,false) from requested r
  join ancestors a on a.subject=r.id and a.parent_id is null
  left join public.cloud_item_state s on s.user_id=r.owner_id and s.item_id=r.id
$$;
revoke all on function public.cloud_visible_entries(uuid[]) from public,anon;
grant execute on function public.cloud_visible_entries(uuid[]) to authenticated;
