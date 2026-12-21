import test from "node:test";
import assert from "node:assert/strict";
import { makeEntry } from "../src/library/model";
import { uploadProgress, uploadSession, uploadTime } from "../src/library/uploadProgress";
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

test("failed, paused and cancelled files stay in the denominator through a retry", () => {
  const jobs = [upload(1), upload(2, { status: "Failed" }),
    upload(3, { status: "Paused" }), upload(4, { status: "Cancelled" })];
  assert.equal(uploadProgress(jobs).details, "1 paused · 1 failed · 1 cancelled");
  for (const status of ["Running", "Complete"] as const) {
    jobs[1] = { ...jobs[1], status };
    const result = uploadProgress(jobs);
    assert.equal(result.total, 4);
    assert.equal(result.completed, status === "Complete" ? 2 : 1);
  }
});
