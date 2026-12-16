begin;
create schema if not exists cloud_private;

create table cloud_private.media_derivatives (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null,
  item_id uuid not null,
  source_version text not null,
  edge integer not null check (edge in (128,256,512,1024,2048)),
  status text not null default 'reserved' check (status in ('reserved','ready','failed')),
  created_at timestamptz not null default now(),
  format_version integer not null default 1 check (format_version > 0),
  object_key text generated always as ('users/' || owner_id::text || '/thumbnails/' || id::text || '.enc') stored,
  provider_version text,
  encryption_ref text,
  wrapped text,
  multipart_id text,
  lease_until timestamptz not null default now(),
  mime text,
  width integer check(width between 1 and edge),
  height integer check(height between 1 and edge),
  logical_bytes bigint check(logical_bytes > 0),
  stored_bytes bigint check(stored_bytes >= logical_bytes),
  check (status <> 'ready' or (width is not null and height is not null and mime is not null and
      provider_version is not null and encryption_ref is not null and logical_bytes is not null and stored_bytes is not null)),
  unique(owner_id,item_id,source_version,edge),
  foreign key(owner_id,item_id) references public.cloud_items(owner_id,id) on delete cascade
);
create table cloud_private.media_cleanup (
  object_key text primary key,
  provider_version text,
  bytes bigint not null default 0,
  after_time timestamptz not null default now(),
  queued_at timestamptz not null default now()
);
create function cloud_private.enqueue_media_cleanup() returns trigger language plpgsql security definer set search_path='' as $$
begin
  insert into cloud_private.media_cleanup(object_key,provider_version,bytes,after_time)
    values(old.object_key,old.provider_version,coalesce(old.stored_bytes,0),greatest(now(),old.lease_until)+interval '5 minutes') on conflict do nothing;
  return old;
end $$;
create trigger media_cleanup after delete on cloud_private.media_derivatives
  for each row execute function cloud_private.enqueue_media_cleanup();
alter table cloud_private.media_derivatives enable row level security;
alter table cloud_private.media_cleanup enable row level security;
revoke all on cloud_private.media_derivatives,cloud_private.media_cleanup from public,anon,authenticated,service_role;
revoke all on function cloud_private.enqueue_media_cleanup() from public,anon,authenticated,service_role;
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
