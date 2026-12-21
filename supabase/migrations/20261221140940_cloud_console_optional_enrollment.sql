begin;
-- Enabled only by the owner for an individual console member. Enrollment immediately
-- restores the existing second-factor requirement. Content review is independent.
alter table cloud_private.console_admins add column allow_password_login boolean not null default false;

create function cloud_private.console_password_session() returns boolean
language sql stable set search_path='' as $$
  select coalesce(auth.jwt()->>'aal'='aal1'
    and cloud_private.session_allowed()
    and cloud_private.recent_method('password')
    and exists(select from cloud_private.console_admins a
      where a.actor=auth.uid() and a.allow_password_login)
    and not exists(select from auth.mfa_factors f
      where f.user_id=auth.uid() and f.status='verified'),false)
$$;
revoke all on function cloud_private.console_password_session from public,anon,authenticated,service_role;

create function cloud_private.console_authenticated() returns boolean
language sql stable set search_path='' as $$
  select auth.uid() is not null and cloud_private.session_allowed() and (
    cloud_private.console_password_session() or (
      auth.jwt()->>'aal'='aal2' and cloud_private.recent_method('totp')
      and exists(select from auth.mfa_factors where user_id=auth.uid() and status='verified' and factor_type='totp')
    ))
$$;
revoke all on function cloud_private.console_authenticated from public,anon,authenticated,service_role;

-- Keep the deployed list, membership, ownership, invitation and audit logic intact.
-- Abort on schema drift rather than rewriting an unrecognized function.
do $migration$
declare
  definition text;
  previous text;
  procedure_id regprocedure;
begin
  foreach procedure_id in array array['cloud_private.console_action(text,jsonb)'::regprocedure,
                                     'cloud_private.console_request(text,jsonb)'::regprocedure] loop
    definition := pg_get_functiondef(procedure_id);
    if procedure_id='cloud_private.console_action(text,jsonb)'::regprocedure then
      previous := $guard$if who is null or not cloud_private.session_allowed() or auth.jwt()->>'aal' is distinct from 'aal2'
    or cloud_private.recent_method('totp') is not true or not exists(
      select from auth.mfa_factors where user_id=who and status='verified' and factor_type='totp')
    then raise insufficient_privilege; end if;$guard$;
    else
      previous := $guard$if who is null or not cloud_private.session_allowed() or auth.jwt()->>'aal' is distinct from 'aal2'
    or not cloud_private.recent_method('totp') or not exists (
      select 1 from auth.mfa_factors where user_id=who and status='verified' and factor_type='totp')
    then raise insufficient_privilege; end if;$guard$;
    end if;
    definition:=replace(definition,chr(13),'');
    if strpos(definition,previous)=0 then raise exception 'Unrecognized console authorization checks'; end if;
    execute replace(definition,previous,'if cloud_private.console_authenticated() is not true then raise insufficient_privilege; end if;');
  end loop;
end $migration$;

create or replace function cloud_private.console_verify(login boolean) returns void
language plpgsql set search_path='' as $$
declare
  who uuid:=auth.uid();
  sid uuid:=(auth.jwt()->>'session_id')::uuid;
  stamp timestamptz;
  password_session boolean:=cloud_private.console_password_session();
begin
  if sid is null or cloud_private.console_authenticated() is not true then raise insufficient_privilege; end if;
  select max(to_timestamp((m->>'timestamp')::double precision)) into stamp
    from jsonb_array_elements(auth.jwt()->'amr') m
    where m->>'method'=case when password_session then 'password' else 'totp' end;
  if stamp is null or stamp>now()+interval '15 seconds' then raise insufficient_privilege; end if;
  if login then
    insert into cloud_private.console_verifications values(who,sid,stamp)
      on conflict(actor) do update set proof=excluded.proof,session_id=excluded.session_id
        where console_verifications.proof<=excluded.proof;
  else
    -- Confirm each action once with a newer proof. Password reauthentication starts
    -- a different Supabase session, while TOTP updates the existing one.
    update cloud_private.console_verifications set proof=stamp, session_id=sid
      where actor=who and proof<stamp and stamp>=now()-interval '45 seconds'
        and case when password_session then session_id<>sid else session_id=sid end;
    if not found then
      if password_session then raise exception 'Fresh password confirmation required' using errcode='P0002'; end if;
      raise exception 'Fresh authenticator code required' using errcode='P0002';
    end if;
  end if;
end $$;

-- Keep non-console quota administrators on their existing MFA requirement.
create or replace function cloud_private.assert_admin(actor uuid) returns void
language plpgsql set search_path='' as $$
begin
  if actor is distinct from auth.uid() or cloud_private.console_authenticated() is not true
    then raise insufficient_privilege; end if;
  if cloud_private.console_password_session() and not exists(
    select from cloud_private.console_verifications v where v.actor=auth.uid()
      and v.session_id=(auth.jwt()->>'session_id')::uuid and v.proof>=now()-interval '45 seconds')
    then raise insufficient_privilege; end if;
  perform 1 from cloud_private.quota_admins where user_id=actor for share;
  if not found then raise insufficient_privilege; end if;
end $$;
commit;
