const { PGlite } = require("@electric-sql/pglite");
const fs = require("node:fs");
const assert = require("node:assert/strict");
async function test() {
  const db = new PGlite();
  try {
    await db.exec("create role anon;create role authenticated;create role service_role bypassrls;create table cloud_items(owner_id uuid,id uuid,primary key(owner_id,id))");
    await db.exec(fs.readFileSync("supabase/migrations/20261216061425_media_derivatives.sql","utf8"));
    const owner="00000000-0000-4000-8000-000000000001",item="00000000-0000-4000-8000-000000000002";
    await db.query("insert into cloud_items values($1,$2)",[owner,item]);
    const insert="insert into cloud_private.media_derivatives(owner_id,item_id,source_version,edge) values($1,$2,'v1',256)";
    await assert.rejects(db.query(insert,[item,item]));
    await db.query(insert,[owner,item]);
    await assert.rejects(db.query(insert,[owner,item]));
    await db.exec("set role authenticated");
    await assert.rejects(db.query("select * from cloud_private.media_derivatives"));
    await db.exec("reset role");
    await db.exec("delete from cloud_items");
    const jobs=await db.query("select object_key from cloud_private.media_cleanup");
    assert.equal(jobs.rows.length,1);
    assert.ok(jobs.rows[0].object_key.startsWith("users/"+owner+"/thumbnails/"));
    console.log("PASS migration, owner FK, duplicate rejection, restricted access, cascade cleanup");
  } finally {await db.close();}
}
test().catch(e=>{console.error(e.message);process.exitCode=1;});
