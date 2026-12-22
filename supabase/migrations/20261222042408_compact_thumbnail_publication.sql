-- A signed worker reserves replacements at edge 1024, then promotes them
-- to 512 in the transaction that retires the verified predecessor.
grant update(edge) on cloud_private.media_derivatives to service_role;

-- Release abandoned pre-WebP multipart reservations only. The existing trigger
-- charges their bytes until the worker confirms provider cleanup.
delete from cloud_private.media_derivatives d
using public.cloud_items i
where i.id=d.item_id and i.owner_id=d.owner_id and i.kind in ('image','video')
  and d.edge=512 and d.mime='image/png' and d.status='reserved'
  and d.provider_version is null and d.lease_until < now()-interval '12 hours';
