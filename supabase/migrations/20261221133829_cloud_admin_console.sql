-- Additive extension to the existing Project Cloud project. No memberships are seeded.
begin;
create table cloud_private.console_admins (
  actor uuid primary key references auth.users(id) on delete cascade,
  may_list_files boolean not null default false
);
create table cloud_private.console_preferences (
  actor uuid references cloud_private.console_admins(actor) on delete cascade,
  grid text not null check(grid in ('profiles','overview','files')),
  value jsonb not null,
  primary key(actor,grid)
);
create table cloud_private.console_reads (
  id bigint generated always as identity primary key, actor uuid not null,
  subject uuid not null, folder uuid, happened_at timestamptz not null default now()
);
alter table cloud_private.console_admins enable row level security;
alter table cloud_private.console_preferences enable row level security;
alter table cloud_private.console_reads enable row level security;
revoke all on cloud_private.console_admins,cloud_private.console_preferences,cloud_private.console_reads
  from public,anon,authenticated,service_role;

create function cloud_private.console_request(operation text, params jsonb)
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
        case when u.banned_until>now() then 'Blocked' else 'Active' end status,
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
      'status',case when u.banned_until>now() then 'Blocked' else 'Active' end,'used',p.committed_bytes/1e9,
      'quota',p.quota_bytes/1e9,'reserved',p.reserved_bytes/1e9,'available',p.available_bytes/1e9,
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
      where id=folder and owner_id=target and kind='folder' and trashed_at is null)
      then raise insufficient_privilege; end if;
    insert into cloud_private.console_reads(actor,subject,folder) values(who,target,folder);
    with matches as (
      select id,name,parent_id,kind,size_bytes from public.cloud_items
        where owner_id=target and trashed_at is null and parent_id is not distinct from folder
        and strpos(lower(name),lower(btrim(coalesce(params->>'search',''))))>0
    ), page_items as (
      select * from matches order by kind<>'folder',lower(name),id limit n offset (pg-1)::bigint*n
    )
    select jsonb_build_object('total',(select count(*) from matches),
      'items',coalesce(jsonb_agg(jsonb_build_object('id',i.id,'name',i.name,'parent',coalesce(i.parent_id::text,''),
        'kind',initcap(i.kind),'size',case when i.kind='folder' then (select count(*) from public.cloud_items c
          where c.owner_id=target and c.parent_id=i.id and c.trashed_at is null) else i.size_bytes end)
        order by i.kind<>'folder',lower(i.name),i.id),'[]'::jsonb))
      into result from page_items i;
    return result;
  end if;
  raise invalid_parameter_value;
end $$;
revoke all on function cloud_private.console_request from public,anon,service_role;
grant execute on function cloud_private.console_request to authenticated;
create function public.cloud_console(operation text,params jsonb)
returns jsonb language sql security invoker set search_path='' as $$
  select cloud_private.console_request(operation,params)
$$;
revoke all on function public.cloud_console from public,anon,service_role;
grant execute on function public.cloud_console to authenticated;
commit;
