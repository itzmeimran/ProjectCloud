import test from "node:test";
import assert from "node:assert/strict";
import { makeEntry } from "../src/library/model";
import { recoveryMatches } from "../src/library/uploadRecovery";
import type { Transfer } from "../src/services/workspace";

function original(i: number): Transfer {
  return {
    id: "job-" + i, direction: "Upload", status: "Failed", generation: 3, progress: 0,
    file: { ...makeEntry(i + ".jpg", "image", "destination", 50 + i), owner: "owner",
      uri: "content://provider/document/images%3A" + i },
  };
}

test("1,250 originals, 444 failed, then restart and repeat the same selection", () => {
  const jobs = Array.from({ length: 1250 }, (_, i) => original(i));
  for (const job of jobs.slice(444)) job.status = "Complete";
  const files = jobs.map(({ file }, i) => ({ ...file, uri: "content://shared/" + i })).reverse();
  const matches = recoveryMatches(jobs, files, "owner");
  assert.deepEqual(matches.map(m => m.job.id), jobs.slice(0, 444).map(j => j.id));
  assert.equal(new Set(matches.map(m => m.file.uri)).size, 444);
  for (const { job } of matches) job.status = "Running";
  assert.equal(recoveryMatches(JSON.parse(JSON.stringify(jobs)), files, "owner").length, 0);
  assert.equal(jobs.filter(j => j.status === "Complete").length, 806);
});

test("folder IDs match document IDs, ambiguous or changed originals stay failed", () => {
  const job = original(1);
  const tree = { ...job.file, uri: "content://provider/tree/images/document/images%3A1" };
  const moved = { ...job.file, uri: "content://another/file" };
  const match = (files = [tree], jobs = [job]) => recoveryMatches(jobs, files, "owner");
  assert.equal(match([tree, tree])[0].exact, true);
  assert.equal(match([moved])[0].exact, false);
  assert.equal(match([moved, { ...moved, uri: "content://another/other" }]).length, 0);
  assert.equal(match([{ ...tree, size: 52 }]).length, 0);
  assert.equal(match([{ ...tree, name: "other.jpg" }]).length, 0);
  assert.equal(match([tree], [job, { ...job, id: "other" }]).length, 0);
  assert.equal(match([tree], [job, { ...job, status: "Complete", id: "other" }]).length, 0);
  assert.equal(match([moved], [{ ...job, file: { ...job.file, size: 0 } }]).length, 0);
  assert.equal(recoveryMatches([job], [tree], "other").length, 0);
  for (const state of ["Cancelled", "Complete", "Running", "Paused", "Cancelling"] as const)
    assert.equal(match([tree], [{ ...job, status: state }]).length, 0);
  for (const patch of [{ direction: "Download" } as const, { hasSnapshot: true }, { verifying: true }])
    assert.equal(match([tree], [{ ...job, ...patch }]).length, 0);
});
