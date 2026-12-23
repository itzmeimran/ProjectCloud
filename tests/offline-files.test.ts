import assert from "node:assert/strict";
import test from "node:test";
import { makeEntry } from "../src/library/model";
import { readableDownloads } from "../src/library/offlineFiles";
import type { Transfer } from "../src/services/workspace";

function download(id: string, finishedAt: number): Transfer {
  return { id, finishedAt, status: "Complete", direction: "Download", progress: 100,
    file: { ...makeEntry("Report.pdf", "document", null), id: "report", owner: "me" } };
}

test("offline index prefers the newest readable copy and skips missing files", async () => {
  const jobs = [download("old", 1), download("new", 3), download("valid", 2)];
  const attempts: string[] = [];
  const copies = await readableDownloads("me", jobs, async (owner, job, file) => {
    assert.equal(owner, "me");
    assert.equal(file, "report");
    attempts.push(job);
    if (job === "new") throw Error("Missing");
    return "content://media/" + job;
  }, new AbortController().signal);
  assert.deepEqual(attempts, ["new", "valid"]);
  assert.equal(copies.length, 1);
  assert.equal(copies[0].file.uri, "content://media/valid");
  assert.equal(copies[0].savedAt, 2);
});

test("offline index excludes other accounts, shared originals, uploads and partial downloads", async () => {
  const job = download("one", 1);
  let calls = 0;
  const copies = await readableDownloads("me", [
    { ...job, file: { ...job.file, owner: "other" } },
    { ...job, file: { ...job.file, shared: "with" } },
    { ...job, direction: "Upload" }, { ...job, status: "Running" },
  ], async () => { calls++; return "file:///invalid"; }, new AbortController().signal);
  assert.equal(calls, 0);
  assert.deepEqual(copies, []);
});
