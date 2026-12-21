begin;
alter table cloud_private.console_admins add column may_manage boolean not null default false;
-- An owner authorizes exactly one new registration. Bind the invitation to its
-- initial Auth identity at signup, then claim it with verified email and MFA.
create table cloud_private.console_invitations (
  email text primary key, expires_at timestamptz not null, subject uuid unique,
  may_manage boolean not null, may_list boolean not null, may_quota boolean not null
);
create table cloud_private.console_access (
  subject uuid primary key references auth.users on delete cascade,
  state text not null default 'Active' check (state in ('Active','Frozen','Blocked','Deleting')),
  expires_at timestamptz, invalid_before timestamptz
);
create table cloud_private.console_actions (
  request uuid primary key, actor uuid not null, subject uuid,
  operation text not null, created_at timestamptz not null default now()
);
create table cloud_private.console_creations (
  request uuid primary key references cloud_private.console_actions,
  email text unique not null, display_name text not null, bytes bigint not null, days int,
  valid_until timestamptz not null default now()+interval '2 days'
);
alter table cloud_private.console_invitations enable row level security;
alter table cloud_private.console_access enable row level security;
alter table cloud_private.console_actions enable row level security;
alter table cloud_private.console_creations enable row level security;
revoke all on cloud_private.console_invitations,cloud_private.console_access,
  cloud_private.console_actions,cloud_private.console_creations from public,anon,authenticated,service_role;

create or replace function cloud_private.session_allowed() returns boolean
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

-- Runs after cloud_signup. Supabase retains control of credentials and email verification.
create function cloud_private.console_signup() returns trigger
language plpgsql security definer set search_path='' as $$
declare plan cloud_private.console_creations; actor_id uuid;
begin
  update cloud_private.console_invitations set subject=new.id
    where email=lower(new.email) and subject is null and expires_at>now();
  if found then return new; end if;
  delete from cloud_private.console_creations where email=lower(new.email)
    and valid_until>now() returning * into plan;
  if not found then return new; end if;
  update cloud_private.console_actions set subject=new.id where request=plan.request and subject is null
    returning actor into strict actor_id;
  if not exists(select from cloud_private.console_admins a join cloud_private.quota_admins q on q.user_id=a.actor
    where a.actor=actor_id and a.may_manage) then raise insufficient_privilege; end if;
  update public.cloud_profiles set display_name=plan.display_name,quota_bytes=plan.bytes where user_id=new.id;
  if not found then raise exception 'Missing profile'; end if;
  insert into cloud_private.console_access(subject,expires_at) values(new.id,now()+plan.days*interval '1 day');
  insert into cloud_private.quota_history(request_id,actor_id,target_id,old_bytes,new_bytes,reason)
    values(plan.request,actor_id,new.id,cloud_private.signup_quota(),plan.bytes,'Starting quota');
  return new;
end $$;
revoke all on function cloud_private.console_signup from public,anon,authenticated,service_role;
create trigger cloud_signup_console after insert on auth.users
  for each row execute function cloud_private.console_signup();

-- Record the newest verified Supabase TOTP per administrator. An older JWT,
-- a refreshed session or a repeated submission cannot authorize a second change.
create table cloud_private.console_verifications(
  actor uuid primary key references cloud_private.console_admins on delete cascade,
  session_id uuid not null, proof timestamptz not null
);
alter table cloud_private.console_verifications enable row level security;
revoke all on cloud_private.console_verifications from public,anon,authenticated,service_role;
create function cloud_private.console_verify(login boolean) returns void
language plpgsql set search_path='' as $$
declare
  who uuid:=auth.uid();
  sid uuid:=(auth.jwt()->>'session_id')::uuid;
  stamp timestamptz;
begin
  select max(to_timestamp((m->>'timestamp')::double precision)) into stamp
    from jsonb_array_elements(auth.jwt()->'amr') m where m->>'method'='totp';
  if sid is null or stamp is null or stamp>now()+interval '15 seconds' or
    auth.jwt()->>'aal' is distinct from 'aal2' or not cloud_private.session_allowed() then raise insufficient_privilege; end if;
  if login then
    insert into cloud_private.console_verifications values(who,sid,stamp)
      on conflict(actor) do update set proof=excluded.proof,session_id=excluded.session_id
        where console_verifications.proof<=excluded.proof;
  else
    update cloud_private.console_verifications set proof=stamp
      where actor=who and session_id=sid and proof<stamp and stamp>=now()-interval '45 seconds';
    if not found then raise exception 'Fresh authenticator code required' using errcode='P0002'; end if;
  end if;
end $$;
revoke all on function cloud_private.console_verify from public,anon,authenticated,service_role;

-- Keep the existing quota API and its membership, MFA and audit checks.
create or replace function public.cloud_set_quota(subject uuid, bytes bigint, reason text, request uuid)
returns void language plpgsql security definer set search_path='' as $$
begin
  if exists(select from cloud_private.console_admins where actor=auth.uid()) then
    perform cloud_private.console_verify(false);
  end if;
  perform cloud_private.set_quota(auth.uid(),subject,bytes,reason,request);
end $$;

create function cloud_private.console_action(operation text,params jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
  who uuid:=auth.uid();
  target uuid:=nullif(params->>'id','')::uuid;
  token uuid:=(params->>'request')::uuid;
  address text:=lower(btrim(params->>'email'));
  display text:=btrim(params->>'name');
  amount numeric:=(params->>'quota')::numeric*1e9;
  duration integer:=nullif(params->>'days','')::int;
  grant_row cloud_private.console_invitations;
  admin cloud_private.console_admins;
  prior cloud_private.console_actions;
  current_limit bigint;
  target_email text;
  access_state text;
  can_quota boolean;
begin
  if who is null or not cloud_private.session_allowed() or auth.jwt()->>'aal' is distinct from 'aal2'
    or cloud_private.recent_method('totp') is not true or not exists(
      select from auth.mfa_factors where user_id=who and status='verified' and factor_type='totp')
    then raise insufficient_privilege; end if;
  if operation='permissions' then
    delete from cloud_private.console_invitations i where i.subject=who and i.expires_at>now()
      and exists(select from auth.users u where u.id=who and lower(u.email)=i.email and u.email_confirmed_at is not null)
      returning * into grant_row;
    if found then
      insert into cloud_private.console_admins(actor,may_manage,may_list_files)
        values(who,grant_row.may_manage,grant_row.may_list) on conflict do nothing;
      if grant_row.may_quota then insert into cloud_private.quota_admins values(who) on conflict do nothing; end if;
    end if;
  end if;
  select * into admin from cloud_private.console_admins where actor=who for share;
  if not found then raise insufficient_privilege; end if;
  can_quota:=exists(select from cloud_private.quota_admins where user_id=who);
  if operation='permissions' then
    perform cloud_private.console_verify(true);
    return jsonb_build_object('actor',who,'manage',admin.may_manage,'quota',can_quota,'list',admin.may_list_files);
  end if;
  if token is null or operation is null or operation not in ('create','freeze','block','renew','delete','quota')
    then raise invalid_parameter_value; end if;
  if operation='quota' then
    if not can_quota or target is null or target=who or exists(select from cloud_private.console_access where subject=target and state='Deleting') then raise insufficient_privilege; end if;
    perform pg_advisory_xact_lock(hashtextextended(token::text,1));
    select quota_bytes into strict current_limit from public.cloud_profiles where user_id=target for update;
    if (amount between 1 and 9007199254740991 and amount=trunc(amount)) is not true
      or (amount<=current_limit and not exists(select from cloud_private.quota_history where request_id=token))
      then raise invalid_parameter_value; end if;
    perform public.cloud_set_quota(target,amount::bigint,btrim(params->>'reason'),token);
    return jsonb_build_object('id',target);
  end if;
  if not admin.may_manage then raise insufficient_privilege; end if;
  perform cloud_private.console_verify(false);
  perform pg_advisory_xact_lock(hashtextextended(token::text,2));
  select * into prior from cloud_private.console_actions where request=token;
  if found then
    if prior.actor<>who or prior.operation<>operation or (operation<>'create' and prior.subject is distinct from target)
      then raise insufficient_privilege; end if;
    if operation='create' then return jsonb_build_object('invited',true); end if;
    return jsonb_build_object('id',prior.subject);
  end if;
  if operation='create' then
    if not can_quota or target is not null then raise insufficient_privilege; end if;
    if (length(display) between 1 and 80 and length(address)<=254 and address ~ '^[^@[:space:]]+@[^@[:space:]]+[.][^@[:space:]]+$'
      and amount between 1 and 9007199254740991 and amount=trunc(amount)) is not true
      or (duration is not null and duration not between 1 and 36500) then raise invalid_parameter_value; end if;
    if exists(select from cloud_private.settings where registration_mode='disabled')
      then raise exception 'Registration disabled'; end if;
    if exists(select from auth.users where lower(email)=address)
      or exists(select from cloud_private.console_invitations where email=address) then raise unique_violation; end if;
    delete from cloud_private.console_creations where valid_until<=now();
    insert into cloud_private.console_actions(request,actor,operation) values(token,who,operation);
    insert into cloud_private.console_creations(request,email,display_name,bytes,days)
      values(token,address,display,amount::bigint,duration);
    insert into cloud_private.registration_invitations(email,expires_at)
      values(address,now()+interval '2 days') on conflict(email) do update
      set expires_at=greatest(excluded.expires_at,registration_invitations.expires_at);
    return jsonb_build_object('invited',true);
  end if;
  if target is null or who=target or exists(select from cloud_private.console_admins where actor=target)
    or exists(select from cloud_private.quota_admins where user_id=target)
    or exists(select from cloud_private.console_invitations where subject=target) then raise insufficient_privilege; end if;
  select email into strict target_email from auth.users where id=target and deleted_at is null
    and (banned_until is null or banned_until<=now()) for update;
  insert into cloud_private.console_access(subject) values(target) on conflict do nothing;
  select state into access_state from cloud_private.console_access where subject=target for update;
  if access_state='Deleting' or (access_state='Blocked' and operation='freeze') then raise insufficient_privilege; end if;
  if operation='delete' then
    if target_email is null or target_email is distinct from params->>'confirm' then raise invalid_parameter_value; end if;
    insert into cloud_private.deletion_requests(user_id) values(target) on conflict do nothing;
  end if;
  update cloud_private.console_access set
    state=case operation when 'delete' then 'Deleting' when 'renew' then 'Active' when 'freeze' then 'Frozen' else 'Blocked' end,
    expires_at=case when operation='renew' then null else expires_at end,
    invalid_before=case when operation in ('block','delete') or
      (operation='renew' and (state='Blocked' or expires_at<=now())) then clock_timestamp() else invalid_before end
    where subject=target;
  insert into cloud_private.console_actions(request,actor,subject,operation) values(token,who,target,operation);
  return jsonb_build_object('id',target);
end $$;
revoke all on function cloud_private.console_action from public,anon,service_role;
grant execute on function cloud_private.console_action to authenticated;
create function public.cloud_console_action(operation text,params jsonb)
returns jsonb language sql security invoker set search_path='' as $$
  select cloud_private.console_action(operation,params)
$$;
revoke all on function public.cloud_console_action from public,anon,service_role;
grant execute on function public.cloud_console_action to authenticated;

create function cloud_private.console_status(subject_id uuid,ban timestamptz) returns text
language sql stable set search_path='' as $$
  select case when ban>now() or a.expires_at<=now() or a.state='Deleting' then 'Blocked'
    else coalesce(a.state,'Active') end
  from (select subject_id as id) t left join cloud_private.console_access a on a.subject=t.id
$$;
revoke all on function cloud_private.console_status from public,anon,authenticated,service_role;

create or replace function cloud_private.console_request(operation text, params jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  who uuid := auth.uid();
  permitted boolean;
  target uuid;
  folder uuid;
  grid_name text;
  pref jsonb;
  n integer;
  pg integer;
  order_by text;
  result jsonb;
  profile jsonb;
begin
  if who is null or not cloud_private.session_allowed() or auth.jwt()->>'aal' is distinct from 'aal2'
    or not cloud_private.recent_method('totp') or not exists (
      select 1 from auth.mfa_factors where user_id=who and status='verified' and factor_type='totp')
    then raise insufficient_privilege; end if;
  select may_list_files into permitted from cloud_private.console_admins where actor=who;
  if not found then raise insufficient_privilege; end if;
  if operation='preferences' then
    grid_name:=params->>'grid';
    if grid_name is null or grid_name not in ('profiles','overview','files') then raise invalid_parameter_value; end if;
    if params ? 'value' then
      pref:=params->'value';
      if (jsonb_typeof(pref->'size')='number' and (pref->>'size')::int between 1 and 250
        and pref->>'sort' in ('Most storage','Least storage','Name A–Z','Name Z–A','Most files','Highest quota')
        and pref->>'status' in ('All statuses','Active','Blocked','Frozen')) is not true then raise invalid_parameter_value; end if;
      insert into cloud_private.console_preferences values(who,grid_name,
        jsonb_build_object('sort',pref->>'sort','size',(pref->>'size')::int,'status',pref->>'status'))
        on conflict(actor,grid) do update set value=excluded.value;
    end if;
    return (select value from cloud_private.console_preferences where actor=who and grid=grid_name);
  elsif operation='profiles' then
    n:=coalesce((params->>'size')::int,25);
    pg:=coalesce((params->>'page')::int,1);
    if n not between 1 and 250 or pg not between 1 and 10000000 then raise invalid_parameter_value; end if;
    order_by:=params->>'sort';
    with files as materialized (
      select owner_id,size_bytes,created_at,case when kind='video' then 'Video'
        when kind='image' then 'Images' when mime_type in ('application/zip','application/gzip','application/x-7z-compressed','application/x-rar-compressed') then 'Archives'
        else 'Other' end category from public.cloud_items where kind<>'folder'
    ), totals as (
      select coalesce(sum(size_bytes),0) bytes,count(*) items,
        coalesce(sum(size_bytes) filter(where created_at>=now()-interval '7 days'),0) added from files
    ), accounts as (
      select u.id,p.display_name as name,u.email,u.email_confirmed_at is not null verified,
        cloud_private.console_status(u.id,u.banned_until) status,
        p.quota_bytes/1e9 quota,coalesce(f.bytes,0)/1e9 used,coalesce(f.items,0) files,
        (array['blue','orange','mint','rose','purple','lilac'])[1+get_byte(uuid_send(u.id),0)%6] color
      from auth.users u join public.cloud_profiles p on p.user_id=u.id
      left join (select owner_id,sum(size_bytes) bytes,count(*) items from files group by owner_id) f on f.owner_id=u.id
      where u.deleted_at is null
    ), filtered as (
      select * from accounts where (coalesce(params->>'status','All statuses') in ('All statuses',status))
        and strpos(lower(concat_ws(' ',name,email,id)),lower(btrim(coalesce(params->>'search',''))))>0
    ), page_rows as (
      select * from filtered order by
        case when order_by='Least storage' then used end,
        case when order_by='Name A–Z' then lower(name) end,
        case when order_by='Name Z–A' then lower(name) end desc,
        case when order_by='Most files' then files end desc,
        case when order_by='Highest quota' then quota end desc,
        used desc,id limit n offset (pg-1)::bigint*n
    ), days as (
      select d,coalesce(sum(f.size_bytes),0)/1e9 amount from generate_series(0,29) d
        left join files f on f.created_at < current_date-(29-d)+1 group by d
    ), kinds as (
      select k,coalesce(sum(f.size_bytes),0) amount from unnest(array['Video','Archives','Images','Other']) k
        left join files f on f.category=k group by k
    )
    select jsonb_build_object('profiles',coalesce((select jsonb_agg(r) from page_rows r),'[]'),
      'total',(select count(*) from filtered),'summary',jsonb_build_object(
      'count',(select count(*) from accounts),'used',t.bytes/1e9,'files',t.items,'added',t.added/1e9,
      'growth',(select jsonb_agg(amount order by d) from days),
      'types',(select jsonb_object_agg(k,coalesce(round(100*amount/nullif(t.bytes,0),1),0)) from kinds)))
      into result from totals t;
    return result;
  elsif operation in ('detail','items') then
    target:=(params->>'id')::uuid;
    folder:=nullif(params->>'folder','')::uuid;
    select jsonb_build_object('id',u.id,'email',u.email,'name',p.display_name,'verified',u.email_confirmed_at is not null,
      'status',cloud_private.console_status(u.id,u.banned_until),'used',p.committed_bytes/1e9,
      'quota',p.quota_bytes/1e9,'reserved',p.reserved_bytes/1e9,'available',p.available_bytes/1e9,
      'expiresAt',(select extract(epoch from expires_at)*1000 from cloud_private.console_access where subject=u.id),
      'deleting',exists(select from cloud_private.console_access where subject=u.id and state='Deleting'),
      'protected',u.banned_until>now() or exists(select from cloud_private.console_admins where actor=u.id)
        or exists(select from cloud_private.quota_admins where user_id=u.id)
        or exists(select from cloud_private.console_invitations where subject=u.id),
      'files',(select count(*) from public.cloud_items where owner_id=target and kind<>'folder'))
      into profile from cloud_private.usage p join auth.users u on u.id=p.user_id
      where u.id=target and u.deleted_at is null;
    if profile is null then raise insufficient_privilege; end if;
    if operation='detail' then
      return jsonb_build_object('profile',profile,'items','[]'::jsonb,'denied',not permitted);
    end if;
    if not permitted then raise insufficient_privilege; end if;
    n:=coalesce((params->>'size')::int,25);
    pg:=coalesce((params->>'page')::int,1);
    if n not between 1 and 250 or pg not between 1 and 10000000 then raise invalid_parameter_value; end if;
    if folder is not null and not exists(select 1 from public.cloud_items
      where id=folder and owner_id=target and kind='folder')
      then raise insufficient_privilege; end if;
    insert into cloud_private.console_reads(actor,subject,folder) values(who,target,folder);
    with matches as (
      select id,name,parent_id,kind,size_bytes,trashed_at from public.cloud_items
        where owner_id=target and (case when folder is not null then parent_id=folder
          when params->>'trash'='true' then trashed_at is not null and not exists(
            select from public.cloud_items parent where parent.id=cloud_items.parent_id and parent.owner_id=target and parent.trashed_at is not null)
          else parent_id is null and trashed_at is null end)
        and (folder is null or trashed_at is null or params->>'trash'='true')
        and strpos(lower(name),lower(btrim(coalesce(params->>'search',''))))>0
    ), page_items as (
      select * from matches order by kind<>'folder',lower(name),id limit n offset (pg-1)::bigint*n
    )
    select jsonb_build_object('total',(select count(*) from matches),
      'items',coalesce(jsonb_agg(jsonb_build_object('id',i.id,'name',i.name,'parent',coalesce(i.parent_id::text,''),
        'kind',initcap(i.kind),'size',case when i.kind='folder' then (select count(*) from public.cloud_items c
          where c.owner_id=target and c.parent_id=i.id and (c.trashed_at is null or params->>'trash'='true')) else i.size_bytes end)
        order by i.kind<>'folder',lower(i.name),i.id),'[]'::jsonb))
      into result from page_items i;
    return result;
  end if;
  raise invalid_parameter_value;
end $$;
commit;
