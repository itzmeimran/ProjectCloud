import test from "node:test";
import assert from "node:assert/strict";
import { speedHold } from "../src/media/speedHold";

test("holding doubles normal playback and release restores it exactly once", () => {
  const player = { playing: true, playbackRate: 1 };
  const hold = speedHold(player);
  assert.equal(hold.start(), true);
  assert.equal(player.playbackRate, 2);
  assert.equal(hold.start(), false);
  assert.equal(hold.release(), true);
  assert.equal(player.playbackRate, 1);
  assert.equal(hold.release(), false);
});

test("paused playback stays paused and interruption restores the user's rate", () => {
  const player = { playing: false, playbackRate: 1.25 };
  const hold = speedHold(player);
  assert.equal(hold.start(), false);
  assert.equal(player.playbackRate, 1.25);
  player.playing = true;
  hold.start();
  player.playing = false;
  hold.release();
  assert.equal(player.playbackRate, 1.25);
  assert.equal(player.playing, false);
});
