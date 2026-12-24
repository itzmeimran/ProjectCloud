-- Opt-in protection for workspace data. Auth still performs primary verification and MFA.
create table cloud_private.device_guard (
  owner uuid primary key references auth.users(id) on delete cascade,
  until_at timestamptz not null
);
create table cloud_private.device_checks (
  owner uuid references auth.users(id) on delete cascade,
  session_key uuid primary key references auth.sessions(id) on delete cascade,
  ticket uuid unique not null default gen_random_uuid(),
  requested timestamptz not null default now(),
  approved boolean not null default false
);
alter table cloud_private.device_guard enable row level security;
alter table cloud_private.device_checks enable row level security;
revoke all on cloud_private.device_guard,cloud_private.device_checks from public,anon,authenticated;

-- Preserve the existing MFA, account suspension and session expiration checks.
create function cloud_private.base_session_ok() returns boolean
language sql stable security definer set search_path='' as $$
  select exists(select from auth.sessions s join auth.users u on u.id=s.user_id
    left join cloud_private.console_access a on a.subject=u.id
    where s.id=(auth.jwt()->>'session_id')::uuid and s.user_id=auth.uid()
    and (s.not_after is null or s.not_after>now()) and u.email_confirmed_at is not null and u.deleted_at is null
    and (u.banned_until is null or u.banned_until<=now())
    and coalesce(a.state,'Active')='Active' and (a.expires_at is null or a.expires_at>now())
    and (a.invalid_before is null or s.created_at>a.invalid_before))
    and (coalesce(auth.jwt()->>'aal'='aal2',false) or not exists(select from auth.mfa_factors
      where user_id=auth.uid() and status='verified'))
$$;
revoke all on function cloud_private.base_session_ok() from public,anon,authenticated,service_role;
create or replace function cloud_private.session_allowed() returns boolean
language sql stable security definer set search_path='' as $$
 select cloud_private.base_session_ok() and (
  not exists(select from cloud_private.device_guard where owner=auth.uid() and until_at>now())
  or exists(select from cloud_private.device_checks where owner=auth.uid()
    and session_key=(auth.jwt()->>'session_id')::uuid and approved))
$$;

create function cloud_private.device_control(op text, target uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare u uuid=auth.uid(); sid uuid=(auth.jwt()->>'session_id')::uuid; deadline timestamptz; code uuid;
begin
 if not cloud_private.base_session_ok() then raise exception 'Verify session'; end if;
 perform pg_advisory_xact_lock(hashtextextended(u::text,792));
 select until_at into deadline from cloud_private.device_guard where owner=u and until_at>now();
 if not cloud_private.session_allowed() then
   if op is distinct from 'request' then raise exception 'Approval required'; end if;
   insert into cloud_private.device_checks(owner,session_key) values(u,sid)
     on conflict(session_key) do update set requested=now() returning ticket into code;
   return jsonb_build_object('code',left(code::text,8),'expires',deadline);
 end if;
 if op='enable' then
   delete from cloud_private.device_checks where owner=u;
   insert into cloud_private.device_checks(owner,session_key,approved) values(u,sid,true);
   deadline=now()+interval '7 days';
   insert into cloud_private.device_guard values(u,deadline) on conflict(owner) do update set until_at=excluded.until_at;
 elsif op='disable' then
   delete from cloud_private.device_guard where owner=u;
   delete from cloud_private.device_checks where owner=u;
   deadline=null;
 elsif op='approve' then
   update cloud_private.device_checks set approved=true where owner=u and ticket=target
     and requested>now()-interval '10 minutes' and session_key<>sid and not approved;
   if not found then raise exception 'Request expired'; end if;
 elsif op is null or op not in ('status','request') then raise exception 'Invalid operation';
 end if;
 return jsonb_build_object('expires',deadline,'requests',coalesce((select jsonb_agg(ticket)
   from cloud_private.device_checks where owner=u and not approved and requested>now()-interval '10 minutes' and deadline is not null),'[]'::jsonb));
end $$;
create function public.cloud_device_control(op text,target uuid default null) returns jsonb
language sql security invoker set search_path='' as $$select cloud_private.device_control(op,target)$$;
revoke all on function cloud_private.device_control(text,uuid),public.cloud_device_control(text,uuid) from public,anon,service_role;
grant execute on function cloud_private.device_control(text,uuid),public.cloud_device_control(text,uuid) to authenticated;

-- Limit shared access to metadata and thumbnail derivatives only.
create table public.cloud_original_limits (
 item uuid primary key references public.cloud_items(id) on delete cascade,
 owner uuid not null default auth.uid() references auth.users(id) on delete cascade
);
alter table public.cloud_original_limits enable row level security;
revoke all on public.cloud_original_limits from public,anon,authenticated;
grant select,insert,delete on public.cloud_original_limits to authenticated;
grant select on public.cloud_original_limits to service_role;
create policy owner_limits on public.cloud_original_limits for all to authenticated
 using (owner=(select auth.uid()) and (select cloud_private.session_allowed()))
 with check (owner=(select auth.uid()) and (select cloud_private.session_allowed()) and
 exists(select from public.cloud_items i where i.id=item and i.owner_id=(select auth.uid())));
alter table public.cloud_preferences add column visual_theme text check(visual_theme in ('System','Light','Dark','OLED'));
