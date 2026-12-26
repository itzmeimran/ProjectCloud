import type { Entry } from "../library/model";
import { api } from "./supabase";

export type LibraryChange = {
  photos: boolean;
  paths: boolean;
  // null covers all folders. A null member of the array denotes the root.
  parents: (string | null)[] | null;
};
export const allChanges: LibraryChange = { photos: true, paths: true, parents: null };

export function fileChanges(files: Entry[]): LibraryChange {
  if (!files.length) return allChanges;
  return {
    photos: files.some(f => f.kind === "image" || f.kind === "video"),
    paths: files.some(f => f.kind === "folder"),
    parents: [...new Set(files.map(f => f.parent))],
  };
}

export type PageScope = { photo: boolean; folder?: string | null };
export function affects(change: LibraryChange, scope: PageScope, entries?: Entry[]) {
  if (scope.photo && !change.photos) return false;
  const parents = change.parents;
  if (scope.folder === undefined || !parents) return true;
  // A folder row also renders the count of its immediate children.
  return parents.includes(scope.folder) ||
    (!scope.photo && (!entries || entries.some(f => f.kind === "folder" && parents.includes(f.id))));
}

type Cursor = Partial<Record<import('./screenEvents').Topic, number>> & {
  owner_id: string;
  items: number;
  photos: number;
  paths: number;
  accesses: number;
  parents: LibraryChange["parents"];
};

// Keep the cursor through device locks and handoffs, but never across sign-out.
export function libraryCursor(owner: string) {
  let items = 0, photos = 0, paths = 0, accesses = 0;
  return (row: Cursor) => {
    if (row.owner_id !== owner) return;
    const access = row.accesses > accesses;
    accesses = Math.max(accesses, row.accesses);
    if (row.items <= items) return access ? { access } : undefined;
    const change = {
      parents: row.items === items + 1 && Array.isArray(row.parents) ? row.parents : null,
      photos: row.photos > photos,
      paths: row.paths > paths,
    };
    items = row.items;
    photos = row.photos;
    paths = row.paths;
    return { access, change };
  };
}

let sequence = 0;
export function observeLibraryChanges(owner: string, receive: (row: Cursor) => void, unavailable: () => void, connection?: (online: boolean) => void) {
  let stopped = false;
  let failed = false;
  let ready = false;
  let joined = false;
  let checking: AbortController | undefined;
  let retry: ReturnType<typeof setTimeout> | undefined;
  let delay = 2000;
  function recover() {
    if (stopped || retry) return;
    retry = setTimeout(() => {
      retry = undefined;
      void reconcile();
    }, delay);
    delay = Math.min(60000, delay * 2);
  }
  function accept(row: Cursor) {
    if (stopped || row.owner_id !== owner) return;
    ready = true;
    failed = false;
    receive(row);
  }
  async function reconcile() {
    if (stopped) return;
    checking?.abort();
    const attempt = checking = new AbortController();
    try {
      const { data, error } = await api.from("cloud_library_changes").select("*")
        .eq("owner_id", owner).abortSignal(attempt.signal).maybeSingle();
      if (attempt.signal.aborted) return;
      if (error) throw error;
      if (data) accept(data as Cursor);
      if (joined) {
        clearTimeout(retry);
        retry = undefined;
        delay = 2000;
      } else recover();
      if (!stopped) connection?.(joined && (!data || typeof data.shares === 'number'));
    } catch {
      if (attempt.signal.aborted) return;
      ready = false;
      failed = true;
      connection?.(false);
      unavailable();
      recover();
    }
  }
  const channel = api.channel("library-" + owner + "-" + ++sequence)
    .on("postgres_changes", { event: "*", schema: "public", table: "cloud_library_changes",
      filter: "owner_id=eq." + owner }, event => {
      if (event.eventType !== "DELETE") accept(event.new as Cursor);
    }).on("system", {}, message => {
      // The channel can join before the Postgres listener is active. Recheck
      // the cursor after that second acknowledgement, even on a cold start.
      if (message.extension === "postgres_changes" && message.status === "ok")
        void reconcile();
    }).subscribe(status => {
      if (stopped) return;
      joined = status === 'SUBSCRIBED';
      if (!joined) { ready = false; connection?.(false); recover(); }
      // Also recover on servers that only acknowledge the channel join.
      if (status === "SUBSCRIBED" || (!failed && (status === "CHANNEL_ERROR" || status === "TIMED_OUT")))
        void reconcile();
    });
  return {
    get ready() { return ready; },
    reconcile,
    stop() {
      stopped = true;
      clearTimeout(retry);
      checking?.abort();
      void api.removeChannel(channel);
    },
  };
}
