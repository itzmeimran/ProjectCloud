begin;
alter table cloud_private.settings add column registration_mode text not null default 'invitation'
  check (registration_mode in ('open','invitation','disabled'));
create table cloud_private.registration_invitations (
  email text primary key check (email = lower(btrim(email)) and email <> ''),
  expires_at timestamptz not null
);
create table cloud_private.deletion_requests (
  user_id uuid primary key, requested_at timestamptz not null default now()
);
alter table cloud_private.registration_invitations enable row level security;
alter table cloud_private.deletion_requests enable row level security;
revoke all on cloud_private.registration_invitations, cloud_private.deletion_requests
  from public,anon,authenticated,service_role;

-- The existing auth.users AFTER INSERT trigger runs in the Auth transaction.
create or replace function cloud_private.provision() returns trigger
language plpgsql security definer set search_path='' as $$
declare mode text;
begin
  select registration_mode into strict mode from cloud_private.settings where singleton for share;
  if mode='invitation' then
    delete from cloud_private.registration_invitations
      where email=lower(new.email) and expires_at>now();
    if not found then raise exception 'Registration unavailable'; end if;
  elsif mode='disabled' then raise exception 'Registration unavailable';
  end if;
  insert into public.cloud_profiles(user_id,display_name)
    values(new.id,coalesce(nullif(left(btrim(new.raw_user_meta_data->>'display_name'),80),''),'CloudSpace user'))
    on conflict(user_id) do nothing;
  insert into public.cloud_preferences(user_id) values(new.id) on conflict do nothing;
  return new;
end $$;
insert into public.cloud_preferences(user_id) select id from auth.users on conflict do nothing;

create function cloud_private.session_allowed() returns boolean
language sql stable security definer set search_path='' as $$
  select exists(select from auth.sessions s join auth.users u on u.id=s.user_id
    where s.id=(auth.jwt()->>'session_id')::uuid and s.user_id=auth.uid()
    and (s.not_after is null or s.not_after>now()) and u.email_confirmed_at is not null
    and (u.banned_until is null or u.banned_until<=now()))
    and (coalesce(auth.jwt()->>'aal'='aal2',false) or not exists(select from auth.mfa_factors
      where user_id=auth.uid() and status='verified'))
$$;
grant usage on schema cloud_private to authenticated;
revoke all on function cloud_private.session_allowed() from public,anon,service_role;
grant execute on function cloud_private.session_allowed() to authenticated;
do $$
declare rel text;
begin
  foreach rel in array array['cloud_profiles','cloud_preferences','cloud_items','cloud_item_state',
    'cloud_shares','cloud_transfers','cloud_notifications'] loop
    execute format('create policy active_session on public.%I as restrictive to authenticated
      using ((select cloud_private.session_allowed())) with check ((select cloud_private.session_allowed()))',rel);
  end loop;
end $$;

create function public.cloud_account() returns table(display_name text, quota_bytes bigint,
  committed_bytes bigint, available_bytes bigint)
language sql stable security definer set search_path='' as $$
  select u.display_name,u.quota_bytes,u.committed_bytes,u.available_bytes from cloud_private.usage u
  where u.user_id=auth.uid() and cloud_private.session_allowed()
$$;
create function cloud_private.recent_method(method text) returns boolean
language sql stable set search_path='' as $$
  select exists(select from jsonb_array_elements(auth.jwt()->'amr') a
    where a->>'method'=recent_method.method and to_timestamp((a->>'timestamp')::double precision)
      between now()-interval '5 minutes' and now()+interval '15 seconds')
$$;
create function public.cloud_request_deletion() returns void
language plpgsql security definer set search_path='' as $$
begin
  if not (cloud_private.session_allowed() and cloud_private.recent_method('password')) then
    raise insufficient_privilege; end if;
  insert into cloud_private.deletion_requests(user_id) values(auth.uid()) on conflict do nothing;
end $$;

-- The server's verified end-user JWT supplies identity and recent MFA for all quota operations.
create or replace function cloud_private.assert_admin(actor uuid) returns void
language plpgsql set search_path='' as $$
begin
  if actor is distinct from auth.uid() or not cloud_private.session_allowed()
    or auth.jwt()->>'aal' is distinct from 'aal2' or not cloud_private.recent_method('totp')
    or not exists(select from auth.mfa_factors where user_id=actor and status='verified' and factor_type='totp')
    then raise insufficient_privilege; end if;
  perform 1 from cloud_private.quota_admins where user_id=actor for share;
  if not found then raise insufficient_privilege; end if;
end $$;
create function public.cloud_set_quota(subject uuid, bytes bigint, reason text, request uuid)
returns void language sql security definer set search_path='' as $$
  select cloud_private.set_quota(auth.uid(),subject,bytes,reason,request)
$$;
revoke all on function public.cloud_set_quota, public.cloud_account, public.cloud_request_deletion,
  cloud_private.recent_method from public,anon,authenticated,service_role;
grant execute on function public.cloud_set_quota,public.cloud_account,public.cloud_request_deletion to authenticated;
commit;

