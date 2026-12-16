-- Applied to ProjectCloud as 20261216031643 (quota).
begin;
create schema cloud_private;
revoke all on schema cloud_private from public, anon, authenticated, service_role;
grant usage on schema cloud_private to service_role;
-- Only the data owner provisions administrators. No role from user metadata.
create table cloud_private.quota_admins (
  user_id uuid primary key references auth.users(id) on delete cascade
);
create table cloud_private.settings (
  singleton boolean primary key default true check (singleton),
  default_bytes bigint not null check (default_bytes >= 0),
  uploads_enabled boolean not null default false,
  thresholds smallint[] not null default '{75,90,100}'
    check (cardinality(thresholds) between 1 and 12 and array_position(thresholds,null) is null
           and 0 < all(thresholds) and 100 >= all(thresholds) and 100 = any(thresholds))
);
insert into cloud_private.settings(default_bytes) values (100000000000);

create table cloud_private.quota_history (
  request_id uuid primary key,
  actor_id uuid not null,
  target_id uuid, -- null denotes the signup default
  old_bytes bigint not null,
  new_bytes bigint not null check (new_bytes >= 0),
  reason text not null check (length(btrim(reason)) between 1 and 500),
  changed_at timestamptz not null default clock_timestamp()
);
-- Deliberately no cascading identity FK on history.
create index quota_by_target on cloud_private.quota_history(target_id,changed_at desc);
create index quota_by_actor on cloud_private.quota_history(actor_id,changed_at desc);
alter table cloud_private.settings enable row level security;
alter table cloud_private.quota_admins enable row level security;
alter table cloud_private.quota_history enable row level security;
revoke all on all tables in schema cloud_private from public,anon,authenticated,service_role;

-- Supabase default grants include TRUNCATE for some creators. RLS does not guard it.
revoke all on public.cloud_profiles from service_role;
grant select,update(display_name) on public.cloud_profiles to service_role;
revoke insert(user_id,display_name) on public.cloud_profiles from authenticated;
revoke execute on function public.rls_auto_enable() from public,anon,authenticated,service_role;

create function cloud_private.signup_quota() returns bigint
language sql stable set search_path='' as $$
  select default_bytes from cloud_private.settings where singleton
$$;
alter table public.cloud_profiles alter column quota_bytes set default cloud_private.signup_quota();

create function cloud_private.provision() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  insert into public.cloud_profiles(user_id,display_name)
  values(new.id,'CloudSpace user') on conflict(user_id) do nothing;
  return new;
end $$;
create trigger cloud_signup after insert on auth.users
  for each row execute function cloud_private.provision();
insert into public.cloud_profiles(user_id,display_name)
  select id,'CloudSpace user' from auth.users on conflict(user_id) do nothing;

-- Only a backend with a verified actor identity may call these routines.
create function cloud_private.assert_admin(actor uuid) returns void
language plpgsql set search_path='' as $$
begin
  perform 1 from cloud_private.quota_admins where user_id=actor for share;
  if not found then raise exception 'Quota administrator required' using errcode='42501'; end if;
end $$;

-- Derive the reservation from the existing transfer. The second proposal
-- binds new uploads to private B2 sessions. Count legacy active jobs conservatively.
create index cloud_active_uploads on public.cloud_transfers(user_id) include(total_bytes)
  where direction='upload' and status in ('queued','running','paused');
create index cloud_quota_search on public.cloud_profiles(lower(display_name) text_pattern_ops);
create view cloud_private.usage as
select p.user_id,p.display_name,p.quota_bytes,f.committed_bytes,r.reserved_bytes,
  greatest(0::bigint,p.quota_bytes-f.committed_bytes-r.reserved_bytes) as available_bytes,
  case when p.quota_bytes=0 then null
       else round(100.0*(f.committed_bytes::numeric+r.reserved_bytes)/p.quota_bytes,2) end as utilization_pct,
  f.committed_bytes::numeric+r.reserved_bytes > p.quota_bytes as over_limit
from public.cloud_profiles p
cross join lateral (select coalesce(sum(size_bytes),0)::bigint as committed_bytes
  from public.cloud_items where owner_id=p.user_id and kind<>'folder') f
cross join lateral (select coalesce(sum(total_bytes),0)::bigint as reserved_bytes
  from public.cloud_transfers where user_id=p.user_id and direction='upload'
    and status in ('queued','running','paused')) r;

-- Descendants of trashed folders may have no timestamp themselves.
create function cloud_private.trash_bytes(subject uuid) returns bigint
language sql stable set search_path='' as $$
  with recursive trash(id) as (
    select id from public.cloud_items where owner_id=subject and trashed_at is not null
    union
    select i.id from public.cloud_items i join trash t on t.id=i.parent_id where i.owner_id=subject
  )
  select coalesce(sum(i.size_bytes),0)::bigint from trash t join public.cloud_items i on i.id=t.id
    where i.kind<>'folder'
$$;

create function cloud_private.quota_report(actor uuid, prefix text default '', min_bytes bigint default 0,
  min_pct numeric default 0, after_user uuid default null, page_size integer default 50)
returns table(user_id uuid,display_name text,quota_bytes bigint,committed_bytes bigint,
  reserved_bytes bigint,available_bytes bigint,utilization_pct numeric,over_limit boolean,trash_bytes bigint)
language plpgsql security definer set search_path='' as $$
begin
  perform cloud_private.assert_admin(actor);
  return query select u.*,cloud_private.trash_bytes(u.user_id) from cloud_private.usage u
    where (after_user is null or u.user_id>after_user)
      and (starts_with(lower(u.display_name),lower(prefix)) or starts_with(u.user_id::text,prefix))
      and u.committed_bytes>=min_bytes
      and (min_pct=0 or u.utilization_pct>=min_pct or u.over_limit)
    order by u.user_id limit greatest(1,least(page_size,100));
end $$;

create function cloud_private.history(actor uuid,subject uuid)
returns setof cloud_private.quota_history language plpgsql security definer set search_path='' as $$
begin
  perform cloud_private.assert_admin(actor);
  return query select * from cloud_private.quota_history
    where target_id is not distinct from subject order by changed_at desc;
end $$;

-- Remember the last band, including downward transitions. Never send three alerts at once.
alter table public.cloud_profiles add column storage_band smallint not null default 0
  check (storage_band between 0 and 101);
create function cloud_private.notify_usage(subject uuid) returns void
language plpgsql set search_path='' as $$
declare u cloud_private.usage; band int; prev int; occupied numeric; notice_text text;
begin
  select * into strict u from cloud_private.usage where user_id=subject;
  occupied:=u.committed_bytes::numeric+u.reserved_bytes;
  select storage_band into prev from public.cloud_profiles where user_id=subject;
  select coalesce(max(b),0) into band from cloud_private.settings s,unnest(s.thresholds) b
    where u.quota_bytes>0 and occupied*100>=u.quota_bytes::numeric*b;
  if u.over_limit then band:=101;
  elsif u.quota_bytes=0 then band:=100; end if;
  if band=prev then return; end if;
  update public.cloud_profiles set storage_band=band where user_id=subject;
  if band>prev and (band>=100 or coalesce((select notify_storage from public.cloud_preferences
      where user_id=subject),true)) then
    notice_text:=case when band=101 then 'Storage quota exceeded. Downloads and deletion remain available.'
      when band=100 then 'Storage is full. Free space before uploading.'
      else format('Storage has reached %s%% including pending uploads.',band) end;
    insert into public.cloud_notifications(user_id,message)
      select subject,notice_text where not exists (
        select from public.cloud_notifications where user_id=subject and message=notice_text
          and created_at>now()-interval '24 hours');
  end if;
end $$;

create function cloud_private.set_quota(actor uuid,subject uuid,bytes bigint,why text,request uuid)
returns void language plpgsql security definer set search_path='' as $$
declare prior cloud_private.quota_history; previous bigint;
begin
  perform cloud_private.assert_admin(actor);
  if actor=subject then raise exception 'Self assignment denied' using errcode='42501'; end if;
  if request is null then raise exception 'Request id required'; end if;
  perform pg_advisory_xact_lock(hashtextextended(request::text,1));
  select * into prior from cloud_private.quota_history where request_id=request;
  if found then
    if (actor,subject,bytes,why) is distinct from (prior.actor_id,prior.target_id,prior.new_bytes,prior.reason)
      then raise exception 'Request id conflict'; end if;
    return;
  end if;
  if subject is null then
    select default_bytes into strict previous from cloud_private.settings where singleton for update;
    update cloud_private.settings set default_bytes=bytes where singleton;
  else
    select quota_bytes into strict previous from public.cloud_profiles where user_id=subject for update;
    update public.cloud_profiles set quota_bytes=bytes where user_id=subject;
    perform cloud_private.notify_usage(subject);
  end if;
  insert into cloud_private.quota_history(request_id,actor_id,target_id,old_bytes,new_bytes,reason)
    values(request,actor,subject,previous,bytes,why);
end $$;

revoke all on all functions in schema cloud_private from public,anon,authenticated,service_role;
revoke all on cloud_private.usage from public,anon,authenticated,service_role;
grant execute on function cloud_private.quota_report,cloud_private.history,cloud_private.set_quota to service_role;
commit;
