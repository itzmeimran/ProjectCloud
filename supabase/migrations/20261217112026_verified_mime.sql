-- Apply the verified category when finish first inserts the item. The library
-- treats kind as immutable once an item is visible.
alter table cloud_private.uploads add column verified_mime text;
grant update (verified_mime) on cloud_private.uploads to service_role;
