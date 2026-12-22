// Only reached after the existing verifier MAC, clock and nonce checks.
import type postgres from "npm:postgres@3.4.7";
import { thumbnailBudget } from "./media.ts";
import { decode, layout, open } from "./format.mjs";
import { readAuthenticatedPart, verifiedMime } from "./verifiedPart.mjs";
import { putThumbnail, signRead } from "./b2.ts";

type Work = {
  op: string; mode: "png" | "missing"; cursor?: string;
  item: string; owner: string; source: string; previous: string | null;
  id: string; wrapped: string; width: number; height: number; data: string;
};

export async function thumbnailJob(db:postgres.Sql, roots:Record<string,string>, active:string, job:Work) {
  const transaction = <T>(fn:(tx:postgres.TransactionSql)=>Promise<T>) => db.begin(async tx => {
    await tx`set local role service_role`;
    return await fn(tx);
  });
  const budget = Math.min(thumbnailBudget(), 104857600);
  if (!budget) throw Error("Thumbnails disabled");
  if (job.op==="thumbnailBatch") {
    const png = job.mode==="png";
    if (!png && job.mode!=="missing") throw Error("Invalid mode");
    const rows = await transaction(async tx => await tx`
      select e.version_id as item, t.user_id as owner, o.b2_version as source,
        i.kind, d.id as previous, coalesce(d.id,e.version_id) as version,
        coalesce(d.logical_bytes,t.total_bytes) as total,
        case when d.id is null then e.part_size else 5242880 end as part,
        case when d.id is null then e.segment else 65536 end as segment,
        case when d.id is null then e.wrapped else d.wrapped end as wrapped,
        case when d.id is null then e.key_id else d.encryption_ref end as key,
        case when d.id is null then o.object_key else d.object_key end as locator,
        case when d.id is null then o.b2_version else d.provider_version end as receipt,
        case when d.id is null then e.source_sha256 end as digest
      from public.cloud_items i
      join public.cloud_objects o on o.item_id=i.id and o.verified_at is not null and o.deleting_at is null
      join cloud_private.uploads u on u.transfer_id=i.id and u.verified_version=o.b2_version and u.object_key=o.object_key
      join cloud_private.file_envelopes e on e.version_id=i.id
      join public.cloud_transfers t on t.id=i.id and t.user_id=i.owner_id and t.status='complete'
      left join cloud_private.media_derivatives d on d.item_id=i.id and d.owner_id=i.owner_id
        and d.source_version=o.b2_version and d.edge=512
      where i.id > ${job.cursor || "00000000-0000-0000-0000-000000000000"}::uuid
        and (case when ${png} then d.status='ready' and d.mime='image/png' and d.wrapped is not null
             else d.id is null and i.kind in ('image','video') end)
        and not exists(select 1 from cloud_private.media_derivatives s where s.item_id=i.id and s.edge=1024)
      order by i.id limit 16`);
    return {rows:await Promise.all(rows.map(async ({locator,...r}) => ({
      ...r, total:Number(r.total), url:await signRead(locator,r.receipt,180),
    })))};
  }
  if (job.op!=="thumbnailPublish" || typeof job.data!=="string" || job.data.length>43768 ||
      ![job.width,job.height].every(n=>Number.isInteger(n)&&n>0&&n<=512)) throw Error("Invalid result");
  const data = decode(job.data);
  const total = data.length-56;
  const f = layout(job.owner, job.id, total, 5242880, 65536);
  if (total<12 || total>32768 || data.length!==f.storedBytes) throw Error("Bad thumbnail size");
  const key = await open(roots[active],active,f,job.wrapped);
  const raw = new Uint8Array(await crypto.subtle.exportKey("raw",key));
  try {
    await readAuthenticatedPart(new Response(data).body!, f, 1, raw, (bytes:Uint8Array) => {
      if (verifiedMime(bytes)!=="image/webp" || bytes.length!==total ||
        new DataView(bytes.buffer,bytes.byteOffset).getUint32(4,true)+8!==total) throw Error("Invalid WebP");
    });
  } finally { raw.fill(0); }

  async function current(tx:postgres.TransactionSql) {
    await tx`select pg_advisory_xact_lock(hashtextextended(${job.item},341))`;
    const [row] = await tx`select d.id,d.status,d.mime from public.cloud_items i
      join public.cloud_objects o on o.item_id=i.id and o.verified_at is not null and o.deleting_at is null
      left join cloud_private.media_derivatives d on d.item_id=i.id and d.owner_id=i.owner_id
        and d.source_version=o.b2_version and d.edge=512
      where i.id=${job.item} and i.owner_id=${job.owner} and o.b2_version=${job.source}
        and (i.kind in ('image','video') or (d.status='ready' and d.mime='image/png'))
        and exists(select from cloud_private.settings where uploads_enabled)
      for share of i`;
    return row && row.id===job.previous && (!row.id || (row.status==="ready" && row.mime==="image/png"));
  }
  // Both versions count until the provider confirms cleanup. A reserved
  // staging row is never served to readers, including after a worker crash.
  const stage = await transaction(async tx => {
    if (!await current(tx)) return {skip:true};
    await tx`select pg_advisory_xact_lock(2140615,512)`;
    const [usage] = await tx`select physical_bytes from cloud_private.media_usage`;
    if (Number(usage.physical_bytes)+data.length>budget) return {full:true};
    const [row] = await tx`insert into cloud_private.media_derivatives
      (id,owner_id,item_id,source_version,edge,logical_bytes,stored_bytes,width,height,mime,encryption_ref,wrapped,format_version)
      values(${job.id},${job.owner},${job.item},${job.source},1024,${total},${data.length},${job.width},${job.height},
        'image/webp',${active},${job.wrapped},2) on conflict do nothing returning object_key`;
    return row ? {key:String(row.object_key)} : {skip:true};
  });
  if (!stage.key) return stage;
  try {
    const receipt = await putThumbnail(stage.key,job.id,data);
    return await transaction(async tx => {
      if (!await current(tx)) throw Error("Changed during rendering");
      const [reserved] = await tx`select id from cloud_private.media_derivatives
        where id=${job.id} and edge=1024 and status='reserved' for update`;
      if (!reserved) throw Error("Reservation lost");
      if (job.previous) await tx`delete from cloud_private.media_derivatives
        where id=${job.previous} and item_id=${job.item} and owner_id=${job.owner}
          and source_version=${job.source} and edge=512 and mime='image/png'`;
      await tx`update cloud_private.media_derivatives set edge=512,status='ready',provider_version=${receipt}
        where id=${job.id}`;
      return {ready:true};
    });
  } catch (error) {
    await transaction(async tx => {
      await tx`delete from cloud_private.media_derivatives where id=${job.id} and edge=1024 and status='reserved'`;
    });
    throw error;
  }
}
