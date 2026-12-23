create table cloud_private.login_activity (
  user_id uuid not null references auth.users(id) on delete cascade,
  session_id uuid not null,
  signed_in_at timestamptz not null,
  platform text not null,
  primary key (user_id, session_id)
);
create index login_activity_recent on cloud_private.login_activity(user_id, signed_in_at desc, session_id);
alter table cloud_private.login_activity enable row level security;
revoke all on cloud_private.login_activity from public, anon, authenticated, service_role;

-- Keep the same coarse device labels as Connected Devices, never the raw user agent.
create function cloud_private.login_platform(agent text) returns text
language sql immutable set search_path = '' as $$
  select case when agent ~* '(android|okhttp)' then 'Android'
    when agent ~* '(iphone|ipad|ios)' then 'iOS'
    when agent ilike '%windows%' then 'Windows'
    when agent ~* '(macintosh|mac os)' then 'macOS'
    when agent ilike '%linux%' then 'Linux'
    else 'Unknown device' end
$$;
revoke all on function cloud_private.login_platform(text) from public, anon, authenticated, service_role;

insert into cloud_private.login_activity
select user_id, id, created_at, cloud_private.login_platform(user_agent)
from (select s.*, row_number() over (partition by user_id order by created_at desc,id) as position
      from auth.sessions s) ranked where position <= 50;

-- Run after verified account load, outside the authentication transaction.
create function cloud_private.record_login() returns void
language plpgsql security definer set search_path = '' as $$
declare actor uuid := auth.uid();
begin
  if actor is null or not cloud_private.session_allowed() then raise insufficient_privilege; end if;
  insert into cloud_private.login_activity
  select actor, s.id, s.created_at, cloud_private.login_platform(s.user_agent)
    from auth.sessions s where s.user_id=actor and s.id=(auth.jwt()->>'session_id')::uuid
    on conflict do nothing;
  if found then
    delete from cloud_private.login_activity where user_id=actor and session_id in
      (select h.session_id from cloud_private.login_activity h where h.user_id=actor
       order by h.signed_in_at desc,h.session_id offset 50);
  end if;
end $$;

create function cloud_private.login_history()
returns table(is_current boolean, platform text, signed_in_at timestamptz, ended boolean)
language sql stable security definer set search_path = '' as $$
  select h.session_id=(auth.jwt()->>'session_id')::uuid,h.platform,h.signed_in_at,
    s.id is null or coalesce(s.not_after <= now(),false) or coalesce(h.signed_in_at <= a.invalid_before,false)
  from cloud_private.login_activity h
  left join auth.sessions s on s.id=h.session_id and s.user_id=h.user_id
  left join cloud_private.console_access a on a.subject=h.user_id
  where h.user_id=(select auth.uid()) and (select cloud_private.session_allowed())
  order by h.signed_in_at desc,h.session_id limit 50
$$;
create function public.cloud_record_login() returns void
language sql security invoker set search_path = '' as $$ select cloud_private.record_login() $$;
create function public.cloud_login_activity()
returns table(is_current boolean, platform text, signed_in_at timestamptz, ended boolean)
language sql stable security invoker set search_path = '' as $$ select * from cloud_private.login_history() $$;
revoke all on function cloud_private.record_login(),cloud_private.login_history(),public.cloud_record_login(),public.cloud_login_activity() from public,anon,service_role;
grant execute on function cloud_private.record_login(),cloud_private.login_history(),public.cloud_record_login(),public.cloud_login_activity() to authenticated;
