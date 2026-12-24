import test from "node:test";
import assert from "node:assert/strict";
import { failedJobs, reconcile } from "../src/library/failedTransfers";
import { applyBatchChanges } from "../src/library/uploadProgress";
import { makeEntry } from "../src/library/model";
import type { Transfer } from "../src/services/workspace";

function failed(id: number): Transfer {
  return {
    id: String(id),
    direction: "Upload",
    status: "Failed",
    generation: 2,
    progress: 0,
    finishedAt: id,
    file: {
      ...makeEntry(id + ".jpg", "image", "old-folder", 100),
      id: "version-" + id,
      uri: "content://provider/" + id,
    },
  };
}
const inspect = async (j: Transfer) => ({ missing: false, space: false, digest: "hash-" + j.id });

test("444 failures use one ordered batch without exposing phone URIs", async () => {
  const jobs = Array.from({ length: 444 }, (_, i) => failed(i));
  let calls = 0;
  const rows = await reconcile(jobs, new AbortController().signal, inspect, async (items) => {
    calls++;
    assert.equal(items.length, 444);
    assert.deepEqual(items[20], {
      version: "version-20",
      parent: "old-folder",
      name: "20.jpg",
      digest: "hash-20",
    });
    return items.map((_, i) => (i < 441 ? "resolved" : ["destination", "conflict", "retry"][i - 441]));
  });
  assert.equal(calls, 1);
  assert.deepEqual(
    rows.map((f) => [f.job.id, f.reason]),
    [
      ["441", "destination"],
      ["442", "conflict"],
      ["443", "retry"],
    ],
  );
});

test("a stale dismissal cannot hide a later failed attempt and cancelled jobs stay out", () => {
  const rows = failedJobs([failed(1), failed(2), { ...failed(3), status: "Cancelled" }, failed(4)], {
    "1": 2,
    "2": 1,
  });
  assert.deepEqual(
    rows.map((j) => j.id),
    ["4", "2"],
  );
  const [retried, unchanged] = applyBatchChanges(rows, {
    "4": { generation: 3, state: "running" },
    "2": { generation: 2, state: "running" },
  });
  assert.equal(retried.status, "Running");
  assert.equal(retried.finishedAt, undefined);
  assert.equal(retried.waitingFor, "queue");
  assert.equal(unchanged, rows[1]);
});

test("missing originals, low space and unreadable jobs are not eligible for bulk retry", async () => {
  const rows = await reconcile(
    [failed(1), failed(2), failed(3), failed(4), { ...failed(5), direction: "Download" }],
    new AbortController().signal,
    async (j) => {
      if (j.id === "3") throw Error("unavailable");
      return { missing: true, space: j.id === "2" };
    },
    async (items) => {
      assert.equal(items.length, 4);
      return ["retry", "retry", "retry", "resolved"];
    },
  );
  assert.deepEqual(
    rows.map((f) => f.reason),
    ["locate", "space", "unknown", "retry"],
  );
});

test("large queues split at 500 and partial or aborted checks cannot mark files resolved", async () => {
  const jobs = Array.from({ length: 501 }, (_, i) => failed(i));
  const controller = new AbortController();
  const batches: number[] = [];
  await assert.rejects(
    reconcile(jobs, controller.signal, inspect, async (items) => {
      batches.push(items.length);
      return items.length === 500 ? items.map(() => "resolved") : [];
    }),
    /Incomplete/,
  );
  assert.deepEqual(batches, [500, 1]);
  controller.abort();
  await assert.rejects(
    reconcile(jobs, controller.signal, inspect, async () => assert.fail()),
    /Stopped/,
  );
});
