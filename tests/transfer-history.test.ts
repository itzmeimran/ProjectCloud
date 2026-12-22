import test from "node:test";
import assert from "node:assert/strict";
import { makeEntry } from "../src/library/model";
import { transferRows, transferTime } from "../src/library/transferHistory";
import type { Transfer } from "../src/services/workspace";

const first = new Date(2022, 11, 22, 23, 59).getTime();
const second = new Date(2022, 11, 23, 0, 1).getTime();
function transfer(id: string, changes: Partial<Transfer> = {}): Transfer {
  return { id, file: makeEntry(id, "image", null), progress: 100, status: "Complete",
    direction: "Upload", uploadedAt: first, ...changes };
}

test("history uses local transfer days and keeps unknown dates last", () => {
  const jobs = [transfer("missing", { direction: "Download" }), transfer("verified", { finishedAt: second }),
    transfer("sent", { status: "Running", verifying: true }), transfer("later", { uploadedAt: second })];
  const rows = transferRows(jobs, [], true, 3);
  assert.deepEqual(rows.flatMap(row => "day" in row ? [[row.day, row.count]] : []),
    [["23 December 2022", 1], ["22 December 2022", 2], ["Date unavailable", 1]]);
  assert.equal(transferTime(transfer("failed", { status: "Failed", finishedAt: second })), second);
  assert.equal(transferTime(transfer("download", { direction: "Download", finishedAt: second })), second);
});

test("collapsed folders contribute their files once and expand independently per day", () => {
  const group = { id: "trip", name: "Trip" };
  const jobs = [transfer("one", { group }), transfer("two", { group, uploadedAt: second }),
    transfer("folder", { group, file: makeEntry("Trip", "folder", null) })];
  const rows = transferRows(jobs, ["22 December 2022:trip"], true, 3);
  assert.deepEqual(rows.flatMap(row => "day" in row ? [row.count] : []), [1, 1]);
  assert.deepEqual(rows.flatMap(row => "media" in row ? row.media.map(job => job.id) : []), ["one"]);
});

test("history packs photos into bounded rows, active transfers keep individual controls", () => {
  const jobs = Array.from({ length: 8 }, (_, i) => transfer(String(i)));
  jobs.push(transfer("doc", { file: makeEntry("Doc.pdf", "document", null) }));
  const rows = transferRows(jobs, [], true, 3);
  assert.deepEqual(rows.flatMap(row => "media" in row ? [row.media.length] : []), [3, 3, 2]);
  assert.equal(rows.filter(row => "job" in row).length, 1);
  assert.equal(transferRows(jobs, [], false, 3).filter(row => "job" in row).length, 9);
});
