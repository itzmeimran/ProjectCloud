// Run periodically on a trusted machine. Each invocation processes one durable job.
import postgres from "npm:postgres@3.4.7";
import { layout, open, rotate } from "../../supabase/functions/cloud-storage/format.mjs";
import * as b2 from "../../supabase/functions/cloud-storage/b2.ts";
const db=postgres(Deno.env.get("CLOUD_STORAGE_DATABASE_URL")!,{prepare:false,max:1,ssl:"verify-full",onnotice:()=>{}});
const roots=JSON.parse(Deno.env.get("CLOUD_STORAGE_ROOTS")!);
const active=Deno.env.get("CLOUD_STORAGE_ACTIVE_KEY")!;
await db`set role service_role`;
try {
  const mode=Deno.args[0] ?? "verify";
  if(mode==="media-cleanup"){
    await db.begin(async tx=>{
      await tx`delete from cloud_private.media_derivatives where status='reserved' and created_at<now()-interval '24 hours' and lease_until<now()`;
      const [job]=await tx`select object_key from cloud_private.media_cleanup where after_time<=now() order by after_time limit 1 for update skip locked`;
      if(job){
        await b2.cleanup(job.object_key);
        await tx`delete from cloud_private.media_cleanup where object_key=${job.object_key}`;
      }
    });
  } else {
  const predicate=mode==="verify" ? db`t.status in ('queued','running') and e.candidate_version is not null and u.expires_at>now()`
    :mode==="expire" ? db`t.status in ('queued','running','paused') and u.expires_at<=now()`
    :mode==="cleanup" ? db`u.cleanup_pending and e.last_lease+interval '5 minutes'<now()`
    :mode==="rotate" ? db`e.key_id<>${active}` : null;
  if(!predicate) throw Error("Invalid operation");
  const [r]=await db`select e.*,u.object_key,u.expires_at,t.total_bytes,t.user_id from cloud_private.file_envelopes e
    join cloud_private.uploads u on u.transfer_id=e.version_id join public.cloud_transfers t on t.id=e.version_id
    where ${predicate} order by u.expires_at limit 1`;
  if(r) {
    const f=layout(r.user_id,r.version_id,Number(r.total_bytes),r.part_size,r.segment);
    if(mode==="expire") {
      await db`select cloud_private.progress(${f.owner},${f.version},'failed',0)`;
    } else if(mode==="cleanup") {
      await b2.cleanup(r.object_key);
      await db`select cloud_private.cleanup_done(${f.version},${r.object_key})`;
    } else if(mode==="rotate") {
      const wrapped=await rotate(roots,r.key_id,active,f,r.wrapped);
      await db`update cloud_private.file_envelopes set key_id=${active},wrapped=${wrapped}
        where version_id=${f.version} and wrapped=${r.wrapped} and key_id=${r.key_id}`;
    } else {
      const url=await b2.signRead(r.object_key,r.candidate_version,180);
      const res=await fetch(url,{redirect:"error"});
      if(!res.ok || !res.body || Number(res.headers.get("content-length"))!==f.storedBytes)
        throw Error("Provider verification unavailable");
      const process=new Deno.Command("java",{args:["-Xmx96m","-cp",Deno.env.get("CLOUD_VERIFIER_CLASSPATH")!,
        "app.cloudspace.storage.VerifyObject",f.owner,f.version,String(f.total),String(f.partSize),String(f.segment)],
        stdin:"piped",stdout:"piped",stderr:"null"}).spawn();
      const out=process.output();
      const key=new Uint8Array(await crypto.subtle.exportKey("raw",await open(roots[r.key_id],r.key_id,f,r.wrapped)));
      const writer=process.stdin.getWriter();
      try { await writer.write(key); } finally { key.fill(0); writer.releaseLock(); }
      await res.body.pipeTo(process.stdin);
      const proof=await out;
      if(!proof.success) throw Error("Verification failed");
      const digest=new TextDecoder().decode(proof.stdout).trim();
      await db`select cloud_private.finish(${f.owner},${f.version},${r.object_key},${r.candidate_version},
        ${f.storedBytes},${digest===r.source_sha256})`;
    }
  }
  }
} catch { console.error("Storage worker could not complete the job"); Deno.exitCode=1; }
finally { await db.end(); }
