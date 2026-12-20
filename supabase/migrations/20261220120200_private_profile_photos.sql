begin;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('cloud-profile-photos', 'cloud-profile-photos', false, 10485760,
  array['image/jpeg', 'image/png', 'image/webp']);

create policy cloud_profile_photo_select on storage.objects
  for select to authenticated using (
    bucket_id = 'cloud-profile-photos'
    and name = (select auth.uid())::text || '/avatar'
    and (select cloud_private.session_allowed())
  );

create policy cloud_profile_photo_insert on storage.objects
  for insert to authenticated with check (
    bucket_id = 'cloud-profile-photos'
    and name = (select auth.uid())::text || '/avatar'
    and (select cloud_private.session_allowed())
  );

create policy cloud_profile_photo_update on storage.objects
  for update to authenticated using (
    bucket_id = 'cloud-profile-photos'
    and name = (select auth.uid())::text || '/avatar'
    and (select cloud_private.session_allowed())
  ) with check (
    bucket_id = 'cloud-profile-photos'
    and name = (select auth.uid())::text || '/avatar'
    and (select cloud_private.session_allowed())
  );

commit;
