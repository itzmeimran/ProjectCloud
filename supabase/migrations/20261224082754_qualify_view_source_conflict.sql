create or replace function cloud_private.record_shared_read(subject uuid,owner uuid,resource uuid,purpose text)
returns void language plpgsql security definer set search_path='' as $$
declare preview uuid:=nullif(current_setting('projectcloud.preview_id',true),'')::uuid;
  viewer bigint;
  until_at timestamptz;
begin
  if purpose not in ('read','thumbnailRead') or subject=owner then raise exception 'Invalid read event'; end if;
  if exists(select from public.cloud_single_views where item_id=resource and recipient_id=subject) then
    if purpose <> 'read' or preview is null then raise insufficient_privilege; end if;
    update public.cloud_single_views v
      set opened_at=coalesce(v.opened_at,clock_timestamp()),preview_id=preview
      where v.item_id=resource and v.recipient_id=subject and v.owner_id=owner
        and (v.opened_at is null or (v.preview_id=preview and v.opened_at>now()-interval '4 hours'))
        and exists(select from public.cloud_shares s where s.item_id=resource and s.owner_id=owner
          and s.recipient_id=subject and (s.expires_at is null or s.expires_at>clock_timestamp()));
    if not found then raise insufficient_privilege; end if;
  end if;
  if preview is not null and purpose='read' then
    until_at:=clock_timestamp()+interval '35 seconds';
    insert into public.cloud_file_views(owner_id,item_id,recipient_id,initials,active_until)
      select owner,resource,subject,coalesce((
        select upper(left(parts[1],1)||coalesce(left(parts[2],1),''))
        from (select regexp_split_to_array(trim(display_name),'[[:space:]]+') parts
              from public.cloud_profiles where user_id=subject) p
      ),'?'),until_at
      on conflict(item_id,recipient_id) do update set active_until=excluded.active_until,
        initials=excluded.initials,last_seen=clock_timestamp()
      returning id into viewer;
    delete from cloud_private.view_sources where view_id=viewer and active_until<now()-interval '4 hours';
    insert into cloud_private.view_sources as src values(preview,viewer,until_at)
      on conflict on constraint view_sources_pkey do update set active_until=excluded.active_until where src.view_id=viewer;
    if not found then raise insufficient_privilege; end if;
  end if;
  insert into cloud_private.share_events(actor,owner_id,item_id,recipient_id,operation)
    values(subject,owner,resource,subject,purpose);
end $$;
