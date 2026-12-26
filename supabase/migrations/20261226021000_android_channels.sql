begin;
-- All channels share the monotonic build sequence. Older apps only see stable.
alter table android_private.android_releases add constraint release_track check (
  (not (manifest ? 'channel') or (manifest->>'channel' in ('stable','beta')) is true)
  and (not (manifest ? 'delta') or (
    manifest#>>'{delta,sha256}' ~ '^[0-9a-f]{64}$'
    and (manifest#>>'{delta,base}')::int between 1 and code-1
    and (manifest#>>'{delta,bytes}')::int between 1 and (manifest->>'bytes')::int - 1
  ) is true)
);
create function android_private.channel_latest(beta boolean) returns jsonb
language sql stable security definer set search_path='' as $$
 select coalesce((select manifest from android_private.android_releases where withdrawn_at is null
 and (beta or coalesce(manifest->>'channel','stable')='stable') order by code desc limit 1),
 '{"schema":1,"package":"app.projectcloud.mobile","versionCode":0}'::jsonb)
$$;
create or replace function android_private.android_latest() returns jsonb
language sql stable security definer set search_path='' as $$ select android_private.channel_latest(false) $$;
create function public.cloud_android_beta() returns jsonb
language sql stable security invoker set search_path='' as $$ select android_private.channel_latest(true) $$;
revoke all on function android_private.channel_latest(boolean),public.cloud_android_beta() from public;
grant execute on function android_private.channel_latest(boolean),public.cloud_android_beta() to anon,authenticated;
-- Queue a minimal signal after a real publication. A missing optional push
-- configuration must leave the registry and scheduled polling operational.
create function android_private.notify_release() returns trigger
language plpgsql security definer set search_path='' as $$
declare
  hook text;
begin
  if to_regprocedure('net.http_post(text,jsonb,jsonb,jsonb,integer)') is null
    or to_regclass('vault.decrypted_secrets') is null then return new; end if;
  select decrypted_secret into hook from vault.decrypted_secrets where name='APK_WEBHOOK_SECRET';
  if length(hook)>=32 then
    perform net.http_post(
      url := 'https://eoneamhdbajbgvetxdav.supabase.co/functions/v1/android-push',
      headers := jsonb_build_object('Content-Type','application/json','x-release-secret',hook),
      body := jsonb_build_object('type','INSERT','table','android_releases','schema','android_private',
        'record',jsonb_build_object('code',new.code,'manifest',jsonb_build_object(
          'channel',coalesce(new.manifest->>'channel','stable')))),
      timeout_milliseconds := 20000);
  end if;
  return new;
exception when others then
  raise warning 'Could not enqueue Android update notification';
  return new;
end $$;
revoke all on function android_private.notify_release() from public,anon,authenticated;
create trigger android_push after insert on android_private.android_releases
for each row execute function android_private.notify_release();
commit;
