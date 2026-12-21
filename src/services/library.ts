import { useEffect, useState } from "react";
import { create } from "zustand";
import { api } from "./supabase";
import { kindFromName, type Change, type Entry, type Kind } from "../library/model";

type Item = {
  id: string;
  parent_id: string | null;
  owner_id: string;
  name: string;
  kind: Kind;
  size_bytes: number;
  mime_type: string | null;
  created_at: string;
  captured_at?: string | null;
  modified_at: string;
  trashed_at: string | null;
};
type Row = { permission?: string; inherited?: boolean; recipient_count?: number; shared_at?: string; expires_at?: string;
  deletion_pending: boolean;
  received: boolean;
  item: Item;
  favorite: boolean;
  accessed_at: string | null;
  children: number | null;
};
function entry({
  item: i, permission, inherited, recipient_count, shared_at, expires_at,
  favorite,
  accessed_at,
  children,
  received,
  deletion_pending,
}: Row): Entry {
  return {
    id: i.id,
    parent: i.parent_id,
    deletionPending: deletion_pending,
    owner: i.owner_id,
    sharingSummary: permission ? [received ? "Owner " + i.owner_id : recipient_count + " recipients", permission, inherited ? "Inherited" : "Direct", shared_at && new Date(shared_at).toLocaleDateString(), expires_at ? "Expires " + new Date(expires_at).toLocaleString() : "No expiry"].filter(Boolean).join(" · ") : undefined,
    mime: i.mime_type ?? undefined,
    name: i.name,
    shared: received ? "with" : undefined,
    kind: i.kind === "other" ? kindFromName(i.name) : i.kind,
    size: i.size_bytes,
    modified: Date.parse(i.modified_at),
    created: Date.parse(i.created_at),
    capturedAt: i.captured_at ? Date.parse(i.captured_at) : undefined,
    favorite,
    trashed: !!i.trashed_at,
    trashedAt: i.trashed_at ? Date.parse(i.trashed_at) : undefined,
    accessed: accessed_at ? Date.parse(accessed_at) : undefined,
    children: children ?? undefined,
  };
}
type Page = { request: string; entries: Entry[]; more: boolean; error: string };
const pages = new Map<string, { page: Page; expires: number }>();
const version = create(() => ({ value: 0, owner: "" }));
export function setLibraryOwner(owner: string) {
  if (version.getState().owner === owner) return;
  pages.clear();
  version.setState(s => ({ owner, value: s.value + 1 }));
}
export function invalidateLibrary() {
  pages.clear();
  version.setState(s => ({ value: s.value + 1 }));
}
export async function manage(command: Change, selected: Entry[] = []) {
  const create = command.type === "create" ? command.entry : undefined;
  if (create && create.kind !== "folder")
    throw Error("File creation requires secure upload.");
  const ids =
    "ids" in command ? command.ids : "id" in command ? [command.id] : undefined;
  if (command.type === "copy" && selected.some(file => file.shared === "with")) {
    if (selected.length !== 1 || command.ids.length !== 1 || selected[0].kind === "folder") throw Error("Select a single shared file to copy.");
    const { copyEncrypted } = await import("./workspace");
    await copyEncrypted(command.ids, command.parent, true);
    invalidateLibrary();
    return;
  }
  if (command.type === "copy" && services.copy) {
    await services.copy(command.ids, command.parent);
    invalidateLibrary();
    return;
  }
  const { error } = await api.rpc("cloud_manage", {
    op: command.type,
    ids: ids ?? [],
    destination: "parent" in command ? command.parent : create?.parent,
    label: "name" in command ? command.name : create?.name,
    starred:
      command.type === "favorite"
        ? !selected.every((f) => f.favorite)
        : undefined,
  });
  if (command.type === "copy" && error?.message === "Independent file copy requires the secure storage service") {
    const { copyEncrypted } = await import("./workspace");
    try {
      await copyEncrypted(command.ids, command.parent);
    } finally {
      invalidateLibrary();
    }
    return;
  }
  if (error && command.type === "move") {
    // A lost mutation response can arrive after the transaction committed.
    const ids = [...new Set(command.ids)];
    const { data } = await api.from("cloud_items").select("id,parent_id")
      .in("id", ids).is("trashed_at", null);
    invalidateLibrary();
    if (data?.length === ids.length && data.every(item => item.parent_id === command.parent)) return;
  }
  if (error)
    throw Error(
      error.code === "23505" ? "That name already exists here." : error.message,
    );
  if(command.type==="purge" || command.type==="trash"){
    await expireMedia(command.ids,selected.some(file=>file.kind==="folder"));
  }
  invalidateLibrary();
}
export async function recordAccess(id: string) {
  const { error } = await api.rpc("cloud_manage", { op: "access", ids: [id] });
  if (error) throw Error(error.message);
  invalidateLibrary();
}
type Query = {
  scope: string;
  parent?: string | null;
  term?: string;
  category?: string;
  ordering?: string;
  min_bytes?: number;
  since_at?: string;
  until_at?: string;
};
export function useLibraryPage(query: Query, enabled = true) {
  const revision = version((s) => s.value),
    key = JSON.stringify(query);
  const [position, setPosition] = useState({ key, offset: 0 }),
    offset = position.key === key ? position.offset : 0;
  const sharedPage = ["received","received_folder","sent"].includes(query.scope);
  const browseRpc = sharedPage ? "cloud_shared_browse" : "cloud_browse";
  const request = JSON.stringify([key, offset, revision, enabled]);
  const cacheable = !!version.getState().owner && ["folder", "photos", "album"].includes(query.scope);
  const cached = cacheable && enabled ? pages.get(request) : undefined;
  const [result, setResult] = useState<Page>({
    request: "",
    entries: [] as Entry[],
    more: false,
    error: "",
  });
  useEffect(() => {
    if (!enabled) return;
    let active = true;
    let retries = 0;
    let timer: ReturnType<typeof setTimeout>;
    let controller: AbortController | undefined;
    const load = async () => {
      const attempt = new AbortController();
      controller = attempt;
      const deadline = setTimeout(() => attempt.abort(), 10000);
      try {
        const { data, error } = await api.rpc(browseRpc, {
          ...JSON.parse(key),
          page_start: offset,
          page_size: 51,
        }).abortSignal(attempt.signal);
        if (!active) return;
        if (error) throw error;
        if (active && offset && !data.length) {
          setPosition({ key, offset: Math.max(0, offset - 50) });
          return;
        }
        if (active) {
          const page = { request, entries: (data as Row[]).slice(0, 50).map(entry),
            more: data.length > 50, error: "" };
          if (cacheable && revision === version.getState().value) {
            pages.delete(request);
            pages.set(request, { page, expires: Date.now() + 30000 });
            if (pages.size > 16) pages.delete(pages.keys().next().value!);
          }
          setResult(page);
        }
      } catch (e) {
        if (!active) return;
        const failure = e as { code?: string; message?: string } | null;
        const transient = attempt.signal.aborted || !failure?.code ||
          failure.code === "57014" || /fetch|network|timeout|connection/i.test(failure.message ?? "");
        if (retries < 2 && transient) {
          timer = setTimeout(load, 400 * ++retries);
          return;
        }
        setResult({
          request,
          entries: [],
          more: false,
          error: attempt.signal.aborted
            ? "Loading files timed out. Check your connection and try again."
            : failure?.message ?? "Library unavailable.",
        });
      } finally {
        clearTimeout(deadline);
      }
    };
    const refresh = sharedPage ? setInterval(() => { if (active) invalidateLibrary(); }, 30000) : undefined;
    timer = setTimeout(load, query.term ? 250 : 0);
    return () => {
      active = false;
      controller?.abort();
      clearTimeout(timer); clearInterval(refresh);
    };
  }, [key, request, enabled, offset, query.term, cacheable, revision, sharedPage, browseRpc]);
  const current = result.request === request ? result :
    cached && cached.expires > Date.now() ? cached.page : undefined;
  async function selectAll(): Promise<Entry[]> {
    const items = new Map<string, Entry>();
    for (let start = 0; start < 500; start += 100) {
      const { data, error } = await api.rpc(browseRpc, {
        ...JSON.parse(key),
        page_start: start,
        page_size: 101,
      });
      if (error) throw Error(error.message);
      const rows = data as Row[];
      for (const row of rows.slice(0, 100)) items.set(row.item.id, entry(row));
      if (rows.length <= 100) return [...items.values()];
    }
    throw Error(
      "Select up to 500 items at once. Narrow the search or select a page.",
    );
  }
  return {
    selectAll,
    entries: current?.entries ?? [],
    error: current?.error ?? "",
    busy: enabled && !current,
    next:
      current?.more
        ? () => setPosition({ key, offset: offset + 50 })
        : undefined,
    previous:
      offset > 0
        ? () => setPosition({ key, offset: Math.max(0, offset - 50) })
        : undefined,
    refresh: invalidateLibrary,
  };
}
export function useStorageFiles(enabled: boolean) {
  const owner = version(s => s.owner);
  const revision = version(s => s.value);
  const [result, setResult] = useState<{ owner: string; revision: number; files: Entry[]; error?: string }>();
  useEffect(() => {
    if (!enabled || !owner) return;
    const controller = new AbortController();
    async function load() {
      const files: Entry[] = [];
      let cursor: string | undefined;
      while (!controller.signal.aborted) {
        let query = api.from("cloud_items")
          .select("id,owner_id,parent_id,name,kind,size_bytes,mime_type,created_at,modified_at,trashed_at")
          .eq("owner_id", owner).order("id").limit(500);
        if (cursor) query = query.gt("id", cursor);
        const { data, error } = await query.abortSignal(controller.signal);
        if (controller.signal.aborted) return;
        if (error) throw Error(error.message);
        const rows = data as Item[];
        for (const item of rows) {
          files.push(entry({ item, favorite: false, accessed_at: null, children: null, received: false, deletion_pending: false }));
        }
        if (rows.length < 500) break;
        cursor = rows[rows.length - 1].id;
      }
      if (!controller.signal.aborted) setResult({ owner, revision, files });
    }
    load().catch(() => {
      if (!controller.signal.aborted) setResult({ owner, revision, files: [], error: "Could not load storage details." });
    });
    return () => controller.abort();
  }, [enabled, owner, revision]);
  return enabled && result?.owner === owner && result.revision === revision ? result : undefined;
}
export function usePath(id?: string) {
  const [path, setPath] = useState<{ id: string; name: string }[]>([]);
  const revision = version((s) => s.value);
  useEffect(() => {
    let active = true;
    setPath([]);
    if (id)
      void api.rpc("cloud_breadcrumbs", { item_id: id }).then(({ data }) => {
        if (active) setPath(data ?? []);
      });
    return () => {
      active = false;
    };
  }, [id, revision]);
  return path;
}
export type LibraryServices = {
  copy(ids: string[], destination: string | null): Promise<void>;
  share(file: Entry): Promise<string>;
};
let services: Partial<LibraryServices> = {};
export function connectLibraryServices(value: Partial<LibraryServices>) {
  services = { ...services, ...value };
}
export async function share(file: Entry) {
  if (!services.share) throw Error("Sharing is unavailable.");
  return services.share(file);
}

async function expireMedia(ids:string[],all:boolean){
  const {nativeMedia}=await import("../media/native");
  const {useMediaAccount}=await import("../media/session");
  const account=useMediaAccount.getState();
  if(!account || !nativeMedia)return;
  const {clearPhotoSources}=await import("../media/recentPhotoSources");
  clearPhotoSources(account, all ? undefined : ids);
  if(all)await nativeMedia.logout(account).catch(()=>{});
  else await Promise.all(ids.map(id=>nativeMedia.invalidate(account,id).catch(()=>{})));
}

export async function emptyTrash() {
  const { error } = await api.rpc("cloud_empty_trash");
  if (error) throw Error(error.message);
  await expireMedia([],true);
  invalidateLibrary();
}
