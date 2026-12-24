import { thumbnailBudget } from "./media.ts";
import { thumbnailJob } from "./thumbnailJobs.ts";
import type postgres from "npm:postgres@3.4.7";
import { timingSafeEqual } from "node:crypto";
import { signJob } from "./workerAuth.ts";
import { layout, rotate } from "./format.mjs";
import * as b2 from "./b2.ts";

// Throttle only housekeeping. Every signed request still inserts its nonce.
let nextCleanup = 0;

export async function worker(db:postgres.Sql, roots:Record<string,string>, active:string, req:Request) {
  const raw=await req.text();
  const mac=req.headers.get("x-worker") ?? "";
  const expected=await signJob(roots[active],raw);
  if(mac.length!==expected.length || !timingSafeEqual(new TextEncoder().encode(mac),new TextEncoder().encode(expected)))
    throw Error("Denied");
  const data=JSON.parse(raw);
  const {time,op}=data;
  if (!["check","thumbnailBatch","thumbnailPublish"].includes(op)) throw Error("Hosted jobs only");
  if(!Number.isSafeInteger(time)||Math.abs(Date.now()-time)>90000) throw Error("Expired");
  return await runJob(db,roots,active,data);
}

export async function runJob(db:postgres.Sql, roots:Record<string,string>, active:string, data:postgres.Row) {
  const {nonce,op,id,version,digest,mime}=data;
  const transaction=<T>(run:(tx:postgres.TransactionSql)=>Promise<T>)=>db.begin(async tx=>{
    await tx`set local role service_role`;
    return await run(tx);
  });
  const job=await transaction(async tx=>{
    // Never make concurrent claims queue behind a DELETE in another worker's
    // transaction. The unique nonce insert is mandatory even when GC skips.
    if (op!=="claim" && op!=="finish") await tx`insert into cloud_private.worker_requests(nonce) values(${nonce})`;
    if (Date.now() >= nextCleanup) {
      nextCleanup = Date.now() + 60000;
      const [gc]=await tx`select pg_try_advisory_xact_lock(2140615,514) as acquired`;
      if (gc?.acquired)
        await tx`delete from cloud_private.worker_requests where used_at<now()-interval '5 minutes'`;
    }
    if (op==="thumbnailBatch" || op==="thumbnailPublish") return {task:"thumbnail"};
    if(op==="check"){
      const [usage]=await tx`select physical_bytes from cloud_private.media_usage`;
      const [queue] = await tx`select
        count(*) filter (where e.candidate_version is not null and t.status in ('queued','running')) as pending,
        count(*) filter (where u.cleanup_pending) as cleanup
        from cloud_private.file_envelopes e join cloud_private.uploads u on u.transfer_id=e.version_id
        join public.cloud_transfers t on t.id=e.version_id`;
      return {ready:true,active,pending:Number(queue.pending),cleanup:Number(queue.cleanup),
        thumbnailBudget:thumbnailBudget(),thumbnailBytes:Number(usage.physical_bytes)};
    }
    if(op==="finish"){
      if (mime) {
        const allowed = ["image/png","image/jpeg","image/gif","image/webp","application/pdf",
          "audio/flac","audio/wav","image/heic","image/avif","audio/mp4","video/mp4","application/mp4","application/octet-stream"];
        if (!allowed.includes(mime)) throw Error("Invalid verifier MIME");
        await tx`update cloud_private.uploads u set verified_mime=${mime}
          from cloud_private.file_envelopes e, public.cloud_transfers t
          where u.transfer_id=e.version_id and t.id=e.version_id and e.version_id=${id}
          and e.candidate_version=${version} and e.source_sha256=${digest} and t.status in ('queued','running')`;
      }
      const [result]=await tx`select cloud_private.finish(t.user_id,e.version_id,u.object_key,e.candidate_version,
        u.expected_stored_bytes,e.source_sha256=${digest}) as committed
        from cloud_private.file_envelopes e join cloud_private.uploads u on u.transfer_id=e.version_id
        join public.cloud_transfers t on t.id=e.version_id
        where e.version_id=${id} and e.candidate_version=${version} and t.status in ('queued','running','complete')`;
      if(result) await tx`update cloud_private.file_envelopes set verification_checkpoint=null where version_id=${id} and verification_checkpoint is not null`;
      return {committed:result?.committed===true};
    }
    if(op!=="claim")throw Error("Unknown job");
    // Start with the small active/cleanup sets, not all historical uploads.
    // Keep the eligibility checks below, including lease expiry and rotation.
    const [row]=await tx`with candidates as materialized (
      select id from public.cloud_transfers where status in ('queued','running','paused')
      union select transfer_id from cloud_private.uploads where cleanup_pending
      union select version_id from cloud_private.file_envelopes where key_id<${active} or key_id>${active}
    ) select e.*,u.object_key,u.expires_at,t.total_bytes,t.user_id,
      case when u.cleanup_pending then 'cleanup' when t.status in ('queued','running','paused') and u.expires_at<=now() then 'expire'
        when e.key_id<>${active} then 'rotate' else 'verify' end as task
      from candidates c join cloud_private.file_envelopes e on e.version_id=c.id
      join cloud_private.uploads u on u.transfer_id=e.version_id
      join public.cloud_transfers t on t.id=e.version_id
      where e.next_check<=now() and (
        (u.cleanup_pending and e.last_lease+interval '5 minutes'<now()) or
        (t.status in ('queued','running','paused') and u.expires_at<=now()) or
        (not u.cleanup_pending and e.key_id<>${active}) or
        (t.status in ('queued','running') and e.candidate_version is not null))
      order by (t.status in ('queued','running') and e.candidate_version is not null
        and not u.cleanup_pending and u.expires_at>now()) desc, e.next_check
      limit 1 for update of e skip locked`;
    if(!row){
      // Commit the lease before provider I/O. Only committed tombstones qualify.
      const [vault]=await tx`update cloud_private.vault_files v
        set cleanup_after=now()+interval '5 minutes'
        where (v.user_id,v.id)=(select user_id,id from cloud_private.vault_files
          where deleted and cleanup_after<=now() order by cleanup_after limit 1 for update skip locked)
        returning user_id,id`;
      if(vault) return {...vault,task:"vaultCleanup"};
      const [purge]=await tx`select * from cloud_private.claim_library_purge()`;
      if(purge)return {...purge,task:"purge"};
      const [lock]=await tx`select pg_try_advisory_xact_lock(2140615,513) as acquired`;
      if(!lock.acquired)return {idle:true};
      await tx`delete from cloud_private.media_derivatives where status='reserved' and created_at<now()-interval '24 hours' and lease_until<now()`;
      const [expired]=await tx`select object_key from cloud_private.media_cleanup where after_time<=now() order by after_time limit 1`;
      if(!expired){
        const [old]=await tx`select object_key,receipt from cloud_private.retired_versions
          where after_time<=now() order by after_time limit 1`;
        if(old){
          await b2.retireVersion(old.object_key,old.receipt);
          await tx`delete from cloud_private.retired_versions where object_key=${old.object_key} and receipt=${old.receipt}`;
          return {cleaned:true};
        }
        await tx`select cloud_private.queue_path_change()`;
        const [next]=await tx`update cloud_private.path_jobs set retry_after=now()+interval '1 minute'
          where id=(select id from cloud_private.path_jobs where retry_after<=now()
          order by retry_after limit 1 for update skip locked) returning id`;
        if (next) return {task:"path",id:next.id};
        const [thumbnail] = await tx`select id, owner_id, logical_bytes, wrapped, encryption_ref
          from cloud_private.media_derivatives where encryption_ref <> ${active} and wrapped is not null
          order by id limit 1 for update skip locked`;
        if (!thumbnail) return {idle:true};
        const format = layout(thumbnail.owner_id, thumbnail.id, Number(thumbnail.logical_bytes), 5242880, 65536);
        const wrapped = await rotate(roots, thumbnail.encryption_ref, active, format, thumbnail.wrapped);
        await tx`update cloud_private.media_derivatives set wrapped=${wrapped},encryption_ref=${active}
          where id=${thumbnail.id} and encryption_ref=${thumbnail.encryption_ref}`;
        return {rotated:true};
      }
      await b2.cleanup(expired.object_key);
      await tx`delete from cloud_private.media_cleanup where object_key=${expired.object_key}`;
      return {cleaned:true};
    }
    await tx`update cloud_private.file_envelopes set next_check=now()+interval '15 minutes' where version_id=${row.version_id}`;
    return row;
  });
  const r=job as postgres.Row;
  if (r.task==="thumbnail") return await thumbnailJob(db, roots, active, data as Parameters<typeof thumbnailJob>[3]);
  if(!r.task)return r;
  if(r.task==="vaultCleanup"){
    await b2.cleanup(r.user_id+"/.projectcloud/vault/"+r.id+".enc");
    await transaction(tx=>tx`update cloud_private.vault_files set cleanup_after=null
      where user_id=${r.user_id} and id=${r.id} and deleted`);
    return {cleaned:true};
  }
  if(r.task==="path"){
    return await transaction(async tx=>{
      const [j]=await tx`select * from cloud_private.path_jobs where id=${r.id} for update`;
      if(!j)return {idle:false};
      await tx`select pg_advisory_xact_lock(hashtextextended(${j.item_id},341))`;
      const [source]=j.kind==="folder" ? [true] : j.kind==="thumbnail" ? await tx`select 1
        from cloud_private.media_derivatives where id=${j.item_id} and object_key=${j.source} and provider_version=${j.receipt}` : await tx`select 1 from public.cloud_objects
        where item_id=${j.item_id} and object_key=${j.source} and b2_version=${j.receipt} and deleting_at is null`;
      const copy=await b2.copyPath(j as b2.PathJob,!source);
      if(!copy.done){
        await tx`update cloud_private.path_jobs set retry_after=now() where id=${j.id}`;
      } else if(!source && !copy.version){
        await tx`delete from cloud_private.path_jobs where id=${j.id}`;
      } else {
        await tx`select cloud_private.publish_path(${j.id},${copy.version})`;
      }
      return {task:"path"};
    });
  }
  if(r.task==="purge"){
    // The claim commits before provider I/O. Failures leave a retryable, charged item.
    await b2.purgeVersion(r.locator,r.receipt);
    await transaction(tx=>tx`select cloud_private.finish_library_purge(${r.subject},${r.file_id},${r.locator},${r.receipt})`);
    return {cleaned:true};
  }
  const f=layout(r.user_id,r.version_id,Number(r.total_bytes),r.part_size,r.segment);
  if(r.task==="cleanup"){
    await b2.cleanup(r.object_key);
    await transaction(tx=>tx`select cloud_private.cleanup_done(${f.version},${r.object_key})`);
  } else if(r.task==="expire"){
    await transaction(tx=>tx`select cloud_private.progress(${f.owner},${f.version},'failed',0)`);
  } else if(r.task==="rotate"){
    const wrapped=await rotate(roots,r.key_id,active,f,r.wrapped);
    await transaction(tx=>tx`update cloud_private.file_envelopes set wrapped=${wrapped},key_id=${active},next_check=now()
      where version_id=${f.version} and key_id=${r.key_id}`);
  } else {
    return {task:"verify",owner:f.owner,id:f.version,total:f.total,partSize:f.partSize,segment:f.segment,
      checkpoint:r.verification_checkpoint,version:r.candidate_version,wrapped:r.wrapped,keyId:r.key_id,url:await b2.signRead(r.object_key,r.candidate_version,180)};
  }
  return {task:r.task};
}
