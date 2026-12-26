import test from "node:test";
import assert from "node:assert/strict";
import { memories, relativeGroup, selectRange, timelineRange, fraction, timelineDate } from "../src/library/galleryTimeline";
import { makeEntry } from "../src/library/model";

test("the handle stays above the add button and reaches both ends of the loaded gallery", () => {
  const { travel, scroll } = timelineRange(800, 4000);
  assert.equal(travel + 12 + 52, 720);
  assert.equal(fraction(-60, scroll), 0);
  assert.equal(fraction(1600, scroll) * travel, travel / 2);
  assert.equal(fraction(travel + 30, travel) * scroll, 3200);
  assert.equal(timelineRange(800, 500).scroll, 0);
  assert.equal(fraction(0, 0), 0);
});

test("the timeline follows capture dates and recent access without inventing dates", () => {
  const file = makeEntry("photo", "image", null);
  file.created = new Date(2024, 6, 1).getTime();
  assert.match(timelineDate(file, false), /2024/);
  file.capturedAt = NaN;
  assert.match(timelineDate(file, false), /2024/);
  assert.equal(memories([file], new Date(2026, 6, 1)).length, 0);
  file.capturedAt = new Date(2019, 4, 9).getTime();
  file.accessed = new Date(2026, 9, 12).getTime();
  assert.match(timelineDate(file, false), /2019/);
  assert.match(timelineDate(file, true), /2026/);
  assert.equal(timelineDate(undefined, true), "");
});

test("relative calendar groups and memories cross year boundaries", () => {
  const today = new Date(2026, 0, 1);
  assert.equal(relativeGroup(new Date(2025, 11, 31).getTime(), "Day", "December", today), "Yesterday");
  assert.equal(relativeGroup(today.getTime(), "Month", "January", today), "Today");
  assert.equal(relativeGroup(today.getTime(), "Year", "2026", today), "2026");
  const photo = { ...makeEntry("past", "image", null), capturedAt: new Date(2024, 0, 3).getTime() };
  assert.deepEqual(memories([photo, { ...photo, trashed: true }, { ...photo, capturedAt: today.getTime() }], today), [photo]);
});

test("dragging a selection in either direction preserves unrelated items", () => {
  const files = ["a", "b", "c"].map(id => ({ ...makeEntry(id, "image", null), id }));
  assert.deepEqual(selectRange(files, ["other"], "c", "a"), ["other", "a", "b", "c"]);
  assert.deepEqual(selectRange(files, ["a", "b", "c"], "a", "b"), ["c"]);
});
