begin;
-- Envelopes follow upload receipts when a fully cleaned account is offboarded.
alter table cloud_private.file_envelopes
  drop constraint file_envelopes_version_id_fkey,
  add constraint file_envelopes_version_id_fkey foreign key(version_id)
    references cloud_private.uploads(transfer_id) on delete cascade;

-- Only the verified physical purge path removes an object mapping.
create function cloud_private.erase_purged_envelope() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  delete from cloud_private.file_envelopes e using cloud_private.uploads u
  where e.version_id=old.item_id and u.transfer_id=e.version_id
    and u.object_key=old.object_key and u.verified_version=old.b2_version;
  return old;
end $$;
revoke all on function cloud_private.erase_purged_envelope() from public,anon,authenticated,service_role;
create trigger erase_purged_envelope after delete on public.cloud_objects
  for each row execute function cloud_private.erase_purged_envelope();
commit;
