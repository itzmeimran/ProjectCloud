-- Executed exclusively in the in-memory harness, after the historical quota tests.
begin;
set plpgsql.check_asserts=on;
do $$
declare
  u uuid:=gen_random_uuid(); other_user uuid:=gen_random_uuid(); sid uuid:=gen_random_uuid();
  claims jsonb; stmt text;
begin
  begin
    insert into auth.users(id,email) values(u,'family@example.test');
    raise exception 'Missing invitation accepted';
  exception when raise_exception then
    if sqlerrm <> 'Registration unavailable' then raise; end if;
  end;
  insert into cloud_private.registration_invitations values ('family@example.test',now()+interval '1 hour');
  insert into auth.users(id,email,email_confirmed_at,raw_user_meta_data)
    values(u,'Family@example.test',now(),'{"display_name":"Family","role":"admin","quota_bytes":999}');
  assert not exists(select from cloud_private.registration_invitations);
  assert not exists(select from cloud_private.quota_admins where user_id=u);
  assert (select count(*)=1 from cloud_preferences where user_id=u);
  assert (select display_name='Family' and quota_bytes=100000000000 from cloud_profiles where user_id=u);
  update cloud_private.settings set registration_mode='disabled';
  begin
    insert into auth.users(id) values(other_user);
    raise exception 'Registration while disabled';
  exception when raise_exception then
    if sqlerrm <> 'Registration unavailable' then raise; end if;
  end;
  update cloud_private.settings set registration_mode='open';
  insert into auth.users(id,email_confirmed_at) values(other_user,now());
  insert into public.cloud_items(owner_id,name,kind) values(other_user,'Private','folder');
  insert into public.cloud_transfers(user_id,direction,status,total_bytes)
    values(other_user,'download','queued',500);
  insert into auth.sessions(id,user_id) values(sid,u);
  claims:=jsonb_build_object('sub',u,'session_id',sid,'aal','aal1','amr',jsonb_build_array(
    jsonb_build_object('method','password','timestamp',extract(epoch from now()))));
  perform set_config('request.jwt.claim.sub',u::text,true);
  perform set_config('request.jwt.claims',claims::text,true);
  set local role authenticated;
  assert (select count(*)=1 from cloud_profiles);
  assert not exists(select from cloud_items where owner_id=other_user);
  assert not exists(select from cloud_transfers where user_id=other_user);
  assert not exists(select from cloud_preferences where user_id=other_user);
  assert not has_table_privilege('authenticated','public.cloud_objects','select');
  assert not has_table_privilege('authenticated','cloud_private.uploads','select');
  assert (select count(*)=0 from cloud_profiles where user_id=other_user);
  assert (select quota_bytes=100000000000 and available_bytes=quota_bytes from cloud_account());
  foreach stmt in array array['update cloud_profiles set quota_bytes=7',
    format('insert into cloud_private.quota_admins values(%L)',u),
    format('select cloud_set_quota(%L,7,''test'',gen_random_uuid())',other_user)] loop
    begin execute stmt; raise exception 'Expected permission denied';
    exception when insufficient_privilege then null; end;
  end loop;
  perform cloud_request_deletion(); perform cloud_request_deletion();
  reset role;
  assert (select count(*)=1 from cloud_private.deletion_requests where user_id=u);
  insert into cloud_private.quota_admins values(u);
  set local role authenticated;
  begin perform cloud_set_quota(other_user,7,'test',gen_random_uuid()); raise exception 'Unenrolled admin accepted';
  exception when insufficient_privilege then null; end;
  reset role;
  insert into auth.mfa_factors values(u,'verified','totp');
  set local role authenticated;
  assert not exists(select from cloud_account());
  assert not exists(select from cloud_profiles);
  begin perform cloud_set_quota(other_user,7,'test',gen_random_uuid()); raise exception 'AAL1 admin accepted';
  exception when insufficient_privilege then null; end;
  claims:=jsonb_set(claims,'{aal}','"aal2"');
  perform set_config('request.jwt.claims',claims::text,true);
  begin perform cloud_set_quota(other_user,7,'test',gen_random_uuid()); raise exception 'Fresh MFA required';
  exception when insufficient_privilege then null; end;
  claims:=jsonb_set(claims,'{amr}',(claims->'amr') || jsonb_build_object('method','totp','timestamp',extract(epoch from now())));
  perform set_config('request.jwt.claims',claims::text,true);
  perform set_config('request.jwt.claims',jsonb_set(claims,'{amr,1,timestamp}',
    to_jsonb(extract(epoch from now()-interval '6 minutes')))::text,true);
  begin perform cloud_set_quota(other_user,7,'test',gen_random_uuid()); raise exception 'Stale MFA accepted';
  exception when insufficient_privilege then null; end;
  perform set_config('request.jwt.claims',claims::text,true);
  perform cloud_set_quota(other_user,7,'test',gen_random_uuid());
  reset role;
  assert exists(select from cloud_private.quota_history where actor_id=u and target_id=other_user);
  delete from auth.sessions where id=sid;
  set local role authenticated;
  assert not exists(select from cloud_profiles);
  assert not exists(select from cloud_account());
end $$;
rollback;

