begin;
alter table cloud_private.media_derivatives
  add column wrapped text,
  add column multipart_id text,
  add column lease_until timestamptz not null default now();
alter table cloud_private.media_cleanup
  add column bytes bigint not null default 0,
  add column after_time timestamptz not null default now();
create or replace function cloud_private.enqueue_media_cleanup() returns trigger language plpgsql security definer set search_path='' as $$
begin
  insert into cloud_private.media_cleanup(object_key,provider_version,bytes,after_time)
    values(old.object_key,old.provider_version,coalesce(old.stored_bytes,0),greatest(now(),old.lease_until)+interval '5 minutes') on conflict do nothing;
  return old;
end $$;

create view cloud_private.media_usage as
select coalesce(sum(logical_bytes) filter(where status='ready'),0) as thumbnail_bytes,
  coalesce(sum(stored_bytes-logical_bytes) filter(where status='ready'),0) as encryption_overhead,
  coalesce(sum(stored_bytes) filter(where status='reserved'),0) as reserved_bytes,
  coalesce(sum(stored_bytes),0)+(select coalesce(sum(bytes),0) from cloud_private.media_cleanup) as physical_bytes
from cloud_private.media_derivatives;
revoke all on cloud_private.media_usage from public,anon,authenticated;
grant usage on schema cloud_private to service_role;
grant select,insert,delete on cloud_private.media_derivatives to service_role;
grant update(multipart_id,lease_until,provider_version,status) on cloud_private.media_derivatives to service_role;
grant select,delete on cloud_private.media_cleanup to service_role;
grant select on cloud_private.media_usage to service_role;
create index media_expiry on cloud_private.media_derivatives(created_at) where status='reserved';
create index media_cleanup_due on cloud_private.media_cleanup(after_time);
commit;
