import assert from "node:assert/strict";
import { layout, generate, encode, seal } from "../../supabase/functions/cloud-storage/format.mjs";
import { verifyWindow } from "../../supabase/functions/cloud-storage/cloudVerifier.ts";

Deno.test("pinned multipart verification resumes on authenticated frames and rejects corruption", async()=>{
  const owner=crypto.randomUUID(), id=crypto.randomUUID(), total=5242880+197;
  const f=layout(owner,id,total,5242880,65536);
  const plain=new Uint8Array(total).fill(12);
  plain.set([255,216,255]);
  const roots={v1:encode(crypto.getRandomValues(new Uint8Array(32)))};
  const key=await generate();
  const wrapped=await seal(roots.v1,"v1",f,key);
  const material=await crypto.subtle.importKey("raw",await crypto.subtle.exportKey("raw",key),"HKDF",false,["deriveKey"]);
  const data=new Uint8Array(f.storedBytes);
  let at=0, pos=0;
  for(let n=1;n<=f.count;n++){
    const header=crypto.getRandomValues(new Uint8Array(40));
    header[0]=40;
    data.set(header,at);
    at+=40;
    const info=new TextEncoder().encode(["cloudspace",1,owner,id,total,f.partSize,f.segment,n].join("/"));
    const aes=await crypto.subtle.deriveKey({name:"HKDF",hash:"SHA-256",salt:header.slice(1,33),info},
      material,{name:"AES-GCM",length:256},false,["encrypt"]);
    const iv=new Uint8Array(12);
    iv.set(header.slice(33));
    const last=Math.min(total,n*f.partSize);
    for(let i=0;pos<last;i++){
      const end=Math.min(last,pos+f.segment-16-(i===0?40:0));
      new DataView(iv.buffer).setUint32(7,i);
      iv[11]=Number(end===last);
      const frame=await crypto.subtle.encrypt({name:"AES-GCM",iv},aes,plain.slice(pos,end));
      data.set(new Uint8Array(frame),at);
      at+=frame.byteLength;
      pos=end;
    }
  }
  const original=globalThis.fetch;
  const job={owner,id,total,partSize:f.partSize,segment:f.segment,keyId:"v1",wrapped,version:"abc",
    url:"https://s3.eu-central-003.backblazeb2.com/file?versionId=abc"};
  let version="abc";
  globalThis.fetch=(_url,init)=>{
    const [a,b]=new Headers((init as RequestInit).headers).get("range")!.slice(6).split("-").map(Number);
    return Promise.resolve(new Response(data.slice(a,b+1),{status:206,headers:{
      "content-length":String(b-a+1),"content-range":`bytes ${a}-${b}/${at}`,"x-amz-version-id":version}}));
  };
  try {
    let result=await verifyWindow(job,roots,1048576);
    assert.ok(result.checkpoint);
    for(let i=0;i<9 && result.checkpoint;i++){
      assert.equal(result.checkpoint.bytes%64,0);
      result=await verifyWindow({...job,checkpoint:result.checkpoint},roots,1048576);
    }
    const hash=new Uint8Array(await crypto.subtle.digest("SHA-256",plain));
    assert.equal(result.digest,Array.from(hash,x=>x.toString(16).padStart(2,"0")).join(""));
    assert.equal(result.mime,"image/jpeg");
    data[at-1]^=1;
    await assert.rejects(verifyWindow(job,roots));
    version="other";
    await assert.rejects(verifyWindow(job,roots),/Invalid verification range/);
  } finally {globalThis.fetch=original;}
});
