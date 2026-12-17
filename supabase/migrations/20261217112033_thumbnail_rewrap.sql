-- Permit the existing signed worker to rewrap a derivative under the active root revision.
grant update (wrapped, encryption_ref) on cloud_private.media_derivatives to service_role;
