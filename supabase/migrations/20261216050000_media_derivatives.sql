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
  queued_at timestamptz not null default now()
);
create function cloud_private.enqueue_media_cleanup() returns trigger language plpgsql security definer set search_path='' as $$
begin
  insert into cloud_private.media_cleanup(object_key,provider_version) values(old.object_key,old.provider_version) on conflict do nothing;
  return old;
end $$;
create trigger media_cleanup after delete on cloud_private.media_derivatives
  for each row execute function cloud_private.enqueue_media_cleanup();
alter table cloud_private.media_derivatives enable row level security;
alter table cloud_private.media_cleanup enable row level security;
revoke all on cloud_private.media_derivatives,cloud_private.media_cleanup from public,anon,authenticated,service_role;
revoke all on function cloud_private.enqueue_media_cleanup() from public,anon,authenticated,service_role;
commit;


