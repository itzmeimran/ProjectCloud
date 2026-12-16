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
  await sql('supabase/migrations/20261216110000_library_copy_purge.sql')
  await sql('supabase/tests/file_management.sql')
  console.log('File management assertions passed')
  console.log('Account initialization, registration modes, MFA, session, deletion and isolation assertions passed')
  console.log('Authorization and quota assertions passed')
}
run().catch(e=>{console.error(e.message,e.where,e.position,e.internalQuery);process.exitCode=1}).finally(()=>pg.close())
