import test from "node:test";
import assert from "node:assert/strict";
import { activitySections, startOfWeekWindow } from "../src/services/activity";
import type { Transfer } from "../src/services/workspace";

const now = new Date(2026, 0, 3, 15, 30);
const start = new Date(2025, 11, 28).getTime();
const notice = (id: string, createdAt?: number) => ({ id, text: id, createdAt, read: false });

test("includes today and the previous six local days in descending order", () => {
  assert.equal(startOfWeekWindow(now), start);
  const sections = activitySections([
    notice("old", start - 1), notice("earliest", start), notice("morning", +now - 3600000),
    notice("now", +now), notice("future", +now + 1), notice("bad", NaN),
  ], [], now);
  assert.deepEqual(sections.map(day => [day.title, day.data.map(n => n.id)]), [
    ["3 January 2026", ["now", "morning"]], ["28 December 2025", ["earliest"]],
  ]);
});

test("empty and undated history never invent activity for today", () => {
  assert.deepEqual(activitySections([], [], now), []);
  assert.deepEqual(activitySections([notice("unknown"), notice("old", start - 1)], [], now), []);
});

test("older notices inherit dates only from the matching transfer attempt", () => {
  const jobs = [
    { id: "x", generation: 2, status: "Complete", uploadedAt: start },
    { id: "y", status: "Failed", finishedAt: +now },
  ] as Transfer[];
  const days = activitySections(["x:1:complete","x:2:complete","y:1:failed","y:1:complete"].map(id => notice(id)), jobs, now);
  assert.deepEqual(days.flatMap(day => day.data.map(n => n.id)), ["y:1:failed", "x:2:complete"]);
});
