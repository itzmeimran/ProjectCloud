import assert from "node:assert/strict";
import type postgres from "npm:postgres@3.4.7";
import { vault } from "../../supabase/functions/cloud-storage/vault.ts";
import { gallery } from "../../supabase/functions/cloud-storage/gallery.ts";

Deno.test("vault changes bind the account and cursor and retain legacy pagination",async()=>{
  const owner=crypto.randomUUID();
  const tx=((sql:TemplateStringsArray,...params:unknown[])=>{
    assert.equal(params[0],owner);
    if(sql.join("?").includes("revision>")) {
      assert.equal(params[1],"12");
      return Array.from({length:101},(_,i)=>({cursor:String(i+13),deleted:true}));
    }
    return [];
  }) as unknown as postgres.TransactionSql;
  const read=(cursor:string)=>vault(tx,owner,{version:owner,op:"changes",cursor});
  const page=await read("12");
  assert.ok("rows" in page && page.rows?.length===100 && page.more);
  await assert.rejects(read("-1"));
  assert.deepEqual(await vault(tx,owner,{version:owner,op:"list",after:owner}),{rows:[]});
});

Deno.test("gallery rejects invalid batches and never signs another owner's derivative",async()=>{
  const id=crypto.randomUUID(), owner=crypto.randomUUID();
  const tx=((sql:unknown)=>Array.isArray(sql) && "raw" in sql ?
    [{owner_id:crypto.randomUUID(),item_id:id}] : []) as unknown as postgres.TransactionSql;
  await assert.rejects(gallery(tx,owner,Array(9).fill(id),{},"test"),/Invalid batch/);
  await assert.rejects(gallery(tx,owner,[id],{},"test"),/Denied/);
});

Deno.test("vault delete commits a tombstone and schedules cleanup without provider I/O",async()=>{
  const owner=crypto.randomUUID(), id=crypto.randomUUID();
  let deleted=false, mutations=0;
  const tx=((sql:TemplateStringsArray,...args:unknown[])=>{
    assert.deepEqual(args,[owner,id]);
    const statement=sql.join("?");
    if(statement.includes("for update")) return [{deleted}];
    assert.match(statement,/set deleted=true,cleanup_after=now\(\)/);
    deleted=true;
    mutations++;
    return [];
  }) as unknown as postgres.TransactionSql;
  for(let i=0;i<2;i++) assert.deepEqual(await vault(tx,owner,{version:id,op:"delete"}),{});
  assert.equal(mutations,1);
});
