-- Keep identifiers, raw user agents, IP addresses and token data server-side.
create function cloud_private.connected_devices()
returns table(is_current boolean, platform text, signed_in_at timestamptz, last_refresh timestamptz)
language sql stable security definer set search_path = '' as $$
  select s.id = (auth.jwt()->>'session_id')::uuid,
    case
      when s.user_agent ~* '(android|okhttp)' then 'Android'
      when s.user_agent ~* '(iphone|ipad|ios)' then 'iOS'
      when s.user_agent ilike '%windows%' then 'Windows'
      when s.user_agent ~* '(macintosh|mac os)' then 'macOS'
      when s.user_agent ilike '%linux%' then 'Linux'
      else 'Unknown device'
    end,
    s.created_at, s.refreshed_at
  from auth.sessions s
  left join cloud_private.console_access a on a.subject = s.user_id
  where s.user_id = (select auth.uid()) and (select cloud_private.session_allowed())
    and (s.not_after is null or s.not_after > now())
    and (a.invalid_before is null or s.created_at > a.invalid_before)
  order by 1 desc, coalesce(s.refreshed_at, s.created_at) desc
$$;
revoke all on function cloud_private.connected_devices() from public, anon, service_role;
grant execute on function cloud_private.connected_devices() to authenticated;

create function public.cloud_connected_devices()
returns table(is_current boolean, platform text, signed_in_at timestamptz, last_refresh timestamptz)
language sql stable security invoker set search_path = '' as $$
  select * from cloud_private.connected_devices()
$$;
revoke all on function public.cloud_connected_devices() from public, anon, service_role;
grant execute on function public.cloud_connected_devices() to authenticated;
