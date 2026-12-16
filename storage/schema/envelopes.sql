-- Integration proposal. Apply after verified_storage; coordinate numbering with the Auth session.
begin;
create table cloud_private.file_envelopes (
 version_id uuid primary key references cloud_private.uploads(transfer_id),
 format smallint not null default 1 check(format=1),
 part_size integer not null check(part_size between 5242880 and 268435456),
 segment integer not null check(segment in (65536,1048576)),
 key_id text not null, wrapped text not null check(octet_length(decode(wrapped,'base64'))=40),
 source_sha256 text not null check(source_sha256 ~ '^[0-9a-f]{64}$'),
 candidate_version text,
 last_lease timestamptz not null default now()
);
alter table cloud_private.file_envelopes enable row level security;
revoke all on cloud_private.file_envelopes from public,anon,authenticated,service_role;
grant select,insert,update(candidate_version,last_lease,key_id,wrapped) on cloud_private.file_envelopes to service_role;
grant select(uploads_enabled) on cloud_private.settings to service_role;
grant select(user_id,over_limit) on cloud_private.usage to service_role;
commit;

