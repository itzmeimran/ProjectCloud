begin;
-- Separate owner-maintained privilege. No download permission is inherited from listing.
create table cloud_private.console_downloaders (
  actor uuid primary key references auth.users(id) on delete cascade
);
create table cloud_private.console_downloads (
  ticket uuid primary key default gen_random_uuid(), batch uuid not null,
  actor uuid not null, subject uuid not null, item uuid not null, provider_version text not null,
  session_id uuid not null, created_at timestamptz not null default now(), redeemed_at timestamptz,
  archive boolean not null, unique(batch,item)
);
alter table cloud_private.console_downloaders enable row level security;
alter table cloud_private.console_downloads enable row level security;
revoke all on cloud_private.console_downloaders,cloud_private.console_downloads from public,anon,authenticated,service_role;
create function cloud_private.console_export(subject_id uuid,selection uuid[],archive boolean,trash boolean)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  who uuid:=auth.uid();
  batch_id uuid:=gen_random_uuid();
  result jsonb;
begin
  if who is null or not cloud_private.session_allowed() or auth.jwt()->>'aal' is distinct from 'aal2'
    or not exists(select from auth.mfa_factors where user_id=who and status='verified' and factor_type='totp')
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
    insert into cloud_private.console_downloads(batch,actor,subject,item,provider_version,session_id,archive)
    select batch_id,who,subject_id,t.id,o.b2_version,(auth.jwt()->>'session_id')::uuid,archive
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
revoke all on function cloud_private.console_export from public,anon,service_role;
grant execute on function cloud_private.console_export to authenticated;
create function public.cloud_console_export(subject_id uuid,selection uuid[],archive boolean,trash boolean)
returns jsonb language sql security invoker set search_path='' as $$
  select cloud_private.console_export(subject_id,selection,archive,trash)
$$;
revoke all on function public.cloud_console_export from public,anon,service_role;
grant execute on function public.cloud_console_export to authenticated;

-- Keep the existing reviewer/approver path for other users and ticket types.
alter function cloud_private.redeem_review(uuid,uuid,uuid,text) rename to redeem_independent_review;
revoke all on function cloud_private.redeem_independent_review from public,anon,authenticated,service_role;
create function cloud_private.redeem_review(reviewer uuid,ticket uuid,item uuid,provider_id text)
returns void language plpgsql security definer set search_path='' as $$
begin
  if not exists(select from cloud_private.console_downloads d where d.ticket=$2) then
    perform cloud_private.redeem_independent_review($1,$2,$3,$4);
    return;
  end if;
  update cloud_private.console_downloads d set redeemed_at=clock_timestamp()
    from cloud_private.console_admins a,cloud_private.console_downloaders allowed,
      public.cloud_items i,public.cloud_objects o,auth.sessions s,auth.users u
    where d.ticket=$2 and d.actor=$1 and d.item=$3 and d.provider_version=$4
      and a.actor=d.actor and a.may_list_files and allowed.actor=d.actor
      and d.redeemed_at is null and d.created_at>now()-interval '5 minutes'
      and i.id=d.item and i.owner_id=d.subject and o.item_id=d.item and o.verified_at is not null
      and o.b2_version=d.provider_version and o.deleting_at is null
      and s.id=d.session_id and s.user_id=d.actor and (s.not_after is null or s.not_after>now())
      and u.id=d.actor and u.email_confirmed_at is not null and u.deleted_at is null
      and (u.banned_until is null or u.banned_until<=now())
      and exists(select from auth.mfa_factors where user_id=d.actor and status='verified' and factor_type='totp');
  if not found then raise insufficient_privilege; end if;
  insert into cloud_private.content_access_events(request_id,actor,version_id,provider_version,reason,action)
    values($2,$1,$3,$4,'Console download with fresh TOTP','redeem');
end $$;
revoke all on function cloud_private.redeem_review from public,anon,authenticated;
grant execute on function cloud_private.redeem_review to service_role;
create function cloud_private.console_can_export() returns boolean
language sql stable security definer set search_path='' as $$
  select auth.uid() is not null and cloud_private.session_allowed()
    and exists(select from cloud_private.console_downloaders d join cloud_private.console_admins a using(actor)
      where d.actor=auth.uid() and a.may_list_files)
$$;
revoke all on function cloud_private.console_can_export from public,anon,service_role;
grant execute on function cloud_private.console_can_export to authenticated;
create function public.cloud_console_can_export() returns boolean
language sql stable security invoker set search_path='' as $$
  select cloud_private.console_can_export()
$$;
revoke all on function public.cloud_console_can_export from public,anon,service_role;
grant execute on function public.cloud_console_can_export to authenticated;
-- Optional enrollment keeps password-only sessions read-only for designated exporters.
alter function cloud_private.console_verify(boolean) rename to console_verify_session;
create function cloud_private.console_verify(login boolean) returns void
language plpgsql set search_path='' as $$
begin
  if not login and exists(select from cloud_private.console_downloaders where actor=auth.uid()) and
    (auth.jwt()->>'aal' is distinct from 'aal2' or not exists(
      select from auth.mfa_factors where user_id=auth.uid() and status='verified' and factor_type='totp'))
    then raise insufficient_privilege; end if;
  perform cloud_private.console_verify_session(login);
end $$;
revoke all on function cloud_private.console_verify from public,anon,authenticated,service_role;
commit;
