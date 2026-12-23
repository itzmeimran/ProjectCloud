-- Match the first 48 bits with an indexed UUID range. Never choose between collisions.
create function cloud_private.resolve_recipient_code(code text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  digits text := lower(regexp_replace(code, '[-[:space:]]', '', 'g'));
  target uuid;
begin
  if auth.uid() is null or not cloud_private.session_allowed() then raise insufficient_privilege; end if;
  if digits ~ '^[0-9a-f]{12}$' then
    select min(id::text)::uuid into target from auth.users
      where id between (digits || repeat('0',20))::uuid and (digits || repeat('f',20))::uuid
      having count(*) = 1;
  end if;
  -- Even misses consume the existing per-account lookup budget.
  return public.cloud_find_recipient(target);
end $$;
revoke all on function cloud_private.resolve_recipient_code(text) from public, anon, service_role;
grant execute on function cloud_private.resolve_recipient_code(text) to authenticated;

create function public.cloud_find_recipient_code(code text) returns uuid
language sql security invoker set search_path = '' as $$
  select cloud_private.resolve_recipient_code(code)
$$;
revoke all on function public.cloud_find_recipient_code(text) from public, anon, service_role;
grant execute on function public.cloud_find_recipient_code(text) to authenticated;
