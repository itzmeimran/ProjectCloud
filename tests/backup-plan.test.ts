import assert from "node:assert/strict";
import test from "node:test";
import { confirmedBackups, backupKey, backupVersion, fairIntake, knownBackups } from "../src/library/backupPlan";
import { makeEntry } from "../src/library/model";
import type { Transfer } from "../src/services/workspace";

test("Manual mixed intake starts a photo before staging a run of videos and retains folder dependencies", () => {
  const dir = makeEntry("DCIM", "folder", null);
  const clip = makeEntry("A.mp4", "video", dir.id);
  const second = makeEntry("B.mp4", "video", dir.id);
  const image = makeEntry("A.jpg", "image", dir.id);
  assert.deepEqual(fairIntake([dir, clip, second, image]), [dir, image, clip, second]);
});

test("Cloud absence, revision changes, cancellations and interrupted lookups", () => {
  const item = { uri: "content://media/external/images/media/5", id: "5", mime: "image/jpeg",
    size: 10, modified: 20, revision: 101, name: "A.jpg" };
  const version = backupVersion(item);
  const key = backupKey(item.uri, version);
  const job: Transfer = { direction: "Upload", id: "job", status: "Complete", progress: 100,
    file: { ...makeEntry(item.name, "image", null), uri: item.uri, backupVersion: version } };
  assert.equal(knownBackups([job]).has(key), true);
  assert.equal(knownBackups([job], new Set()).has(key), false);
  const known = knownBackups([job], new Set([job.file.id]));
  assert.ok(known.has(key));
  assert.ok(!known.has(backupKey(item.uri, backupVersion({ ...item, revision: 102 }))));
  assert.ok(!known.has(backupKey(item.uri + "0", version)));
  for (const status of ["Cancelled", "Failed", "Paused", "Running", "Cancelling"] as const) {
    assert.ok(knownBackups([{ ...job, status }], new Set()).has(key));
  }
});

test("backup checks only distinct completed versions and discards interrupted batches", async () => {
  const jobs = Array.from({ length: 2001 }, (_, i): Transfer => ({
    direction: "Upload", id: String(i), status: "Complete", progress: 100,
    file: { ...makeEntry("file.jpg", "image", null), id: String(i), owner: "alice",
      uri: "content://photos/" + i, backupVersion: "rev1" },
  }));
  jobs.push(jobs[0], { ...jobs[0], status:"Running", file:{...jobs[0].file,id:"active"} },
    { ...jobs[0], file:{...jobs[0].file,owner:"bob",id:"foreign"} });
  const lengths: number[] = [];
  const confirmed = await confirmedBackups(jobs, "alice", () => true, async ids => {
    lengths.push(ids.length);
    return [ids[0]];
  });
  assert.deepEqual(lengths, [2000, 1]);
  assert.equal(confirmed?.size, 1999);
  assert.equal(confirmed?.has("2000"), false);
  const partial = await confirmedBackups(jobs, "alice", () => true, async ids =>
    ids.length === 1 ? undefined : ["0"]);
  assert.equal(partial, undefined);
  assert.equal(knownBackups(jobs, partial).size, 2001);
  let active = true;
  assert.equal(await confirmedBackups(jobs, "alice", () => active, async () => {
    active = false;
    return [];
  }), undefined);
});
