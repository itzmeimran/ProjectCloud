import { layout, open } from "../../supabase/functions/cloud-storage/format.mjs";
import { signJob, verifierTopic } from "../../supabase/functions/cloud-storage/workerAuth.ts";
const roots=JSON.parse(Deno.env.get("CLOUD_STORAGE_ROOTS")!);
const active=Deno.env.get("CLOUD_STORAGE_ACTIVE_KEY")!;
Deno.env.delete("CLOUD_STORAGE_ROOTS");
async function call(op:string, fields:Record<string,unknown>={}) {
  const body=JSON.stringify({op,...fields,time:Date.now(),nonce:crypto.randomUUID()});
  const res=await fetch("https://eoneamhdbajbgvetxdav.supabase.co/functions/v1/cloud-storage",{
    method:"POST",redirect:"error",signal:AbortSignal.timeout(45000),headers:{"Content-Type":"application/json",
    authorization:"Bearer "+Deno.env.get("CLOUD_GATEWAY_ANON"),"x-worker":await signJob(roots[active],body)},body});
  if(!res.ok)throw Error("Storage service status "+res.status);
  return await res.json();
}
const stopping = new AbortController();
const inFlight = new Set<string>();
async function verify(r: { owner: string; id: string; total: number; partSize: number; segment: number;
  keyId: string; wrapped: string; url: string; version: string }) {
  const f=layout(r.owner,r.id,r.total,r.partSize,r.segment);
  const key=await open(roots[r.keyId],r.keyId,f,r.wrapped);
  const url=new URL(r.url);
  if(url.origin!=="https://s3.eu-central-003.backblazeb2.com" || url.searchParams.get("versionId")!==r.version)
    throw Error("Invalid object binding");
  const res=await fetch(url,{redirect:"error"});
  if(!res.ok||!res.body||Number(res.headers.get("content-length"))!==f.storedBytes)throw Error("Length mismatch");
  const child=new Deno.Command("java",{args:["-Xmx96m","-cp",Deno.env.get("CLOUD_VERIFIER_CLASSPATH")!,
    "app.cloudspace.storage.VerifyObject",f.owner,f.version,String(f.total),String(f.partSize),String(f.segment),"--mime"],
    stdin:"piped",stdout:"piped",stderr:"null"}).spawn();
  const output=child.output();
  const raw=new Uint8Array(await crypto.subtle.exportKey("raw",key));
  const writer=child.stdin.getWriter();
  try { await writer.write(raw); } finally { raw.fill(0); writer.releaseLock(); }
  await res.body.pipeTo(child.stdin);
  const proof=await output;
  const [digest,mime]=new TextDecoder().decode(proof.stdout).trim().split(" ");
  if(!proof.success||!/^[a-f0-9]{64}$/.test(digest))throw Error("Verification failed");
  const result=await call("finish",{id:r.id,version:r.version,digest,...(mime ? {mime} : {})});
  if(!result.committed)throw Error("Commit rejected");
}
// One listener owns the idle scan. Keep streaming independent of claims so
// another file can start even while a large object is being verified.
const streams=new Set<Promise<void>>();
let streamFailure:unknown;
const watching=Deno.args.includes("--watch");
async function drain() {
  if(Deno.args.includes("--check")){
    const proof=await call("check");
    if(!proof.ready||proof.active!==active)throw Error("Worker authorization failed");
    console.log("Verified Windows and Supabase key match, active revision "+active);
    if (Number.isSafeInteger(proof.pending)) console.log("Pending verification",proof.pending,"pending upload cleanup",proof.cleanup);
    if(Number.isSafeInteger(proof.thumbnailBudget)) console.log("Thumbnail bytes reserved or stored: "+proof.thumbnailBytes+" / "+proof.thumbnailBudget);
    return;
  }
  for(let i=0;i<10 && !stopping.signal.aborted;i++){
    if (streams.size>=4) await Promise.race(streams);
    if (stopping.signal.aborted) return;
    if (streamFailure) {
      const error=streamFailure;
      streamFailure=undefined;
      throw error;
    }
    const r=await call("claim");
    if(r.idle)return true;
    if(r.task!=="verify" || inFlight.has(r.id))continue;
    inFlight.add(r.id);
    const work=verify(r).finally(()=>inFlight.delete(r.id));
    if (!watching) await work;
    else {
      const stream=work.catch(error=>{ streamFailure=error; }).finally(()=>streams.delete(stream));
      streams.add(stream);
    }
  }
}

try {
  if (Deno.args[0]==="--thumbnails") {
    const { backfill } = await import("./thumbnails.ts");
    await backfill(call, roots, active, Deno.args);
  } else if (watching) {
    const { watchVerifier } = await import("./watch.ts");
    const stop = () => stopping.abort();
    Deno.addSignalListener("SIGINT", stop);
    try {
      const endpoint = "wss://eoneamhdbajbgvetxdav.supabase.co/realtime/v1";
      const apiKey = Deno.env.get("CLOUD_GATEWAY_ANON")!;
      const topic = await verifierTopic(roots[active]);
      await watchVerifier(endpoint, apiKey, topic, drain, stopping.signal);
    } finally {
      await Promise.all(streams);
      Deno.removeSignalListener("SIGINT", stop);
    }
  }
  else await drain();
} catch(e) {
  console.error(e instanceof Error && e.message.startsWith("Storage service status ") ? e.message : "Storage worker failed");
  Deno.exitCode=1;
}
