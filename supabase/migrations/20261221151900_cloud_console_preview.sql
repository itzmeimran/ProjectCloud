-- Only the signed preview reader supplies verified user claims in this transaction.
-- A preview is a single audited read. It never creates a reusable export ticket.
create function cloud_private.console_preview(
  receipt uuid, owner_uuid uuid, file_id uuid, provider_id text, testing boolean
) returns void language plpgsql security definer set search_path='' as $$
begin
  if auth.uid() is null or cloud_private.console_browsing() is not true
    or cloud_private.console_can_export() is not true
    or testing is distinct from (auth.jwt()->>'aal'='aal1')
    or (testing and cloud_private.console_testing_access() is not true)
    then raise insufficient_privilege; end if;

  insert into cloud_private.content_access_events(request_id,actor,version_id,provider_version,reason,action)
    select receipt,auth.uid(),i.id,o.b2_version,'Console file preview','redeem'
    from public.cloud_items i join public.cloud_objects o on o.item_id=i.id
    where i.id=file_id and i.owner_id=owner_uuid and i.kind<>'folder'
      and o.verified_at is not null and o.deleting_at is null and o.b2_version=provider_id;
  if not found then raise insufficient_privilege; end if;
end $$;
revoke all on function cloud_private.console_preview from public,anon,authenticated;
grant execute on function cloud_private.console_preview to service_role;
