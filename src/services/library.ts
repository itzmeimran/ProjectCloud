import { formatDate } from "../dates";
import { useEffect, useRef, useState } from "react";
import { create } from "zustand";
import { api } from "./supabase";
import { watchPage, type PageState } from "./pageLoader";
import { sharedReads } from "./sharedRead";
import { useOffline } from "./connection";
import { watchScroll, type ScrollPage } from "./scrollPage";
import { kindFromName, storageTotals, type Change, type Entry, type Kind } from "../library/model";
import { galleryPool } from "../media/thumbnailPool";
import { recipientCode } from "./recipientCode";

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
    shareAccess: permission ? { permission, inherited, recipients: recipient_count, expires: expires_at } : undefined,
    sharingSummary: permission ? [received ? "Owner " + recipientCode(i.owner_id) : recipient_count + (recipient_count === 1 ? " recipient" : " recipients"), permission, inherited ? "Inherited" : "Direct", shared_at && formatDate(shared_at), expires_at ? "Expires " + formatDate(expires_at) : "No expiry"].filter(Boolean).join(" · ") : undefined,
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
export async function visitedEntries(owner:string,ids:string[],signal:AbortSignal){
  const keys = [...new Set(ids)];
  const items: Entry[] = [];
  for (let i = 0; i < keys.length; i += 100) {
    if (signal.aborted) throw Error("Cancelled");
    const file_ids = keys.slice(i, i + 100);
    const { data, error } = await api.rpc("cloud_visible_entries", { file_ids }).abortSignal(signal);
    if (error) throw error;
    for (const row of data as Pick<Row, "item" | "favorite">[]) {
      if (row.item.owner_id === owner && !row.item.trashed_at && file_ids.includes(row.item.id)) {
        items.push(entry({ ...row, received:false, children:null, accessed_at:null, deletion_pending:false }));
      }
    }
  }
  return items;
}
// Resolve only the name currently being compared in the upload review.
export async function uploadConflictFile(owner: string, parent: string | null, name: string, signal: AbortSignal) {
  let query = api.from("cloud_items")
    .select("id,owner_id,parent_id,name,kind,size_bytes,mime_type,created_at,captured_at,modified_at,trashed_at")
    .eq("owner_id", owner).eq("name", name).is("trashed_at", null);
  query = parent ? query.eq("parent_id", parent) : query.is("parent_id", null);
  const { data, error } = await query.abortSignal(signal).maybeSingle();
  if (error || !data) return undefined;
  return entry({ item: data as Item, favorite: false, accessed_at: null, children: null, received: false, deletion_pending: false });
}

type Page = ScrollPage<Entry>;
const pageSize = 50;
// Never cache recipient grants or results that can mix owned and shared files.
const ownedScopes = new Set([
  "folder", "photos", "album", "screenshots", "favorite_photos", "recent_photos",
  "all", "favorites", "uploads", "recent",
]);
const shareBrowse = sharedReads<Row[]>();
let browseSession = 0;
const photoScopes = new Set(["photos", "album", "screenshots", "favorite_photos", "recent_photos"]);
const pages = new Map<string, { page: Page; expires: number; refresh: number; photo: boolean }>();
function cachedPage(request: string) {
  const hit = pages.get(request);
  return hit?.page;
}
const version = create(() => ({ value: 0, owner: "", refresh: 0, manual: 0, access: 0 }));
export function useLibraryRevision() {
  return version(s=>s.value);
}
type Totals = ReturnType<typeof storageTotals>;
type StorageStamp = { owner: string; revision: number; refresh: number; time: number };
let summary: StorageResult | undefined;
let inventory: StorageResult | undefined;
const storageFreshMs = 60000;
const uploadRefreshMs = 30000;
let nextUploadRefresh = 0;
let pendingUploads: ReturnType<typeof setTimeout> | undefined;
function resetUploadRefresh() {
  clearTimeout(pendingUploads);
  pendingUploads = undefined;
  nextUploadRefresh = 0;
}
export function refreshLibrary(manual = false) {
  resetUploadRefresh();
  version.setState(s => ({ refresh: s.refresh + 1, manual: s.manual + Number(manual) }));
}
// A single completion can refresh several Home sections. Show the first one
// immediately and coalesce subsequent changes, including the final upload.
export function refreshAfterUpload() {
  if (pendingUploads !== undefined) return;
  const wait = nextUploadRefresh - Date.now();
  const notify = () => {
    pendingUploads = undefined;
    nextUploadRefresh = Date.now() + 10_000;
    version.setState(s => ({ refresh: s.refresh + 1 }));
  };
  if (wait > 0 && wait <= 10_000) pendingUploads = setTimeout(notify, wait);
  else notify();
}
// A device lock hides the current owner without discarding their scoped cache.
let cacheOwner = "";
export function suspendLibrary() {
  browseSession++;
  version.setState({ owner: "" });
}
export function setLibraryOwner(owner: string) {
  if (cacheOwner === owner) {
    if (version.getState().owner !== owner) version.setState({ owner });
    return;
  }
  resetUploadRefresh();
  cacheOwner = owner;
  pages.clear();
  galleryPool.clear();
  summary = undefined;
  inventory = undefined;
  version.setState(s => ({ owner, value: s.value + 1 }));
}
export function invalidateLibrary() {
  invalidatePages();
}
function invalidatePages(removed: string[] = [], folderRemoved = false) {
  // Keep owned photo results visible during revalidation. A deleted folder may
  // contain descendants whose IDs are not in the current page.
  const deleted = new Set(removed);
  for (const [key, hit] of pages) {
    if (!hit.photo || folderRemoved) {
      pages.delete(key);
      continue;
    }
    const entries = deleted.size ? hit.page.entries.filter(file => !deleted.has(file.id)) : hit.page.entries;
    hit.page = { entries, offset: entries.length, more: hit.page.more };
    hit.expires = 0;
  }
  inventory = summary = undefined;
  if (folderRemoved) galleryPool.clear();
  else if (removed.length) galleryPool.invalidate(cacheOwner, removed);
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
    const folder = selected.some(file => file.kind === "folder");
    await invalidateRemovedFiles(command.ids, folder);
    return;
  }
  invalidateLibrary();
}
export async function downloadChildren(folder: Entry): Promise<Entry[]> {
  return folderContents(folder.id, folder.shared === "with", "Name");
}

export async function folderContents(parent: string | null, shared: boolean, ordering: string, category?: Kind, signal?: AbortSignal): Promise<Entry[]> {
  const result: Entry[] = [];
  for (;;) {
    const request = api.rpc(shared ? "cloud_shared_browse" : "cloud_browse", {
      scope: shared ? (parent ? "received_folder" : "received") : "folder", parent, ordering, category,
      page_start: result.length, page_size: 100,
    });
    const { data, error } = await (signal ? request.abortSignal(signal) : request);
    if (error) throw Error(error.message);
    const rows = data as Row[];
    result.push(...rows.map(entry));
    if (rows.length < 100) return result;
  }
}

export async function recordAccess(id: string) {
  const { error } = await api.rpc("cloud_manage", { op: "access", ids: [id] });
  if (error) throw Error(error.message);
  // Opening a preview only changes access ordering, never storage usage.
  version.setState(s => ({ access: s.access + 1 }));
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
export function useLibraryPage(query: Query, enabled = true, infinite = false, limit = pageSize, retainOnBlur = false) {
  const offline = useOffline();
  const revision = version(s => s.value);
  const owner = version(s => s.owner);
  const key = JSON.stringify(query, Object.keys(query).sort());
  const [position, setPosition] = useState({ key, offset: 0 });
  const offset = position.key === key ? position.offset : 0;
  const sharedPage = ["received", "received_folder", "sent"].includes(query.scope);
  const browseRpc = sharedPage ? "cloud_shared_browse" : "cloud_browse";
  const photo = photoScopes.has(query.scope);
  const pageKey = JSON.stringify([owner, key, offset, infinite, limit]);
  const request = revision + ":" + pageKey;
  const cacheable = !!owner && ownedScopes.has(query.scope);
  const byAccess = query.scope === "recent" || query.scope === "recent_photos" || query.ordering === "Accessed";
  const [result, setResult] = useState<PageState<Page> & { request: string; appending?: boolean; manual: boolean }>();
  const scroll = useRef<ReturnType<typeof watchScroll<Entry>> | undefined>(undefined);
  const retained = useRef<{ request: string; page: Page } | undefined>(undefined);
  const manualRefresh = useRef(false);
  const delay = query.term ? 250 : 0;

  useEffect(() => {
    if (!enabled || !owner || offline) return;
    const stamp = () => version.getState().refresh + (byAccess ? version.getState().access : 0);
    const hit = cacheable ? pages.get(pageKey) : undefined;
    const cached = retained.current?.request === request ? retained.current.page : hit?.page;
    const fresh = !!hit && hit.page === cached && hit.expires > Date.now() && hit.refresh === stamp();
    let readStamp = stamp();
    async function read(start: number, signal: AbortSignal) {
      readStamp = stamp();
      const fetchRows = async (requestSignal: AbortSignal) => {
        const { data, error } = await api.rpc(browseRpc, {
          ...JSON.parse(key),
          page_start: start,
          page_size: limit + 1,
        }).abortSignal(requestSignal);
        if (error) throw error;
        return data as Row[];
      };
      const rows = cacheable && !sharedPage
        ? await shareBrowse(JSON.stringify([browseSession,owner,revision,readStamp,key,start,limit]),signal,fetchRows)
        : await fetchRows(signal);
      return { entries: rows.slice(0, limit).map(entry), more: rows.length > limit };
    }
    function publish(state: PageState<Page> & { appending?: boolean }) {
      if (revision !== version.getState().value || owner !== version.getState().owner) return;
      const { page, loading, error } = state;
      if (!loading) manualRefresh.current = false;
      if (!loading && !error && page && offset && !page.entries.length) {
        setPosition({ key, offset: Math.max(0, offset - limit) });
        return;
      }
      if (cacheable && !loading) {
        retained.current = page ? { request, page } : undefined;
        if (!page) pages.delete(pageKey);
        else if (!error && page !== cached) {
          pages.delete(pageKey);
          // Even after a long scroll, retain the first page for the next visit.
          const saved = infinite && page.entries.length > 250
            ? { entries: page.entries.slice(0, limit), more: true, offset: limit }
            : page;
          if (saved.entries.length <= 250) pages.set(pageKey, { page: saved, expires: Date.now() + 30000, refresh: readStamp, photo });
          if (pages.size > 16) pages.delete(pages.keys().next().value!);
        }
      }
      setResult({ request, ...state, manual: manualRefresh.current });
    }
    const options = { delay, keepPrevious: cacheable, cached, fresh, revalidateOnOpen: cacheable && !fresh };
    const feed = infinite ? watchScroll(read, publish, options) : undefined;
    scroll.current = feed;
    const loader = feed ?? watchPage<Page>(signal => read(offset, signal), publish, options);
    const unsubscribe = version.subscribe((next, previous) => {
      if (next.refresh !== previous.refresh || (byAccess && next.access !== previous.access)) {
        if (feed) feed.changed();
        else loader.refresh();
      }
    });
    const poll = sharedPage ? setInterval(() => {
      // Keep native modules out of the data layer until a mounted screen polls.
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const { AppState } = require("react-native") as typeof import("react-native");
      if (AppState.currentState === "active") (feed?.revalidate ?? loader.refresh)();
    }, 30000) : undefined;
    return () => {
      unsubscribe();
      clearInterval(poll);
      loader.stop();
      manualRefresh.current = false;
      scroll.current = undefined;
    };
  }, [key, request, pageKey, photo, enabled, owner, offset, delay, cacheable, revision, sharedPage, browseRpc, offline, infinite, limit, byAccess]);

  // Keep the outgoing screen visible while its network subscription is paused.
  const visible = enabled || (retainOnBlur && cacheable);
  const state = visible && result?.request === request ? result : undefined;
  const current = offline
    ? visible && cacheable ? state?.page ?? pages.get(pageKey)?.page : undefined
    : state ? state.page : visible ? cachedPage(pageKey) : undefined;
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
    refreshing: !offline && !!current && !!state?.loading && !state.appending && state.manual,
    loadingMore: !offline && !!state?.appending,
    hasMore: !!current?.more,
    more: enabled && infinite && current?.more && !offline && !state?.error ? () => scroll.current?.more() : undefined,
    next:
      !infinite && current?.more
        ? () => setPosition({ key, offset: offset + limit })
        : undefined,
    previous:
      offset > 0
        ? () => setPosition({ key, offset: Math.max(0, offset - limit) })
        : undefined,
    refresh: () => {
      manualRefresh.current = true;
      if (infinite) scroll.current?.refresh();
      else refreshLibrary(true);
    },
  };
}
// Home needs only category totals. Storage and Duplicates share the detailed
// inventory, which can also populate Home without a second scan.
async function scanStorage(owner: string, signal: AbortSignal, details: boolean) {
  const files: Entry[] = [];
  if (!details) {
    const { data, error } = await api.rpc("cloud_storage_totals").abortSignal(signal);
    if (!error) {
      if (data?.length !== 1) throw Error("Storage unavailable");
      return { files, totals: data[0] as Totals };
    }
    // Only older servers need the paged fallback. Never retry a permission
    // failure or an overloaded server by requesting the entire library.
    if (error.code !== "PGRST202") throw error;
  }
  const items: Parameters<typeof storageTotals>[0] = [];
  let cursor: string | undefined;
  while (!signal.aborted) {
    const table = api.from("cloud_items");
    const query = details
      ? table.select("id,owner_id,parent_id,name,kind,size_bytes,mime_type,created_at,modified_at,trashed_at")
      : table.select("id,parent_id,kind,name,size_bytes,trashed_at");
    query.eq("owner_id", owner).order("id").limit(500);
    if (cursor) query.gt("id", cursor);
    const { data, error } = await query.abortSignal(signal);
    if (error) throw error;
    const rows = data as Item[];
    for (const row of rows) {
      if (details) files.push(entry({ item: row, favorite: false, accessed_at: null, children: null, received: false, deletion_pending: false }));
      else items.push({
        id: row.id, parent: row.parent_id, size: row.size_bytes, trashed: !!row.trashed_at,
        kind: row.kind === "other" ? kindFromName(row.name) : row.kind,
      });
    }
    if (rows.length < 500) break;
    cursor = rows[rows.length - 1].id;
  }
  return { files, totals: storageTotals(details ? files : items) };
}

type StorageResult = StorageStamp & { totals: Totals; files?: Entry[]; failed?: boolean };
function useStorageCache(enabled: boolean, details: boolean) {
  const offline = useOffline();
  const owner = version(s => s.owner);
  const revision = version(s => s.value);
  const [result, setResult] = useState<StorageResult>();
  useEffect(() => {
    if (!enabled || !owner || offline) return;
    const cached = details ? inventory : summary;
    let next = cached?.revision === revision ? cached.time + uploadRefreshMs : 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let loader: ReturnType<typeof watchPage<StorageResult>> | undefined;
    async function read(signal: AbortSignal): Promise<StorageResult> {
      const refresh = version.getState().refresh;
      const { files, totals } = await scanStorage(owner, signal, details);
      return { owner, revision, refresh, time: Date.now(), totals, files: details ? files : undefined };
    }
    function schedule(immediate = false) {
      if (timer && !immediate) return;
      clearTimeout(timer);
      timer = setTimeout(() => {
        timer = undefined;
        next = Date.now() + uploadRefreshMs;
        if (loader) return loader.refresh();
        loader = watchPage(read, state => {
          if (state.loading || version.getState().value !== revision || owner !== version.getState().owner) return;
          if (!state.page) {
            if (details) inventory = undefined;
            else summary = undefined;
            setResult({ owner, revision, refresh: 0, time: 0, totals: storageTotals([]), failed: true });
            return;
          }
          if (!state.error) {
            const { files, ...stamp } = state.page;
            summary = stamp;
            if (files) inventory = files.length <= 5000 ? state.page : undefined;
          }
          setResult(state.page);
        }, { keepPrevious: true, cached, timeout: 30000 });
      }, immediate ? 0 : Math.max(details ? 0 : 350, next - Date.now()));
    }
    if (!cached || cached.revision !== revision || cached.refresh !== version.getState().refresh ||
        Date.now() - cached.time >= storageFreshMs) schedule();
    const unsubscribe = version.subscribe((s, prev) => {
      if (s.refresh !== prev.refresh) schedule(s.manual !== prev.manual);
    });
    return () => { unsubscribe(); clearTimeout(timer); loader?.stop(); };
  }, [enabled, details, owner, revision, offline]);
  if (!owner) return;
  const cached = details ? inventory : summary;
  if (result?.owner === owner && result.revision === revision &&
      (!cached || result.time >= cached.time)) return result;
  return cached?.owner === owner && cached.revision === revision ? cached : undefined;
}

export function useHomeStorage(enabled: boolean) {
  const result = useStorageCache(enabled, false);
  const offline = useOffline();
  return { totals: result?.failed ? undefined : result?.totals, loading: !offline && !result };
}

export function useStorageFiles(enabled: boolean) {
  const result = useStorageCache(enabled, true);
  const offline = useOffline();
  if (offline && !result) return { files: [], error: "Connect to load storage details." };
  if (result?.failed) return { files: [], error: "Could not load storage details." };
  return result?.files ? { files: result.files } : undefined;
}
export function usePath(id?: string, enabled = true, reuseOwned = false) {
  const owner = version(s => s.owner);
  const offline = useOffline();
  const refresh = version(s => s.manual);
  const fresh = useRef<{ key: string; expires: number } | undefined>(undefined);
  const [path, setPath] = useState<{
    id: string;
    owner: string;
    revision: number;
    entries: { id: string; name: string }[];
  }>();
  const revision = version((s) => s.value);
  useEffect(() => {
    if (!enabled || !id || !owner || offline) return;
    const key = JSON.stringify([owner, id, revision, refresh, browseSession]);
    if (reuseOwned && fresh.current?.key === key && fresh.current.expires > Date.now()) return;
    const controller = new AbortController();
    void api.rpc("cloud_breadcrumbs", { item_id: id }).abortSignal(controller.signal).then(({ data, error }) => {
      if (controller.signal.aborted) return;
      if (error && reuseOwned && (!error.code || error.code === "57014")) return;
      fresh.current = !error && data?.length ? { key, expires: Date.now() + 30000 } : undefined;
      setPath({ id, owner, revision, entries: data ?? [] });
    });
    return () => controller.abort();
  }, [id, owner, offline, revision, enabled, reuseOwned, refresh]);
  return owner && path && path.owner === owner && path.id === id && path.revision === revision ? path.entries : [];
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

export async function invalidateRemovedFiles(ids: string[], folder = false) {
  invalidatePages(ids, folder);
  await expireMedia(ids, folder);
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
