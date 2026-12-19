// Exercise the production RPCs against migrated, disposable PostgreSQL.
const assert = require('node:assert/strict')
const { randomUUID } = require('node:crypto')

module.exports = async function checkSharing(pg) {
  const [owner, viewer, second, folder, child, otherFolder] = Array.from({length:6}, () => randomUUID())
  const sessions = new Map()
  for (const user of [owner, viewer, second]) {
    const session = randomUUID()
    sessions.set(user, session)
    await pg.query('insert into auth.users(id,email_confirmed_at) values($1,now())',[user])
    await pg.query('insert into auth.sessions(id,user_id) values($1,$2)',[session,user])
  }
  const call = (user, sql, args = []) => pg.transaction(async tx => {
    await tx.exec('set local role authenticated')
    await tx.query("select set_config('request.jwt.claim.sub',$1,true),set_config('request.jwt.claims',$2,true)",
      [user,JSON.stringify({sub:user,session_id:sessions.get(user),aal:'aal1'})])
    return (await tx.query(sql,args)).rows
  })
  const manage = (op,id,parent,label) => call(owner,'select cloud_manage($1,array[$2::uuid],$3,$4)',[op,id,parent,label])
  const set = (actor,item,recipients,role='viewer',until=null) => call(actor,'select cloud_set_share($1,$2,$3,$4)',[item,recipients,role,until])
  const count = async () => Number((await call(viewer,"select count(*) as n from cloud_browse('received_folder',$1)",[folder]))[0].n)
  const ttl = async () => (await pg.query('select cloud_private.share_read_ttl($1,$2,$3) as ttl',[viewer,child,owner])).rows[0].ttl
  let passed = 0
  async function check(name, fn) { await fn(); passed++; console.log('PASS',name) }
  await manage('create',folder,null,'Shared')
  await manage('create',otherFolder,null,'Private')
  await check('exact contact lookup', async () => assert.equal((await call(owner,'select cloud_find_recipient($1) id',[viewer]))[0].id,viewer))
  await check('reject self grant', () => assert.rejects(set(owner,folder,[owner]), /Recipient unavailable/))
  await check('atomic invalid batch', async () => { await assert.rejects(set(owner,folder,[viewer,randomUUID()])); assert.equal((await pg.query('select count(*) n from cloud_shares where item_id=$1',[folder])).rows[0].n,0) })
  await check('two recipients and idempotent retry', async () => { await set(owner,folder,[viewer,second]); await set(owner,folder,[viewer,second]); assert.equal((await pg.query('select count(*) n from cloud_private.share_events where item_id=$1',[folder])).rows[0].n,2) })
  await manage('create',child,folder,'Nested')
  await check('new descendant and unlimited grant', async () => { assert.equal(await count(),1); assert.equal(await ttl(),180) })
  await check('recipient cannot grant or manage', async () => { await assert.rejects(set(viewer,folder,[second]), /unavailable/); await assert.rejects(call(viewer,"select cloud_manage('rename',array[$1::uuid],null,'Changed')",[child])) })
  await check('move out and back', async () => { await manage('move',child,otherFolder,null); assert.equal(await ttl(),0); await manage('move',child,folder,null); assert.equal(await ttl(),180) })
  await check('direct grant survives inherited revocation', async () => { await set(owner,child,[viewer],'editor',new Date(Date.now()+60000).toISOString()); await call(owner,'select cloud_revoke_share($1,$2,false)',[folder,viewer]); assert.ok(await ttl()>0 && await ttl()<=60) })
  await check('revoke all direct recipients', async () => { await call(owner,'select cloud_revoke_share($1,null,true)',[child]); assert.equal(await ttl(),0) })
  await check('restore blocks earlier inherited access', async () => { await set(owner,folder,[viewer]); await manage('trash',child,null,null); await manage('restore',child,null,null); assert.equal(await ttl(),0); assert.equal(await count(),0) })
  await check('shared root hides descendants and summarizes recipients', async () => {
    const list = await call(viewer,"select (item).id,permission from cloud_shared_browse('received')")
    assert.deepEqual(list,[{id:folder,permission:'viewer'}])
    const sent = await call(owner,"select recipient_count from cloud_shared_browse('sent')")
    assert.equal(Number(sent[0].recipient_count),2)
  })
  await check('hidden view preserves independent access', async () => {
    await call(viewer,'select cloud_hide_shared($1)',[folder])
    assert.equal((await call(viewer,"select * from cloud_shared_browse('received')")).length,0)
    assert.equal((await call(viewer,'select * from cloud_shared_detail($1)',[folder])).length,1)
  })
  await check('grant and revoke preserve usage and physical object count', async () => {
    const snapshot = async () => (await pg.query("select (select count(*) from cloud_objects) objects,(select jsonb_agg(to_jsonb(u) order by user_id) from cloud_private.usage u) usage")).rows
    const before = await snapshot()
    await set(owner,child,[second])
    await call(owner,'select cloud_revoke_share($1,null,true)',[child])
    assert.deepEqual(await snapshot(),before)
  })
  await check('detail rejects ungranted item', async () => assert.deepEqual(await call(second,'select * from cloud_shared_detail($1)',[otherFolder]),[]))
  await check('128-level hierarchy resolves through the folder grant', async () => {
    let leaf = folder
    for (let depth=0; depth<128; depth++) {
      const next = randomUUID()
      await manage('create',next,leaf,'n')
      leaf=next
    }
    const start = performance.now()
    const rows=await call(viewer,'select permission,inherited from cloud_shared_detail($1)',[leaf])
    assert.deepEqual(rows,[{permission:'viewer',inherited:true}])
    console.log('128-level authorization lookup (in-memory ms)',(performance.now()-start).toFixed(2))
  })
  await check('server expiry precedes maintenance and notification is idempotent', async () => {
    await set(owner,child,[second])
    await pg.query("update cloud_shares set expires_at=now()-interval '1 second' where item_id=$1",[child])
    assert.equal((await call(second,"select * from cloud_shared_detail($1)",[child])).length,0)
    await pg.query('select cloud_private.publish_share_expirations(100)')
    await pg.query('select cloud_private.publish_share_expirations(100)')
    assert.equal((await pg.query("select count(*) n from cloud_private.share_events where item_id=$1 and operation='expired'",[child])).rows[0].n,1)
  })
  await check('owner updates effective role and expiry', async () => {
    const until=new Date(Date.now()+300000).toISOString()
    await set(owner,child,[viewer],'editor',until)
    let [row]=await call(viewer,'select * from cloud_shared_detail($1)',[child])
    assert.equal(row.permission,'editor'); assert.equal(row.inherited,false)
    await set(owner,child,[viewer],'viewer')
    ;[row]=await call(viewer,'select * from cloud_shared_detail($1)',[child])
    assert.equal(row.permission,'viewer'); assert.equal(row.expires_at,null)
  })
  await check('contact lookup budget and revoked session', async () => {
    for(let i=0;i<30;i++) await call(second,'select cloud_find_recipient($1)',[owner])
    assert.equal((await call(second,'select cloud_find_recipient($1) id',[owner]))[0].id,null)
    await pg.query('delete from auth.sessions where user_id=$1',[second])
    await assert.rejects(call(second,'select cloud_set_share($1,array[$2::uuid],$3)',[folder,owner,'viewer']))
  })
  await check('editor switches enforce independent operations', async () => {
    const grant = 'select cloud_set_share($1,array[$2::uuid],$3,null,$4::text[])'
    const change = (op,label) => call(viewer,'select cloud_editor_change($1,$2,$3) id',[folder,op,label])
    await call(owner,grant,[folder,viewer,'editor',['rename']])
    await change('rename','Renamed folder')
    await assert.rejects(change('create_folder','Blocked'))
    await call(owner,grant,[folder,viewer,'editor',['create_folder']])
    await assert.rejects(change('rename','Blocked'))
    const [created]=await change('create_folder','Contributed folder')
    assert.equal((await pg.query('select owner_id from cloud_items where id=$1',[created.id])).rows[0].owner_id,owner)
    await assert.rejects(call(owner,grant,[folder,viewer,'viewer',['upload']]))
    await assert.rejects(change('delete','Blocked'))
  })
  await check('recipient table visibility and grant immutability', async () => {
    assert.equal((await call(viewer,'select * from cloud_shares where recipient_id<>auth.uid()')).length,0)
    await assert.rejects(call(viewer,"update cloud_shares set permission='editor' where item_id=$1",[folder]))
    await assert.rejects(call(viewer,'select * from cloud_private.share_events'))
    await assert.rejects(call(viewer,"select cloud_manage('trash',array[$1::uuid])",[folder]))
    await assert.rejects(call(viewer,'select cloud_revoke_share($1,null,true)',[folder]))
  })
  await check('existing nested folder grant, overlap and stable rename', async () => {
    const sub=randomUUID()
    await manage('create',sub,otherFolder,'Nested grant')
    await set(owner,otherFolder,[viewer])
    await set(owner,sub,[viewer],'editor')
    await manage('rename',otherFolder,null,'Renamed')
    assert.equal((await call(viewer,'select permission from cloud_shared_detail($1)',[sub]))[0].permission,'editor')
    await call(owner,'select cloud_revoke_share($1,null,true)',[sub])
    assert.equal((await call(viewer,'select permission from cloud_shared_detail($1)',[sub]))[0].permission,'viewer')
    await manage('trash',otherFolder,null,null)
    await manage('purge',otherFolder,null,null)
    assert.deepEqual(await call(viewer,'select * from cloud_shared_detail($1)',[sub]),[])
  })
  console.log(passed+' registered sharing integration cases passed')
}
