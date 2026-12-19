// Windows local-only race. Never uses a connection string or a pre-existing data directory.
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const crypto = require('node:crypto')
const assert = require('node:assert/strict')
const {execFileSync} = require('node:child_process')
const {Client} = require('pg')
const bin = path.join(process.env.NODE_PATH,'@embedded-postgres/windows-x64/native/bin')
const tmp = fs.mkdtempSync(path.join(os.tmpdir(),'cloudspace-race-'))
const data = path.join(tmp,'data')
const password = crypto.randomBytes(32).toString('hex')
const local = {host:'127.0.0.1',user:'postgres',database:'postgres',password,ssl:false,
  statement_timeout:10000,connectionTimeoutMillis:4000}
function tool(name,args) {
  execFileSync(path.join(bin,name+'.exe'),args,{windowsHide:true,cwd:tmp,stdio:'ignore',timeout:120000})
}
async function run(){
  const passfile=path.join(tmp,'bootstrap-password')
  fs.writeFileSync(passfile,password+'\n',{flag:'wx',mode:0o600})
  try{
    tool('initdb',['-D',data,'-U','postgres','--auth=scram-sha-256','--pwfile='+passfile,'--locale=C','-E','UTF8'])
  }finally{fs.unlinkSync(passfile)}
  // Let Windows skip reserved port ranges when picking a loopback port.
  const port = await new Promise((resolve,reject)=>{
    const probe=require('node:net').createServer()
    probe.once('error',reject)
    probe.listen(0,local.host,()=>{
      const number=probe.address().port
      probe.close(()=>resolve(number))
    })
  })
  const a=new Client({...local,port}), b=new Client({...local,port})
  try{
    tool('pg_ctl',['-D',data,'-l',path.join(tmp,'server.log'),'-o','-h 127.0.0.1 -p '+port,'-w','start'])
    await Promise.all([a.connect(),b.connect()])
    const identity=await a.query("select current_setting('data_directory') as dir,version() as version")
    assert.equal(path.resolve(identity.rows[0].dir).toLowerCase(),path.resolve(data).toLowerCase())
    console.log(identity.rows[0].version)
    const sql = file=>a.query(fs.readFileSync(file,'utf8'))
    await sql('supabase/tests/fixture.sql')
    await sql('supabase/migrations/20261215150704_project_cloud_workspace.sql')
    const owner='00000000-0000-0000-0000-000000000001'
    await a.query('insert into auth.users values($1)',[owner])
    for(const file of ['20261216031643_quota.sql','20261216031703_verified_storage.sql'])
      await sql('supabase/migrations/'+file)
    await sql('supabase/tests/authorization.sql')
    await a.query(`alter table auth.users add email text, add raw_user_meta_data jsonb, add email_confirmed_at timestamptz, add banned_until timestamptz;
      create table auth.sessions(id uuid primary key,user_id uuid,not_after timestamptz);
      create table auth.mfa_factors(user_id uuid,status text,factor_type text);
      create function auth.jwt() returns jsonb language sql stable as $$ select current_setting('request.jwt.claims',true)::jsonb $$;`)
    await sql('supabase/migrations/20261216035959_account_security.sql')
    await sql('supabase/migrations/20261216061325_file_management.sql')
    await sql('supabase/migrations/20261216061425_media_derivatives.sql')
    await sql('supabase/migrations/20261216061733_encrypted_storage.sql')
    await sql('supabase/migrations/20261216080335_storage_media_integration.sql')
    await sql('supabase/migrations/20261216083929_storage_envelope_lifecycle.sql')
    await sql('supabase/migrations/20261216143944_library_copy_purge.sql')
    await sql('supabase/migrations/20261216143945_user_storage_namespace.sql')
    await sql('supabase/tests/file_management.sql')
    await sql('supabase/migrations/20261216143947_mirror_bucket_paths.sql')
    await sql('supabase/migrations/20261217112026_verified_mime.sql')
    await sql('supabase/migrations/20261217112033_thumbnail_rewrap.sql')
    await sql('supabase/migrations/20261217112042_verified_media_category.sql')
    await sql('supabase/migrations/20261219045844_registered_sharing.sql')
    await a.query('update cloud_private.settings set uploads_enabled=true')
    await a.query('begin; set local role service_role')
    await b.query('set role service_role')
    const reserve="select cloud_private.reserve($1,$2,null,$3,'video',60000000000,60000000000)"
    await a.query(reserve,[owner,crypto.randomUUID(),'first'])
    const second=b.query(reserve,[owner,crypto.randomUUID(),'second']).then(()=>null,e=>e.message)
    let blocked=false
    for(let i=0;i<60&&!blocked;i++){
      await new Promise(resolve=>setTimeout(resolve,35))
      blocked=(await a.query('select pg_backend_pid()=any(pg_blocking_pids($1)) as waits',[b.processID])).rows[0].waits
    }
    await a.query('commit')
    assert.equal(await second,'Quota or size invalid')
    assert.equal(blocked,true)
    const result=(await a.query('select reserved_bytes,available_bytes from cloud_private.usage')).rows
    assert.deepEqual(result,[{reserved_bytes:'60000000000',available_bytes:'40000000000'}])
    console.log('Blocked competing connection and rejected second reservation',result)
    const sid=crypto.randomUUID(), left=crypto.randomUUID(),right=crypto.randomUUID()
    await a.query('update auth.users set email_confirmed_at=now() where id=$1',[owner])
    await a.query('insert into auth.sessions values($1,$2,null)',[sid,owner])
    for(const conn of [a,b]) {
      await conn.query('set role authenticated')
      await conn.query("select set_config('request.jwt.claim.sub',$1,false),set_config('request.jwt.claims',$2,false)",[owner,JSON.stringify({sub:owner,session_id:sid,aal:'aal1'})])
    }
    for(const [id,name] of [[left,'left'],[right,'right']])
      await a.query("select cloud_manage('create',array[$1::uuid],null,$2)",[id,name])
    const move="select cloud_manage('move',array[$1::uuid],$2::uuid)"
    await a.query('begin')
    await a.query(move,[left,right])
    const competing=b.query(move,[right,left]).then(()=>null,e=>e.message)
    await a.query('commit')
    assert.equal(await competing,'Circular folder reference')
    console.log('Competing opposite folder moves preserve the tree')
    await a.query('reset role')
    const recipient=crypto.randomUUID()
    await a.query("update cloud_private.settings set registration_mode='open'")
    await a.query('insert into auth.users(id,email_confirmed_at) values($1,now())',[recipient])
    await a.query('set role authenticated')
    const grant = "select cloud_set_share($1,array[$2::uuid],$3)"
    await a.query('begin')
    await a.query(grant,[right,recipient,'viewer'])
    const repeated=b.query(grant,[right,recipient,'viewer'])
    await a.query('commit')
    await repeated
    assert.equal((await a.query('select count(*) n from cloud_shares where item_id=$1',[right])).rows[0].n,'1')
    await a.query('begin')
    await a.query(grant,[right,recipient,'editor'])
    const revoke=b.query('select cloud_revoke_share($1,$2,false)',[right,recipient])
    await a.query('commit')
    await revoke
    assert.equal((await a.query('select count(*) n from cloud_shares where item_id=$1',[right])).rows[0].n,'0')
    console.log('PASS competing share creation and permission update/revocation')
    await a.query(grant,[right,recipient,'viewer'])
    await b.query('reset role')
    const lease = async id => (await b.query('select cloud_private.share_read_ttl($1,$2,$3) t',[recipient,id,owner])).rows[0].t
    await a.query('begin')
    await a.query('select cloud_revoke_share($1,$2,false)',[right,recipient])
    assert.equal(await lease(left),180)
    await a.query('commit')
    assert.equal(await lease(left),0)
    await a.query(grant,[right,recipient,'viewer'])
    await a.query('begin')
    await a.query(move,[left,null])
    assert.equal(await lease(left),180)
    await a.query('commit')
    assert.equal(await lease(left),0)
    await b.query('set role authenticated')
    await a.query('begin')
    await a.query("select cloud_manage('trash',array[$1::uuid])",[right])
    const staleGrant=b.query(grant,[right,recipient,'viewer']).then(()=>null,e=>e.message)
    await a.query('commit')
    assert.equal(await staleGrant,'Item unavailable')
    console.log('PASS revoke/read, move/read and trash/grant races')
  }finally{
    await Promise.allSettled([a.end(),b.end()])
    if(fs.existsSync(path.join(data,'postmaster.pid'))) tool('pg_ctl',['-D',data,'-m','fast','-w','stop'])
  }
}
run().catch(e=>{console.error(e.message,e.where);process.exitCode=1})
