import assert from "node:assert/strict";
import test from "node:test";
import { endOfLocalDay, formatDate } from "../src/dates";

test("full dates use the same short English month on every device", () => {
  assert.equal(formatDate(new Date(2026, 11, 24)), "24 Dec 2026");
  assert.equal(formatDate(new Date(2026, 8, 5).getTime()), "5 Sep 2026");
  assert.equal(formatDate("invalid"), "Date unavailable");
});

test("expiry stays on the chosen day across UTC offsets and daylight saving changes", () => {
  for (const day of [new Date(2026, 2, 8), new Date(2026, 10, 1), new Date(2026, 11, 31), new Date(2028, 1, 29)]) {
    const expiry = endOfLocalDay(day.getTime());
    assert.equal(formatDate(expiry), formatDate(day));
    assert.equal(Date.parse(expiry) + 1, new Date(day.getFullYear(), day.getMonth(), day.getDate() + 1).getTime());
  }
});
