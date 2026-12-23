-- Apply after ProjectCloud's workspace, quota and storage migrations.
begin;
create table cloud_private.vault_keys (
  user_id uuid primary key references public.cloud_profiles(user_id) on delete restrict,
  envelope text not null check(octet_length(envelope) between 100 and 2048)
);
create table cloud_private.vault_files (
  user_id uuid not null references cloud_private.vault_keys(user_id),
  id uuid not null,
  header text not null check(octet_length(header) between 40 and 4096),
  bytes bigint not null check(bytes between 56 and 2684354560000),
  upload_id text,
  receipt text,
  deleted boolean not null default false,
  primary key(user_id,id)
);
alter table cloud_private.vault_keys enable row level security;
alter table cloud_private.vault_files enable row level security;
revoke all on cloud_private.vault_keys,cloud_private.vault_files from public,anon,authenticated,service_role;
grant select,insert,update(envelope) on cloud_private.vault_keys to service_role;
grant select,insert,update(upload_id,receipt,deleted) on cloud_private.vault_files to service_role;

create or replace view cloud_private.usage as
select p.user_id,p.display_name,p.quota_bytes,f.committed_bytes,r.reserved_bytes,
  greatest(0::bigint,p.quota_bytes-f.committed_bytes-r.reserved_bytes) as available_bytes,
  case when p.quota_bytes=0 then null
       else round(100.0*(f.committed_bytes::numeric+r.reserved_bytes)/p.quota_bytes,2) end as utilization_pct,
  f.committed_bytes::numeric+r.reserved_bytes > p.quota_bytes as over_limit
from public.cloud_profiles p
cross join lateral (select (coalesce(sum(size_bytes),0) + coalesce((
  select sum(bytes) from cloud_private.vault_files where user_id=p.user_id and receipt is not null and not deleted
),0))::bigint as committed_bytes from public.cloud_items where owner_id=p.user_id and kind<>'folder') f
cross join lateral (select (coalesce(sum(total_bytes),0) + coalesce((
  select sum(bytes) from cloud_private.vault_files where user_id=p.user_id and receipt is null and not deleted
),0))::bigint as reserved_bytes from public.cloud_transfers where user_id=p.user_id and direction='upload'
    and status in ('queued','running','paused')) r;

-- Serialize with ordinary reservations under the same owner lock.
create function cloud_private.reserve_vault(subject uuid, item uuid, metadata text, amount bigint)
returns void language plpgsql security definer set search_path='' as $$
begin
  perform cloud_private.lock_owner(subject);
  perform 1 from cloud_private.settings where uploads_enabled for share;
  if not found then raise exception 'Uploads paused'; end if;
  if exists(select from cloud_private.vault_files where user_id=subject and id=item) then
    if not exists(select from cloud_private.vault_files where user_id=subject and id=item
      and header=metadata and bytes=amount and not deleted) then raise exception 'Vault conflict'; end if;
    return;
  end if;
  if amount > (select available_bytes from cloud_private.usage where user_id=subject)
    then raise exception 'Vault quota'; end if;
  insert into cloud_private.vault_files(user_id,id,header,bytes) values(subject,item,metadata,amount);
  perform cloud_private.notify_usage(subject);
end $$;
revoke all on function cloud_private.reserve_vault from public,anon,authenticated;
grant execute on function cloud_private.reserve_vault to service_role;
commit;
