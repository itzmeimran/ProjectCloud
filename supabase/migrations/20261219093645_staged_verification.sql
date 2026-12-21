-- Upload protocol is fixed at reservation. Legacy transfers keep their original path.
create table cloud_private.staged_uploads (
  transfer_id uuid primary key references cloud_private.uploads(transfer_id) on delete cascade,
  checked_parts integer not null default 0,
  hash_state integer[], digest text, mime text
);
create table cloud_private.staged_parts (
  transfer_id uuid not null references cloud_private.staged_uploads on delete cascade,
  part_no integer not null check(part_no between 1 and 10000),
  temp_key text not null unique,
  lease_until timestamptz not null,
  source_version text, copied_etag text,
  primary key (transfer_id,part_no)
);
alter table cloud_private.staged_uploads enable row level security;
alter table cloud_private.staged_parts enable row level security;
revoke all on cloud_private.staged_uploads,cloud_private.staged_parts from public,anon,authenticated;
grant select,insert,update,delete on cloud_private.staged_uploads,cloud_private.staged_parts to service_role;
create extension if not exists pg_cron;
create extension if not exists pg_net;
create table cloud_private.staged_cleanup_auth (
  singleton boolean primary key default true check(singleton),
  token text not null default encode(extensions.gen_random_bytes(32),'hex')
);
alter table cloud_private.staged_cleanup_auth enable row level security;
revoke all on cloud_private.staged_cleanup_auth from public,anon,authenticated;
grant select on cloud_private.staged_cleanup_auth to service_role;
insert into cloud_private.staged_cleanup_auth(singleton) values(true);
select cron.schedule('cloudspace-staged-part-cleanup','* * * * *',$job$
  select net.http_post(
    url:='https://eoneamhdbajbgvetxdav.supabase.co/functions/v1/cloud-storage',
    headers:=jsonb_build_object('authorization','Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImVvbmVhbWhkYmFqYmd2ZXR4ZGF2Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTczMzY2MDksImV4cCI6MjExMjkxMjYwOX0.3irBOyIlCZt1bB2yA1u_i4SDNjSgL5LA_sBS-2hwIBo','content-type','application/json','x-staged-cleanup',token),
    body:='{}'::jsonb,timeout_milliseconds:=55000)
  from cloud_private.staged_cleanup_auth
  where exists(select 1 from cloud_private.staged_parts p join public.cloud_transfers t on t.id=p.transfer_id
    join cloud_private.uploads u on u.transfer_id=t.id where p.lease_until<now() and
    (t.status in ('complete','failed','cancelled') or u.expires_at<now()));
$job$);
