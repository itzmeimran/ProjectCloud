import type postgres from "npm:postgres@3.4.7";
import { SHA256 } from "npm:@stablelib/sha256@2.0.1";
import { layout, open } from "./format.mjs";
import { readAuthenticatedPart, verifiedMime } from "./verifiedPart.mjs";
import { runJob } from "./jobs.ts";

type Checkpoint = { version:string; bytes:number; state:number[]; mime:string };
type Candidate = {
  id:string; owner:string; total:number; partSize:number; segment:number;
  keyId:string; wrapped:string; version:string; url:string; checkpoint?:Checkpoint;
};

async function range(job:Candidate, start:number, end:number, size:number) {
  const res=await fetch(job.url,{redirect:"error",signal:AbortSignal.timeout(30000),
    headers:{Range:`bytes=${start}-${end}`}});
  if (res.status!==206 || !res.body || res.headers.get("content-range")!==`bytes ${start}-${end}/${size}` ||
      res.headers.get("x-amz-version-id")!==job.version || Number(res.headers.get("content-length"))!==end-start+1) {
    await res.body?.cancel();
    throw Error("Invalid verification range");
  }
  return res.body;
}

// Save only complete SHA blocks. Reauthenticate the overlapping frame on resume
// so no partial plaintext block ever has to be persisted.
export async function verifyWindow(job:Candidate, roots:Record<string,string>, budget=16*1048576) {
  const f=layout(job.owner,job.id,job.total,job.partSize,job.segment);
  const url=new URL(job.url);
  if(url.origin!=="https://s3.eu-central-003.backblazeb2.com" || url.searchParams.get("versionId")!==job.version)
    throw Error("Invalid version binding");
  const previous=job.checkpoint?.version===job.version ? job.checkpoint : undefined;
  let bytes=previous?.bytes??0;
  let mime=previous?.mime;
  const sha=new SHA256();
  if(previous) sha.restoreState({state:Int32Array.from(previous.state),bytesHashed:bytes,bufferLength:0,buffer:undefined});
  const key=await open(roots[job.keyId],job.keyId,f,job.wrapped);
  const raw=new Uint8Array(await crypto.subtle.exportKey("raw",key));
  try {
    do {
      const number=Math.floor(bytes/f.partSize)+1;
      const offset=bytes%f.partSize;
      const first=Math.floor((offset+40)/(f.segment-16));
      let skip=offset-Math.max(0,first*(f.segment-16)-40);
      const base=(number-1)*f.partBytes(1);
      const start=first*f.segment;
      const end=Math.min(f.partBytes(number),start+Math.max(1,Math.floor(budget/f.segment))*f.segment);
      const header=first ? new Uint8Array(await new Response(await range(job,base,base+39,f.storedBytes)).arrayBuffer()) : null;
      const body=await range(job,base+start,base+end-1,f.storedBytes);
      await readAuthenticatedPart(body,f,number,raw,(plain:Uint8Array)=>{
        mime??=verifiedMime(plain);
        sha.update(plain.subarray(skip));
        bytes+=plain.length-skip;
        skip=0;
      },{first,end,header});
      budget-=end-start;
    } while(bytes<f.total && budget>0);
    if(bytes===f.total) return {digest:Array.from(sha.digest(),b=>b.toString(16).padStart(2,"0")).join(""),mime};
    const saved=sha.saveState();
    return {checkpoint:{version:job.version,bytes:bytes-saved.bufferLength,state:Array.from(saved.state),mime:mime!}};
  } finally { raw.fill(0); sha.clean(); }
}

export async function drainCloud(db:postgres.Sql,roots:Record<string,string>,active:string) {
  const until=Date.now()+15000;
  for(let i=0;i<10 && Date.now()<until;i++){
    const job=await runJob(db,roots,active,{op:"claim"}) as postgres.Row;
    if(job.idle) return {processed:i};
    if(job.task!=="verify") continue;
    const result=await verifyWindow(job as Candidate,roots);
    if(result.checkpoint){
      await db.begin(async tx=>{
        await tx`set local role service_role`;
        await tx`update cloud_private.file_envelopes set verification_checkpoint=${tx.json(result.checkpoint)},next_check=now()
          where version_id=${job.id} and candidate_version=${job.version}
          and coalesce((verification_checkpoint->>'bytes')::bigint,0)=${job.checkpoint?.bytes??0}`;
      });
      return {processed:i,continued:true};
    }
    const done=await runJob(db,roots,active,{op:"finish",id:job.id,version:job.version,...result}) as postgres.Row;
    return {processed:i+1,committed:done.committed};
  }
  return {busy:true};
}
