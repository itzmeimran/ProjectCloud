set local lock_timeout='3s';

-- These private queues have no app grants. Their callers are the service role
-- and the existing database-owner path publication functions.
alter table cloud_private.folder_markers enable row level security;
alter table cloud_private.path_jobs enable row level security;
alter table cloud_private.retired_versions enable row level security;

-- Only newly deleted items need cleanup. Older tombstones were already swept.
alter table cloud_private.vault_files add column cleanup_after timestamptz;
grant update(cleanup_after) on cloud_private.vault_files to service_role;
create index vault_cleanup_due on cloud_private.vault_files(cleanup_after)
  where deleted and cleanup_after is not null;

-- The verifier only had column-level UPDATE on the original envelope fields.
grant update(verification_checkpoint) on cloud_private.file_envelopes to service_role;
