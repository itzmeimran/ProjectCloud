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
    await pg.exec(readFileSync(join(__dirname,"../migrations/20261226021000_android_channels.sql"),"utf8"));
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
    await pg.exec(`reset role;
      create schema net; create schema vault;
      create table vault.decrypted_secrets(name text,decrypted_secret text);
      insert into vault.decrypted_secrets values ('APK_WEBHOOK_SECRET',repeat('x',32));
      create table net.sent(body jsonb);
      create function net.http_post(url text,body jsonb default '{}',params jsonb default '{}',
        headers jsonb default '{}',timeout_milliseconds integer default 1000) returns bigint language plpgsql as $$
        begin insert into net.sent values ($2); return 1; end $$;
      set role authenticated;`);
    const beta=async ()=>(await pg.query("select public.cloud_android_beta() as value")).rows[0].value.versionCode;
    await assert.rejects(act("publish","local",{...release,versionCode:7,channel:"invalid"}));
    await act("publish","local",{...release,versionCode:7,channel:"beta"});
    assert.equal(await latest(),5);
    assert.equal(await beta(),7);
    await act("publish","local",{...release,versionCode:8});
    assert.equal(await latest(),8);
    assert.equal(await beta(),8);
    await act("withdraw","local",{versionCode:8});
    assert.equal(await latest(),5);
    assert.equal(await beta(),7);
    // Exercise the real publisher, SQL feed and controller together. Only the
    // storage transport and Android package manager are simulated.
    const { publish, objectKey } = await import("../../scripts/publish-update.mjs");
    const { updateController } = require("tsx/cjs/api").require("../../src/updates/controller.ts",__filename);
    const hash = bytes=>require("node:crypto").createHash("sha256").update(bytes).digest("hex");
    const bytes=Buffer.from("isolated signed artifact stand-in");
    const candidate={...release,versionCode:9,version:"1.4.0",sha256:hash(bytes),bytes:bytes.length};
    const files=new Map();
    const storage={
      origin:release.origin,
      registry:(op,payload)=>act(op,"local",payload),
      put:(path,data)=>files.set(path,data),
      downloadHash:path=>hash(files.get(path))
    };
    const staged=await publish(candidate,bytes,storage,true);
    assert.equal(await latest(),5);
    await act("publish","local",staged);
    await pg.exec("reset app.actor; set role anon");
    let installed=5, verified=false, pendingNotes=null;
    const device={
      check:async()=>{
        const item=(await pg.query("select public.cloud_android_latest() as release")).rows[0].release;
        return item.versionCode>installed ? {...item,code:item.versionCode,compatible:true}:null;
      },
      seen(){},addListener:()=>({remove(){}}),canInstall:()=>true,
      download:async(code,id,path)=>{
        assert.equal(code,9);
        assert.equal(hash(files.get(path)),candidate.sha256);
        verified=true;
      },
      install:async code=>{assert.ok(verified);installed=code;pendingNotes=staged.notes},
      installedUpdate:()=>{const notes=pendingNotes;pendingNotes=null;return notes}
    };
    const app=()=>updateController(device,async code=>{
      assert.equal(await latest(),code);
      return objectKey(staged);
    });
    const original=app();
    await original.check();
    assert.equal(original.state.getState().phase,"available");
    await original.download();
    assert.equal(original.state.getState().phase,"ready");
    assert.equal(installed,5);
    await original.install();
    const reopened=app();
    await reopened.check();
    assert.equal(reopened.state.getState().phase,"updated");
    reopened.close();
    await reopened.check(true);
    assert.equal(reopened.state.getState().phase,"current");
    await pg.exec("reset role");
    const sent=(await pg.query("select body from net.sent order by (body#>>'{record,code}')::int")).rows;
    assert.deepEqual(sent.map(r=>r.body.record.manifest.channel),["beta","stable","stable"]);
    console.log("Isolated staging, publish, update offer, download, install handoff and reopen passed");
    console.log("Android registry access, publication, monotonic versions and withdrawal passed");
  } finally {await pg.close()}
}
test().catch(e=>{console.error(e.message,e.detail,e.where); process.exitCode=1});
