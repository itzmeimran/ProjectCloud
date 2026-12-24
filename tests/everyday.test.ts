import test from "node:test";
import assert from "node:assert/strict";
import { makeEntry } from "../src/library/model";
import { reviewPairs, recordUsage } from "../src/library/storageInsights";
import { historyTotals } from "../src/library/transferHistory";
import { limits, outside } from "../src/library/transferLimits";
import type { Transfer } from "../src/services/workspace";
const a = { ...makeEntry("a.jpg", "image", null, 500), capturedAt: 1000 };
const b = { ...a, id: "b", name: "renamed.jpg", capturedAt: 4000 };
test("content groups count only extra active copies, excluding trash", () => {
  const files = [a, b, { ...b, id: "x", trashed: true }];
  assert.equal(reviewPairs(files).savings, 0);
  assert.equal(reviewPairs(files, [[a.id, b.id, "x"]]).savings, 500);
  assert.equal(reviewPairs(files, []).copies.length, 0);
});
test("burst candidates respect folder, size and three second boundaries", () => {
  assert.equal(reviewPairs([a, b]).bursts.length, 1);
  for (const patch of [{ parent: "elsewhere" }, { size: 200 }, { capturedAt: 4001 }])
    assert.equal(reviewPairs([a, { ...b, ...patch }]).bursts.length, 0);
});
test("growth samples replace today's point and bound history", () => {
  const points = Array.from({ length: 30 }, (_, i) => ({ day: String(i), bytes: i }));
  assert.equal(recordUsage(points, "29", 200).at(-1)?.bytes, 200);
  assert.equal(recordUsage(points, "30", 200)[0].day, "1");
});
test("schedule accepts midnight crossing and defaults to unrestricted", () => {
  assert.equal(limits({}).rate, 0);
  assert.equal(limits({ rate256000: true }).rate, 256000);
  for (let hour = 0; hour < 24; hour++) {
    assert.equal(outside({}, hour), false);
    assert.equal(outside({ window1: true }, hour), hour >= 6 && hour < 22);
    assert.equal(outside({ window3: true }, hour), hour < 9 || hour >= 17);
  }
});
test("calendar totals exclude skips, future timestamps and failed transfers", () => {
  const now = new Date(2026, 11, 23, 15);
  const job: Transfer = {
    file: a,
    id: "one",
    direction: "Upload",
    status: "Complete",
    progress: 100,
    uploadedAt: now.getTime(),
  };
  const result = historyTotals(
    [
      job,
      { ...job, uploadedAt: new Date(2026, 11, 17, 0).getTime() },
      { ...job, uploadedAt: new Date(2026, 11, 16, 23).getTime() },
      { ...job, alreadyBackedUp: true },
      { ...job, status: "Failed" },
      { ...job, uploadedAt: now.getTime() + 1 },
    ],
    now,
  );
  assert.deepEqual(result, { day: { count: 1, bytes: 500 }, seven: { count: 2, bytes: 1000 }, thirty: { count: 3, bytes: 1500 } });
});
