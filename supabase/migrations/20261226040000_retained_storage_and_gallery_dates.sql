-- Only aggregate the caller's hidden Trash. Keep recovery and cleanup deadlines intact.
create function public.cloud_cleared_trash_bytes() returns bigint
language sql stable security definer set search_path='' as $$
  select coalesce(sum(i.size_bytes),0)::bigint
  from cloud_private.library_purges q
  join public.cloud_items i on i.id=q.item_id and i.owner_id=q.owner_id
  where q.owner_id=(select auth.uid()) and (select cloud_private.session_allowed())
    and i.trashed_at is not null and (q.deleted_at is not null or q.purge_at<=now())
$$;
revoke all on function public.cloud_cleared_trash_bytes() from public, anon, service_role;
grant execute on function public.cloud_cleared_trash_bytes() to authenticated;

-- Update both sort directions before pagination, preserving existing visibility checks.
do $migration$
declare
  original text := pg_get_functiondef('public.cloud_browse(text,uuid,text,text,text,integer,integer,bigint,timestamptz,timestamptz)'::regprocedure);
begin
  if array_length(string_to_array(original,'then i.captured_at end'),1) <> 3 then
    raise exception 'Unexpected cloud_browse ordering';
  end if;
  execute replace(original,'then i.captured_at end','then coalesce(i.captured_at,i.created_at,i.modified_at) end');
end
$migration$;
