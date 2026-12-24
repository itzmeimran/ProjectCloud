// Focused, disposable PostgreSQL test. No hosted accounts or storage requests.
const { PGlite } = require('@electric-sql/pglite')
const { randomUUID } = require('node:crypto')
const assert = require('node:assert/strict')
const fs = require('node:fs')
async function run() {
  const pg = new PGlite()
  const sql = path => pg.exec(fs.readFileSync(path, 'utf8'))
  await sql('supabase/tests/fixture.sql')
  await pg.exec(`
    alter table auth.users add email text, add raw_user_meta_data jsonb, add email_confirmed_at timestamptz, add banned_until timestamptz;
    create table auth.sessions(id uuid primary key,user_id uuid,not_after timestamptz);
    create table auth.mfa_factors(user_id uuid,status text,factor_type text);
    create function auth.jwt() returns jsonb language sql stable as $$ select current_setting('request.jwt.claims',true)::jsonb $$;
    create publication supabase_realtime;
  `)
  for (const name of fs.readdirSync('supabase/migrations').sort()) {
    if (name <= '20261219045844_registered_sharing.sql') await sql('supabase/migrations/' + name)
  }
  await pg.exec('create table public.cloud_original_limits(item uuid primary key, owner uuid not null)')
  await sql('supabase/migrations/20261224081137_shared_download_allowed.sql')
  await sql('supabase/migrations/20261224081821_single_view_and_file_presence.sql')
  await sql('supabase/migrations/20261224082754_qualify_view_source_conflict.sql')
  // This in-memory build lacks pgcrypto. Stub matching only in this test database.
  await pg.exec(`
    create schema if not exists extensions;
    create function extensions.gen_salt(text,integer) returns text language sql as $$ select 'test' $$;
    create function extensions.crypt(text,text) returns text language sql as $$ select $1 $$;
  `)
  await sql('supabase/migrations/20261224084543_file_open_passwords.sql')
  await pg.exec("update cloud_private.settings set registration_mode='open'")
  const [owner, a, b, file, source] = Array.from({ length: 5 }, () => randomUUID())
  for (const user of [owner, a, b]) {
    await pg.query('insert into auth.users(id,email_confirmed_at) values($1,now())', [user])
    await pg.query('insert into auth.sessions(id,user_id) values($1,$1)', [user])
  }
  const call = (user, query, args) => pg.transaction(async tx => {
    await tx.exec('set local role authenticated')
    await tx.query("select set_config('request.jwt.claim.sub',$1,true),set_config('request.jwt.claims',$2,true)",
      [user, JSON.stringify({ sub:user, session_id:user, aal:'aal1' })])
    return (await tx.query(query,args)).rows
  })
  await pg.query("insert into cloud_items(id,owner_id,name,kind,size_bytes) values($1,$2,'Photo.jpg','image',12)",[file,owner])
  const save = () => call(owner, "select cloud_save_file_access($1,$2,'viewer',null,'{}',true)", [file,[a,b]])
  const read = (user, id, purpose='read') => pg.transaction(async tx => {
    if (id) await tx.query("select set_config('projectcloud.preview_id',$1,true)",[id])
    await tx.query('select cloud_private.record_shared_read($1,$2,$3,$4)',[user,owner,file,purpose])
  })
  await save()
  assert.equal((await call(a,'select cloud_shared_download_allowed($1) ok',[file]))[0].ok,false)
  await assert.rejects(read(a,null), /insufficient_privilege|denied/i)
  await assert.rejects(read(a,source,'thumbnailRead'))
  await read(a,source)
  await read(a,source)
  await save()
  await assert.rejects(read(a,randomUUID()))
  await read(b,randomUUID())
  assert.equal((await call(owner,'select * from cloud_file_views')).length,2)
  assert.equal((await call(a,'select * from cloud_file_views')).length,0)
  await call(a,"select cloud_view_presence($1,$2,'closed')",[file,source])
  await assert.rejects(read(a,source))
  assert.equal((await call(owner,'select * from cloud_file_views where active_until>now()')).length,1)
  const protect = (mode, password, once=false) => call(owner,
    "select cloud_save_protected_share($1,$2,'viewer',null,'{}',$3,$4,$5)", [file,[a],once,mode,password])
  const unlock = async (user, id, value) =>
    (await call(user,'select cloud_unlock_preview($1,$2,$3) result',[file,id,value]))[0].result
  const key = 'sample for local tests'
  await assert.rejects(protect('set','short'))
  await protect('set',key)
  assert.equal((await call(a,'select * from cloud_password_status($1)',[[file]])).length,1)
  assert.equal((await call(b,'select * from cloud_password_status($1)',[[file]])).length,0)
  assert.equal((await call(a,'select cloud_shared_download_allowed($1) ok',[file]))[0].ok,false)
  await assert.rejects(read(a,source))
  await assert.rejects(read(a,null))
  assert.equal(await unlock(b,source,key),'unavailable')
  assert.equal(await unlock(a,source,'incorrect'),'incorrect')
  assert.equal(await unlock(a,source,key),'ok')
  await read(a,source)
  await read(a,source)
  await assert.rejects(read(a,randomUUID()))
  await assert.rejects(read(a,source,'thumbnailRead'))
  await call(a,"select cloud_view_presence($1,$2,'closed')",[file,source])
  await assert.rejects(read(a,source))
  await protect('keep',null)
  assert.equal(await unlock(a,source,key),'ok')
  await protect('set',key+' changed')
  await assert.rejects(read(a,source))
  for (let i=1;i<=5;i++) assert.equal(await unlock(a,source,key), i<5?'incorrect':'wait')
  assert.equal(await unlock(a,source,key+' changed'),'wait')
  await protect('remove',null)
  await read(a,source)
  await protect('set',key,true)
  await assert.rejects(read(a,source))
  assert.equal(await unlock(a,source,key),'ok')
  await read(a,source)
  assert.equal(await unlock(a,randomUUID(),key),'unavailable')
  await call(owner,'select cloud_revoke_share($1,$2,false)',[file,a])
  assert.equal((await pg.query('select count(*)::int n from cloud_private.password_previews')).rows[0].n,0)
  console.log('PASS per-open password, cooldown, rotation, removal, View once and revocation')
  await pg.close()
  console.log('PASS one preview per recipient, renewals, close, export denial and owner-only presence')
}
run().catch(e => { console.error(e.message, e.where); process.exitCode = 1 })
