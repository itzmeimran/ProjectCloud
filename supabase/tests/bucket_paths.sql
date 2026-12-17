begin;
do $$
declare u uuid:=gen_random_uuid(); other_user uuid:=gen_random_uuid(); folder uuid:=gen_random_uuid();
  child uuid:=gen_random_uuid(); file_id uuid:=gen_random_uuid(); job uuid; staging text;
begin
  update cloud_private.settings set registration_mode='open',uploads_enabled=true;
  insert into auth.users(id,email_confirmed_at) values(u,now()),(other_user,now());
  perform cloud_private.create_folder(u,folder,null,'Trips');
  perform cloud_private.create_folder(u,child,folder,'Day 2');
  perform cloud_private.create_folder(other_user,gen_random_uuid(),null,'Trips');
  staging:=cloud_private.reserve(u,file_id,child,'photo #1.jpg','image',100,128);
  assert staging=u::text||'/.projectcloud/uploads/'||file_id::text;
  assert cloud_private.finish(u,file_id,staging,'original',128,true);
  assert (select destination=u::text||'/Trips/Day 2/photo #1.jpg' from cloud_private.path_changes where item_id=file_id);
  assert (select destination=other_user::text||'/Trips/.bzEmpty' from cloud_private.path_changes where owner_id=other_user);
  insert into cloud_private.path_jobs(owner_id,item_id,kind,source,receipt,destination,bytes)
    select * from cloud_private.path_changes where item_id=file_id returning id into job;
  perform cloud_private.publish_path(job,'first-copy');
  assert (select verified_version='first-copy' and object_key=u::text||'/Trips/Day 2/photo #1.jpg'
    from cloud_private.uploads where transfer_id=file_id);
  assert exists(select from cloud_private.retired_versions where object_key=staging and receipt='original');
  update public.cloud_items set name='Summer' where id=folder;
  assert (select destination=u::text||'/Summer/Day 2/photo #1.jpg' from cloud_private.path_changes where item_id=file_id);
  update public.cloud_items set parent_id=null where id=child;
  update public.cloud_items set name='sunrise.jpg' where id=file_id;
  assert (select destination=u::text||'/Day 2/sunrise.jpg' from cloud_private.path_changes where item_id=file_id);
  update public.cloud_items set parent_id=null where id=file_id;
  assert (select destination=u::text||'/sunrise.jpg' from cloud_private.path_changes where item_id=file_id);
  assert cloud_private.queue_path_change();
end $$;
rollback;
