import assert from "node:assert/strict";
import { storageActor } from "../../supabase/functions/cloud-storage/actor.ts";

Deno.test("storage uses one user-scoped profile lookup and fails closed on every miss", async () => {
  const base="https://project.example.test";
  const sub=crypto.randomUUID();
  const session_id=crypto.randomUUID();
  const token=(role="authenticated")=>"header."+btoa(JSON.stringify({role,sub,session_id}))+".signature";
  const original=globalThis.fetch;
  let calls=0;
  let result=Response.json({user_id:sub});
  globalThis.fetch=async (url,init)=>{
    calls++;
    const request=new URL(String(url));
    assert.equal(request.origin,base);
    assert.equal(request.pathname,"/rest/v1/cloud_profiles");
    assert.equal(request.searchParams.get("select"),"user_id");
    assert.equal(request.searchParams.get("user_id"),"eq."+sub);
    if (!init || !("headers" in init) || !("redirect" in init)) throw Error("Missing request options");
    const headers=new Headers(init.headers);
    assert.equal(headers.get("Authorization"),"Bearer "+token());
    assert.equal(headers.get("apikey"),"anon");
    assert.equal(headers.get("Accept"),"application/vnd.pgrst.object+json");
    assert.equal(init.redirect,"error");
    return result;
  };
  try {
    const run=()=>storageActor(base,"anon",token());
    assert.equal(await run(),sub);
    assert.equal(calls,1);
    for(const role of ["anon","service_role"])
      await assert.rejects(storageActor(base,"anon",token(role)),/Denied/);
    assert.equal(calls,1);
    for (const response of [Response.json([]),Response.json({user_id:crypto.randomUUID()}),
        ...[401,403,406,503].map(status=>new Response(null,{status}))]) {
      result=response;
      await assert.rejects(run(),/Denied/);
    }
    assert.equal(calls,7);
  } finally {
    globalThis.fetch=original;
  }
});
