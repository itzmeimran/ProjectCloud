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
alter table cloud_private.file_envelopes add column next_check timestamptz not null default now();
grant update(next_check) on cloud_private.file_envelopes to service_role;

create table cloud_private.worker_requests (
  nonce uuid primary key, used_at timestamptz not null default now()
);
alter table cloud_private.worker_requests enable row level security;
revoke all on cloud_private.worker_requests from public,anon,authenticated,service_role;
grant insert,select,delete on cloud_private.worker_requests to service_role;

create table cloud_private.content_reviewers (
  actor uuid primary key references auth.users on delete cascade,
  can_approve boolean not null default false
);
create table cloud_private.content_access_events (
  event_id uuid primary key default gen_random_uuid(),
  request_id uuid not null,
  actor uuid not null,
  version_id uuid not null,
  provider_version text not null,
  reason text not null check (length(btrim(reason)) between 10 and 500),
  action text not null check(action in ('request','approve','redeem','success','failure')),
  happened_at timestamptz not null default clock_timestamp(),
  unique(request_id,action)
);
alter table cloud_private.content_reviewers enable row level security;
alter table cloud_private.content_access_events enable row level security;
revoke all on cloud_private.content_reviewers,cloud_private.content_access_events from public,anon,authenticated,service_role;

-- A case is a single immutable object version. Neither role is assigned on deployment.
create function public.cloud_content_review(operation text, ticket uuid, item uuid, justification text)
returns void language plpgsql security definer set search_path='' as $$
declare
  reviewer uuid:=auth.uid();
  approval boolean;
  provider_id text;
begin
  if reviewer is null or not cloud_private.session_allowed() or auth.jwt()->>'aal' is distinct from 'aal2'
    or not cloud_private.recent_method('totp') then raise insufficient_privilege; end if;
  select can_approve into strict approval from cloud_private.content_reviewers where actor=reviewer;
  select b2_version into strict provider_id from public.cloud_objects
    where item_id=item and deleting_at is null and verified_at is not null;
  if operation='approve' then
    if not approval or not exists(select from cloud_private.content_access_events e
      where request_id=ticket and action='request' and e.actor<>reviewer and version_id=item
      and provider_version=provider_id and happened_at>now()-interval '5 minutes')
      then raise insufficient_privilege; end if;
  elsif operation is distinct from 'request' or approval then raise insufficient_privilege;
  end if;
  insert into cloud_private.content_access_events(request_id,actor,version_id,provider_version,reason,action)
    values(ticket,reviewer,item,provider_id,justification,operation);
end $$;
revoke all on function public.cloud_content_review from public,anon,service_role;
grant execute on function public.cloud_content_review to authenticated;

create function cloud_private.redeem_review(reviewer uuid,ticket uuid,item uuid,provider_id text)
returns void language plpgsql security definer set search_path='' as $$
begin
  insert into cloud_private.content_access_events(request_id,actor,version_id,provider_version,reason,action)
  select ticket,reviewer,item,provider_id,r.reason,'redeem'
  from cloud_private.content_access_events r
  join cloud_private.content_access_events a using(request_id,version_id,provider_version)
  join cloud_private.content_reviewers u on u.actor=r.actor and not u.can_approve
  join cloud_private.content_reviewers v on v.actor=a.actor and v.can_approve
  where r.request_id=ticket and r.actor=reviewer and r.action='request' and a.action='approve'
    and r.version_id=item and r.provider_version=provider_id
    and r.happened_at>now()-interval '5 minutes' and a.happened_at>now()-interval '90 seconds';
  if not found then raise insufficient_privilege; end if;
end $$;
create function cloud_private.record_review(ticket uuid,outcome boolean)
returns void language sql security definer set search_path='' as $$
 insert into cloud_private.content_access_events(request_id,actor,version_id,provider_version,reason,action)
 select ticket,actor,version_id,provider_version,reason,case when outcome then 'success' else 'failure' end
 from cloud_private.content_access_events where request_id=ticket and action='redeem';
$$;
revoke all on function cloud_private.redeem_review,cloud_private.record_review from public,anon,authenticated;
grant execute on function cloud_private.redeem_review,cloud_private.record_review to service_role;
commit;
