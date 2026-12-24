import assert from "node:assert/strict";
import { S3Client } from "npm:@aws-sdk/client-s3@3.922.0";
import { stagedKey } from "../../supabase/functions/cloud-storage/b2.ts";
import { cleanupStaged } from "../../supabase/functions/cloud-storage/staged.ts";

Deno.test("cleanup releases the DB before provider I/O and acknowledges only fully cleared claims",async()=>{
  const owner=crypto.randomUUID(), id=crypto.randomUUID();
  const keys=[1,2,3,4].map(n=>stagedKey(owner,id,n));
  const claim="2026-12-24 05:00:00.123456+00";
  let inTransaction=false;
  let removals:string[]=[];
  const sql=async (strings:TemplateStringsArray,...args:unknown[])=>{
    assert.ok(inTransaction);
    const query=strings.join("?");
    if(query.includes("with due")) {
      assert.match(query,/p.lease_until<now\(\)/);
      assert.match(query,/for update of p skip locked/);
      assert.deepEqual(args,[id,id]);
      return keys.map(temp_key=>({temp_key,claim}));
    }
    if(query.includes("delete from")) {
      assert.equal(args[0],claim);
      assert.match(query,/lease_until=\?::text::timestamptz/);
      assert.match(query,/jsonb_array_elements_text\(\?::text::jsonb\)/);
      removals=JSON.parse(String(args[1]));
      return removals.map(()=>({removed:1}));
    } else assert.match(query,/set local role service_role/);
    return [];
  };
  const db={begin:async (fn:(tx:typeof sql)=>Promise<unknown>)=>{
    inTransaction=true;
    try {return await fn(sql);} finally {inTransaction=false;}
  }} as unknown as Parameters<typeof cleanupStaged>[0];
  const send=S3Client.prototype.send;
  let requests=0;
  S3Client.prototype.send=(async (cmd:{input:{Prefix:string}})=>{
    assert.equal(inTransaction,false);
    requests++;
    if(cmd.input.Prefix===keys[1]) return {IsTruncated:true};
    if(cmd.input.Prefix===keys[2]) throw Error("unavailable");
    return {};
  }) as typeof send;
  try {
    await assert.rejects(cleanupStaged(db,id),/unavailable/);
    assert.equal(requests,3);
    assert.deepEqual(removals,[keys[0]]);
  } finally { S3Client.prototype.send=send; }
});
