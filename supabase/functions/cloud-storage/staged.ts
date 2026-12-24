import { SHA256 } from "npm:@stablelib/sha256@2.0.1";
import type postgres from "npm:postgres@3.4.7";
import { readAuthenticatedPart,verifiedMime } from "./verifiedPart.mjs";
import { decode,layout } from "./format.mjs";
import * as b2 from "./b2.ts";
import { ProviderFailure } from "./providerFailure.ts";

type Tx = postgres.TransactionSql;
type FileLayout = ReturnType<typeof layout>;

export async function stagedRequest(tx:Tx,r:postgres.Row,upload:postgres.Row,f:FileLayout,
  action:string,number:number,ttl:number,key:()=>Promise<string>) {
  const id=f.version;
  // Preserve the original assembly path for existing multipart sessions.
  const single=f.count===1 && !r.multipart_id && r.object_key===f.owner+"/.projectcloud/uploads/"+id;
  if (action==="list") {
    const parts=Array.from({length:upload.checked_parts},(_,i)=>i+1);
    return {parts,done:Math.min(f.total,parts.length*f.partSize)};
  }
  if (action==="stage") {
    if (upload.checked_parts!==f.count || !upload.digest || upload.digest!==r.source_sha256 ||
        (!single && !r.multipart_id)) throw Error("Verification incomplete");
    let version:string|null;
    let cleanupNow=true;
    if (single) {
      const [part]=await tx`select temp_key,source_version,lease_until>=now() as leased
        from cloud_private.staged_parts where transfer_id=${id} and part_no=1`;
      if (part?.temp_key!==b2.stagedKey(f.owner,id,1) || !part.source_version) throw Error("Missing verified source");
      // A signed PUT can still be replayed. The scheduled sweep cleans it once after expiry.
      cleanupNow=!part.leased;
      version=await b2.publishSingle(r.object_key,f.owner,id,f.storedBytes,part.source_version);
    } else version=await b2.existing(r.object_key,id,f.storedBytes);
    if (!version) {
      const rows=await tx`select part_no,copied_etag from cloud_private.staged_parts where transfer_id=${id} order by part_no`;
      const receipts=await b2.parts(r.object_key,r.multipart_id);
      if (receipts.length!==f.count || rows.length!==f.count || receipts.some((p,i)=>
        rows[i].part_no!==i+1 || p.PartNumber!==i+1 || p.ETag!==rows[i].copied_etag || p.Size!==f.partBytes(i+1))) throw Error("Assembly receipts mismatch");
      await b2.complete(r.object_key,r.multipart_id,receipts);
      version=await b2.existing(r.object_key,id,f.storedBytes);
    }
    if (!version) throw Error("Awaiting assembly");
    await tx`update cloud_private.file_envelopes set candidate_version=${version} where version_id=${id}`;
    await tx`update cloud_private.uploads set verified_mime=${upload.mime} where transfer_id=${id}`;
    const [result]=await tx`select cloud_private.finish(${f.owner},${id},${r.object_key},${version},${f.storedBytes},true) as committed`;
    if (!result.committed) return {status:"failed"};
    return {status:"complete",cleanStaged:cleanupNow?id:null};
  }
  if (!["part","verifyPart"].includes(action)) throw Error("Invalid staged operation");
  const size=f.partBytes(number);
  if (action==="verifyPart" && number<=upload.checked_parts) return {verified:true};
  if (number!==upload.checked_parts+1) throw Error("Unexpected part");
  const temp=b2.stagedKey(f.owner,id,number);
  if (action==="part") {
    await tx`insert into cloud_private.staged_parts(transfer_id,part_no,temp_key,lease_until)
      values(${id},${number},${temp},now()+${ttl}*interval '1 second')
      on conflict(transfer_id,part_no) do update set lease_until=greatest(excluded.lease_until,cloud_private.staged_parts.lease_until)`;
    return {owner:f.owner,version:id,total:String(f.total),partSize:f.partSize,segment:f.segment,count:f.count,
      staged:true,dek:await key(),url:await b2.signStaged(temp,size,ttl)};
  }
  const [leased]=await tx`select temp_key from cloud_private.staged_parts where transfer_id=${id} and part_no=${number}`;
  if (leased?.temp_key!==temp) throw Error("Missing staging lease");
  // For a single part the GET itself identifies the immutable bytes we check.
  const prior=single?null:await b2.stagedVersion(temp,size);
  const url=prior?await b2.signRead(temp,prior,180):await b2.signStagedRead(temp);
  const body=await fetch(url,{redirect:"error",signal:AbortSignal.timeout(90000)});
  if (!body.ok) {
    const detail = body.status === 403 ? await body.text().catch(() => "") : "";
    if (!body.bodyUsed) await body.body?.cancel();
    throw new ProviderFailure(body.status, detail);
  }
  const pinned=prior??body.headers.get("x-amz-version-id");
  if (!pinned || pinned==="null" || !body.body || Number(body.headers.get("content-length"))!==size) {
    await body.body?.cancel();
    throw Error("Unreadable staging version");
  }
  const sha=new SHA256();
  if (upload.hash_state) sha.restoreState({state:Int32Array.from(upload.hash_state),bytesHashed:(number-1)*f.partSize,bufferLength:0,buffer:undefined});
  let mime=upload.mime;
  const raw=decode(await key());
  try {
    await readAuthenticatedPart(body.body,f,number,raw,(plain:Uint8Array)=>{
      if (!mime) mime=verifiedMime(plain);
      sha.update(plain);
    });
    const last=number===f.count;
    const digest=last?Array.from(sha.digest(),v=>v.toString(16).padStart(2,"0")).join(""):null;
    if (last && digest!==r.source_sha256) throw Error("Source digest mismatch");
    const checkpoint=last?null:sha.saveState();
    if (checkpoint?.bufferLength) throw Error("Unaligned part boundary");
    let etag:string|null=null;
    if (!single) {
      const multipart=r.multipart_id??await b2.initiate(r.object_key,id);
      etag=await b2.copyStaged(r.object_key,multipart,number,temp,pinned);
      if (!r.multipart_id) await tx`update cloud_private.uploads set multipart_id=${multipart} where transfer_id=${id}`;
    }
    await tx`update cloud_private.staged_parts set copied_etag=${etag},source_version=${pinned} where transfer_id=${id} and part_no=${number}`;
    await tx`update cloud_private.staged_uploads set hash_state=${checkpoint?Array.from(checkpoint.state):null},
      digest=${digest},mime=${mime},checked_parts=${number} where transfer_id=${id}`;
    await tx`select cloud_private.progress(${f.owner},${id},'running',${Math.min(f.total,number*f.partSize)})`;
    return {verified:true};
  } finally {raw.fill(0);sha.clean();}
}

export async function cleanupStaged(db:postgres.Sql,id?:string) {
  // Claim only expired, terminal parts. Reuse their expired lease as a short
  // retry deadline so a crash never strands an object or holds a DB connection.
  const rows=await db.begin(async tx=>{
    await tx`set local role service_role`;
    return await tx`with due as (
      select p.transfer_id,p.part_no from cloud_private.staged_parts p join public.cloud_transfers t on t.id=p.transfer_id
      join cloud_private.uploads u on u.transfer_id=t.id
      where p.lease_until<now() and (${id??null}::uuid is null or t.id=${id??null})
        and (t.status in ('failed','cancelled','complete') or u.expires_at<now())
      order by p.lease_until limit 36 for update of p skip locked
    ) update cloud_private.staged_parts p set lease_until=now()+interval '3 minutes'
      from due where p.transfer_id=due.transfer_id and p.part_no=due.part_no
      returning p.temp_key,p.lease_until::text as claim`;
  });
  if (!rows.length) return 0;
  const cleared:string[]=[];
  let failure:unknown;
  for (let i=0;i<rows.length;i+=3) {
    const batch=await Promise.allSettled(rows.slice(i,i+3).map(p=>b2.clearStaged(p.temp_key)));
    batch.forEach((result,j)=>{
      if (result.status==="rejected") failure=result.reason;
      else if (result.value) cleared.push(rows[i+j].temp_key);
    });
    if (failure) break;
  }
  const processed=cleared.length ? await db.begin(async tx=>{
    await tx`set local role service_role`;
    // Bind as text before casting in Postgres. A JS Date conversion loses
    // microseconds and would keep the same completed jobs in the queue.
    const removed=await tx`delete from cloud_private.staged_parts
      where lease_until=${rows[0].claim}::text::timestamptz
        and temp_key in (select jsonb_array_elements_text(${JSON.stringify(cleared)}::text::jsonb))
      returning 1`;
    return removed.length;
  }) : 0;
  if (failure) throw failure;
  return processed;
}
