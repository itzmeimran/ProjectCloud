import test from "node:test";
import assert from "node:assert/strict";
import { makeEntry } from "../src/library/model";
import { mediaWindow, nextPhoto, pageSlots, shouldDismiss, shouldShowDetails, swipeStep, verticalGesture, videoLevel } from "../src/media/paging";

test("swipe navigation follows the mixed gallery order and excludes hidden items", () => {
  const image = makeEntry("photo", "image", null);
  const video = makeEntry("clip", "video", null);
  const items = [image, makeEntry("notes", "document", null), { ...image, trashed: true },
    video, { ...video, deletionPending: true }];
  assert.deepEqual(mediaWindow(items, video.id), [image, video]);
  assert.deepEqual(mediaWindow(items, "absent"), []);
});

test("short drags snap back, deliberate drags and quick flicks advance one page", () => {
  assert.equal(swipeStep(35, 0.05, 360), 0);
  assert.equal(swipeStep(-13, -1, 360), 0);
  assert.equal(swipeStep(-32, -0.8, 360), 1);
  assert.equal(swipeStep(36, -0.8, 360), 0);
  assert.equal(swipeStep(105, 0, 360), -1);
  assert.equal(swipeStep(-245, 0, 800), 1);
});

test("downward drags and flicks dismiss, short pulls and upward swipes stay open", () => {
  assert.equal(shouldDismiss(160, 0, 850), true);
  assert.equal(shouldDismiss(85, 0, 400), true);
  assert.equal(shouldDismiss(40, 0.8, 850), true);
  assert.equal(shouldDismiss(20, 1, 850), false);
  assert.equal(shouldDismiss(90, 0, 850), false);
  assert.equal(shouldDismiss(-200, -1, 850), false);
});

test("video sides adjust levels while center and photos retain dismissal", () => {
  assert.equal(verticalGesture(30, 360, true, 2, 80), "brightness");
  assert.equal(verticalGesture(330, 360, true, 2, -80), "volume");
  assert.equal(verticalGesture(180, 360, true, 2, 80), "dismiss");
  assert.equal(verticalGesture(180, 360, true, 2, -80), "details");
  assert.equal(verticalGesture(30, 360, false, 2, 80), "dismiss");
  assert.equal(verticalGesture(30, 360, true, 90, 30), undefined);
  assert.equal(verticalGesture(330, 360, true, 0, 5), undefined);
});

test("swiping up raises the level, down lowers it and brightness stays readable", () => {
  assert.equal(videoLevel("brightness", 0.5, -500, 800), 1);
  assert.equal(videoLevel("brightness", 0.5, 500, 800), 0.05);
  assert.equal(videoLevel("volume", 0.5, 500, 800), 0);
  assert.ok(Math.abs(videoLevel("volume", 0.5, -110, 800) - 0.75) < 0.001);
});

test("the visible photo keeps its slot from drag through navigation commit", () => {
  for (const count of [2, 3, 5]) {
    for (const step of [-1, 1]) {
      let index = 0;
      for (let i = 0; i < count * 2; i++) {
        const slot = i * step;
        const before = pageSlots(index, count, slot);
        const incoming = before.find(page => page.slot === slot + step)!;
        index = (index + count + step) % count;
        const after = pageSlots(index, count, slot + step);
        assert.deepEqual(after.find(page => page.active), { ...incoming, active: true });
      }
    }
  }
});

test("filmstrip jumps reuse the incoming slot and single photos have no neighbors", () => {
  assert.deepEqual(pageSlots(0, 1, 0), [{ slot: 0, index: 0, active: true }]);
  const jump = pageSlots(1, 6, -3, 5);
  assert.equal(jump[2].index, 5);
  assert.deepEqual(pageSlots(5, 6, -2)[1], { ...jump[2], active: true });
});

test("recycling the shared track leaves the incoming photo at the same pixel", () => {
  const width = 393.5;
  for (const slot of [-8, 0, 11]) {
    for (const step of [-1, 1]) {
      const before = pageSlots(0, 5, slot);
      const after = pageSlots((5 + step) % 5, 5, slot + step);
      const translation = -(slot + step) * width;
      const position = (pages: typeof before, index: number) =>
        pages[0].slot * width + index * width + translation;
      assert.equal(position(before, 1 + step), 0);
      assert.equal(position(after, 1), 0);
    }
  }
});

test("swipe up opens details across a photo and only in the video center", () => {
  for (const x of [20, 180, 340]) assert.equal(verticalGesture(x, 360, false, 3, -100), "details");
  assert.equal(verticalGesture(20, 360, true, 3, -100), "brightness");
  assert.equal(verticalGesture(340, 360, true, 3, -100), "volume");
  assert.equal(verticalGesture(180, 360, true, 100, -80), undefined);
  assert.equal(shouldShowDetails(-95, 0, 800), true);
  assert.equal(shouldShowDetails(-35, -0.9, 800), true);
  assert.equal(shouldShowDetails(-28, -1, 800), false);
  assert.equal(shouldShowDetails(-50, 0, 800), false);
  assert.equal(shouldShowDetails(100, 1, 800), false);
});

test("slideshows skip videos, wrap and require a second photo", () => {
  const files = [makeEntry("a", "image", null), makeEntry("clip", "video", null), makeEntry("b", "image", null)];
  assert.equal(nextPhoto(files, 0), 2);
  assert.equal(nextPhoto(files, 2), 0);
  assert.equal(nextPhoto(files.slice(0, 2), 0), -1);
});
