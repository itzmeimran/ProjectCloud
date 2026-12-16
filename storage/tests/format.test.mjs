import assert from "node:assert/strict";
import test from "node:test";
import {layout,generate,open,rotate,seal,encode} from "../../supabase/functions/cloud-storage/format.mjs";
test("layout accounts for empty, final and large multipart streams",()=>{
 const owner=crypto.randomUUID(), version=crypto.randomUUID();
 for(const n of [0,1,1048520,1048521,32*1048576,10*1024**3+1]){
   const f=layout(owner,version,n);
   let sum=0;
   for(let i=1;i<=f.count;i++)sum+=f.partBytes(i);
   assert.equal(sum,f.storedBytes);
   assert.throws(()=>f.partBytes(0));
 }
 assert.equal(layout(owner,version,0).storedBytes,56);
});
test("rotation preserves content key and context substitution fails",async()=>{
 const f=layout(crypto.randomUUID(),crypto.randomUUID(),123);
 const roots={a:encode(crypto.getRandomValues(new Uint8Array(32))),b:encode(crypto.getRandomValues(new Uint8Array(32)))};
 const key=await generate(), wrapped=await seal(roots.a,"a",f,key);
 const next=await rotate(roots,"a","b",f,wrapped);
 const result=await open(roots.b,"b",f,next);
 assert.deepEqual(await crypto.subtle.exportKey("raw",result),await crypto.subtle.exportKey("raw",key));
 await assert.rejects(open(roots.a,"a",{...f,owner:crypto.randomUUID()},wrapped));
 await assert.rejects(open(roots.b,"b",f,wrapped));
});
