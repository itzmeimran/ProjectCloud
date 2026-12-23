import test from "node:test";
import assert from "node:assert/strict";
import { frameTime, scrubFrames } from "../src/media/scrubFrames";

test("frame previews coalesce rapid moves and reuse recent frames", async () => {
  const calls: number[] = [], visible: (number | undefined)[] = [];
  const sampler = scrubFrames(async t => { calls.push(t); return t; }, value => visible.push(value));
  sampler.request(1);
  sampler.request(2);
  sampler.request(3);
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(calls, [1, 3]);
  assert.equal(visible.at(-1), 3);
  sampler.request(1);
  assert.equal(visible.at(-1), 1);
  assert.deepEqual(calls, [1, 3]);
});

test("released drags cannot overwrite the next preview", async () => {
  const visible: (number | undefined)[] = [];
  const sampler = scrubFrames(async t => t, value => visible.push(value));
  sampler.request(4);
  sampler.cancel();
  sampler.request(7);
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(visible, [7]);
});

test("frame sampling stays within the clip and decoding failure is recoverable", async () => {
  assert.equal(frameTime(-1, 4), 0);
  assert.ok(frameTime(4, 4) < 4);
  const visible: (number | undefined)[] = [];
  const sampler = scrubFrames(async t => { if (t === 1) throw Error(); return t; }, value => visible.push(value));
  sampler.request(1);
  await Promise.resolve();
  sampler.request(2);
  await Promise.resolve();
  assert.deepEqual(visible, [undefined, 2]);
});
