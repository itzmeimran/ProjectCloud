import assert from "node:assert/strict";
import Module, { createRequire } from "node:module";
import { mock, test } from "node:test";

test("owned folders, paths and Photos survive elapsed time and refresh on relevant events", async () => {
  const calls: string[] = [];
  const slots: unknown[] = [];
  let slot = 0;
  const effects: (() => void | (() => void))[] = [];
  let stop: (() => void)[] = [];
  let published!: () => void;
  const loaded = new Promise<void>(resolve => { published = resolve; });
  const hooks = {
    useCallback: (fn: unknown) => fn,
    useSyncExternalStore: (_: unknown, get: () => unknown) => get(),
    useDebugValue() {},
    useEffect(effect: () => void | (() => void)) { effects.push(effect); },
    useState(initial: unknown) {
      const i = slot++;
      if (!(i in slots)) slots[i] = initial;
      return [slots[i], (next: unknown) => {
        slots[i] = next;
        if ((next as { page?: unknown })?.page) published();
      }];
    },
    useRef(value: unknown) { return slots[slot++] ??= { current: value }; },
  };
  let event!: (payload: unknown) => void;
  let system!: (payload: unknown) => void;
  let status!: (value: string) => void;
  const cursor = { owner_id: "alice", items: 1, photos: 0, paths: 0, accesses: 0, parents: ["other"] };
  const api = {
    channel() {
      return {
        on(type: string, filter: { filter: string }, receive: typeof event) {
          if (type === "system") { system = receive; return this; }
          assert.equal(filter.filter, "owner_id=eq.alice");
          event = receive;
          return this;
        },
        subscribe(callback: typeof status) { status = callback; return this; },
      };
    },
    removeChannel() {},
    from(name: string) {
      assert.equal(name, "cloud_library_changes");
      return {
        select() { return this; }, eq() { return this; }, abortSignal() { return this; },
        async maybeSingle() { return { data: { ...cursor } }; },
      };
    },
    rpc(name: string, args: {file_ids?: string[]}) {
      calls.push(name);
      return { async abortSignal() {
        if (name === "cloud_visible_entries") {
          assert.ok(args.file_ids && args.file_ids.length <= 100);
          return { data: [
            ...args.file_ids.map(id => ({ item:{id,owner_id:"alice",kind:"image"},favorite:true })),
            { item:{id:args.file_ids[0],owner_id:"bob",kind:"image"} },
          ] };
        }
        if (name === "cloud_breadcrumbs") return { data: [{ id: "folder", name: "Code Red" }] };
        return { data: [{ item: { id: "picture", name: "one.jpg", owner_id: "alice", kind: "image" } }] };
      } };
    },
  };
  const loader = Module as unknown as { _load: (name: string, ...args: unknown[]) => unknown };
  const original = loader._load;
  mock.method(loader, "_load", function (this: unknown, name: string, ...args: unknown[]) {
    if (name === "react") return hooks;
    if (name === "./supabase") return { api };
    return original.call(this, name, ...args);
  });
  try {
    const library = createRequire(__filename)("../src/services/library") as typeof import("../src/services/library");
    function render(focused: boolean, photos = false) {
      for (const cleanup of stop) cleanup();
      slot = 0;
      const path = library.usePath(photos ? undefined : "folder", focused, true);
      const page = library.useLibraryPage(photos ? { scope: "photos" } : { scope: "folder", parent: "folder", ordering: "Created" },
        focused, true, 50, !focused);
      stop = effects.splice(0).map(fn => fn()).filter((fn): fn is () => void => !!fn);
      return [path.at(-1)?.name, page.entries[0]?.name];
    }
    library.setLibraryOwner("alice");
    render(true);
    await loaded;
    assert.deepEqual(render(false), ["Code Red", "one.jpg"]);
    let now = Date.now() + 86400000;
    mock.method(Date, "now", () => now);
    assert.deepEqual(render(true), ["Code Red", "one.jpg"]);
    await new Promise(resolve => setTimeout(resolve, 10));
    assert.deepEqual(calls, ["cloud_breadcrumbs", "cloud_browse"]);
    const ids = Array.from({length:101}, (_, i) => String(i));
    const shortcuts = await library.visitedEntries("alice", [...ids,"0"], new AbortController().signal);
    assert.deepEqual(shortcuts.map(f => f.id), ids);
    assert.ok(shortcuts.every(f => f.favorite && f.owner === "alice"));
    assert.deepEqual(calls.slice(2), ["cloud_visible_entries","cloud_visible_entries"]);
    const read = async (photos: boolean) => {
      const next = new Promise<void>(resolve => { published = resolve; });
      render(true, photos);
      await next;
      await new Promise(resolve => setTimeout(resolve, 10));
    };
    await read(true);
    render(false, true);
    now += 86400000;
    await read(true);
    const { makeEntry } = createRequire(__filename)("../src/library/model") as typeof import("../src/library/model");
    library.refreshAfterUpload([makeEntry("note", "document", "other")]);
    await read(true);
    await read(false);
    assert.deepEqual(calls.slice(4), ["cloud_browse"], "unrelated documents leave Photos and this folder alone");
    library.refreshAfterUpload([makeEntry("new.jpg", "image", "folder")]);
    await new Promise(resolve => setTimeout(resolve, 15));
    await read(true);
    assert.deepEqual(calls.slice(5), ["cloud_browse", "cloud_browse"], "update folder and Photos without reloading paths");
    library.invalidateEntries([makeEntry("renamed", "folder", null)]);
    await read(false);
    assert.deepEqual(calls.slice(7), ["cloud_breadcrumbs"]);
    const watch = library.watchLibrary("alice");
    status("SUBSCRIBED");
    await watch.reconcile();
    const send = (row: typeof cursor) => event({ eventType: "UPDATE", new: row });
    send({ ...cursor, owner_id: "bob", items: 100 });
    send({ ...cursor, accesses: 1 });
    await read(false);
    assert.equal(calls.length, 8, "access changes and another owner cannot refresh this folder");
    cursor.parents = ["folder"];
    cursor.items++;
    send(cursor);
    send(cursor);
    library.refreshAfterUpload();
    await new Promise(resolve => setTimeout(resolve, 15));
    assert.deepEqual(calls.slice(8), ["cloud_browse"], "Realtime and transfer reports share a single change");
    status("SUBSCRIBED");
    await watch.reconcile();
    // Writes after the channel joins but before Postgres is listening.
    cursor.items += 2;
    cursor.parents = ["other"];
    cursor.photos++;
    system({ extension: "postgres_changes", status: "ok" });
    await new Promise(resolve => setTimeout(resolve, 15));
    await read(true);
    assert.deepEqual(calls.slice(9), ["cloud_browse", "cloud_browse"], "a gap rechecks folders and changed Photos");
    // A server with screen counters can reuse an unchanged shared page.
    Object.assign(cursor, {shares: 1});
    await watch.reconcile();
    function sent() {
      for (const cleanup of stop) cleanup();
      slots.length = slot = 0;
      library.useLibraryPage({scope:"sent"}, true, true);
      stop = effects.splice(0).map(fn => fn()).filter((fn): fn is () => void => !!fn);
    }
    const sharedReads = () => calls.filter(name => name === "cloud_shared_browse").length;
    sent();
    await new Promise(resolve => setTimeout(resolve, 20));
    sent();
    await new Promise(resolve => setTimeout(resolve, 20));
    assert.equal(sharedReads(), 1, "reopening a fresh shared page reads from memory");
    send(Object.assign(cursor, {shares: 2}));
    send(cursor);
    await new Promise(resolve => setTimeout(resolve, 20));
    assert.equal(sharedReads(), 2, "one refresh per new share version");
    slots.length = slot = 0;
    const beforeStop = calls.length;
    watch.stop();
    send({ ...cursor, items: 12, photos: 11 });
    await read(true);
    assert.equal(calls.length, beforeStop, "late events cannot touch a stopped session");
    library.suspendLibrary();
    assert.deepEqual(render(false), [undefined, undefined]);
    library.setLibraryOwner("bob");
    assert.deepEqual(render(false), [undefined, undefined]);
  } finally {
    for (const cleanup of stop) cleanup();
    mock.restoreAll();
  }
});
