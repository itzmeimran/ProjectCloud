import type postgres from "npm:postgres@3.4.7";
import { mediaRequest } from "./media.ts";

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

// Owned gallery items only. Recipient access still uses the individual
// share TTL, path checks and audit trail in the single-item handler.
export async function gallery(tx:postgres.TransactionSql, subject:string, ids:unknown,
  roots:Record<string,string>, activeKey:string) {
  if (!Array.isArray(ids) || !ids.length || ids.length>8 ||
      ids.some(id=>typeof id!=="string" || !uuid.test(id))) throw Error("Invalid batch");
  const requested = [...new Set<string>(ids)].sort();
  const rows = await tx`with recursive path as (
    select id as item,id,parent_id,trashed_at from public.cloud_items
      where owner_id=${subject} and id in ${tx(requested)}
    union all
    select p.item,i.id,i.parent_id,i.trashed_at from path p
      join public.cloud_items i on i.id=p.parent_id and i.owner_id=${subject}
  ), allowed as (
    select item from path group by item
    having bool_and(trashed_at is null) and bool_or(parent_id is null)
  )
  select d.* from allowed a
    join public.cloud_transfers t on t.id=a.item and t.user_id=${subject} and t.status='complete'
    join cloud_private.uploads u on u.transfer_id=t.id
    join public.cloud_objects o on o.item_id=t.id and o.deleting_at is null
      and o.object_key=u.object_key and o.b2_version=u.verified_version
    join cloud_private.media_derivatives d on d.owner_id=t.user_id and d.item_id=t.id
      and d.source_version=u.verified_version and d.edge=512 and d.status='ready'
    order by d.item_id for share of d`;
  const grants: Record<string,unknown> = {};
  await Promise.all(rows.map(async row=>{
    if(row.owner_id!==subject || !requested.includes(row.item_id)) throw Error("Denied");
    grants[row.item_id]=await mediaRequest(tx,subject,{
      user_id:subject,version_id:row.item_id,verified_version:row.source_version,
    },{action:"thumbnailRead"},60,roots,activeKey,undefined,undefined,row);
  }));
  return {grants};
}
