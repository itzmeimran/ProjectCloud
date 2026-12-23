import assert from "node:assert/strict";
import test from "node:test";
import { backupKey, backupVersion, fairIntake, knownBackups } from "../src/library/backupPlan";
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
