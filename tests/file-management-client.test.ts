import { test, mock } from "node:test";
import assert from "node:assert/strict";
import Module, { createRequire } from "node:module";
import { makeEntry } from "../src/library/model";

test("secure queue preserves accepted jobs and reports a later network failure", async () => {
  const loader = Module as unknown as {
    _load: (name: string, ...args: unknown[]) => unknown;
  };
  const previous = loader._load;
  const requests: Record<string, unknown>[] = [];
  let waitingFor: "network" | "wifi" | "storage" | "charging" | undefined;
  let queued = false;
  let verifying = false;
  let sourceUnavailable = false;
  const uploadedAt = 1700000000000;
  let unreadable = false;
  let serverStatus = "running";
  const native = {
    enqueue: async (raw: string) => {
      requests.push(JSON.parse(raw));
      if (requests.length === 2) throw Error("Network unavailable");
      return "native-job-id";
    },
    list: async () => ["native-job-id", "foreign", "download"],
    status: async (id: string) => {
      if (unreadable) throw Error("Native status unavailable");
      return JSON.stringify(
        id === "download"
          ? {
              account: "isolated-account",
              version: "download-version",
              direction: "download",
              state: "complete",
              finishedAt: 1720000000000,
              done: 720,
              total: 720,
              path: "/private/download",
            }
          : {
              account:
                id === "foreign" ? "another-account" : "isolated-account",
              version: "version-id",
              uploadBatch: "photos:123",
              direction: "upload",
              state: sourceUnavailable ? "failed" : "running",
              sourceUnavailable,
              done: 15,
              total: 100,
              speed: 4,
              waitingFor,
              queued,
              verifying,
              uploadedAt: verifying ? uploadedAt : undefined,
            },
      );
    },
  };
  mock.method(
    loader,
    "_load",
    function (this: unknown, name: string, ...rest: unknown[]) {
      if (name === "expo-modules-core")
        return { requireOptionalNativeModule: () => native };
      if (name === "./supabase")
        return {
          api: {
            from(table: string) {
              assert.equal(table, "cloud_transfers");
              return {
                select() { return this; },
                abortSignal() { return this; },
                eq() { return this; },
                async maybeSingle() { return { data: { status: serverStatus } }; },
              };
            },
            rpc: async (name: string) => ({
              data:
                name === "cloud_prepare_copy"
                  ? [
                      {
                        id: "original",
                        parent: "server-folder-id",
                        owner: "isolated-account",
                        name: "one.pdf",
                        size: 100,
                        kind: "document",
                      },
                    ]
                  : "server-folder-id",
              error: null,
            }),
          },
        };
      return previous.call(this, name, ...rest);
    },
  );
  try {
    const { enqueueCopies, enqueue, readQueue, readQueueBatch, restoreQueue, setTransferPolicy } = createRequire(
      __filename,
    )(
      "../src/services/libraryQueue",
    ) as typeof import("../src/services/libraryQueue");
    const root = makeEntry("Folder", "folder", null);
    const one = {
      ...makeEntry("one.pdf", "document", root.id, 100),
      uri: "content://synthetic/1",
    };
    const two = { ...one, name: "two.pdf", uri: "content://synthetic/2" };
    const jobs: import("../src/services/workspace").Transfer[] = [];
    await assert.rejects(
      enqueue(
        "isolated-account",
        true,
        "Upload",
        [root, one, two],
        async (j) => {
          jobs.push(j);
        },
      ),
      /1 transfer\(s\) queued.*Network unavailable/,
    );
    assert.equal(requests[0].parent, "server-folder-id");
    assert.deepEqual(jobs[0].group, { id: "server-folder-id", name: root.name });
    assert.equal(requests[0].account, "isolated-account");
    assert.ok(requests[0].selection);
    assert.equal(requests[1].selection, requests[0].selection);
    assert.equal(jobs.length, 1);
    assert.equal((await readQueue(jobs[0])).progress, 15);
    const policy = mock.fn(async (..._args: unknown[]) => {});
    Object.assign(native, { setUploadPolicy: policy });
    await setTransferPolicy("isolated-account", { "Only while charging": true, "Wi-Fi only": true });
    assert.deepEqual(policy.mock.calls[0].arguments, ["isolated-account", true, false, false]);
    await setTransferPolicy("isolated-account", {});
    assert.deepEqual(policy.mock.calls[1].arguments, ["isolated-account", false, true, false]);
    await setTransferPolicy("isolated-account", { Multipath: false });
    assert.deepEqual(policy.mock.calls[2].arguments, ["isolated-account", false, false, false]);
    assert.equal(requests[0].requiresCharging, undefined);
    queued = true;
    waitingFor = "wifi";
    const queuedJob = await readQueue(jobs[0]);
    assert.equal(queuedJob.waitingFor, "queue");
    assert.equal(queuedJob.speed, 0);
    queued = false;
    waitingFor = "charging";
    assert.equal((await readQueue(jobs[0])).waitingFor, "queue");
    for (const reason of ["wifi", "network", "storage"] as const) {
      waitingFor = reason;
      const waiting = await readQueue(jobs[0]);
      assert.equal(waiting.waitingFor, reason);
      assert.equal(waiting.speed, 0);
      assert.equal(waiting.transferredBytes, 15);
      assert.equal(waiting.status, "Running");
    }
    waitingFor = undefined;
    const resumed = await readQueue({ ...jobs[0], waitingFor: "wifi" });
    assert.equal(resumed.waitingFor, undefined);
    assert.equal(resumed.speed, 4);
    verifying = true;
    assert.equal((await readQueue(jobs[0])).status, "Running");
    serverStatus = "complete";
    waitingFor = "wifi";
    const verified = await readQueue(jobs[0]);
    assert.equal(verified.status, "Complete");
    assert.equal(verified.uploadedAt, uploadedAt);
    assert.equal((await restoreQueue("isolated-account", []))[0].uploadedAt, uploadedAt);
    assert.equal(verified.verifying, false);
    assert.equal(verified.waitingFor, undefined);
    waitingFor = undefined;
    assert.equal(verified.progress, 100);
    unreadable = true;
    const recovered = await readQueue({ ...verified, status: "Running", verifying: true });
    assert.equal(recovered.status, "Complete");
    assert.equal(recovered.uploadedAt, uploadedAt);
    unreadable = false;
    assert.equal((await restoreQueue("isolated-account", [verified]))[0].status, "Complete");
    verifying = false;
    const restored = await restoreQueue("isolated-account", jobs);
    assert.equal(restored.length, 2);
    assert.equal(restored[1].status, "Complete");
    assert.equal(restored[1].uploadedAt, undefined);
    assert.equal(restored[1].finishedAt, 1720000000000);
    assert.equal(restored[1].file.id, "download-version");
    assert.equal(restored[1].transferredBytes, 720);
    // Only the media module may authorize a completed download for preview.
    assert.equal(restored[1].file.uri, undefined);
    assert.equal(restored[0].file.id, "version-id");
    assert.equal(restored[0].file.name, "one.pdf");
    assert.equal(restored[0].session, "photos:123");
    assert.equal((await restoreQueue("isolated-account", []))[0].session, "photos:123");
    await enqueue("isolated-account", false, "Download", [one], async (j) => {
      jobs.push(j);
    });
    assert.deepEqual(requests[2], {
      direction: "download",
      version: one.id,
      account: "isolated-account",
      wifi: false,
    });
    await enqueueCopies(
      "isolated-account",
      true,
      ["original"],
      null,
      async (job) => {
        assert.equal(job.direction, "Upload");
        assert.equal(job.file.uri, undefined);
      },
    );
    assert.deepEqual(requests[3], {
      selection: requests[3].selection,
      direction: "upload",
      copyFrom: "original",
      size: 100,
      parent: "server-folder-id",
      name: "one.pdf",
      kind: "document",
      account: "isolated-account",
      wifi: true,
    });
    assert.notEqual(requests[3].selection, requests[0].selection);
    await assert.rejects(
      enqueueCopies("wrong", true, ["original"], null, async () => {}),
      /Account changed/,
    );
    assert.equal(requests.length, 4);
    const batch = Array.from({ length: 800 }, (_, i) => ({ ...jobs[0], id: String(i) }));
    const waiting = batch.slice(20).map(job => job.id);
    const status = mock.method(native, "status");
    Object.assign(native, { waitingUploads: async () => waiting });
    const polled = await readQueueBatch("isolated-account", batch);
    assert.equal(status.mock.callCount(), 20);
    assert.equal(polled[0].waitingFor, undefined);
    assert.equal(polled[799], batch[799]);
    const idle = await readQueueBatch("isolated-account", polled);
    assert.ok(idle.every((job, i) => job === polled[i]));
    waitingFor = "storage";
    const retrying = await readQueueBatch("isolated-account", idle);
    assert.equal(retrying[0].waitingFor, "storage");
    assert.equal(retrying[0].speed, 0);
    assert.equal(retrying[799], idle[799]);
    sourceUnavailable = true;
    waitingFor = undefined;
    const inaccessible = await readQueue(jobs[0]);
    assert.equal(inaccessible.status, "Failed");
    assert.equal(inaccessible.error, "Original unavailable");
    assert.equal(inaccessible.file.uri, one.uri);
    sourceUnavailable = false;
    assert.equal((await readQueue(inaccessible)).error, undefined);
    const originals = Array.from({ length: 1250 }, (_, i) => ({
      ...makeEntry(i + ".jpg", "image", null, 10 + i), uri: "content://shared/" + i,
    }));
    const ids = originals.map((_, i) => "intake-" + i);
    let finished = 0;
    Object.assign(native, {
      beginSelection: async (account: string, raw: string) => {
        assert.equal(account, "isolated-account");
        const rows = JSON.parse(raw);
        assert.equal(rows.length, 1250);
        assert.equal(rows[1249].source, originals[1249].uri);
        assert.equal(rows[1249].size, 1259);
        return JSON.stringify({ batch: "selection", ids });
      },
      finishSelection: async (account: string, batch: string) => {
        assert.equal(account, "isolated-account");
        assert.equal(batch, "selection");
        finished++;
      },
    });
    await enqueue("isolated-account", false, "Upload", originals, async () => {});
    assert.deepEqual(requests.slice(4).map(row => row.intakeId), ids);
    assert.equal(finished, 1);
    const backup = { ...originals[0], backupVersion: "gallery-item", backupWhileCharging: true };
    await enqueue("isolated-account", true, "Upload", [backup], async job => {
      assert.equal(job.waitingFor, "queue");
    });
    const request = requests[requests.length - 1];
    assert.equal(request.backupVersion, "gallery-item");
    assert.equal(request.requiresCharging, undefined);
    assert.equal(request.wifi, true);
  } finally {
    mock.restoreAll();
  }
});

test("a move with a lost response succeeds only when all selected files reached the destination", async () => {
  const loader = Module as unknown as { _load: (name: string, ...args: unknown[]) => unknown };
  const original = loader._load;
  let rows = [{ id: "file-a", parent_id: "folder" }, { id: "file-b", parent_id: "folder" }];
  mock.method(loader, "_load", function (this: unknown, name: string, ...args: unknown[]) {
    if (name === "./supabase") return { api: {
      rpc: async () => ({ error: { message: "Network request failed" } }),
      from: () => ({
        select() { return this; },
        in() { return this; },
        is: async () => ({ data: rows }),
      }),
    } };
    return original.call(this, name, ...args);
  });
  try {
    const { manage } = createRequire(__filename)("../src/services/library") as typeof import("../src/services/library");
    const move = { type: "move" as const, ids: ["file-a", "file-b"], parent: "folder" };
    await manage(move);
    rows = rows.slice(0, 1);
    await assert.rejects(manage(move), /Network request failed/);
  } finally {
    mock.restoreAll();
  }
});
