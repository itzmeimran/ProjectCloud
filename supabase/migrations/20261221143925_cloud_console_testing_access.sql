begin;
-- Owner-controlled opt-in. No existing member is opted in by this migration.
alter table cloud_private.console_admins add column testing_access boolean not null default false;
alter table cloud_private.console_downloads add column testing boolean not null default false;

create function cloud_private.console_testing_access() returns boolean
language sql security definer stable set search_path='' as $$
  -- This flag controls the UI after session restore. Every write and export
  -- independently requires console_authenticated and a fresh action proof.
  select auth.jwt()->>'aal'='aal1' and cloud_private.console_browsing() and exists(
    select from cloud_private.console_admins a where a.actor=auth.uid() and a.testing_access)
$$;
revoke all on function cloud_private.console_testing_access from public,anon,service_role;
grant execute on function cloud_private.console_testing_access to authenticated;
create function public.cloud_console_testing_access() returns boolean
language sql security invoker stable set search_path='' as $$
  select cloud_private.console_testing_access()
$$;
revoke all on function public.cloud_console_testing_access from public,anon,service_role;
grant execute on function public.cloud_console_testing_access to authenticated;

-- Preserve the existing one-action-per-confirmation and 45 second freshness checks.
create or replace function cloud_private.console_verify(login boolean) returns void
language plpgsql set search_path='' as $$
begin
  if not login and exists(select from cloud_private.console_downloaders where actor=auth.uid())
    and not cloud_private.console_testing_access() and (
      auth.jwt()->>'aal' is distinct from 'aal2' or not exists(
        select from auth.mfa_factors where user_id=auth.uid() and status='verified' and factor_type='totp'))
    then raise insufficient_privilege; end if;
  perform cloud_private.console_verify_session(login);
end $$;

create or replace function cloud_private.console_export(subject_id uuid,selection uuid[],archive boolean,trash boolean)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  who uuid:=auth.uid();
  batch_id uuid:=gen_random_uuid();
  result jsonb;
begin
  if cloud_private.console_authenticated() is not true
    or (cloud_private.console_password_session() and not cloud_private.console_testing_access())
    or not exists(select from cloud_private.console_downloaders d join cloud_private.console_admins a using(actor)
      where d.actor=who and a.may_list_files)
    then raise insufficient_privilege; end if;
  if selection is null or cardinality(selection) not between 1 and 250 or trash is null or archive is null
    or (select count(*) from public.cloud_items where id=any(selection) and owner_id=subject_id
      and (trash or trashed_at is null))<>cardinality(selection) then raise insufficient_privilege; end if;
  perform cloud_private.console_verify(false);
  with recursive tree as (
    select i.id,i.name,i.kind,i.size_bytes,i.parent_id,array[i.id] as ancestors
      from public.cloud_items i where i.owner_id=subject_id and i.id=any(selection)
    union all
    select i.id,i.name,i.kind,i.size_bytes,i.parent_id,t.ancestors||i.id
      from public.cloud_items i join tree t on i.parent_id=t.id
      where i.owner_id=subject_id and (trash or i.trashed_at is null) and not i.id=any(t.ancestors)
  ), entries as materialized (
    select distinct on(id) * from tree order by id,cardinality(ancestors) desc
  ), issued as (
    insert into cloud_private.console_downloads(batch,actor,subject,item,provider_version,session_id,archive,testing)
    select batch_id,who,subject_id,t.id,o.b2_version,(auth.jwt()->>'session_id')::uuid,archive,cloud_private.console_password_session()
      from entries t join public.cloud_objects o on o.item_id=t.id
      where t.kind<>'folder' and o.verified_at is not null and o.deleting_at is null and o.b2_version is not null
    returning ticket,item
  )
  select jsonb_agg(jsonb_build_object('id',t.id,'name',t.name,'kind',initcap(t.kind),'size',t.size_bytes,
    'parent',coalesce(t.parent_id::text,''),'ticket',g.ticket) order by cardinality(t.ancestors),t.id)
    into result from entries t left join issued g on g.item=t.id;
  if result is null or exists(select from jsonb_array_elements(result) r where r->>'kind'<>'Folder' and r->>'ticket' is null)
    then raise exception 'One or more files are unavailable'; end if;
  return result;
end $$;

-- The test server signs the request. The Edge Function authenticates the actual caller
-- and forwards the session ID and exact verified provider version from trusted records.
create function cloud_private.console_redeem_test(
  caller uuid, session_uuid uuid, receipt uuid, file_id uuid, owner_uuid uuid, provider_id text
) returns void language plpgsql security definer set search_path='' as $$
begin
  update cloud_private.console_downloads d set redeemed_at=clock_timestamp()
    from cloud_private.console_admins a,cloud_private.console_downloaders allowed,
      public.cloud_items i,public.cloud_objects o,auth.sessions s,auth.users u
    where d.ticket=receipt and d.testing and d.actor=caller and d.session_id=session_uuid
      and d.item=file_id and d.subject=owner_uuid and d.provider_version=provider_id
      and a.actor=d.actor and a.may_list_files and a.testing_access and a.allow_password_login
      and allowed.actor=d.actor and d.redeemed_at is null and d.created_at>now()-interval '5 minutes'
      and i.id=d.item and i.owner_id=d.subject and o.item_id=d.item and o.verified_at is not null
      and o.b2_version=d.provider_version and o.deleting_at is null
      and s.id=d.session_id and s.user_id=d.actor and (s.not_after is null or s.not_after>now())
      and u.id=d.actor and u.email_confirmed_at is not null and u.deleted_at is null
      and (u.banned_until is null or u.banned_until<=now())
      and not exists(select from auth.mfa_factors f where f.user_id=d.actor and f.status='verified')
      and not exists(select from cloud_private.console_access ca where ca.subject=d.actor
        and (ca.state<>'Active' or ca.expires_at<=now() or ca.invalid_before>=s.created_at));
  if not found then raise insufficient_privilege; end if;
  insert into cloud_private.content_access_events(request_id,actor,version_id,provider_version,reason,action)
    values(receipt,caller,file_id,provider_id,'Test console export with fresh password confirmation','redeem');
end $$;
revoke all on function cloud_private.console_redeem_test from public,anon,authenticated;
grant execute on function cloud_private.console_redeem_test to service_role;
-- Prevent a testing ticket from crossing over to the normal MFA delivery path.
do $migration$
declare
  definition text := pg_get_functiondef('cloud_private.redeem_review(uuid,uuid,uuid,text)'::regprocedure);
  guard constant text := 'where d.ticket=$2 and d.actor=$1';
begin
  if strpos(definition,guard)=0 then raise exception 'Unexpected review function'; end if;
  execute replace(definition,guard,guard || ' and not d.testing');
end $migration$;
commit;
