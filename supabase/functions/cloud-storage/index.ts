import { stagedRequest,cleanupStaged } from "./staged.ts";
import { backupTarget } from "./backup.ts";
import { providerFailure } from "./providerFailure.ts";
import { mediaRequest } from "./media.ts";
import { verifierTopic } from "./workerAuth.ts";
import { worker } from "./jobs.ts";
import postgres from "npm:postgres@3.4.7";
import { storageActor } from "./actor.ts";
import { layout, encode, generate, open, seal } from "./format.mjs";
import * as b2 from "./b2.ts";
import { vault } from "./vault.ts";
import { gallery } from "./gallery.ts";

declare const EdgeRuntime: { waitUntil(promise: Promise<unknown>): void };

const db = postgres((Deno.env.get("CLOUD_STORAGE_DATABASE_URL") || Deno.env.get("SUPABASE_DB_URL"))!, { prepare:false,max:2,
  ssl:"verify-full", onnotice:()=>{} });
const roots = JSON.parse(Deno.env.get("CLOUD_STORAGE_ROOTS") || "{}");
const activeKey = Deno.env.get("CLOUD_STORAGE_ACTIVE_KEY")!;
const response = (status:number, data:unknown) => Response.json(data,{status,headers:{"Cache-Control":"no-store"}});
async function keyFor(f:ReturnType<typeof layout>, row:postgres.Row) {
  const raw = new Uint8Array(await crypto.subtle.exportKey("raw",await open(roots[row.key_id],row.key_id,f,row.wrapped)));
  try { return encode(raw); } finally { raw.fill(0); }
}
const layoutOf = (r:postgres.Row) => layout(r.user_id,r.version_id,Number(r.total_bytes),r.part_size,r.segment);
const spec = (f:ReturnType<typeof layout>) => ({owner:f.owner,version:f.version,total:String(f.total),partSize:f.partSize,segment:f.segment,count:f.count});

Deno.serve(async req => {
  const started=performance.now();
  let operation="other";
  let authorizedAt=0;
  let failed=false;
  if (req.method !== "POST") return response(405,{});
  try {
    if(!activeKey || typeof roots[activeKey]!=="string" || atob(roots[activeKey]).length!==32)
      return response(503,{error:"Key configuration unavailable"});
    const cleanupToken=req.headers.get("x-staged-cleanup");
    if (cleanupToken) {
      const [ok]=await db`select 1 from cloud_private.staged_cleanup_auth where token=${cleanupToken}`;
      if (!ok) return response(403,{});
      return response(200,{processed:await cleanupStaged(db)});
    }
    if(req.headers.has("x-worker"))return response(200,await worker(db,roots,activeKey,req));
    const token = req.headers.get("Authorization")?.match(/^Bearer (\S+)$/)?.[1];
    if (!token) return response(401,{});
    const data = await req.json();
    if (["read","thumbnailRead","gallery","vault","reserve","part","verifyPart","stage","status"].includes(data.action))
      operation=data.action;
    const id = data.version;
    if (typeof id !== "string" || !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(id)) return response(400,{});
    const subject = await storageActor(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, token);
    authorizedAt=performance.now();
    const result = await db.begin(async tx => {
      let action = data.action;
      let reservationName: string | undefined;
      await tx`set local role service_role`;
      if (action === "gallery") return gallery(tx,subject,data.items,roots,activeKey);
      await tx`select pg_advisory_xact_lock(hashtextextended(${id},341))`;
      if (action === "vault") return vault(tx,subject,data);
      if (action === "reserve") {
        let owner = subject;
        if (data.parent) {
          const [folder] = await tx`select cloud_private.contribution_owner(${subject},${data.parent},${id}) as owner_id`;
          owner = folder.owner_id;
        }
        const f = layout(owner,id,data.total,data.partSize,data.segment);
        if (!/^[0-9a-f]{64}$/.test(data.sha256) || typeof data.sha256 !== "string") throw Error("Invalid digest");
        let filename = data.name;
        if (data.backup === true) {
          if (data.parent != null || typeof filename !== "string" || !["image","video"].includes(data.kind))
            throw Error("Invalid media backup");
          const target = await backupTarget(tx, subject, id, filename, Number(f.total), data.sha256);
          if ("existing" in target || "pending" in target) return target;
          filename = target.name;
        }
        await tx`select cloud_private.reserve(${owner},${id},${data.parent ?? null},${filename},
          ${data.kind},${f.total},${f.storedBytes})`;
        if ((data.kind === "image" || data.kind === "video") && typeof data.capturedAt === "number" &&
            Number.isSafeInteger(data.capturedAt) && data.capturedAt > 0 && data.capturedAt <= Date.now() + 86_400_000) {
          await tx`update cloud_private.uploads set captured_at=${new Date(data.capturedAt).toISOString()}
            where transfer_id=${id} and captured_at is null`;
        }
        if (owner !== subject) await tx`insert into cloud_private.share_contributions(transfer_id,contributor,folder)
          values(${id},${subject},${data.parent}) on conflict do nothing`;
        const rows = await tx`select * from cloud_private.file_envelopes where version_id=${id}`;
        if (rows.length) {
          if (rows[0].part_size!==f.partSize || rows[0].segment!==f.segment ||
              rows[0].source_sha256!==data.sha256) throw Error("Conflicting retry");
        } else {
          const wrapped = await seal(roots[activeKey],activeKey,f,await generate());
          await tx`insert into cloud_private.file_envelopes(version_id,part_size,segment,key_id,wrapped,source_sha256)
            values(${id},${f.partSize},${f.segment},${activeKey},${wrapped},${data.sha256})`;
        }
        if (!rows.length && data.protocol==="staged-v1") {
          if (f.partSize%64!==0) throw Error("Unaligned staged layout");
          await tx`insert into cloud_private.staged_uploads(transfer_id) values(${id})`;
        }
        // Only issue the first lease for a brand-new staged upload. Retries
        // keep the ordinary manifest and reconcile the server cursor first.
        if (rows.length || data.protocol!=="staged-v1" || data.firstPart!==true) {
          const [staged]=await tx`select 1 from cloud_private.staged_uploads where transfer_id=${id}`;
          return {...spec(f),staged:!!staged,name:filename};
        }
        reservationName=filename;
        action="part";
      }
      const [r] = await tx`select e.*,t.user_id,t.total_bytes,t.status,u.object_key,u.parent_id,u.expires_at,u.multipart_id,
        u.verified_version from cloud_private.file_envelopes e join cloud_private.uploads u on u.transfer_id=e.version_id
        join public.cloud_transfers t on t.id=e.version_id where e.version_id=${id}`;
      if (action==="status" && !r) return {status:"missing"};
      if (!r) throw Error("Denied");
      const f = layoutOf(r);
      if (action === "review") {
        if (r.status!=="complete") throw Error("Denied");
        const claims=JSON.parse(atob(token.split(".")[1].replace(/-/g,"+").replace(/_/g,"/")));
        const now=Date.now()/1000;
        if(claims.aal!=="aal2"||!claims.amr?.some((m:{method:string;timestamp:number})=>
          m.method==="totp" && m.timestamp>=now-300 && m.timestamp<=now+15))throw Error("Denied");
        const [available]=await tx`select 1 from public.cloud_objects where item_id=${id} and deleting_at is null and b2_version=${r.verified_version}`;
        if(!available)throw Error("Unavailable");
        await tx`select cloud_private.redeem_review(${subject},${data.ticket},${id},${r.verified_version})`;
        return {review:true,row:r};
      }
      if (["read","thumbnailRead","thumbnailReserve","thumbnailFinish"].includes(action)) {
        const [access] = await tx`with recursive path as (
          select i.id,i.owner_id,i.parent_id,i.trashed_at from public.cloud_items i where id=${id}
          union all select p.id,p.owner_id,p.parent_id,p.trashed_at from public.cloud_items p
            join path c on c.parent_id=p.id and c.owner_id=p.owner_id
        ) select case when ${subject}::uuid=${r.user_id} then 180 else cloud_private.share_read_ttl(${subject},${id},${r.user_id}) end as ttl from public.cloud_objects o where o.item_id=${id} and o.deleting_at is null
        and o.object_key=${r.object_key} and o.b2_version=${r.verified_version} and not exists(select from path where trashed_at is not null)`;
        const ttl = Math.floor(Number(access?.ttl));
        if (!(ttl>=1) || r.status!=="complete") throw Error("Denied");
        if (r.user_id !== subject) {
          const parts = String(r.object_key).split("/");
          const scoped = parts[0] === r.user_id && parts.length > 1 &&
            parts.every((part: string) => part && part !== "." && part !== ".." && !/[\\\x00-\x1f\x7f]/.test(part));
          const legacy = [`users/${r.user_id}/objects/${id}`, `users/${r.user_id}/files/${id}.enc`, `uploads/${id}`];
          if (!scoped && !legacy.includes(r.object_key) && !/^uploads\/[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(r.object_key)) throw Error("Invalid mapping");
        }
        if (action==="read" && r.user_id!==subject) {
          const [limit]=await tx`select 1 from public.cloud_original_limits where item=${id} and owner=${r.user_id}`;
          if(limit) throw Error("Original unavailable");
        }
        if(action!=="read") {
          const result = await mediaRequest(tx,subject,r,data,ttl,roots,activeKey);
          if (r.user_id !== subject && "dek" in result)
            await tx`select cloud_private.record_shared_read(${subject},${r.user_id},${id},${action})`;
          return result;
        }
        if(r.user_id !== subject) await tx`select cloud_private.record_shared_read(${subject},${r.user_id},${id},${action})`;
        return {...spec(f),sha256:r.source_sha256,dek:await keyFor(f,r),url:await b2.signRead(r.object_key,r.verified_version,ttl)};
      }
      let grantTtl = 180;
      if (r.user_id!==subject) {
        const [contribution] = await tx`select cloud_private.share_read_ttl(${subject},c.folder,${r.user_id},'upload') as ttl
          from cloud_private.share_contributions c where c.transfer_id=${id} and c.contributor=${subject} and c.folder=${r.parent_id}`;
        grantTtl = Number(contribution?.ttl ?? 0);
        if (grantTtl<1) {
          if (action==="status") return {status:"missing"};
          throw Error("Denied");
        }
      }
      if (action==="status") return {status:r.status,verifying:r.status==="running" && !!r.candidate_version};
      if (action==="cancel" || action==="pause") {
        await tx`select cloud_private.progress(${r.user_id},${id},${action==="cancel"?"cancelled":"paused"},
          (select transferred_bytes from public.cloud_transfers where id=${id}))`;
        return {};
      }
      if (!(action==="resume" || r.status!=="paused") || !["paused","queued","running"].includes(r.status))
        throw Error("Inactive");
      const [gate] = await tx`with recursive dest as (
        select id,parent_id,trashed_at from public.cloud_items where owner_id=${r.user_id} and id=${r.parent_id}
        union all select p.id,p.parent_id,p.trashed_at from public.cloud_items p join dest d on d.parent_id=p.id
        where owner_id=${r.user_id}
      ) select 1 from cloud_private.settings,cloud_private.usage where uploads_enabled and user_id=${r.user_id}
      and not over_limit and (${r.parent_id}::uuid is null or exists(select from dest))
      and not exists(select from dest where trashed_at is not null)`;
      const ttl=Math.min(grantTtl,Math.floor((new Date(r.expires_at).getTime()-Date.now())/1000));
      if (!gate || ttl<1) throw Error("Inactive");
      if (action==="resume") {
        await tx`select cloud_private.progress(${r.user_id},${id},'running',(select transferred_bytes from public.cloud_transfers where id=${id}))`;
        return {};
      }
      const [staged]=await tx`select * from cloud_private.staged_uploads where transfer_id=${id}`;
      if (staged) {
        // Use the same destination, contribution, quota and expiry gates as a separate part request.
        const part=await stagedRequest(tx,r,staged,f,action,reservationName===undefined?data.number:1,ttl,()=>keyFor(f,r));
        if (reservationName!==undefined && "url" in part) return {...part,name:reservationName};
        return part;
      }
      if (reservationName!==undefined) throw Error("Missing staged reservation");
      if (r.candidate_version) throw Error("Awaiting verification");
      if (action==="stage") {
        const prior=await b2.existing(r.object_key,id,f.storedBytes);
        if (prior) {
          await tx`update cloud_private.file_envelopes set candidate_version=${prior} where version_id=${id}`;
          return {verifying:true};
        }
      }
      if (!["part","list","stage"].includes(action)) throw Error("Invalid operation");
      const upload=r.multipart_id ?? await b2.initiate(r.object_key,id);
      if (!r.multipart_id) await tx`update cloud_private.uploads set multipart_id=${upload} where transfer_id=${id}`;
      if (action==="part") {
        const bytes=f.partBytes(data.number);
        const url=await b2.signPart(r.object_key,upload,data.number,bytes,ttl);
        await tx`update cloud_private.file_envelopes set last_lease=clock_timestamp()+${ttl}*interval '1 second' where version_id=${id}`;
        return {...spec(f),dek:await keyFor(f,r),url};
      }
      if (action!=="list" && action!=="stage") throw Error("Invalid operation");
      const parts=await b2.parts(r.object_key,upload);
      let done=0;
      for (const p of parts) {
        if (!p.PartNumber || !p.ETag || p.Size===undefined || p.Size!==f.partBytes(p.PartNumber)) throw Error("Invalid receipt");
        done+=Math.min(f.partSize,f.total-(p.PartNumber-1)*f.partSize);
        await tx`insert into cloud_private.parts(transfer_id,part_no,stored_bytes,etag)
          values(${id},${p.PartNumber},${p.Size},${p.ETag}) on conflict(transfer_id,part_no)
          do update set stored_bytes=excluded.stored_bytes,etag=excluded.etag`;
      }
      await tx`select cloud_private.progress(${r.user_id},${id},'running',${done})`;
      if (action==="list") return {parts:parts.map(p=>p.PartNumber),done};
      if (parts.length!==f.count || parts.some((p,i)=>p.PartNumber!==i+1)) throw Error("Incomplete");
      await b2.complete(r.object_key,upload,parts);
      const verified=await b2.existing(r.object_key,id,f.storedBytes);
      if (!verified) throw Error("Pending provider completion");
      await tx`update cloud_private.file_envelopes set candidate_version=${verified} where version_id=${id}`;
      return {verifying:true};
    });
    if ("review" in result && result.review && result.row) {
      const row=result.row;
      let issued=false;
      try {
        const f=layoutOf(row);
        const url=await b2.signRead(row.object_key,row.verified_version,60);
        const dek=await keyFor(f,row);
        issued=true;
        return response(200,{...spec(f),url,dek,sha256:row.source_sha256});
      } finally {
        await db.begin(async tx=>{
          await tx`set local role service_role`;
          await tx`select cloud_private.record_review(${data.ticket},${issued})`;
        });
      }
    }
    if ("cleanStaged" in result) {
      if (result.cleanStaged) EdgeRuntime.waitUntil(cleanupStaged(db,id).catch(()=>{}));
      return response(200,{status:"complete"});
    }
    if (data.action === "stage" && "verifying" in result) {
      // Only wake after the transaction publishes the candidate. Missed events
      // are recovered by the worker's periodic claim.
      try {
        const topic = await verifierTopic(roots[activeKey]);
        const wake = await fetch(Deno.env.get("SUPABASE_URL") + "/realtime/v1/api/broadcast", {
          method: "POST", signal: AbortSignal.timeout(1200),
          headers: { apikey: Deno.env.get("SUPABASE_ANON_KEY")!, "Content-Type": "application/json" },
          body: JSON.stringify({ messages: [{ topic, event: "staged", payload: {} }] }),
        });
        await wake.body?.cancel();
      } catch { /* The staged upload is durable. */ }
    }
    return response(200,result);
  } catch (error) {
    failed=true;
    const safeReasons=["Denied","Inactive","Invalid mapping","Original unavailable","Unexpected part",
      "Missing staging lease","Unreadable staging version","Source digest mismatch","Verification incomplete",
      "Missing verified source","Awaiting assembly","Assembly receipts mismatch","Inactive upload"];
    const reason=error instanceof Error && safeReasons.includes(error.message) ? error.message : "unclassified";
    console.warn("Storage failure",operation,authorizedAt?"authorized":"preflight",reason);
    const failure = providerFailure(error);
    if (failure) {
      console.warn("Storage provider request failed", failure.status, failure.message);
      return response(503,{code:failure.message,error:"Storage request unavailable"});
    }
    return response(409,{error:"Storage request unavailable"});
  } finally {
    const elapsed=Math.round(performance.now()-started);
    if (failed || elapsed>=5000)
      console.info("Storage timing",operation,elapsed,"auth_ms",authorizedAt?Math.round(authorizedAt-started):null);
  }
});
