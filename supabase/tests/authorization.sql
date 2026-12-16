-- Synthetic identities only. Run through run.cjs, never against the hosted database.
begin;
set plpgsql.check_asserts=on;
create function pg_temp.denied(stmt text, expected text default '42501') returns void language plpgsql as $$
begin
  begin
    execute stmt;
  exception when others then
    if sqlstate=expected then return; end if;
    raise;
  end;
  raise exception 'Expected rejection of %',stmt;
end $$;
do $$
declare
  a uuid:='00000000-0000-0000-0000-000000000001';
  b uuid:=gen_random_uuid(); c uuid:=gen_random_uuid(); folder uuid:=gen_random_uuid();
  job uuid:=gen_random_uuid(); bad uuid:=gen_random_uuid(); token uuid:=gen_random_uuid();
  loc text; badloc text; child uuid:=gen_random_uuid();
begin
  assert (select quota_bytes=100000000000 from cloud_profiles where user_id=a);
  insert into auth.users values(b);
  insert into cloud_private.quota_admins values(b);
  set local role service_role;
  perform pg_temp.denied(format('update cloud_profiles set quota_bytes=0 where user_id=%L',a));
  perform pg_temp.denied(format('select cloud_private.set_quota(%L,%L,0,''deny'',gen_random_uuid())',a,b));
  perform pg_temp.denied(format('select cloud_private.set_quota(%L,%L,0,''deny'',gen_random_uuid())',b,b));
  perform cloud_private.set_quota(b,null,200000000000,'New default',token);
  perform cloud_private.set_quota(b,null,200000000000,'New default',token);
  assert (select count(*)=1 from cloud_private.history(b,null));
  perform pg_temp.denied('delete from cloud_private.quota_history');
  reset role;
  insert into auth.users values(c);
  assert (select quota_bytes=200000000000 from cloud_profiles where user_id=c);
  assert (select quota_bytes=100000000000 from cloud_profiles where user_id=a);
  insert into cloud_items(id,owner_id,name,kind) values(folder,a,'Photos','folder');
  perform pg_temp.denied(format('insert into cloud_items(owner_id,parent_id,name,kind) values(%L,%L,''X'',''folder'')',b,folder),'P0001');
  insert into cloud_shares(owner_id,item_id,recipient_id,permission,expires_at)
    values(a,folder,b,'viewer',now()-interval '1 day'),(a,folder,c,'viewer',now()+interval '1 day');
  perform set_config('request.jwt.claim.sub',b::text,true);
  set local role authenticated;
  assert not exists(select from cloud_items);
  assert not exists(select from cloud_shares);
  assert (select count(*)=1 from cloud_profiles);
  perform pg_temp.denied('update cloud_profiles set quota_bytes=1');
  perform pg_temp.denied('select * from cloud_objects');
  perform pg_temp.denied('insert into cloud_shares default values');
  perform pg_temp.denied('insert into cloud_private.quota_admins default values');
  perform pg_temp.denied('update cloud_transfers set status=''complete''');
  perform pg_temp.denied(format('insert into cloud_item_state(user_id,item_id) values(%L,%L)',b,folder));
  perform set_config('request.jwt.claim.sub',c::text,true);
  assert (select count(*)=1 from cloud_shares);
  assert not exists(select from cloud_items);
  set local role anon;
  perform pg_temp.denied('select * from cloud_profiles');
  reset role;
  perform pg_temp.denied(format('select cloud_private.reserve(%L,gen_random_uuid(),null,''hold'',''other'',1,1)',a),'P0001');
  update cloud_private.settings set uploads_enabled=true;
  set local role service_role;
  perform cloud_private.create_folder(a,child,folder,'Nested');
  perform cloud_private.create_folder(a,child,folder,'Nested');
  perform pg_temp.denied(format('update cloud_items set parent_id=%L where id=%L',child,folder),'P0001');
  perform pg_temp.denied('insert into cloud_items default values');
  loc:=cloud_private.reserve(a,job,folder,'test.jpg','image',90000000000,90000000100);
  assert loc=cloud_private.reserve(a,job,folder,'test.jpg','image',90000000000,90000000100);
  assert (select count(*)=1 from cloud_notifications where user_id=a);
  perform pg_temp.denied(format('select cloud_private.reserve(%L,gen_random_uuid(),null,''large'',''other'',10000000001,10000000001)',a),'P0001');
  perform cloud_private.progress(a,job,'paused',100);
  perform cloud_private.progress(a,job,'running',100);
  perform pg_temp.denied(format('select cloud_private.progress(%L,%L,''running'',-1)',a,job),'23514');
  perform pg_temp.denied(format('select cloud_private.progress(%L,%L,''running'',90000000001)',a,job),'23514');
  assert cloud_private.finish(a,job,loc,'v1',90000000100,true);
  assert cloud_private.finish(a,job,loc,'v1',90000000100,true);
  assert (select known_object_bytes=90000000100 and reserved_bytes=0 from cloud_private.platform_usage);
  perform pg_temp.denied(format('select cloud_private.create_folder(%L,gen_random_uuid(),%L,''Bad'')',a,job),'P0001');
  assert (select count(*)=1 from cloud_notifications where user_id=a);
  update cloud_items set trashed_at=now() where id=folder;
  assert (select trash_bytes=90000000000 and reserved_bytes=0 and available_bytes=10000000000
    from cloud_private.quota_report(b,'',1,90) where user_id=a);
  update cloud_items set trashed_at=null where id=folder;
  perform cloud_private.set_quota(b,a,1,'Lower quota',gen_random_uuid());
  assert (select over_limit and committed_bytes=90000000000 and trash_bytes=0
    from cloud_private.quota_report(b) where user_id=a);
  perform pg_temp.denied(format('select cloud_private.reserve(%L,gen_random_uuid(),null,''blocked'',''other'',1,1)',a),'P0001');
  assert not cloud_private.purge(a,job);
  assert (select committed_bytes=90000000000 from cloud_private.quota_report(b) where user_id=a);
  perform pg_temp.denied(format('select cloud_private.purge(%L,%L,''wrong'')',a,job),'P0001');
  assert cloud_private.purge(a,job,'v1');
  assert cloud_private.purge(a,job,'v1');
  badloc:=cloud_private.reserve(a,bad,null,'bad','other',1,1);
  assert not cloud_private.finish(a,bad,badloc,'v2',2,true);
  assert (select cleanup_pending from cloud_private.uploads where transfer_id=bad);
  assert (select available_bytes=1 from cloud_private.quota_report(b) where user_id=a);
  reset role;
  perform pg_temp.denied(format('delete from auth.users where id=%L',a),'P0001');
  perform cloud_private.cleanup_done(bad,badloc);
  bad:=gen_random_uuid();
  perform cloud_private.reserve(a,bad,null,'cancel','other',1,1);
  perform cloud_private.progress(a,bad,'cancelled',0);
  perform cloud_private.progress(a,bad,'cancelled',0);
  assert (select reserved_bytes=0 from cloud_private.usage where user_id=a);
  assert (select count(*)=1 from cloud_notifications where user_id=a and message like 'Storage is full%');
  perform cloud_private.set_quota(b,a,2000000000000,'Custom 2 TB',gen_random_uuid());
  bad:=gen_random_uuid();
  perform cloud_private.reserve(a,bad,null,'expire','video',1500000000000,1500000000000);
  assert (select storage_band=75 from cloud_profiles where user_id=a);
  update cloud_private.uploads set expires_at=now()-interval '1 hour' where transfer_id=bad;
  perform cloud_private.progress(a,bad,'failed',0);
  assert (select reserved_bytes=0 from cloud_private.usage where user_id=a);
end $$;
rollback;
