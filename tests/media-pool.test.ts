import assert from "node:assert/strict";
import test from "node:test";
import { ThumbnailPool } from "../src/media/thumbnailPool";
import { GalleryPages } from "../src/media/gallery";
const identity = { owner: "first", file: "file", version: "one" };
test("virtualized cells share one file and release it after the last subscriber", async () => {
  const pool = new ThumbnailPool();
  let renders = 0,
    deletes = 0;
  const render = async () => {
    renders++;
    return "private";
  };
  const dispose = async () => {
    deletes++;
  };
  const a = pool.acquire(identity, 256, render, dispose),
    b = pool.acquire(identity, 256, render, dispose);
  await Promise.all([a.ready, b.ready]);
  a.release();
  await Promise.resolve();
  assert.equal(deletes, 0);
  b.release();
  await Promise.resolve();
  assert.equal(deletes, 1);
  assert.equal(renders, 1);
});
test("closing a gallery discards an in-flight response", async () => {
  const pager = new GalleryPages(
    { page: async () => ({ items: [], next: "next" }) },
    { collection: "recent", order: "date", descending: true },
  );
  const pending = pager.fetch();
  assert.equal(pending, pager.fetch());
  pager.close();
  assert.deepEqual(await pending, []);
  assert.deepEqual(await pager.fetch(), []);
});
