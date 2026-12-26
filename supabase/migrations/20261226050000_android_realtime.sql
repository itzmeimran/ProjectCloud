begin;
drop trigger if exists android_push on android_private.android_releases;
drop function if exists android_private.notify_release();

-- Expose only a revision counter. No manifests, keys or download URLs.
create table public.android_update_signal (
  singleton boolean primary key default true check (singleton),
  revision bigint not null default 0
);
insert into public.android_update_signal default values;
alter table public.android_update_signal enable row level security;
revoke all on public.android_update_signal from public, anon, authenticated;
grant select on public.android_update_signal to anon, authenticated;
create policy read_android_signal on public.android_update_signal
  for select to anon, authenticated using (true);
alter publication supabase_realtime add table public.android_update_signal;

create function android_private.signal_android_update() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  update public.android_update_signal set revision = revision + 1 where singleton;
  return new;
end $$;
revoke all on function android_private.signal_android_update() from public, anon, authenticated;
create trigger android_realtime after insert or update of withdrawn_at on android_private.android_releases
for each row execute function android_private.signal_android_update();
commit;
