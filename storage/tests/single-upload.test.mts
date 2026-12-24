import assert from "node:assert/strict";
import { S3Client } from "npm:@aws-sdk/client-s3@3.922.0";
import { layout, encode } from "../../supabase/functions/cloud-storage/format.mjs";
import { stagedKey } from "../../supabase/functions/cloud-storage/b2.ts";
import { stagedRequest } from "../../supabase/functions/cloud-storage/staged.ts";

const owner=crypto.randomUUID(), id=crypto.randomUUID();
const file=layout(owner,id,3);
const temp=stagedKey(owner,id,1);
const key=owner+"/.projectcloud/uploads/"+id;
const raw=crypto.getRandomValues(new Uint8Array(32));

// One authenticated Tink frame with a synthetic JPEG signature.
async function fixture() {
  const plain=Uint8Array.of(255,216,255);
  const header=crypto.getRandomValues(new Uint8Array(40));
  header[0]=40;
  const info=new TextEncoder().encode(["cloudspace",1,owner,id,3,file.partSize,file.segment,1].join("/"));
  const material=await crypto.subtle.importKey("raw",raw,"HKDF",false,["deriveKey"]);
  const aes=await crypto.subtle.deriveKey({name:"HKDF",hash:"SHA-256",salt:header.slice(1,33),info},
    material,{name:"AES-GCM",length:256},false,["encrypt"]);
  const iv=new Uint8Array(12);
  iv.set(header.slice(33));
  iv[11]=1;
  const frame=await crypto.subtle.encrypt({name:"AES-GCM",iv},aes,plain);
  const digest=await crypto.subtle.digest("SHA-256",plain);
  return {bytes:Uint8Array.of(...header,...new Uint8Array(frame)),
    sha:Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,"0")).join("")};
}

Deno.test("one-part uploads verify the GET version, publish once and recover a lost commit",async()=>{
  const {bytes,sha}=await fixture();
  const r={object_key:key,source_sha256:sha};
  const upload={checked_parts:0,digest:null,mime:null};
  let pinned="", responseVersion="source+1", committed=false, leased=true;
  const tx=(async (sql:TemplateStringsArray,...args:unknown[])=>{
    const query=sql.join("?");
    if (query.startsWith("select temp_key")) return [{temp_key:temp,source_version:pinned,leased}];
    if (query.includes("set copied_etag")) {
      assert.equal(args[0],null);
      pinned=String(args[1]);
    } else if (query.includes("set hash_state")) {
      Object.assign(upload,{digest:args[1],mime:args[2],checked_parts:args[3]});
    } else if (query.includes("cloud_private.finish")) {
      assert.equal(args[3],"published");
      committed=true;
      return [{committed}];
    } else if (!/progress|candidate_version|verified_mime/.test(query)) throw Error(query);
    return [];
  }) as unknown as Parameters<typeof stagedRequest>[0];
  const run=(action:string)=>stagedRequest(tx,r,upload,file,action,1,180,async()=>encode(raw));
  const send=S3Client.prototype.send, originalFetch=globalThis.fetch;
  const calls:string[]=[];
  let metadata:Record<string,string>|undefined;
  S3Client.prototype.send=(async (cmd:{constructor:{name:string};input:Record<string,unknown>})=>{
    calls.push(cmd.constructor.name);
    assert.equal(cmd.input.Key,key);
    if (cmd.constructor.name==="HeadObjectCommand") {
      if (!metadata) throw Object.assign(Error("Missing"),{$metadata:{httpStatusCode:404}});
      return {VersionId:"published",ContentLength:file.storedBytes,Metadata:metadata};
    }
    assert.equal(cmd.constructor.name,"CopyObjectCommand");
    assert.equal(cmd.input.CopySource,"project-cloud/"+temp+"?versionId=source%2B1");
    assert.equal(cmd.input.ServerSideEncryption,"AES256");
    metadata=cmd.input.Metadata as Record<string,string>;
    return {VersionId:"published"};
  }) as typeof send;
  globalThis.fetch=async url=>{
    assert.equal(new URL(String(url)).pathname,"/project-cloud/"+temp);
    calls.push("GET");
    return new Response(bytes,{headers:{"content-length":String(bytes.length),"x-amz-version-id":responseVersion}});
  };
  try {
    responseVersion="";
    await assert.rejects(run("verifyPart"),/Unreadable/);
    responseVersion="source+1";
    r.source_sha256="0".repeat(64);
    await assert.rejects(run("verifyPart"),/digest mismatch/);
    assert.equal(pinned,"");
    await assert.rejects(run("stage"),/Verification incomplete/);
    calls.length=0;
    r.source_sha256=sha;
    await run("verifyPart");
    assert.equal(upload.mime,"image/jpeg");
    assert.equal(pinned,"source+1");
    responseVersion="later-put";
    await run("verifyPart");
    assert.deepEqual(await run("stage"),{status:"complete",cleanStaged:null});
    assert.deepEqual(calls,["GET","HeadObjectCommand","CopyObjectCommand","HeadObjectCommand"]);
    assert.ok(committed);
    leased=false;
    assert.deepEqual(await run("stage"),{status:"complete",cleanStaged:id});
    assert.equal(calls.length,5);
    assert.equal(calls[4],"HeadObjectCommand");
    committed=false;
    pinned="another-version";
    await assert.rejects(run("stage"),/receipt mismatch/);
    pinned="";
    await assert.rejects(run("stage"),/Missing verified source/);
    assert.equal(committed,false);
  } finally {
    S3Client.prototype.send=send;
    globalThis.fetch=originalFetch;
  }
});

Deno.test("existing one-part multipart sessions and large files still validate multipart receipts",async()=>{
  const send=S3Client.prototype.send;
  const tx=(async()=>[{part_no:1,copied_etag:"expected"}]) as unknown as Parameters<typeof stagedRequest>[0];
  const calls:string[]=[];
  S3Client.prototype.send=(async (cmd:{constructor:{name:string}})=>{
    calls.push(cmd.constructor.name);
    if (cmd.constructor.name==="HeadObjectCommand") throw Object.assign(Error("Missing"),{$metadata:{httpStatusCode:404}});
    assert.equal(cmd.constructor.name,"ListPartsCommand");
    return {Parts:[{PartNumber:1,ETag:"wrong",Size:file.storedBytes}]};
  }) as typeof send;
  try {
    for (const f of [file,layout(owner,id,file.partSize+1)]) {
      const r={object_key:key,source_sha256:"sha",multipart_id:"in-flight"};
      await assert.rejects(stagedRequest(tx,r,{checked_parts:f.count,digest:"sha"},f,"stage",1,180,
        async()=>encode(raw)),/Assembly receipts mismatch/);
    }
    assert.deepEqual(calls,["HeadObjectCommand","ListPartsCommand","HeadObjectCommand","ListPartsCommand"]);
  } finally { S3Client.prototype.send=send; }
});
