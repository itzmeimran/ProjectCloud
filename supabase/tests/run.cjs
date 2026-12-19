// Run only against an ephemeral in-memory PostgreSQL instance. No network or project credentials.
const { PGlite } = require('@electric-sql/pglite')
const fs = require('node:fs')
const pg = new PGlite()
async function run() {
  const sql = path => pg.exec(fs.readFileSync(path,'utf8'))
  await sql('supabase/tests/fixture.sql')
  await sql('supabase/migrations/20261215150704_project_cloud_workspace.sql')
  await pg.exec("insert into auth.users values ('00000000-0000-0000-0000-000000000001')")
  for (const file of ['20261216031643_quota.sql','20261216031703_verified_storage.sql']) {
    await sql('supabase/migrations/'+file)
    console.log('Applied in memory',file)
  }
  if (process.argv.includes('--generate')) await require('./types.cjs')(pg)
  await sql('supabase/tests/authorization.sql')
  await pg.exec(`
    alter table auth.users add email text, add raw_user_meta_data jsonb, add email_confirmed_at timestamptz, add banned_until timestamptz;
    create table auth.sessions(id uuid primary key,user_id uuid,not_after timestamptz);
    create table auth.mfa_factors(user_id uuid,status text,factor_type text);
    create function auth.jwt() returns jsonb language sql stable as $$ select current_setting('request.jwt.claims',true)::jsonb $$;
  `)
  await sql('supabase/migrations/20261216035959_account_security.sql')
  await sql('supabase/tests/account_security.sql')
  await sql('supabase/migrations/20261216061325_file_management.sql')
  await sql('supabase/migrations/20261216061425_media_derivatives.sql')
  await sql('supabase/migrations/20261216061733_encrypted_storage.sql')
  await sql('supabase/migrations/20261216080335_storage_media_integration.sql')
  await sql('supabase/migrations/20261216083929_storage_envelope_lifecycle.sql')
  await sql('supabase/migrations/20261216143944_library_copy_purge.sql')
  // Carry a real pre-migration reservation across the schema change.
  await pg.exec("update cloud_private.settings set uploads_enabled=true")
  const request = require('node:crypto').randomUUID()
  const args = ['00000000-0000-0000-0000-000000000001', request]
  const reserve = "select cloud_private.reserve($1,$2,null,'Legacy.txt','document',12,64) as key"
  const legacy = (await pg.query(reserve,args)).rows[0].key
  const assert = require('node:assert/strict')
  assert.match(legacy,/^uploads\//)
  await sql('supabase/migrations/20261216143945_user_storage_namespace.sql')
  assert.equal((await pg.query(reserve,args)).rows[0].key,legacy)
  assert.equal((await pg.query("select cloud_private.finish($1,$2,$3,'legacy-version',64,true) as ok",[...args,legacy])).rows[0].ok,true)
  assert.equal((await pg.query('select object_key from public.cloud_objects where item_id=$1',[request])).rows[0].object_key,legacy)
  await sql('supabase/tests/file_management.sql')
  await sql('supabase/migrations/20261216143947_mirror_bucket_paths.sql')
  await sql('supabase/migrations/20261217112026_verified_mime.sql')
  await sql('supabase/migrations/20261217112033_thumbnail_rewrap.sql')
  await sql('supabase/migrations/20261217112042_verified_media_category.sql')
  await sql('supabase/migrations/20261219045844_registered_sharing.sql')
  await require('./storage-access.cjs')(pg,args[0])
  await sql('supabase/tests/bucket_paths.sql')
  const mediaId = require('node:crypto').randomUUID()
  const reservation = await pg.query("select cloud_private.reserve($1,$2,null,'fixture.bin','other',12,64) as key",[args[0],mediaId])
  await pg.query("update cloud_private.uploads set verified_mime='image/heic' where transfer_id=$1",[mediaId])
  await pg.query("select cloud_private.finish($1,$2,$3,'media-v1',64,true)",[args[0],mediaId,reservation.rows[0].key])
  assert.deepEqual((await pg.query('select kind,mime_type from public.cloud_items where id=$1',[mediaId])).rows[0],{kind:'image',mime_type:'image/heic'})
  await require('./registered-sharing.cjs')(pg)
  console.log('File management and bucket path assertions passed')
  console.log('Account initialization, registration modes, MFA, session, deletion and isolation assertions passed')
  console.log('Authorization and quota assertions passed')
}
run().catch(e=>{console.error(e.stack,e.where,e.position,e.internalQuery);process.exitCode=1}).finally(()=>pg.close())
