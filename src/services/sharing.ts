import { api } from "./supabase";
import type { Entry } from "../library/model";

export const contactPattern = /^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i;
export function sharedResourceFromLink(link: string) {
  const match = /^cloudspace:\/\/shared\/([^/?#]+)$/i.exec(link);
  return match && contactPattern.test(match[1]) ? match[1] : undefined;
}
export async function sharedDetail(id: string) {
  const { data, error } = await api
    .rpc("cloud_shared_detail", { resource: id })
    .maybeSingle();
  if (error) throw Error(error.message);
  if (!data)
    throw Error(
      "Shared item unavailable. Access may have expired or been removed.",
    );
  const row = data as {
    item_id: string;
    owner_id: string;
    name: string;
    kind: Entry["kind"];
    size_bytes: number;
    mime_type: string | null;
    created_at: string;
    modified_at: string;
    permission: string;
    inherited: boolean;
    shared_at: string;
    expires_at: string | null;
  };
  const file: Entry = {
    id: row.item_id,
    owner: row.owner_id,
    parent: null,
    name: row.name,
    kind: row.kind,
    size: row.size_bytes,
    mime: row.mime_type ?? undefined,
    created: Date.parse(row.created_at),
    modified: Date.parse(row.modified_at),
    favorite: false,
    trashed: false,
    shared: "with",
  };
  return {
    file,
    permission: row.permission,
    inherited: row.inherited,
    sharedAt: row.shared_at,
    expiresAt: row.expires_at,
  };
}
