import assert from "node:assert/strict";
import { test, mock } from "node:test";
import Module, { createRequire } from "node:module";

test("first-part lease is opt-in, gated and never returned on reservation replay", async () => {
  const owner = crypto.randomUUID(), version = crypto.randomUUID();
  let stored = false, allowed = true, grants = 0, profiles = 0;
  const data = { action:"reserve", name:"test.jpg", total:3, kind:"image",
    version, protocol:"staged-v1", sha256:"a".repeat(64), partSize:5242880, segment:65536 };
  const row = { user_id:owner, version_id:version, total_bytes:3, status:"queued",
    part_size:data.partSize, segment:data.segment, source_sha256:data.sha256,
    expires_at:new Date(Date.now()+600_000) };
  const tx = async (sql: TemplateStringsArray) => {
    const q=sql.join("?");
    if(q.startsWith("select * from cloud_private.file_envelopes")) return stored ? [row] : [];
    if(q.includes("select e.*,t.user_id")) return [row];
    if(q.includes("with recursive dest")) return allowed ? [{}] : [];
    if(q.includes("from cloud_private.staged_uploads")) return [{checked_parts:0}];
    return [];
  };
  const loader=Module as unknown as {_load:(name:string,...args:unknown[])=>unknown};
  const load=loader._load;
  let handle!: (request:Request)=>Promise<Response>;
  const env:Record<string,string> = {
    CLOUD_STORAGE_ROOTS:JSON.stringify({fixture:Buffer.alloc(32,1).toString("base64")}),
    CLOUD_STORAGE_ACTIVE_KEY:"fixture", SUPABASE_URL:"https://example.test", SUPABASE_ANON_KEY:"anon",
  };
  const globals=globalThis as typeof globalThis & {Deno?:unknown};
  const prior=globals.Deno;
  globals.Deno={env:{get:(name:string)=>env[name]},serve:(handler:typeof handle)=>{handle=handler;}};
  mock.method(loader,"_load",function(this:unknown,name:string,...args:unknown[]){
    if(name==="npm:postgres@3.4.7") return ()=>({begin:(fn:(t:typeof tx)=>unknown)=>fn(tx)});
    if(name==="./b2.ts") return {};
    if(name==="./cloudVerifier.ts") return { drainCloud: () => assert.fail("Unexpected job during reservation") };
    if(name==="./staged.ts") return {
      stagedRequest:async (...params:unknown[])=>{
        assert.equal(params[4],"part");
        assert.equal(params[5],1);
        grants++;
        return {url:"fixture",dek:"fixture",staged:true,count:1};
      }
    };
    return load.call(this,name,...args);
  });
  mock.method(globalThis,"fetch",async (url:URL)=>{
    assert.equal(url.pathname,"/rest/v1/cloud_profiles");
    profiles++;
    return Response.json({user_id:owner});
  });
  try {
    createRequire(__filename)("../supabase/functions/cloud-storage/index.ts");
    const payload=Buffer.from(JSON.stringify({sub:owner,session_id:crypto.randomUUID(),role:"authenticated"})).toString("base64url");
    const reserve=(firstPart?:boolean)=>handle(new Request("https://example.test",{
      method:"POST",headers:{authorization:"Bearer head."+payload+".sig"},
      body:JSON.stringify({...data,firstPart}),
    }));
    const legacy=await (await reserve()).json();
    assert.equal(legacy.count,1);
    assert.equal(legacy.url,undefined);
    allowed=false;
    assert.equal((await reserve(true)).status,409);
    assert.equal(grants,0);
    allowed=true;
    const leased=await (await reserve(true)).json();
    assert.equal(leased.url,"fixture");
    assert.equal(leased.name,data.name);
    stored=true;
    const retry=await (await reserve(true)).json();
    assert.equal(retry.url,undefined);
    assert.equal(retry.dek,undefined);
    assert.equal(grants,1);
    assert.equal(profiles,4);
  } finally {
    mock.restoreAll();
    if (prior===undefined) delete globals.Deno;
    else globals.Deno=prior;
  }
});
