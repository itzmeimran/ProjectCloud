import { useEffect, useState } from "react";
import { create } from "zustand";
import { api } from "./supabase";
import { watchPage, type PageState } from "./pageLoader";
import { useOffline } from "./connection";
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
// Resolve only the name currently being compared in the upload review.
export async function uploadConflictFile(owner: string, parent: string | null, name: string, signal: AbortSignal) {
  let query = api.from("cloud_items")
    .select("id,owner_id,parent_id,name,kind,size_bytes,mime_type,created_at,modified_at,trashed_at")
    .eq("owner_id", owner).eq("name", name).is("trashed_at", null);
  query = parent ? query.eq("parent_id", parent) : query.is("parent_id", null);
  const { data, error } = await query.abortSignal(signal).maybeSingle();
  if (error || !data) return undefined;
  return entry({ item: data as Item, favorite: false, accessed_at: null, children: null, received: false, deletion_pending: false });
}

type Page = { entries: Entry[]; more: boolean };
const pageSize = 50;
// Never cache recipient grants or results that can mix owned and shared files.
const ownedScopes = new Set([
  "folder", "photos", "album", "screenshots", "favorite_photos", "recent_photos",
  "all", "favorites", "uploads", "recent",
]);
const pages = new Map<string, { page: Page; expires: number }>();
function cachedPage(request: string) {
  const hit = pages.get(request);
  return hit && hit.expires > Date.now() ? hit.page : undefined;
}
const version = create(() => ({ value: 0, owner: "", refresh: 0 }));
export function refreshLibrary() {
  version.setState(s => ({ refresh: s.refresh + 1 }));
}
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
  refreshLibrary();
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
  const offline = useOffline();
  const revision = version(s => s.value);
  const owner = version(s => s.owner);
  const key = JSON.stringify(query);
  const [position, setPosition] = useState({ key, offset: 0 });
  const offset = position.key === key ? position.offset : 0;
  const sharedPage = ["received", "received_folder", "sent"].includes(query.scope);
  const browseRpc = sharedPage ? "cloud_shared_browse" : "cloud_browse";
  const request = JSON.stringify([owner, revision, key, offset]);
  const cacheable = !!owner && ownedScopes.has(query.scope);
  const [result, setResult] = useState<PageState<Page> & { request: string }>();
  const delay = query.term ? 250 : 0;

  useEffect(() => {
    if (!enabled || !owner || offline) return;
    const loader = watchPage<Page>(async signal => {
      const { data, error } = await api.rpc(browseRpc, {
        ...JSON.parse(key),
        page_start: offset,
        page_size: pageSize + 1,
      }).abortSignal(signal);
      if (error) throw error;
      const rows = data as Row[];
      return { entries: rows.slice(0, pageSize).map(entry), more: rows.length > pageSize };
    }, state => {
      if (revision !== version.getState().value) return;
      const { page, loading, error } = state;
      if (!loading && !error && page && offset && !page.entries.length) {
        setPosition({ key, offset: Math.max(0, offset - pageSize) });
        return;
      }
      if (cacheable && !loading) {
        if (!page) pages.delete(request);
        else if (!error) {
          pages.delete(request);
          pages.set(request, { page, expires: Date.now() + 30000 });
          if (pages.size > 16) pages.delete(pages.keys().next().value!);
        }
      }
      setResult({ request, ...state });
    }, { delay, keepPrevious: cacheable, cached: cachedPage(request) });
    const unsubscribe = version.subscribe((next, previous) => {
      if (next.refresh !== previous.refresh) loader.refresh();
    });
    const poll = sharedPage ? setInterval(loader.refresh, 30000) : undefined;
    return () => {
      unsubscribe();
      clearInterval(poll);
      loader.stop();
    };
  }, [key, request, enabled, owner, offset, delay, cacheable, revision, sharedPage, browseRpc, offline]);

  const state = enabled && result?.request === request ? result : undefined;
  const current = offline
    ? enabled && cacheable ? state?.page ?? pages.get(request)?.page : undefined
    : state ? state.page : enabled ? cachedPage(request) : undefined;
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
    offline,
    error: offline ? "" : state?.error ?? "",
    busy: enabled && !offline && !current && (state?.loading ?? true),
    refreshing: !offline && !!current && !!state?.loading,
    next:
      current?.more
        ? () => setPosition({ key, offset: offset + pageSize })
        : undefined,
    previous:
      offset > 0
        ? () => setPosition({ key, offset: Math.max(0, offset - pageSize) })
        : undefined,
    refresh: refreshLibrary,
  };
}
export function useStorageFiles(enabled: boolean, keepWhileRefreshing = false) {
  const offline = useOffline();
  const owner = version(s => s.owner);
  const revision = version(s => s.value);
  const refresh = version(s => s.refresh);
  const [result, setResult] = useState<{ owner: string; revision: number; refresh: number; files: Entry[]; error?: string }>();
  useEffect(() => {
    if (!enabled || !owner || offline) return;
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
      if (!controller.signal.aborted) setResult({ owner, revision, refresh, files });
    }
    load().catch(() => {
      if (!controller.signal.aborted) setResult({ owner, revision, refresh, files: [], error: "Could not load storage details." });
    });
    return () => controller.abort();
  }, [enabled, owner, revision, refresh, offline]);
  if (!enabled || result?.owner !== owner || result.revision !== revision) return;
  return result.refresh === refresh || keepWhileRefreshing ? result : undefined;
}
export function usePath(id?: string) {
  const [path, setPath] = useState<{
    id: string;
    revision: number;
    entries: { id: string; name: string }[];
  }>();
  const revision = version((s) => s.value);
  useEffect(() => {
    if (!id) return;
    const controller = new AbortController();
    void api.rpc("cloud_breadcrumbs", { item_id: id }).abortSignal(controller.signal).then(({ data }) => {
      if (!controller.signal.aborted) setPath({ id, revision, entries: data ?? [] });
    });
    return () => controller.abort();
  }, [id, revision]);
  return path && path.id === id && path.revision === revision ? path.entries : [];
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
