-- Routine reads can outlive the proof used at sign-in. Never call this guard
-- from console_action, assert_admin, console_verify, content review or exports.
create or replace function cloud_private.console_browsing() returns boolean
language sql stable security invoker set search_path = '' as $$
  select coalesce(
    auth.uid() is not null
    and cloud_private.session_allowed()
    and (
      (auth.jwt()->>'aal' = 'aal1'
        and auth.jwt()->'amr' @> '[{"method":"password"}]'::jsonb
        and exists (select from cloud_private.console_admins
                    where actor = auth.uid() and allow_password_login)
        and not exists (select from auth.mfa_factors
                        where user_id = auth.uid() and status = 'verified'))
      or
      (auth.jwt()->>'aal' = 'aal2'
        and auth.jwt()->'amr' @> '[{"method":"totp"}]'::jsonb
        and exists (select from auth.mfa_factors
                    where user_id = auth.uid() and status = 'verified' and factor_type = 'totp'))
    ), false)
$$;
revoke all on function cloud_private.console_browsing() from public, anon, authenticated, service_role;

-- Preserve membership checks, file-list permissions and read auditing. Restoring
-- an existing session cannot accept invitations or write an action proof.
do $migration$
declare
  definition text := replace(pg_get_functiondef('cloud_private.console_request(text,jsonb)'::regprocedure), chr(13), '');
  old_guard constant text := 'if cloud_private.console_authenticated() is not true then raise insufficient_privilege; end if;';
  new_guard constant text := $guard$if operation in ('session', 'profiles', 'detail', 'items', 'preferences') then
    if cloud_private.console_browsing() is not true then raise insufficient_privilege; end if;
  elsif cloud_private.console_authenticated() is not true then
    raise insufficient_privilege;
  end if;$guard$;
  old_branch constant text := $old$if operation='preferences' then$old$;
  new_branch constant text := $branch$if operation='session' then
    return (select jsonb_build_object(
      'actor', who, 'list', permitted, 'manage', a.may_manage,
      'quota', exists(select from cloud_private.quota_admins where user_id=who),
      'download', permitted and cloud_private.console_can_export(),
      'passwordConfirmation', auth.jwt()->>'aal'='aal1'
    ) from cloud_private.console_admins a where a.actor=who);
  elsif operation='preferences' then$branch$;
begin
  if strpos(definition, old_guard) = 0 or strpos(definition, old_branch) = 0
     or strpos(definition, 'select may_list_files into permitted from cloud_private.console_admins where actor=who;') = 0
  then raise exception 'Unexpected console_request definition'; end if;
  execute replace(replace(definition, old_guard, new_guard), old_branch, new_branch);
end $migration$;
