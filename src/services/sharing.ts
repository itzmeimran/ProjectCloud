import { api } from "./supabase";
import { shareTool, type ShareOptions } from "./shareTools";
import type { Entry } from "../library/model";

export const contactPattern = /^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i;
export function sharedResourceFromLink(link: string) {
  const match = /^cloudspace:\/\/shared\/([^/?#]+)$/i.exec(link);
  return match && contactPattern.test(match[1]) ? match[1] : undefined;
}
export async function singleView(id: string, recipient: string) {
  const { data, error } = await api.from("cloud_single_views").select("opened_at")
    .eq("item_id", id).eq("recipient_id", recipient).maybeSingle();
  if (error) throw Error(error.message);
  return data ? (data.opened_at ? "used" : "available") : undefined;
}

type PasswordStatus = { item_id: string; recipient_id: string; revision: string };
export async function passwordStatus(resources: string[]): Promise<PasswordStatus[]> {
  const { data, error } = await api.rpc("cloud_password_status", { resources });
  if (error) throw Error(error.message);
  return data ?? [];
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
  const { data: session } = await api.auth.getSession();
  if (!session.session) throw Error("Sign in to check access.");
  const [once, passwords, options] = await Promise.all([
    file.kind === "folder" ? undefined : singleView(id, session.session.user.id),
    file.kind === "folder" ? [] : passwordStatus([id]),
    shareTool<ShareOptions[]>("options",id),
  ]);
  return {
    once,
    options: options[0] as ShareOptions | undefined,
    passwordRevision: passwords[0]?.revision,
    file,
    permission: row.permission,
    inherited: row.inherited,
    sharedAt: row.shared_at,
    expiresAt: row.expires_at,
  };
}
