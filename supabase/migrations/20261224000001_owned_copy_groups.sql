begin;
-- Only the current owner's item IDs leave the function. Never return source hashes.
create function public.cloud_copy_groups() returns jsonb
language sql stable security definer set search_path='' as $$
  select coalesce(jsonb_agg(g.ids),'[]'::jsonb) from (
    select array_agg(i.id order by i.created_at,i.id) ids
    from public.cloud_items i join cloud_private.file_envelopes e on e.version_id=i.id
    where (select cloud_private.session_allowed()) and i.owner_id=(select auth.uid()) and i.trashed_at is null
    group by e.source_sha256,i.size_bytes having count(*)>1
  ) g;
$$;
revoke all on function public.cloud_copy_groups() from public,anon;
grant execute on function public.cloud_copy_groups() to authenticated;
commit;
