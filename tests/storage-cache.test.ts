import assert from "node:assert/strict";
import Module, { createRequire } from "node:module";
import { mock, test } from "node:test";
import { setTimeout as wait } from "node:timers/promises";

// Let the page loader's scheduled read run before mounting again.
async function flushStorageRead() {
  await wait(0);
  await wait(0);
}

test("Storage, Duplicates and Home reuse the same account inventory until a change", async () => {
  // Simulate a fresh screen mount each time, with no retained component state.
  let cleanup: (() => void) | undefined;
  const hooks = {
    useCallback: (get: () => unknown) => get,
    useSyncExternalStore: (_subscribe: unknown, get: () => unknown) => get(),
    useDebugValue() {},
    useState: () => [undefined, () => {}],
    useEffect: (effect: () => () => void) => { cleanup = effect(); },
  };
  const reads: string[] = [];
  let totalsReads = 0;
  const api = {
    rpc(name: string) {
      if (name === "cloud_vault_bytes") return { async abortSignal() { return { data: 7, error: null }; } };
      if (name === "cloud_storage_totals") return {
        async abortSignal() {
          totalsReads++;
          return { data: [{ image: 42, video: 0, audio: 0, document: 0, other: 0, trash: 6 }] };
        },
      };
      return { error: null };
    },
    from() {
      let owner = "";
      return {
        select() { return this; },
        eq(_: string, id: string) { owner = id; return this; },
        order() { return this; },
        limit() { return this; },
        async abortSignal() {
          reads.push(owner);
          return { data: [{ id: owner, owner_id: owner, kind: "image", name: "a.jpg", size_bytes: 23 }] };
        },
      };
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
    const mount = () => {
      cleanup?.();
      return library.useStorageFiles(true);
    };
    library.setLibraryOwner("alice");
    assert.equal(mount(), undefined);
    await flushStorageRead();
    assert.equal(mount()?.files[0].id, "alice");
    library.suspendLibrary();
    assert.equal(mount(), undefined, "the locked view cannot read private files");
    library.setLibraryOwner("alice");
    assert.equal(mount()?.files[0].id, "alice", "unlock restores the existing inventory");
    await library.recordAccess("alice");
    await wait(10);
    cleanup?.();
    assert.equal(library.useHomeStorage(true).totals?.image, 23);
    assert.equal(library.useHomeStorage(true).totals?.vaultBytes, 7);
    assert.deepEqual(reads, ["alice"]);
    const time = Date.now() + 61000;
    mock.method(Date, "now", () => time);
    assert.equal(mount()?.files[0].id, "alice");
    await flushStorageRead();
    assert.deepEqual(reads, ["alice"], "time alone never expires the inventory");
    library.invalidateLibrary();
    assert.equal(mount(), undefined);
    await flushStorageRead();
    library.suspendLibrary();
    library.setLibraryOwner("");
    library.setLibraryOwner("bob");
    assert.equal(mount(), undefined);
    await flushStorageRead();
    assert.equal(mount()?.files[0].id, "bob");
    cleanup?.();
    library.setLibraryOwner("carol");
    assert.equal(library.useHomeStorage(true).totals, undefined);
    await wait(370);
    await flushStorageRead();
    cleanup?.();
    assert.equal(library.useHomeStorage(true).totals?.image, 42);
    assert.equal(totalsReads, 1, "Home gets one summary without downloading the inventory");
    assert.deepEqual(reads, ["alice", "alice", "bob"]);
  } finally {
    cleanup?.();
    mock.restoreAll();
  }
});
