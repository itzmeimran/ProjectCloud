import { thumbnailBudget } from "./media.ts";
import type postgres from "npm:postgres@3.4.7";
import { timingSafeEqual } from "node:crypto";
import { signJob } from "./workerAuth.ts";
import { layout, rotate } from "./format.mjs";
import * as b2 from "./b2.ts";

export async function worker(db:postgres.Sql, roots:Record<string,string>, active:string, req:Request) {
  const raw=await req.text();
  const mac=req.headers.get("x-worker") ?? "";
  const expected=await signJob(roots[active],raw);
  if(mac.length!==expected.length || !timingSafeEqual(new TextEncoder().encode(mac),new TextEncoder().encode(expected)))
    throw Error("Denied");
  const {time,nonce,op,id,version,digest}=JSON.parse(raw);
  if(!Number.isSafeInteger(time)||Math.abs(Date.now()-time)>90000) throw Error("Expired");
  const transaction=<T>(run:(tx:postgres.TransactionSql)=>Promise<T>)=>db.begin(async tx=>{
    await tx`set local role service_role`;
    return await run(tx);
  });
  const job=await transaction(async tx=>{
    await tx`delete from cloud_private.worker_requests where used_at<now()-interval '5 minutes'`;
    await tx`insert into cloud_private.worker_requests(nonce) values(${nonce})`;
    if(op==="check"){
      const [usage]=await tx`select physical_bytes from cloud_private.media_usage`;
      return {ready:true,active,thumbnailBudget:thumbnailBudget(),thumbnailBytes:Number(usage.physical_bytes)};
    }
    if(op==="finish"){
      const [result]=await tx`select cloud_private.finish(t.user_id,e.version_id,u.object_key,e.candidate_version,
        u.expected_stored_bytes,e.source_sha256=${digest}) as committed
        from cloud_private.file_envelopes e join cloud_private.uploads u on u.transfer_id=e.version_id
        join public.cloud_transfers t on t.id=e.version_id
        where e.version_id=${id} and e.candidate_version=${version} and t.status in ('queued','running','complete')`;
      return {committed:result?.committed===true};
    }
    if(op!=="claim")throw Error("Unknown job");
    const [row]=await tx`select e.*,u.object_key,u.expires_at,t.total_bytes,t.user_id,
      case when u.cleanup_pending then 'cleanup' when t.status in ('queued','running','paused') and u.expires_at<=now() then 'expire'
        when e.key_id<>${active} then 'rotate' else 'verify' end as task
      from cloud_private.file_envelopes e join cloud_private.uploads u on u.transfer_id=e.version_id
      join public.cloud_transfers t on t.id=e.version_id
      where e.next_check<=now() and (
        (u.cleanup_pending and e.last_lease+interval '5 minutes'<now()) or
        (t.status in ('queued','running','paused') and u.expires_at<=now()) or
        (not u.cleanup_pending and e.key_id<>${active}) or
        (t.status in ('queued','running') and e.candidate_version is not null))
      order by e.next_check limit 1 for update of e skip locked`;
    if(!row){
      const [lock]=await tx`select pg_try_advisory_xact_lock(2140615,513) as acquired`;
      if(!lock.acquired)return {idle:true};
      await tx`delete from cloud_private.media_derivatives where status='reserved' and created_at<now()-interval '24 hours' and lease_until<now()`;
      const [expired]=await tx`select object_key from cloud_private.media_cleanup where after_time<=now() order by after_time limit 1`;
      if(!expired){
        const [file]=await tx`select q.owner_id,q.item_id,o.object_key,o.b2_version
          from cloud_private.library_purges q
          join public.cloud_items i on i.id=q.item_id and i.owner_id=q.owner_id
          join public.cloud_objects o on o.item_id=i.id and o.provider='b2'
          join cloud_private.uploads u on u.transfer_id=i.id and u.object_key=o.object_key
            and u.verified_version=o.b2_version
          where i.trashed_at is not null and o.verified_at is not null
          order by q.requested_at limit 1`;
        if(!file)return {idle:true};
        await tx`select cloud_private.purge(${file.owner_id},${file.item_id})`;
        return {...file,task:"purge"};
      }
      await b2.cleanup(expired.object_key);
      await tx`delete from cloud_private.media_cleanup where object_key=${expired.object_key}`;
      return {cleaned:true};
    }
    await tx`update cloud_private.file_envelopes set next_check=now()+interval '15 minutes' where version_id=${row.version_id}`;
    return row;
  });
  const r=job as postgres.Row;
  if(!r.task)return r;
  if(r.task==="purge"){
    await b2.purgeVersion(r.object_key,r.b2_version);
    await transaction(async tx=>{
      await tx`select cloud_private.purge(${r.owner_id},${r.item_id},${r.b2_version})`;
      await tx`select cloud_private.sweep_library_trash(${r.owner_id})`;
    });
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
      version:r.candidate_version,wrapped:r.wrapped,keyId:r.key_id,url:await b2.signRead(r.object_key,r.candidate_version,180)};
  }
  return {task:r.task};
}
