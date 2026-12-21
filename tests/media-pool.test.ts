import assert from "node:assert/strict";
import test from "node:test";
import { ThumbnailPool } from "../src/media/thumbnailPool";
import { GalleryPages } from "../src/media/gallery";
const identity = { owner: "first", file: "file", version: "one" };
test("owned thumbnails stay warm across navigation and expire on cache invalidation", async () => {
  const pool = new ThumbnailPool();
  const released: string[] = [];
  let calls = 0;
  const open = () => pool.acquire(identity, 128, async () => String(++calls), async uri => released.push(uri), true);
  const first = open();
  assert.equal(await first.ready, "1");
  first.release();
  await Promise.resolve();
  const second = open();
  assert.equal(await second.ready, "1");
  second.release();
  await Promise.resolve();
  pool.clear();
  assert.deepEqual(released, ["1"]);
  const third = open();
  assert.equal(await third.ready, "2");
  pool.clear();
  third.release();
  await Promise.resolve();
  assert.deepEqual(released, ["1", "2"]);
});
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

test("a 100,000-item synthetic catalog only creates one page at a time", async () => {
  let calls = 0;
  const count = 100_000;
  const pager = new GalleryPages({
    async page(_, cursor, limit) {
      calls++;
      assert.equal(limit, 48);
      const first = Number(cursor ?? 0);
      const end = Math.min(first + limit, count);
      return {
        items: Array.from({length:end-first}, (_, i) =>
          ({id: String(first+i)} as import("../src/library/model").Entry)),
        next: end === count ? undefined : String(end)
      };
    }
  }, { collection: "photos", order: "date", descending: true });
  let seen = 0;
  while (seen < count) {
    const pending = pager.fetch();
    assert.equal(pending, pager.fetch());
    const page = await pending;
    assert.ok(page.length && page.length <= 48);
    for (const item of page) assert.equal(item.id, String(seen++));
  }
  assert.deepEqual(await pager.fetch(), []);
  assert.equal(calls, Math.ceil(count / 48));
  pager.close();
});


test("recent photos reuse an idle source and release it on invalidation or eviction", async () => {
  const { createRequire, default: Module } = await import("node:module");
  const { mock } = await import("node:test");
  const loader = Module as unknown as { _load: (name: string, ...args: unknown[]) => unknown };
  const original = loader._load;
  const released: string[] = [];
  const stub = mock.method(loader, "_load", function (this: unknown, name: string, ...args: unknown[]) {
    if (name === "./native") return { nativeMedia: { releaseSource: (uri: string) => released.push(uri) } };
    return original.call(this, name, ...args);
  });
  try {
    const { rememberPhotoSource, takePhotoSource, clearPhotoSources } =
      createRequire(__filename)("../src/media/recentPhotoSources") as typeof import("../src/media/recentPhotoSources");
    rememberPhotoSource("one", "owner", "photo", "uri");
    assert.equal(takePhotoSource("one"), "uri");
    assert.deepEqual(released, []);
    rememberPhotoSource("one", "owner", "photo", "uri");
    clearPhotoSources("owner", ["photo"]);
    assert.equal(takePhotoSource("one"), undefined);
    for (let i = 0; i < 9; i++) rememberPhotoSource(String(i), "owner", String(i), String(i));
    assert.equal(takePhotoSource("0"), undefined);
    assert.deepEqual(released, ["uri", "0"]);
    clearPhotoSources("owner");
    assert.equal(released.length, 10);
  } finally {
    stub.mock.restore();
  }
});
