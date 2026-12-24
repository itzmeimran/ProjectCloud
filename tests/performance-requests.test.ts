import { test } from "node:test";
import assert from "node:assert/strict";
import { galleryBatches } from "../src/media/galleryBatch";
import { sharedReads } from "../src/services/sharedRead";

test("gallery batches at most eight owned requests and isolates Wi-Fi, account and size", async () => {
  const groups: string[][] = [];
  const fetch = galleryBatches(async (_owner, ids) => {
    groups.push(ids);
    return Object.fromEntries(ids.filter(id=>id!=="missing").map(id=>[id,{uri:id,bytes:8}]));
  });
  const results = await Promise.allSettled([
    ...Array.from({length:9},(_,i)=>fetch("one",String(i),false,128)),
    fetch("two","other",false,128), fetch("one","wifi",true,128),
    fetch("one","large",false,256), fetch("one","missing",false,128),
  ]);
  assert.deepEqual(groups.map(g=>g.length),[8,2,1,1,1]);
  assert.equal(results.filter(r=>r.status==="fulfilled").length,12);
  assert.equal(results.at(-1)?.status,"rejected");
});

test("parallel library reads share only until completion and cancel independently",async()=>{
  const read=sharedReads<number>();
  const a=new AbortController(), b=new AbortController();
  let calls=0;
  let signal: AbortSignal | undefined;
  const load=async (s:AbortSignal)=>{ signal=s; return ++calls; };
  const first=read("page",a.signal,load);
  const second=read("page",b.signal,load);
  a.abort();
  await assert.rejects(first,/Cancelled/);
  assert.equal(signal?.aborted,false);
  assert.equal(await second,1);
  assert.equal(await read("page",b.signal,load),2);
  const last=read("different",b.signal,load);
  b.abort();
  assert.equal(signal?.aborted,true);
  await assert.rejects(last,/Cancelled/);
});
