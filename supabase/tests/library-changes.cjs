// Exercise change cursors and account isolation in a disposable database.
const { PGlite } = require('@electric-sql/pglite')
const { randomUUID } = require('node:crypto')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const pg = new PGlite()
async function run() {
  const sql = path => pg.exec(fs.readFileSync(path, 'utf8'))
  await sql('supabase/tests/fixture.sql')
  await sql('supabase/migrations/20261215150704_project_cloud_workspace.sql')
  await pg.exec(`
    create publication supabase_realtime;
    create schema if not exists cloud_private;
    create function cloud_private.session_allowed() returns boolean language sql as $$ select true $$;
    grant usage on schema cloud_private to authenticated;
  `)
  await sql('supabase/migrations/20261224122326_library_change_events.sql')
  const alice = randomUUID(), bob = randomUUID(), folder = randomUUID(), photo = randomUUID()
  await pg.query('insert into auth.users values ($1),($2)', [alice, bob])
  const read = async () => (await pg.query('select * from cloud_library_changes where owner_id=$1', [alice])).rows[0]
  await pg.query("insert into cloud_items(id,owner_id,name,kind) values ($1,$2,'Album','folder')", [folder,alice])
  assert.deepEqual(await read(), { owner_id:alice, items:1, photos:0, paths:1, accesses:0, parents:[null] })
  await pg.query(`insert into cloud_items(id,owner_id,parent_id,name,kind)
    values ($1,$2,$3,'a.jpg','image'), (gen_random_uuid(),$2,$3,'b','document'), (gen_random_uuid(),$4,null,'c','audio')`,
    [photo,alice,folder,bob])
  assert.deepEqual(await read(), { owner_id:alice, items:2, photos:1, paths:1, accesses:0, parents:[folder] })
  await pg.query('insert into cloud_item_state(user_id,item_id,accessed_at) values ($1,$2,now())',[alice,photo])
  assert.deepEqual(await read(), { owner_id:alice, items:2, photos:1, paths:1, accesses:1, parents:[folder] })
  await pg.query('update cloud_item_state set favorite=true where item_id=$1',[photo])
  assert.equal((await read()).photos, 2)
  await pg.query("update cloud_items set name='renamed.jpg' where id=$1",[photo])
  assert.deepEqual((await read()).parents,[folder])
  await pg.query('update cloud_items set parent_id=null where id=$1',[photo])
  assert.deepEqual((await read()).parents,[null,folder])
  await pg.query('delete from cloud_items where id=$1',[photo])
  assert.deepEqual(await read(), { owner_id:alice, items:6, photos:5, paths:1, accesses:1, parents:[null] })
  await pg.exec(`set role authenticated; set request.jwt.claim.sub = '${alice}'`)
  assert.deepEqual((await pg.query('select owner_id from cloud_library_changes')).rows,[{owner_id:alice}])
  await assert.rejects(pg.exec('update cloud_library_changes set items = 0'), /permission denied/)
  await pg.exec('reset role')
  await pg.query('delete from auth.users where id=$1',[alice])
  assert.equal(await read(), undefined)
  console.log('Library cursor, batch changes, access, favorites, deletion and isolation passed')
}
run().catch(error => { console.error(error); process.exitCode = 1 }).finally(() => pg.close())
