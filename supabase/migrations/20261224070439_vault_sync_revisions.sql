set local lock_timeout = '2s';
lock table cloud_private.vault_files in access exclusive mode;
-- Allocate revisions only after taking the per-account lock. Otherwise
-- a later transaction could commit first and readers could skip a change.
create sequence cloud_private.vault_changes;
revoke all on sequence cloud_private.vault_changes from public,anon,authenticated;
alter table cloud_private.vault_files add column revision bigint;
update cloud_private.vault_files set revision=nextval('cloud_private.vault_changes');
alter table cloud_private.vault_files alter column revision set not null;
create unique index vault_changes_by_account on cloud_private.vault_files(user_id,revision);
create function cloud_private.stamp_vault_change() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  perform pg_advisory_xact_lock(hashtextextended(new.user_id::text,9812));
  new.revision := nextval('cloud_private.vault_changes');
  return new;
end $$;
revoke all on function cloud_private.stamp_vault_change() from public, anon, authenticated, service_role;
create trigger stamp_vault_change before insert or update of receipt, deleted, header
  on cloud_private.vault_files for each row execute function cloud_private.stamp_vault_change();
