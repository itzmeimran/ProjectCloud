import { attachVideo, closeVideo, detachVideo, minimizeVideo, useVideoSession } from "../src/media/videoState";
import type { VideoPlayer } from "expo-video";
import { makeEntry } from "../src/library/model";
import test from "node:test";
import assert from "node:assert/strict";
import { floatingBounds, floatingPosition } from "../src/media/floatingBounds";

test("mini-player avoids the status bar, cutouts and bottom actions", () => {
  for (const [width, height] of [[390, 740], [844, 330], [1024, 900]]) {
    const { bounds, w, h } = floatingBounds(width, height, 32, 20, 15);
    assert.ok(bounds.top >= 32 && bounds.left >= 20);
    assert.ok(bounds.right + w <= width - 15);
    assert.ok(bounds.bottom + h <= height - 80);
    assert.ok(Math.abs(w / h - 16 / 9) < 1e-10);
  }
});

test("dragging clamps to the screen and release snaps to the closest corner", () => {
  const b = { left: 12, top: 48, right: 180, bottom: 580 };
  assert.deepEqual(floatingPosition(-10, 999, b), { x: 12, y: 580 });
  assert.deepEqual(floatingPosition(50, 100, b, true), { x: 12, y: 48 });
  assert.deepEqual(floatingPosition(130, 400, b, true), { x: 180, y: 580 });
});

test("minimize, browse and expand retain the same paused or playing session", () => {
  const clip = makeEntry("clip", "video", null);
  const list = [clip, makeEntry("photo", "image", null)];
  let paused = 0;
  const player = { currentTime: 73, pause: () => paused++ } as unknown as VideoPlayer;
  attachVideo(clip, "owner");
  useVideoSession.setState({ player });
  minimizeVideo(clip, list, () => detachVideo(clip.id));
  assert.equal(useVideoSession.getState().floating, true);
  assert.equal(useVideoSession.getState().neighbors, list);
  attachVideo(clip, "owner");
  assert.equal(useVideoSession.getState().floating, false);
  assert.equal(useVideoSession.getState().player, player);
  assert.equal(useVideoSession.getState().player?.currentTime, 73);
  assert.equal(paused, 0);
  detachVideo(clip.id);
  assert.equal(paused, 1);
  assert.equal(useVideoSession.getState().request, undefined);
});

test("changing accounts or opening another file never reuses the previous player", () => {
  const a = makeEntry("a", "video", null);
  const b = makeEntry("b", "video", null);
  let count = 0;
  const player = { pause: () => count++ } as unknown as VideoPlayer;
  attachVideo(a, "user1");
  useVideoSession.setState({ player });
  attachVideo(a, "user2");
  assert.equal(useVideoSession.getState().player, undefined);
  useVideoSession.setState({ player });
  attachVideo(b, "user2");
  detachVideo(a.id);
  assert.equal(useVideoSession.getState().request?.file, b);
  assert.equal(count, 2);
  closeVideo();
});
