-- Match the session and membership checks for the profiles RPC. Never grant
-- dashboard users direct reads of other people's files or auth records.
create function cloud_private.console_dashboard_allowed()
returns boolean
language sql stable security definer set search_path = ''
as $$
  select auth.uid() is not null
    and exists (select from cloud_private.console_admins where actor = auth.uid())
    and cloud_private.console_browsing() is true
$$;
revoke all on function cloud_private.console_dashboard_allowed() from public, anon, service_role;
grant execute on function cloud_private.console_dashboard_allowed() to authenticated;

create policy console_dashboard_receive on realtime.messages
for select to authenticated using (
  (select realtime.topic()) = 'console:dashboard'
  and topic = 'console:dashboard'
  and extension = 'broadcast'
  and (select cloud_private.console_dashboard_allowed())
);

-- One private hint per statement, even for a batch. File writers have no
-- permission to send broadcasts directly. The RPC remains the source of truth.
create function cloud_private.console_dashboard_changed()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  perform realtime.send('{}'::jsonb, 'changed', 'console:dashboard', true);
  return null;
exception when others then
  -- A notification outage must not block storage writes.
  raise warning 'Dashboard notification failed (%)', sqlstate;
  return null;
end
$$;
revoke all on function cloud_private.console_dashboard_changed() from public, anon, authenticated, service_role;

create trigger console_dashboard_items
after insert or delete or update of kind, size_bytes, created_at, mime_type, owner_id, trashed_at
on public.cloud_items for each statement execute function cloud_private.console_dashboard_changed();

create trigger console_dashboard_profiles
after insert or delete or update of display_name, quota_bytes
on public.cloud_profiles for each statement execute function cloud_private.console_dashboard_changed();

create trigger console_dashboard_access
after insert or update or delete on cloud_private.console_access
for each statement execute function cloud_private.console_dashboard_changed();

create trigger console_dashboard_users
after update of email, email_confirmed_at, banned_until, deleted_at on auth.users
for each statement execute function cloud_private.console_dashboard_changed();
