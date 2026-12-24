CREATE OR REPLACE FUNCTION cloud_private.progress(subject uuid, request uuid, next_status text, done bigint)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare job public.cloud_transfers; deadline timestamptz;
begin
  -- Active states all reserve the same total. Let independent transfers
  -- report progress concurrently, while quota changes and finish still
  -- require the exclusive profile lock. Serialize changes to the same job.
  if next_status in ('running','paused') then
    if current_setting('transaction_isolation')<>'read committed' then raise exception 'Use read committed'; end if;
    perform 1 from public.cloud_profiles where user_id=subject for share;
    if not found then raise exception 'Missing profile'; end if;
  else
    perform cloud_private.lock_owner(subject);
  end if;
  select * into strict job from public.cloud_transfers where id=request and user_id=subject and direction='upload' for update;
  select expires_at into strict deadline from cloud_private.uploads where transfer_id=request;
  if next_status not in ('paused','running','cancelled','failed') then raise exception 'Invalid status'; end if;
  if job.status in ('complete','cancelled','failed') then
    if job.status=next_status then return; end if;
    raise exception 'Terminal transfer';
  end if;
  if next_status in ('cancelled','failed') then
    update cloud_private.uploads set cleanup_pending=true where transfer_id=request;
    done:=job.transferred_bytes;
  elsif deadline<=clock_timestamp() then raise exception 'Expired upload';
  end if;
  update public.cloud_transfers set status=next_status,transferred_bytes=done where id=request;
  if next_status in ('cancelled','failed') then perform cloud_private.notify_usage(subject); end if;
end $function$;
