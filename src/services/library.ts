import { screens, screenCursor, signalScreen } from "./screenEvents";
import { formatDate } from "../dates";
import { useEffect, useRef, useState } from "react";
import { create } from "zustand";
import { api } from "./supabase";
import { shareFlags } from "./shareTools";
import { exhaustedIds, sharePage } from "./viewedShares";
import { watchPage, type PageState } from "./pageLoader";
import { sharedReads } from "./sharedRead";
import { useOffline } from "./connection";
import { watchScroll, type ScrollPage } from "./scrollPage";
import { kindFromName, storageTotals, type Change, type Entry, type Kind } from "../library/model";
import { galleryPool } from "../media/thumbnailPool";
import { recipientCode } from "./recipientCode";
import { affects, allChanges, fileChanges, libraryCursor, observeLibraryChanges,
  type LibraryChange, type PageScope } from "./libraryEvents";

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
async function receivedPage(key:string, owner:string, start:number, limit:number,
  offsets:Map<number,number>, signal:AbortSignal) {
  const query = JSON.parse(key);
  const viewed = query.filter_name === "Viewed";
  if (viewed) query.filter_name = "Protected";
  return sharePage<Row>(start,limit,viewed,offsets,async offset => {
    const {data,error} = await api.rpc(query.filter_name ? "cloud_filtered_shares" : "cloud_shared_browse",
      {...query,page_start:offset,page_size:100}).abortSignal(signal);
    if (error) throw Error(error.message);
    return data;
  }, async rows => {
    const flags = (await shareFlags(rows.map(r=>r.item.id))).filter(g=>g.recipient_id===owner);
    const once = flags.filter(g=>g.once_only).map(g=>g.item_id);
    const spent = new Set<string>();
    if (once.length) {
      const {data,error} = await api.from("cloud_single_views").select("item_id")
        .eq("recipient_id",owner).in("item_id",once).not("opened_at","is",null).abortSignal(signal);
      if(error) throw Error(error.message);
      for(const row of data) spent.add(row.item_id);
    }
    return exhaustedIds(flags,spent);
  });
}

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
// Shared list metadata stays in memory only while connected. Grants are always checked server-side.
const ownedScopes = new Set([
  "folder", "photos", "album", "screenshots", "favorite_photos", "recent_photos",
  "all", "favorites", "uploads", "recent", // Trash must always read current server visibility.
]);
const shareBrowse = sharedReads<Row[]>();
let browseSession = 0;
const photoScopes = new Set(["photos", "album", "screenshots", "favorite_photos", "recent_photos"]);
type CachedPage = PageScope & { shared?: boolean; sensitive?: boolean; page: Page; dirty: boolean; access: number };
const pages = new Map<string, CachedPage>();
function cachedPage(request: string) {
  const hit = pages.get(request);
  return hit?.page;
}
const version = create(() => ({ value: 0, owner: "", refresh: 0, access: 0, paths: 0, change: allChanges }));
type Breadcrumbs = { id: string; name: string }[];
const ownedPaths = new Map<string, Breadcrumbs>();
export function useLibraryRevision() {
  return version(s=>s.value + s.refresh);
}
type Totals = ReturnType<typeof storageTotals> & { vaultBytes?: number };
type StorageStamp = { owner: string; revision: number; refresh: number };
let summary: StorageResult | undefined;
let inventory: StorageResult | undefined;
export function refreshLibrary(change = allChanges) {
  if (change.paths) ownedPaths.clear();
  for (const hit of pages.values()) {
    if (!hit.shared && affects(change, hit, hit.page.entries)) hit.dirty = true;
  }
  version.setState(s => ({ refresh: s.refresh + 1,
    paths: s.paths + Number(change.paths), change }));
}
let live: ReturnType<typeof observeLibraryChanges> | undefined;
export function refreshAfterUpload(files: Entry[] = []) {
  // An upload can be reported by the transfer queue, quota check and Realtime.
  // Confirm the durable cursor so that the same commit only reloads lists once.
  if (live?.ready) void live.reconcile();
  else refreshLibrary(fileChanges(files));
}
let cursor = libraryCursor("");
let advanceScreens = screenCursor();
function forgetShared() {
  for (const [key, hit] of pages) if (hit.sensitive) pages.delete(key);
}
screens.subscribe((next, prev) => {
  if (!next.connected || next.shares !== prev.shares) forgetShared();
});
export function watchLibrary(owner: string) {
  const advance = cursor;
  const current = () => cursor === advance && owner === version.getState().owner;
  let deadline: ReturnType<typeof setTimeout> | undefined;
  let generation = 0;
  let stopped = false;
  async function schedule() {
    const ticket = ++generation;
    clearTimeout(deadline);
    if (!current() || stopped) return;
    try {
      const { data, error } = await api.rpc("cloud_next_share_change");
      if (!current() || stopped || ticket !== generation) return;
      if (error) throw error;
      if (data == null || !Number.isFinite(Number(data))) return;
      const due = Date.now() + Number(data);
      function arm() {
        if (ticket !== generation || stopped || !current()) return;
        const ms = due - Date.now();
        if (ms > 0) deadline = setTimeout(arm, Math.min(ms, 2147483647));
        else signalScreen("shares");
      }
      arm();
    } catch {
      if (ticket === generation && !stopped) deadline = setTimeout(() => signalScreen("shares"), 30000);
    }
  }
  const unsubscribe = screens.subscribe((next, prev) => {
    if ((!prev.connected && next.connected) || next.shares !== prev.shares) void schedule();
  });
  const observer = observeLibraryChanges(owner, row => {
    if (!current()) return;
    advanceScreens(row);
    const event = advance(row);
    if (event?.access) version.setState(s => ({ access: s.access + 1 }));
    if (event?.change) refreshLibrary(event.change);
  }, () => {
    // Older servers and failed catch-up reads cannot prove cached data is current.
    if (current()) { refreshLibrary(); signalScreen("shares"); }
  }, connected => {
    if (current() && !stopped) screens.setState({ connected });
  });
  live = observer;
  return {
    reconcile: observer.reconcile,
    stop() {
      stopped = true;
      generation++;
      clearTimeout(deadline);
      unsubscribe();
      if (live === observer) {
        screens.setState({ connected: false });
        live = undefined;
      }
      observer.stop();
    },
  };
}
// A device lock hides the current owner without discarding their scoped cache.
let cacheOwner = "";
export function suspendLibrary() {
  browseSession++;
  screens.setState({ connected: false });
  live = undefined;
  galleryPool.clear();
  version.setState({ owner: "" });
}
export function setLibraryOwner(owner: string) {
  if (cacheOwner === owner) {
    if (version.getState().owner !== owner) version.setState({ owner });
    return;
  }
  cacheOwner = owner;
  live = undefined;
  cursor = libraryCursor(owner);
  advanceScreens = screenCursor();
  screens.setState({ connected: false });
  pages.clear();
  ownedPaths.clear();
  galleryPool.clear();
  summary = undefined;
  inventory = undefined;
  version.setState(s => ({ owner, value: s.value + 1, paths: s.paths + 1 }));
}
export function invalidateLibrary() {
  invalidatePages();
}
function invalidatePages(removed: string[] = [], folderRemoved = false, change: LibraryChange = allChanges) {
  if (change.paths) ownedPaths.clear();
  // Keep owned photo results visible during revalidation. A deleted folder may
  // contain descendants whose IDs are not in the current page.
  const deleted = new Set(removed);
  for (const [key, hit] of pages) {
    if (!folderRemoved && !affects(change, hit, hit.page.entries)) continue;
    if (!hit.photo || folderRemoved) {
      pages.delete(key);
      continue;
    }
    const entries = deleted.size ? hit.page.entries.filter(file => !deleted.has(file.id)) : hit.page.entries;
    hit.page = { entries, offset: entries.length, more: hit.page.more };
    hit.dirty = true;
  }
  inventory = summary = undefined;
  if (folderRemoved) galleryPool.clear();
  else if (removed.length) galleryPool.invalidate(cacheOwner, removed);
  version.setState(s => ({ value: s.value + 1, paths: s.paths + Number(change.paths) }));
}
export function invalidateEntries(files: Entry[]) {
  invalidatePages([], false, fileChanges(files));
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
    await invalidateRemovedFiles(command.ids, folder, selected.length === command.ids.length ? fileChanges(selected) : allChanges);
    return;
  }
  if (create) invalidateEntries([create]);
  else if ((command.type === "rename" || command.type === "favorite") && selected.length === ids?.length)
    invalidateEntries(selected);
  else if (command.type === "move" && selected.length === command.ids.length) {
    const change = fileChanges(selected);
    // Undo may carry the original entries, so the source is unknown in that case.
    change.parents = change.parents && !change.parents.includes(command.parent)
      ? [...change.parents, command.parent] : null;
    invalidatePages([], false, change);
  } else invalidateLibrary();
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
  filter_name?: string;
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
  const browseRpc = sharedPage ? query.filter_name ? "cloud_filtered_shares" : "cloud_shared_browse" : "cloud_browse";
  const photo = photoScopes.has(query.scope);
  const folder = query.scope === "folder" || query.scope === "album" ? query.parent ?? null : undefined;
  const pageKey = JSON.stringify([owner, key, offset, infinite, limit]);
  const request = revision + ":" + pageKey;
  const sensitive = sharedPage || query.scope === "accessible";
  const cacheable = !!owner && (ownedScopes.has(query.scope) || sensitive);
  const byAccess = query.scope === "recent" || query.scope === "recent_photos" || query.ordering === "Accessed";
  const [result, setResult] = useState<PageState<Page> & { request: string; appending?: boolean; manual: boolean }>();
  const scroll = useRef<ReturnType<typeof watchScroll<Entry>> | undefined>(undefined);
  const retained = useRef<{ request: string; page: Page; hit: CachedPage } | undefined>(undefined);
  const manualRefresh = useRef(false);
  const delay = query.term ? 250 : 0;

  useEffect(() => {
    if (!enabled || !owner || offline) return;
    const stamp = () => version.getState().refresh + (byAccess ? version.getState().access : 0);
    const hit = cacheable && (!sensitive || screens.getState().connected) ? pages.get(pageKey) : undefined;
    const previous = retained.current?.request === request ? retained.current : undefined;
    const cached = sensitive && hit?.dirty ? undefined : previous && previous.hit === hit ? previous.page : hit?.page;
    const fresh = !!hit && !hit.dirty && (!byAccess || hit.access === version.getState().access);
    if (hit) {
      pages.delete(pageKey);
      pages.set(pageKey, hit);
    }
    let access = version.getState().access;
    let dirty = !fresh;
    let visibleEntries = cached?.entries;
    const offsets = new Map<number,number>();
    async function read(start: number, signal: AbortSignal) {
      const readStamp = stamp() + (sensitive ? screens.getState().shares : 0);
      // Appending to a stale prefix cannot make that prefix current.
      if (!infinite || start === 0) {
        access = version.getState().access;
        dirty = false;
      }
      const fetchRows = async (requestSignal: AbortSignal) => {
        if (JSON.parse(key).scope === "received")
          return receivedPage(key,owner,start,limit,offsets,requestSignal);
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
        if (!page) {
          pages.delete(pageKey);
          retained.current = undefined;
        }
        else if (!error && page !== cached) {
          visibleEntries = page.entries;
          pages.delete(pageKey);
          // Even after a long scroll, retain the first page for the next visit.
          const saved = infinite && page.entries.length > 250
            ? { entries: page.entries.slice(0, limit), more: true, offset: limit }
            : page;
          const next = { page: saved, dirty, access, photo, folder, shared: sharedPage, sensitive };
          retained.current = { request, page, hit: next };
          if (saved.entries.length <= 250 && (!sensitive || (!dirty && screens.getState().connected))) pages.set(pageKey, next);
          if (pages.size > 16) pages.delete(pages.keys().next().value!);
        }
      }
      setResult({ request, ...state, manual: manualRefresh.current });
    }
    const options = { delay, keepPrevious: cacheable && !sensitive, cached, fresh, revalidateOnOpen: cacheable && !fresh };
    const feed = infinite ? watchScroll(read, publish, options) : undefined;
    scroll.current = feed;
    const loader = feed ?? watchPage<Page>(signal => read(offset, signal), publish, options);
    const unsubscribe = version.subscribe((next, previous) => {
      if ((!sharedPage && next.refresh !== previous.refresh && affects(next.change, { photo, folder }, visibleEntries)) ||
          (byAccess && next.access !== previous.access)) {
        dirty = true;
        if (feed) feed.revalidate();
        else loader.refresh();
      }
    });
    function recheck() {
      dirty = true;
      if (feed) feed.revalidate();
      else loader.refresh();
    }
    const stopEvents = sensitive ? screens.subscribe((next, prev) => {
      if (next.shares !== prev.shares || (!next.connected && prev.connected)) recheck();
    }) : undefined;
    return () => {
      unsubscribe();
      stopEvents?.();
      loader.stop();
      manualRefresh.current = false;
      scroll.current = undefined;
    };
  }, [key, request, pageKey, photo, folder, enabled, owner, offset, delay, cacheable, revision, sharedPage, sensitive, browseRpc, offline, infinite, limit, byAccess]);

  // Keep the outgoing screen visible while its network subscription is paused.
  const visible = enabled || (retainOnBlur && cacheable && !sensitive);
  const state = visible && result?.request === request ? result : undefined;
  const current = offline
    ? visible && cacheable && !sensitive ? state?.page ?? pages.get(pageKey)?.page : undefined
    : state ? state.page : visible && cacheable ? cachedPage(pageKey) : undefined;
  async function selectAll(): Promise<Entry[]> {
    const items = new Map<string, Entry>();
    const offsets = new Map<number,number>();
    for (let start = 0; start < 500; start += 100) {
      if(query.scope==="received"){
        const rows = await receivedPage(key,owner,start,100,offsets,new AbortController().signal);
        for(const row of rows.slice(0,100)) items.set(row.item.id,entry(row));
        if(rows.length<=100)return [...items.values()];
        continue;
      }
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
      else if (sensitive) signalScreen('shares');
      else refreshLibrary();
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
    async function read(signal: AbortSignal): Promise<StorageResult> {
      const refresh = version.getState().refresh;
      const [{ files, totals: visible }, vaultResult] = await Promise.all([
        scanStorage(owner, signal, details),
        api.rpc("cloud_vault_bytes").abortSignal(signal),
      ]);
      const vaultBytes = !vaultResult.error && typeof vaultResult.data === "number" ? vaultResult.data : undefined;
      const totals = { ...visible, vaultBytes };
      return { owner, revision, refresh, totals, files: details ? files : undefined };
    }
    const fresh = cached?.revision === revision && cached.refresh === version.getState().refresh;
    const loader = watchPage(read, state => {
      if (state.loading || version.getState().value !== revision || owner !== version.getState().owner) return;
      if (!state.page) {
        if (details) inventory = undefined;
        else summary = undefined;
        setResult({ owner, revision, refresh: 0, totals: storageTotals([]), failed: true });
        return;
      }
      if (!state.error && state.page !== cached) {
        const { files, ...stamp } = state.page;
        if (!summary || stamp.refresh >= summary.refresh) summary = stamp;
        if (files) inventory = files.length <= 5000 ? state.page : undefined;
      }
      setResult(state.page);
    }, { keepPrevious: true, cached, fresh, delay: details ? 0 : 350, timeout: 30000 });
    const unsubscribe = version.subscribe((s, prev) => {
      if (s.refresh !== prev.refresh) loader.refresh();
    });
    return () => { unsubscribe(); loader.stop(); };
  }, [enabled, details, owner, revision, offline]);
  if (!owner) return;
  const cached = details ? inventory : summary;
  if (result?.owner === owner && result.revision === revision &&
      (!cached || result.refresh >= cached.refresh)) return result;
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
  return result?.files ? { files: result.files, vaultBytes: result.totals.vaultBytes } : undefined;
}
export function usePath(id?: string, enabled = true, reuseOwned = false) {
  const owner = version(s => s.owner);
  const offline = useOffline();
  const shareVersion = screens(s => reuseOwned ? 0 : s.shares);
  const refresh = version(s => s.paths);
  const [path, setPath] = useState<{
    id: string;
    owner: string;
    revision: number;
    entries: Breadcrumbs;
  }>();
  const revision = version((s) => s.value);
  useEffect(() => {
    if (!enabled || !id || !owner || offline) return;
    if (reuseOwned && ownedPaths.has(id)) return;
    const controller = new AbortController();
    void api.rpc("cloud_breadcrumbs", { item_id: id }).abortSignal(controller.signal).then(({ data, error }) => {
      if (controller.signal.aborted || owner !== version.getState().owner || refresh !== version.getState().paths) return;
      if (error && reuseOwned && (!error.code || error.code === "57014")) return;
      if (reuseOwned && !error && data?.length) {
        ownedPaths.set(id, data);
        if (ownedPaths.size > 16) ownedPaths.delete(ownedPaths.keys().next().value!);
      }
      setPath({ id, owner, revision, entries: data ?? [] });
    });
    return () => controller.abort();
  }, [id, owner, offline, revision, enabled, reuseOwned, refresh, shareVersion]);
  if (owner && reuseOwned && id && ownedPaths.has(id)) return ownedPaths.get(id)!;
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

export async function invalidateRemovedFiles(ids: string[], folder = false, change = allChanges) {
  invalidatePages(ids, folder, change);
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
  invalidateLibrary();
  await expireMedia([],true);
}
