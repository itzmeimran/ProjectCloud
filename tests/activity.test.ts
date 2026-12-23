import test from "node:test";
import assert from "node:assert/strict";
import { activityDay, activityDescription, activitySections, startOfWeekWindow, unreadSections, visibleAlerts } from "../src/services/activity";
import type { Transfer } from "../src/services/workspace";

const now = new Date(2026, 0, 3, 15, 30);
const start = new Date(2025, 11, 28).getTime();
const notice = (id: string, createdAt?: number) => ({ id, text: id, createdAt, read: false });

test("muted inbox categories stay out of unread counts without deleting alerts", () => {
  const items = ["Shared access updated", "Storage quota exceeded", "Account update"].map(text => ({
    id: text, text, createdAt: +now, read: false,
  }));
  assert.deepEqual(visibleAlerts(items, { "Sharing notifications": false }), items.slice(1));
  assert.deepEqual(visibleAlerts(items, { "Storage alerts": false }), [items[0], items[2]]);
  const shown = visibleAlerts(items, { "Sharing notifications": false, "Storage alerts": false });
  assert.deepEqual(unreadSections(activitySections(shown, [], now))[0].data, [items[2]]);
  assert.deepEqual(visibleAlerts(items, {}), items);
});

test("unread filter keeps date order, drops read-only groups and preserves the full inbox", () => {
  const days = activitySections([
    notice("new", +now), { ...notice("seen", +now - 1000), read: true },
    { ...notice("yesterday", +now - 86400000), read: true }, notice("earlier", start),
  ], [], now);
  const unread = unreadSections(days);
  assert.deepEqual(unread.map(day => day.data.map(n => n.id)), [["new"], ["earlier"]]);
  assert.equal(days[0].data.length, 2);
  assert.equal(activityDay(+now, now), "Today");
  assert.equal(activityDay(new Date(2026, 0, 2, 23, 59).getTime(), now), "Yesterday");
  assert.deepEqual(unreadSections([days[1]]), []);
});

test("notification categories preserve full filenames and unrecognized messages", () => {
  assert.deepEqual(activityDescription("Download failed · Shared · report.pdf"),
    { kind: "failure", title: "Download failed", detail: "Shared · report.pdf" });
  assert.equal(activityDescription("Upload complete · holiday.jpg").kind, "upload");
  assert.equal(activityDescription("Storage is full.").kind, "storage");
  assert.equal(activityDescription("Shared access expired").kind, "sharing");
  assert.equal(activityDescription("New alert").detail, "New alert");
});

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
