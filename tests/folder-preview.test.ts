import assert from "node:assert/strict";
import Module, { createRequire } from "node:module";
import { mock, test } from "node:test";

test("a preview keeps the owned folder and files visible and a quick return reuses both reads", async () => {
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
  const api = {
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
    function render(focused: boolean) {
      for (const cleanup of stop) cleanup();
      slot = 0;
      const path = library.usePath("folder", focused, true);
      const page = library.useLibraryPage({ scope: "folder", parent: "folder", ordering: "Created" },
        focused, true, 50, !focused);
      stop = effects.splice(0).map(fn => fn()).filter((fn): fn is () => void => !!fn);
      return [path.at(-1)?.name, page.entries[0]?.name];
    }
    library.setLibraryOwner("alice");
    render(true);
    await loaded;
    assert.deepEqual(render(false), ["Code Red", "one.jpg"]);
    assert.deepEqual(render(true), ["Code Red", "one.jpg"]);
    assert.deepEqual(calls, ["cloud_breadcrumbs", "cloud_browse"]);
    const ids = Array.from({length:101}, (_, i) => String(i));
    const shortcuts = await library.visitedEntries("alice", [...ids,"0"], new AbortController().signal);
    assert.deepEqual(shortcuts.map(f => f.id), ids);
    assert.ok(shortcuts.every(f => f.favorite && f.owner === "alice"));
    assert.deepEqual(calls.slice(2), ["cloud_visible_entries","cloud_visible_entries"]);
    library.suspendLibrary();
    assert.deepEqual(render(false), [undefined, undefined]);
    library.setLibraryOwner("bob");
    assert.deepEqual(render(false), [undefined, undefined]);
  } finally {
    for (const cleanup of stop) cleanup();
    mock.restoreAll();
  }
});
