import test from "node:test";
import assert from "node:assert/strict";
import { makeEntry } from "../src/library/model";
import { applyBatchChanges, currentUploads, uploadBatches, uploadProgress, uploadSession, uploadTime } from "../src/library/uploadProgress";
import type { Transfer } from "../src/services/workspace";

test("upload labels advance at the next second, minute, hour or day", () => {
  const sent = 1700000000000;
  const at = (elapsed: number) => uploadTime(sent, sent + elapsed);
  assert.deepEqual(uploadTime(undefined, sent), { label: "Uploaded" });
  assert.equal(at(-500).label, "Uploaded just now");
  assert.equal(at(1000).label, "Uploaded 1 sec ago");
  assert.deepEqual(at(59999), { label: "Uploaded 59 sec ago", refreshIn: 1 });
  assert.deepEqual(at(60000), { label: "Uploaded 1 min ago", refreshIn: 60000 });
  assert.equal(at(3599999).label, "Uploaded 59 mins ago");
  assert.equal(at(3600000).label, "Uploaded 1 hour ago");
  assert.deepEqual(at(86399999), { label: "Uploaded 23 hours ago", refreshIn: 1 });
  assert.equal(at(86400000).label, "Uploaded 1 day ago");
  assert.equal(at(172800000).label, "Uploaded 2 days ago");
});

function upload(id: number, changes: Partial<Transfer> = {}): Transfer {
  return {
    id: String(id),
    session: "batch:200",
    direction: "Upload",
    file: makeEntry(id + ".jpg", "image", null, 1024),
    status: "Complete",
    progress: 100,
    ...changes,
  };
}

test("Home shows the newest sending file, then blocked, queued or verifying uploads", () => {
  const running = { status: "Running" } as const;
  const recent = upload(1, running);
  const queued = upload(2, { ...running, waitingFor: "queue" });
  const blocked = upload(3, { ...running, waitingFor: "wifi" });
  const verifying = upload(4, { ...running, verifying: true });
  assert.deepEqual(currentUploads([queued, blocked, recent, upload(5, running)]), { latest: recent, count: 4 });
  assert.deepEqual(currentUploads([queued, blocked]), { latest: blocked, count: 2 });
  assert.deepEqual(currentUploads([verifying, queued]), { latest: queued, count: 2 });
  assert.deepEqual(currentUploads([verifying]), { latest: verifying, count: 1 });
  assert.deepEqual(currentUploads([upload(6), upload(7, { ...running, direction: "Download" }),
    upload(8, { ...running, file: makeEntry("Photos", "folder", null) }),
    upload(9, { status: "Paused" }), upload(10, { status: "Failed" }),
    upload(11, { status: "Cancelling" }), upload(12, { status: "Cancelled" })]), { latest: undefined, count: 0 });
});

test("the 800-file count excludes history, downloads, folders and unverified bytes", () => {
  const jobs = Array.from({ length: 800 }, (_, i) =>
    upload(i, i < 168 ? {} : {
      status: "Running",
      verifying: i < 172,
      waitingFor: i >= 192 ? "queue" : undefined,
    }));
  jobs.push(upload(800, { session: "older:100" }), upload(801, { direction: "Download" }),
    upload(802, { file: makeEntry("Photos", "folder", null) }));
  const result = uploadProgress(jobs);
  assert.equal(result.total, 800);
  assert.equal(result.completed, 168);
  assert.equal(result.details, "20 uploading · 4 verifying · 608 queued");
  assert.equal(uploadSession(jobs, "extra"), "batch:200");
});

test("a stalled photo batch distinguishes storage retries from the waiting queue", () => {
  const jobs = Array.from({ length: 774 }, (_, i) =>
    upload(i, { status: "Running", waitingFor: i < 4 ? "storage" : "queue" }));
  assert.equal(uploadProgress(jobs).details, "770 queued · 4 retrying");
});

test("batch controls isolate legacy uploads, manual selections and protected jobs", () => {
  const legacy = Array.from({ length: 901 }, (_, i) => upload(i, { status: "Running", waitingFor: "queue" }));
  const manual = [902, 903].map(id => upload(id, { status: "Running", selection: "new" }));
  const jobs = [...legacy, ...manual, upload(904, { status: "Paused" }), upload(905),
    upload(906, { status: "Running", verifying: true }), upload(907, { status: "Running", direction: "Download" })];
  const [old, added] = uploadBatches(jobs);
  assert.equal(old.running.length, 901);
  assert.equal(old.rows.length, 902);
  assert.deepEqual(added.rows, manual);
  const paused = applyBatchChanges(jobs, Object.fromEntries(old.running.map(job =>
    [job.id, { state: "paused", generation: 2 }])));
  const batch = uploadBatches(paused)[0];
  assert.equal(batch.paused.length, 901);
  assert.equal(batch.running.length, 0);
  assert.equal(batch.paused.some(job => job.id === "904"), false);
  const resumed = applyBatchChanges(paused, { "0": { state: "running", generation: 3 } });
  assert.equal(resumed[0].waitingFor, "queue");
  const stale = applyBatchChanges(resumed, { "0": { state: "cancelled", generation: 2 } });
  assert.equal(stale[0], resumed[0]);
  const cancelled = applyBatchChanges(paused, Object.fromEntries(batch.rows.map(job =>
    [job.id, { state: "cancelled", generation: 3 }])));
  assert.equal(cancelled.filter(job => job.status === "Cancelled").length, 902);
  assert.deepEqual(uploadBatches(cancelled)[0].rows, manual);
});

test("the last verification keeps the summary active until all files complete", () => {
  const jobs = [upload(1), upload(2, { status: "Running", verifying: true })];
  const result = uploadProgress(jobs);
  assert.equal(result.completed, 1);
  assert.equal(result.active, true);
  assert.equal(result.details, "1 verifying");
  jobs[1] = upload(2);
  jobs.unshift(upload(3, { session: "older:100" }));
  const final = uploadProgress(jobs);
  assert.equal(final.active, false);
  assert.equal(final.completed, 2);
  assert.equal(final.total, 2);
  assert.notEqual(uploadSession(jobs, "next"), "batch:200");
});

test("failed and paused files stay in the denominator, cancelled and skipped files do not", () => {
  const jobs = [upload(1), upload(2, { status: "Failed" }),
    upload(3, { status: "Paused" }), upload(4, { status: "Cancelled" }), upload(5, { alreadyBackedUp: true })];
  assert.equal(uploadProgress(jobs).details, "1 paused · 1 failed");
  for (const status of ["Running", "Complete"] as const) {
    jobs[1] = { ...jobs[1], status };
    const result = uploadProgress(jobs);
    assert.equal(result.total, 3);
    assert.equal(result.completed, status === "Complete" ? 2 : 1);
  }
});

test("restored completions count once per cloud version without merging live jobs", () => {
  const first = upload(1);
  const restored = upload(2, { file: { ...first.file } });
  const live = upload(3, { file: first.file, status: "Running", verifying: true });
  const other = upload(4, { file: { ...first.file, id: "different" } });
  const jobs = [first, restored, live, other];
  const result = uploadProgress(jobs);
  assert.deepEqual(result.batch, [first, live, other]);
  assert.equal(result.completedBytes, 2048);
  assert.equal(result.completed, 2);
  assert.equal(result.total, 3);
  assert.equal(result.details, "1 verifying");
  assert.equal(jobs.length, 4);
});
