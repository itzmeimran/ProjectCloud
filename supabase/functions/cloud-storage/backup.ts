import type postgres from "npm:postgres@3.4.7";

// Never accept a destination or an owner from the media scanner. Serialize
// competing backup reservations for this owner, not uploads of file bytes.
export async function backupTarget(tx: postgres.TransactionSql, owner: string, id: string,
    name: string, size: number, digest: string) {
  await tx`select pg_advisory_xact_lock(hashtextextended(${owner}, 342))`;
  const [prior] = await tx`select u.filename from cloud_private.uploads u
    join public.cloud_transfers t on t.id=u.transfer_id
    where t.id=${id} and t.user_id=${owner}`;
  // Lost reserve response. Replay the same name through the regular checks.
  if (prior) return {name: String(prior.filename)};

  const [match] = await tx`select i.id,i.name,i.parent_id,i.kind from public.cloud_items i
    join public.cloud_objects o on o.item_id=i.id
    join cloud_private.file_envelopes e on e.version_id=i.id
    where i.owner_id=${owner} and i.size_bytes=${size} and e.source_sha256=${digest}
      and i.trashed_at is null and o.verified_at is not null and o.deleting_at is null
      and not exists (with recursive parents as (
        select p.id,p.parent_id,p.trashed_at from public.cloud_items p where p.id=i.parent_id
        union all select p.id,p.parent_id,p.trashed_at from public.cloud_items p join parents a on a.parent_id=p.id
      ) select from parents where trashed_at is not null)
    limit 1`;
  if (match) return {existing: String(match.id), name: String(match.name),
    parent: match.parent_id, kind: String(match.kind)};

  const [conflict] = await tx`select
    exists(select from public.cloud_items i where i.owner_id=${owner} and i.parent_id is null
      and i.trashed_at is null and lower(i.name)=lower(${name})) or
    exists(select from public.cloud_transfers t join cloud_private.uploads u on t.id=u.transfer_id
      where t.user_id=${owner} and t.status in ('running','queued','paused') and u.parent_id is null
        and lower(u.filename)=lower(${name}) and u.expires_at>now()) as taken,
    exists(select from public.cloud_transfers t join cloud_private.file_envelopes e on t.id=e.version_id
      join cloud_private.uploads u on t.id=u.transfer_id
      where t.user_id=${owner} and t.total_bytes=${size} and t.status in ('running','queued')
        and e.source_sha256=${digest} and u.expires_at>now()) as pending`;
  if (conflict.pending) return {pending: true};
  if (!conflict.taken) return {name};
  const ext = name.match(/\.[a-z0-9]{1,12}$/i)?.[0] ?? "";
  const stem = Array.from(name.slice(0, name.length - ext.length)).slice(0, 190).join("");
  return {name: stem + " (" + id + ")" + ext};
}
