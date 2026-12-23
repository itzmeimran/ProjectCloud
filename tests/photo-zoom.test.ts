import test from "node:test";
import assert from "node:assert/strict";
import { doubleTapView, initialView, nearbyTaps } from "../src/media/photoZoom";

const frame = { width: 400, height: 800 };
test("double tap keeps the touched image point under the finger", () => {
  const tap = { x: 320, y: 180 };
  const { scale, offset } = doubleTapView(1, tap, frame, frame);
  assert.equal(scale, 2);
  assert.equal((tap.x - 200) * scale + offset.x, tap.x - 200);
  assert.equal((tap.y - 400) * scale + offset.y, tap.y - 400);
});

test("zoom respects letterboxing and double tapping after pinch resets the image", () => {
  const landscape = { width: 1600, height: 900 };
  const tap = { x: 20, y: 320 };
  assert.deepEqual(doubleTapView(1, tap, frame, landscape).offset, { x: 180, y: 0 });
  for (const scale of [1.2, 2, 5]) assert.deepEqual(doubleTapView(scale, tap, frame, landscape), initialView);
});

test("only nearby taps form a double tap", () => {
  const first = { x: 123, y: 456 };
  assert.ok(nearbyTaps(first, { x: 130, y: 450 }));
  assert.equal(nearbyTaps(first, { x: 240, y: 450 }), false);
});
