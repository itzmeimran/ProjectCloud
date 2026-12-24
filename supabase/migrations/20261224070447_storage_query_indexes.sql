set local lock_timeout = '3s';
-- Reserve and finish both read usage under the owner lock. Cover the sum
-- without reading filenames and other large columns from each item.
create index cloud_quota_item_bytes on public.cloud_items(owner_id)
  include(size_bytes) where kind <> 'folder';
create index cloud_claim_active on public.cloud_transfers(id)
  where status in ('queued','running','paused');
create index cloud_rotation_key on cloud_private.file_envelopes(key_id,version_id);
create index cloud_worker_expiry on cloud_private.worker_requests(used_at);
create index cloud_device_owner on cloud_private.device_checks(owner);
create index cloud_hidden_item on cloud_private.hidden_shared_items(item_id);
create index cloud_invite_recipient on cloud_private.protected_invites(recipient);
create index cloud_invite_resource on cloud_private.protected_invites(resource);
create index cloud_contribution_author on cloud_private.share_contributions(contributor);
create index cloud_contribution_folder on cloud_private.share_contributions(folder);
create index cloud_original_owner on public.cloud_original_limits(owner);
