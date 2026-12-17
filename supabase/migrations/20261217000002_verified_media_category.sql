-- Generic container types retain the existing category until a track is identified.
create function cloud_private.classify_verified_media() returns trigger
language plpgsql set search_path = '' as $$
declare detected text;
begin
  if new.kind <> 'folder' then
    select u.verified_mime into detected from cloud_private.uploads u
      join public.cloud_transfers t on t.id=u.transfer_id
      where u.transfer_id=new.id and t.user_id=new.owner_id and u.verified_mime is not null;
    if not found then return new; end if;
    new.mime_type := detected;
    case
      when new.mime_type in ('image/png','image/jpeg','image/gif','image/webp','image/heic','image/avif') then new.kind := 'image';
      when new.mime_type in ('audio/flac','audio/wav','audio/mp4') then new.kind := 'audio';
      when new.mime_type = 'video/mp4' then new.kind := 'video';
      when new.mime_type = 'application/pdf' then new.kind := 'document';
      else null;
    end case;
  end if;
  return new;
end $$;
revoke all on function cloud_private.classify_verified_media() from public, anon, authenticated;
create trigger classify_verified_media before insert on public.cloud_items
for each row
execute function cloud_private.classify_verified_media();
