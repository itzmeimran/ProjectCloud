begin;
create schema android_private;
revoke all on schema android_private from public;
-- The same release ledger serializes Actions and manual publication. No table
-- is exposed to clients. Provision independent publisher tokens out of band.
create table android_private.android_publishers (
  source text primary key check (source in ('github','admin')),
  token_hash bytea not null unique check (octet_length(token_hash)=32),
  certificate text not null check (certificate ~ '^[0-9a-f]{64}$')
);
create table android_private.android_releases (
  code integer primary key check (code between 1 and 2100000000),
  manifest jsonb not null,
  source text not null references android_private.android_publishers,
  actor uuid,
  published_at timestamptz not null default now(),
  withdrawn_at timestamptz,
  withdrawn_by uuid
);
alter table android_private.android_publishers enable row level security;
alter table android_private.android_releases enable row level security;
revoke all on android_private.android_publishers, android_private.android_releases from public, anon, authenticated, service_role;

create function android_private.android_latest() returns jsonb
language sql stable security definer set search_path='' as $$
  select coalesce((select manifest from android_private.android_releases
    where withdrawn_at is null order by code desc limit 1),
    '{"schema":1,"package":"app.projectcloud.mobile","versionCode":0}'::jsonb)
$$;
create function public.cloud_android_latest() returns jsonb
language sql stable security invoker set search_path='' as $$ select android_private.android_latest() $$;
revoke all on function android_private.android_latest(),public.cloud_android_latest() from public;
grant usage on schema android_private to anon, authenticated;
grant execute on function android_private.android_latest(),public.cloud_android_latest() to anon,authenticated;

create function android_private.android_release(op text, secret text, payload jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
  who uuid := auth.uid();
  publisher android_private.android_publishers;
  previous android_private.android_releases;
  build integer;
begin
  if who is not null then
    if cloud_private.console_browsing() is not true or not exists (
      select from cloud_private.console_admins where actor=who and may_manage
    ) then raise insufficient_privilege; end if;
    if op='history' then
      return coalesce((select jsonb_agg(manifest || jsonb_build_object(
        'source',source,'publishedAt',published_at,'withdrawnAt',withdrawn_at) order by code desc)
        from (select * from android_private.android_releases order by code desc limit 50) r),'[]'::jsonb);
    end if;
  end if;

  select * into publisher from android_private.android_publishers
    where source=case when who is null then 'github' else 'admin' end
      and token_hash=sha256(convert_to(secret,'UTF8'));
  if not found or op is null or op not in ('publish','withdraw','check') then raise insufficient_privilege; end if;
  if op='withdraw' and who is null then raise insufficient_privilege; end if;
  if who is not null and op<>'check' then
    if cloud_private.console_authenticated() is not true then raise insufficient_privilege; end if;
    perform cloud_private.console_verify(false);
  end if;
  if op <> 'check' then lock table android_private.android_releases in share row exclusive mode; end if;
  select * into previous from android_private.android_releases order by code desc limit 1;
  build := (payload->>'versionCode')::integer;
  if op='withdraw' then
    update android_private.android_releases set withdrawn_at=now(),withdrawn_by=who
      where code=build and withdrawn_at is null;
    if not found then raise invalid_parameter_value; end if;
    return jsonb_build_object('withdrawn',build);
  end if;
  if (build between 1 and 2100000000 and build>coalesce(previous.code,0)
    and payload->>'certificate'=publisher.certificate
    and (previous.code is null or previous.manifest->>'certificate'=publisher.certificate)
    and payload->>'schema'='1' and payload->>'package'='app.projectcloud.mobile'
    and payload->>'version' ~ '^[0-9]{1,9}\.[0-9]{1,9}\.[0-9]{1,9}$'
    and payload->>'sha256' ~ '^[0-9a-f]{64}$'
    and (payload->>'bytes')::integer between 1 and 209715200
    and (payload->>'minSdk')::integer between 1 and 1000
    and length(payload->>'notes')<=1000 and octet_length(payload::text)<=16384
    and payload->>'origin' = 'https://project-cloud-apk.s3.eu-central-003.backblazeb2.com'
  ) is not true then raise invalid_parameter_value; end if;
  if op='publish' then
    insert into android_private.android_releases(code,manifest,source,actor) values(build,payload,publisher.source,who);
  end if;
  return payload;
end $$;
create function public.cloud_android_release(op text, secret text default null, payload jsonb default '{}')
returns jsonb language sql security invoker set search_path='' as $$
  select android_private.android_release(op,secret,payload)
$$;
revoke all on function android_private.android_release(text,text,jsonb),public.cloud_android_release(text,text,jsonb) from public;
grant execute on function android_private.android_release(text,text,jsonb),public.cloud_android_release(text,text,jsonb) to authenticated,anon;
commit;
