import type postgres from "npm:postgres@3.4.7";
import { layout, generate, seal, open, encode } from "./format.mjs";
import * as b2 from "./b2.ts";

// Approved initial rollout for CloudSpace only. An explicit zero disables new reservations.
export function thumbnailBudget(
  project = Deno.env.get("SUPABASE_URL"),
  override = Deno.env.get("CLOUD_THUMBNAIL_BUDGET_BYTES"),
) {
  const initial = project === "https://eoneamhdbajbgvetxdav.supabase.co"
    ? 100 * 1024 * 1024 : 0;
  const bytes = Number(override ?? initial);
  return Number.isSafeInteger(bytes) && bytes > 0 ? bytes : 0;
}

// The caller has verified the current account, live parent chain, share expiry and B2 version.
// The original item's advisory lock serializes retries and publication.
export async function mediaRequest(
  tx: postgres.TransactionSql,
  subject: string,
  original: postgres.Row,
  data: Record<string, unknown>,
  ttl: number,
  roots: Record<string, string>,
  activeKey: string,
  provider = b2,
  budget = thumbnailBudget(),
  authorizedRow?: postgres.Row,
) {
  const owner = original.user_id;
  const item = original.version_id;
  const source = original.verified_version;
  const reading = data.action === "thumbnailRead";
  if (!reading && owner !== subject) throw Error("Owner required");
  if (authorizedRow && (!reading || owner !== subject || authorizedRow.owner_id !== owner ||
    authorizedRow.item_id !== item || authorizedRow.source_version !== source || authorizedRow.edge !== 512))
    throw Error("Invalid thumbnail mapping");
  const rows = authorizedRow ? [authorizedRow] : await tx`select * from cloud_private.media_derivatives
    where owner_id=${owner} and item_id=${item} and source_version=${source} and edge=512 for update`;
  let row: postgres.Row | undefined = rows[0];
  if (reading && row?.status !== "ready") return { missing: true };
  if (!reading && row?.status === "ready") return { ready: true };
  if (!reading && data.action === "thumbnailReserve") {
    const { total, width, height, mime = "image/png" } = data;
    if (mime !== "image/webp" && mime !== "image/png") throw Error("Invalid thumbnail format");
    for (const n of [total, width, height])
      if (typeof n !== "number" || !Number.isSafeInteger(n) || n < 1)
        throw Error("Invalid dimensions");
    if (Number(total) > (row?.mime === "image/png" ? 2097152 : 32768) || Number(width) > 512 || Number(height) > 512)
      throw Error("Thumbnail too large");
    if (
      row &&
      (row.mime !== mime || Number(row.logical_bytes) !== total ||
        row.width !== width ||
        row.height !== height)
    )
      throw Error("Reservation mismatch");
    if (!row) {
      const id = crypto.randomUUID();
      const file = layout(owner, id, Number(total), 5242880, 65536);
      const wrapped = await seal(
        roots[activeKey],
        activeKey,
        file,
        await generate(),
      );
      // Budget includes in-flight uploads and pending deletion. Fail closed until an operator sets a cap.

      await tx`select pg_advisory_xact_lock(2140615,512)`;
      const [usage] = await tx`select * from cloud_private.media_usage`;
      if (
        !Number.isSafeInteger(budget) ||
        Number(usage.physical_bytes) + file.storedBytes > budget
      )
        throw Error("Budget exhausted");
      [row] = await tx`insert into cloud_private.media_derivatives
        (id,owner_id,item_id,source_version,edge,logical_bytes,stored_bytes,width,height,mime,encryption_ref,wrapped)
        values(${id},${owner},${item},${source},512,${file.total},${file.storedBytes},${Number(width)},${Number(height)},${mime},${activeKey},${wrapped}) returning *`;
    }
  }
  if (!row) throw Error("Missing reservation");
  const f = layout(owner, row.id, Number(row.logical_bytes), 5242880, 65536);
  const key = row.object_key;
  if (reading && subject !== owner &&
      key !== owner + "/.projectcloud/thumbnails/" + row.id + ".enc" &&
      key !== "users/" + owner + "/thumbnails/" + row.id + ".enc") throw Error("Invalid thumbnail mapping");
  const details = {
    owner,
    version: row.id,
    total: f.total,
    stored: f.storedBytes,
    width: row.width,
    height: row.height,
    mime: row.mime,
  };
  async function grant(url: string) {
    const kid = row!.encryption_ref;
    const raw = new Uint8Array(
      await crypto.subtle.exportKey(
        "raw",
        await open(roots[kid], kid, f, row!.wrapped),
      ),
    );
    try {
      return { ...details, url, dek: encode(raw) };
    } finally {
      raw.fill(0);
    }
  }
  if (reading)
    return grant(
      await provider.signRead(key, row.provider_version, Math.min(60, ttl)),
    );
  if (data.action !== "thumbnailReserve" && data.action !== "thumbnailFinish")
    throw Error("Invalid operation");
  if (data.action === "thumbnailFinish" && data.ticket !== row.id)
    throw Error("Invalid reservation");
  const [enabled] =
    await tx`select 1 from cloud_private.settings where uploads_enabled`;
  if (!enabled) throw Error("Uploads disabled");
  let version = await provider.existing(key, row.id, f.storedBytes);
  if (!version && data.action === "thumbnailFinish") {
    if (!row.multipart_id) throw Error("Missing upload");
    const parts = await provider.parts(key, row.multipart_id);
    if (
      parts.length !== 1 ||
      parts[0].PartNumber !== 1 ||
      parts[0].Size !== f.storedBytes ||
      !parts[0].ETag
    )
      throw Error("Invalid receipt");
    await provider.complete(key, row.multipart_id, parts);
    version = await provider.existing(key, row.id, f.storedBytes);
    if (!version) throw Error("Awaiting provider");
  }
  if (version) {
    await tx`update cloud_private.media_derivatives set provider_version=${version},status='ready' where id=${row.id}`;
    return { ready: true };
  }
  const upload = row.multipart_id ?? (await provider.initiate(key, row.id));
  await tx`update cloud_private.media_derivatives set multipart_id=${upload},lease_until=now()+interval '3 minutes' where id=${row.id}`;
  return grant(await provider.signPart(key, upload, 1, f.storedBytes, 180));
}
