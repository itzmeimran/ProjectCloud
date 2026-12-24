create function cloud_private.shared_download_allowed(resource uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select not exists (
    select 1 from public.cloud_original_limits l
    where l.item = d.item_id and l.owner = d.owner_id
  )
  from public.cloud_shared_detail(resource) d
  where auth.uid() is not null and d.kind <> 'folder'
$$;
revoke all on function cloud_private.shared_download_allowed(uuid) from public, anon, service_role;
grant execute on function cloud_private.shared_download_allowed(uuid) to authenticated;

create function public.cloud_shared_download_allowed(resource uuid)
returns boolean language sql stable security invoker set search_path = '' as $$
  select cloud_private.shared_download_allowed(resource)
$$;
revoke all on function public.cloud_shared_download_allowed(uuid) from public, anon, service_role;
grant execute on function public.cloud_shared_download_allowed(uuid) to authenticated;
