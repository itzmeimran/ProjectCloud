-- Role labels describe existing memberships. Only the existing authorization
-- checks can grant access to the console, quota actions, or files.
begin;

create table cloud_private.support_staff (
  user_id uuid primary key references auth.users(id) on delete cascade
);
alter table cloud_private.support_staff enable row level security;
revoke all on cloud_private.support_staff from public, anon, authenticated, service_role;

create view cloud_private.account_roles with (security_invoker = true) as
select u.id as user_id, array_remove(array[
  case when p.user_id is not null then 'User' end,
  case when c.actor is not null or q.user_id is not null then 'Admin' end,
  case when s.user_id is not null then 'Support' end
], null) as roles
from auth.users u
left join public.cloud_profiles p on p.user_id = u.id
left join cloud_private.console_admins c on c.actor = u.id
left join cloud_private.quota_admins q on q.user_id = u.id
left join cloud_private.support_staff s on s.user_id = u.id
where u.deleted_at is null;
revoke all on cloud_private.account_roles from public, anon, authenticated, service_role;

-- Add labels only to the existing admin queries. Keep their session checks,
-- pagination, file permissions and audit logic intact.
do $migration$
declare
  definition text := pg_get_functiondef('cloud_private.console_request(text,jsonb)'::regprocedure);
  list_field constant text := 'u.email_confirmed_at is not null verified,';
  detail_field constant text := $sql$'verified',u.email_confirmed_at is not null,$sql$;
  labels constant text := '(select r.roles from cloud_private.account_roles r where r.user_id=u.id)';
begin
  if strpos(definition, list_field) = 0 or strpos(definition, detail_field) = 0 then
    raise exception 'Unexpected console_request profile fields';
  end if;
  definition := replace(definition, list_field, list_field || labels || ' as roles,');
  execute replace(definition, detail_field, detail_field || '''roles'',' || labels || ',');
end $migration$;

commit;
