import test from "node:test";
import assert from "node:assert/strict";
import { transferInsights } from "../src/library/transferInsights";
import type { Transfer } from "../src/services/workspace";
test("upload history uses calendar days and a median including queue time", () => {
  const now = new Date(2026, 11, 24, 12);
  function job(days: number, size: number, change: Partial<Transfer> = {}) {
    const t = new Date(now);
    t.setDate(t.getDate() - days);
    return {
      direction: "Upload",
      status: "Complete",
      file: { size },
      finishedAt: +t,
      queuedAt: +t - 2000,
      ...change,
    } as Transfer;
  }
  const rows = [
    job(0, 100),
    job(6, 200),
    job(29, 300),
    job(30, 400),
    job(0, 400, { direction: "Download" }),
    job(0, 100, { alreadyBackedUp: true }),
    job(0, 300, { status: "Paused" }),
  ];
  assert.deepEqual(transferInsights(rows, now), {
    totals: [100, 300, 600],
    rate: 100,
  });
  assert.equal(transferInsights(rows.slice(0, 2), now).rate, 0);
});
