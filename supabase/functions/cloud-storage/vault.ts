import type postgres from "npm:postgres@3.4.7";
import * as b2 from "./b2.ts";

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const partSize = (size:number) => Math.max(32 * 1048576, Math.ceil(size / 10000));

// The authenticated account is the sole namespace. Neither the ordinary file
// signer nor the storage key service receives vault encryption keys.
export async function vault(tx: postgres.TransactionSql, owner:string, data:Record<string,unknown>) {
  const {op, version:id, envelope, header, bytes, number} = data;
  if (typeof id !== "string" || !uuid.test(id)) throw Error("Invalid item");
  if (op === "create") {
    if (typeof envelope !== "string") throw Error("Invalid setup");
    await tx`insert into cloud_private.vault_keys(user_id,envelope) values(${owner},${envelope})`;
    return {};
  }
  if (op === "reset") {
    if (typeof envelope !== "string" || typeof data.previous !== "string") throw Error("Invalid reset");
    const rows=await tx`update cloud_private.vault_keys set envelope=${envelope}
      where user_id=${owner} and envelope=${data.previous} returning user_id`;
    if (!rows.length) throw Error("Refresh vault");
    return {};
  }
  if (op === "keys") {
    const [row]=await tx`select envelope from cloud_private.vault_keys where user_id=${owner}`;
    return {envelope:row?.envelope ?? ""};
  }
  if (op === "changes") {
    const cursor = data.cursor;
    if (typeof cursor !== "string" || !/^[0-9]{1,19}$/.test(cursor)) throw Error("Invalid cursor");
    const rows = await tx`select id,case when deleted then null else header end as header,
        deleted,receipt is not null as ready,revision::text as cursor
      from cloud_private.vault_files where user_id=${owner} and revision>${cursor}::bigint
      and (deleted or receipt is not null) order by revision limit 101`;
    return {rows:rows.slice(0,100), more:rows.length>100};
  }
  if (op === "list") {
    if (typeof data.after !== "string" || !uuid.test(data.after)) throw Error("Invalid cursor");
    const rows=await tx`select id,header,bytes,deleted,receipt is not null as ready
      from cloud_private.vault_files where user_id=${owner} and id>${data.after} order by id limit 100`;
    return {rows};
  }
  if (op === "reserve") {
    if (typeof header !== "string" || typeof bytes !== "number" || !Number.isSafeInteger(bytes)) throw Error("Invalid file");
    await tx`select cloud_private.reserve_vault(${owner},${id},${header},${bytes})`;
    return {};
  }
  const [row]=await tx`select * from cloud_private.vault_files where user_id=${owner} and id=${id} for update`;
  const path=owner+"/.projectcloud/vault/"+id+".enc";
  if (op==="delete") {
    if (row && !row.deleted) {
      // The cloud worker can only erase the object after this transaction commits.
      await tx`update cloud_private.vault_files set deleted=true,cleanup_after=now() where user_id=${owner} and id=${id}`;
    }
    return {};
  }
  if (!row || row.deleted) throw Error("Unavailable");
  if (op==="read" && row.receipt) return {url:await b2.signRead(path,row.receipt,900)};
  if (row.receipt) return {ready:true};
  const size=Number(row.bytes), part=partSize(size), count=Math.ceil(size/part);
  const length=(n:number)=> Math.min(part,size-(n-1)*part);
  if (op==="start" || op==="finish") {
    let receipt=await b2.existing(path,id,size);
    if (!receipt) {
      const upload=row.upload_id ?? await b2.initiate(path,id);
      if (!row.upload_id) await tx`update cloud_private.vault_files set upload_id=${upload} where user_id=${owner} and id=${id}`;
      const parts=await b2.parts(path,upload);
      const valid=parts.filter(p=>p.PartNumber && p.PartNumber<=count && p.Size===length(p.PartNumber) && p.ETag);
      if (op==="start") return {part,done:valid.map(p=>p.PartNumber)};
      if (valid.length!==count) throw Error("Incomplete upload");
      await b2.complete(path,upload,valid);
      receipt=await b2.existing(path,id,size);
      if (!receipt) throw Error("Missing receipt");
    }
    await tx`update cloud_private.vault_files set receipt=${receipt} where user_id=${owner} and id=${id}`;
    return {ready:true};
  }
  if (op==="part" && row.upload_id && typeof number==="number" && Number.isInteger(number) && number>=1 && number<=count)
    return {url:await b2.signPart(path,row.upload_id,number,length(number),900)};
  throw Error("Unknown operation");
}
