// Run the actual Edge handler against the migrated disposable database. Only
// identity verification, the postgres.js adapter and B2 are replaced locally.
const { Buffer } = require("node:buffer");
const assert = require('node:assert/strict')
const Module = require('node:module')
const { randomUUID, randomBytes } = require('node:crypto')

module.exports = async function checkAccess(pg, owner) {
  require('tsx/cjs')
  const other = randomUUID()
  const version = randomUUID()
  const key = 'users/' + owner + '/objects/' + version
  await pg.exec("update cloud_private.settings set registration_mode='open'")
  await pg.query('insert into auth.users(id,email_confirmed_at) values($1,now())',[other])
  const identities = new Map([['owner', owner], ['other', other]])
  const auth = { createClient: (_url, _key, options) => {
    const id = identities.get(options.global.headers.Authorization.slice(7))
    return {
      auth: { getUser: async () => ({data: {user: id ? {id} : null}}) },
      rpc: () => ({single: async () => ({data: id ? {id} : null})}),
    }
  }}
  const postgres = () => ({
    begin: fn => pg.transaction(tx => fn(async (strings,...values) => {
      const sql = strings.reduce((s,part,i) => s + (i ? '$' + i : '') + part, '')
      return (await tx.query(sql,values)).rows
    })),
  })
  let signed = 0
  const provider = {signRead: async (locator, receipt, ttl) => {
    assert.equal(locator,key)
    assert.equal(receipt,'fixture-version')
    assert.ok(ttl >= 1 && ttl <= 180)
    signed++
    return 'https://fixture.invalid/read'
  }}
  let handler
  const roots = JSON.stringify({fixture: randomBytes(32).toString('base64')})
  const load = Module._load
  const previousDeno = global.Deno
  global.Deno = {
    env: {get: name => ({CLOUD_STORAGE_ROOTS:roots,CLOUD_STORAGE_ACTIVE_KEY:'fixture'})[name]},
    serve: callback => { handler = callback },
  }
  try {
    Module._load = function(name,...args) {
      if (name === './b2.ts') return provider
      if (name === 'npm:postgres@3.4.7') return postgres
      if (name === 'npm:@supabase/supabase-js@2.99.1') return auth
      return load.call(this,name,...args)
    }
    require('../functions/cloud-storage/index.ts')
    const call = (identity,action,fields={}) => handler(new Request('https://fixture.invalid',{
      method:'POST',headers:{Authorization:'Bearer '+identity},
      body:JSON.stringify({action,version,...fields}),
    }))
    const fields = {name:'Signed.txt',kind:'document',total:32,partSize:5242880,segment:65536,sha256:'1'.repeat(64)}
    assert.equal((await call('owner','reserve',fields)).status,200)
    assert.equal((await call('other','reserve',fields)).status,409)
    const finish = await pg.query("select cloud_private.finish($1,$2,object_key,'fixture-version',expected_stored_bytes,true) as ok from cloud_private.uploads where transfer_id=$2",[owner,version])
    assert.equal(finish.rows[0].ok,true)
    for (const action of ['read','thumbnailRead','thumbnailReserve','part','cancel','review']) {
      assert.equal((await call('other',action)).status,409,action)
    }
    assert.equal((await call('unknown','read')).status,409)
    assert.equal(signed,0)
    assert.equal((await call('owner','read')).status,200)
    await pg.query("insert into public.cloud_shares(owner_id,item_id,recipient_id,permission,expires_at) values($1,$2,$3,'viewer',now()+interval '1 minute')",[owner,version,other])
    assert.equal((await call('other','read')).status,200)
    await pg.query("update public.cloud_shares set expires_at=now() where item_id=$1",[version])
    assert.equal((await call('other','read')).status,409)
    const ticket = randomUUID()
    const approver = randomUUID()
    await pg.query("insert into auth.users(id,email_confirmed_at) values($1,now())",[approver])
    await pg.query("insert into cloud_private.content_reviewers(actor,can_approve) values($1,false),($2,true)",[other,approver])
    for (const [actor,operation] of [[other,'request'],[approver,'approve']]) {
      const session = randomUUID()
      await pg.query("insert into auth.sessions(id,user_id) values($1,$2)",[session,actor])
      const claims = {sub:actor, session_id:session, aal:'aal2', amr:[{method:'totp',timestamp:Math.floor(Date.now()/1000)}]}
      await pg.transaction(async tx => {
        await tx.exec('set local role authenticated')
        await tx.query("select set_config('request.jwt.claim.sub',$1,true),set_config('request.jwt.claims',$2,true)",[actor,JSON.stringify(claims)])
        await tx.query("select public.cloud_content_review($1,$2,$3,'Synthetic audit request')",[operation,ticket,version])
      })
      if (operation === 'request') {
        const token = 'fixture.'+Buffer.from(JSON.stringify(claims)).toString('base64url')+'.fixture'
        identities.set(token,other)
        assert.equal((await call(token,'review',{ticket})).status,409)
      }
    }
    const reviewerToken = [...identities.keys()].find(token => token.startsWith('fixture.'))
    assert.equal((await call(reviewerToken,'review',{ticket})).status,200)
    assert.equal((await call(reviewerToken,'review',{ticket})).status,409)
    assert.deepEqual((await pg.query("select action from cloud_private.content_access_events where request_id=$1 order by happened_at",[ticket])).rows.map(r=>r.action),['request','approve','redeem','success'])
    await pg.query("update public.cloud_items set trashed_at=now() where id=$1",[version])
    assert.equal((await call('owner','read')).status,409)
    assert.equal(signed,3)
    console.log('PASS Edge access decisions with simulated identity and B2 signer')
  } finally {
    Module._load = load
    if (previousDeno === undefined) delete global.Deno
    else global.Deno = previousDeno
  }
}
