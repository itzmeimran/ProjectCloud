import test from "node:test";
import assert from "node:assert/strict";
import { clock, seekTime, timeAt } from "../src/media/videoTime";

test("dragging uses the whole track and clamps outside either edge", () => {
  assert.equal(timeAt(75, 300, 120), 30);
  assert.equal(timeAt(-10, 300, 120), 0);
  assert.equal(timeAt(400, 300, 120), 120);
  assert.equal(timeAt(1, 0, 120), 0);
});

test("ten second skips stay inside the clip", () => {
  assert.equal(seekTime(3 - 10, 60), 0);
  assert.equal(seekTime(55 + 10, 60), 60);
  assert.equal(seekTime(25 + 10, 60), 35);
  assert.equal(seekTime(10, Infinity), 0);
});

test("timeline formats hours and unavailable times", () => {
  assert.equal(clock(65.3), "1:05");
  assert.equal(clock(3601), "1:00:01");
  assert.equal(clock(NaN), "0:00");
});
