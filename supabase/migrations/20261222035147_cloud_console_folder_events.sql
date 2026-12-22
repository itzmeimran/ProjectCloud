-- Moving a file changes both folders' counts without changing total bytes.
create or replace trigger console_dashboard_items
after insert or delete or update of kind, size_bytes, created_at, mime_type, owner_id, trashed_at, parent_id, name
on public.cloud_items for each statement execute function cloud_private.console_dashboard_changed();

-- Emptying Trash changes the recovery label before the file is purged.
create trigger console_dashboard_trash
after update of deleted_at, purge_at on cloud_private.library_purges
for each statement execute function cloud_private.console_dashboard_changed();
