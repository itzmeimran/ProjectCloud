const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const assert = require("node:assert/strict");
const { PGlite } = require(require.resolve("@electric-sql/pglite", {paths:[__dirname,join(__dirname,"../../../Project cloud Admin")]}));

async function test(){
  const pg = new PGlite();
  try {
    await pg.exec(`
      create role anon; create role authenticated; create role service_role;
      create schema auth; create schema cloud_private;
      create function auth.uid() returns uuid language sql as $$ select nullif(current_setting('app.actor',true),'')::uuid $$;
      create table cloud_private.console_admins(actor uuid,may_manage boolean);
      insert into cloud_private.console_admins values('00000000-0000-0000-0000-000000000001',true);
      create function cloud_private.console_browsing() returns boolean language sql as $$ select true $$;
      create function cloud_private.console_authenticated() returns boolean language sql as $$ select true $$;
      create function cloud_private.console_verify(boolean) returns void language plpgsql as $$
        begin if current_setting('app.proof',true) is distinct from 'yes' then raise insufficient_privilege; end if; end $$;
    `);
    await pg.exec(readFileSync(join(__dirname,"../migrations/20261224165752_android_release_registry.sql"),"utf8"));
    const certificate = "a".repeat(64);
    const release = {schema:1,version:"1.3.0",versionCode:5,package:"app.projectcloud.mobile",sha256:"b".repeat(64),
      certificate,notes:"Updates",bytes:32,minSdk:24,origin:"https://project-cloud-apk.s3.eu-central-003.backblazeb2.com"};
    await pg.query("insert into android_private.android_publishers values ('github',sha256('ci'),$1),('admin',sha256('local'),$1)",[certificate]);
    const act=async (op,token,payload=release)=>(await pg.query("select public.cloud_android_release($1,$2,$3) as value",[op,token,JSON.stringify(payload)])).rows[0].value;
    const latest=async ()=>(await pg.query("select public.cloud_android_latest() as value")).rows[0].value.versionCode;
    await pg.exec("set role anon");
    assert.equal(await latest(),0);
    await assert.rejects(pg.query("select * from android_private.android_publishers"));
    await assert.rejects(act("history",null));
    await assert.rejects(act("publish","wrong"));
    await assert.rejects(act("publish","ci",{...release,origin:"https://example.com"}));
    await assert.rejects(act("publish","ci",{...release,certificate:"c".repeat(64)}));
    await act("check","ci");
    assert.equal(await latest(),0);
    await act("publish","ci");
    assert.equal(await latest(),5);
    await assert.rejects(act("publish","ci"));
    await assert.rejects(act("withdraw","ci"));
    await pg.exec("set role authenticated; set app.actor='00000000-0000-0000-0000-000000000001'");
    const next={...release,versionCode:6,version:"1.3.1"};
    await assert.rejects(act("publish","local",next));
    await pg.exec("set app.proof='yes'");
    await act("publish","local",next);
    assert.equal(await latest(),6);
    assert.equal((await act("history",null))[0].source,"admin");
    await act("withdraw","local",next);
    assert.equal(await latest(),5);
    await assert.rejects(act("publish","local",next));
    console.log("Android registry access, publication, monotonic versions and withdrawal passed");
  } finally {await pg.close()}
}
test().catch(e=>{console.error(e.message,e.detail,e.where); process.exitCode=1});
