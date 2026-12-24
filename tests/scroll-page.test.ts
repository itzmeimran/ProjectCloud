import test from "node:test";
import assert from "node:assert/strict";
import { setTimeout as wait } from "node:timers/promises";
import { nearEnd, watchScroll, type ScrollPage } from "../src/services/scrollPage";
import { storageTotals } from "../src/library/model";

test("storage counts images, other files and nested trash once, excluding folder size", () => {
  const item = { parent: null, size: 100, trashed: false };
  assert.deepEqual(storageTotals([
    { ...item, kind: "folder", id: "folder", trashed: true },
    { ...item, kind: "image", id: "child", parent: "folder" },
    { ...item, kind: "image", id: "image", size: 40 },
    { ...item, kind: "other", id: "other", size: 10 },
  ]), { image: 40, video: 0, document: 0, audio: 0, other: 10, trash: 100 });
});

const entries = (...ids: string[]) => ids.map(id => ({ id }));
test("returning to stale Photos shows cached tiles immediately and checks only the first page", async () => {
  const starts: number[] = [];
  let last: ScrollPage<{ id: string }> | undefined;
  const feed = watchScroll(async start => {
    starts.push(start);
    return { entries: entries("new", "a"), more: true };
  }, state => { last = state.page; }, {
    keepPrevious: true, fresh: false, revalidateOnOpen: true,
    cached: { entries: entries("a", "b", "c"), more: true, offset: 3, extended: true },
  });
  assert.deepEqual(last?.entries, entries("a", "b", "c"));
  await wait(15);
  assert.deepEqual(starts, [0]);
  assert.deepEqual(last?.entries, entries("new", "a"));
  feed.stop();
});

test("shared polling rechecks all loaded pages without flashing or retaining revoked files", async () => {
  const starts: number[] = [];
  let revoked = false;
  let rows: string[] = [];
  const feed = watchScroll(async start => {
    starts.push(start);
    const files = revoked ? ["a", "c", "d"] : ["a", "b", "c", "d", "e"];
    return { entries: entries(...files.slice(start, start + 2)), more: start + 2 < files.length };
  }, state => { rows = state.page?.entries.map(row => row.id) ?? []; }, { keepPrevious: false });
  await wait(15);
  feed.more();
  await wait(15);
  revoked = true;
  feed.revalidate();
  assert.deepEqual(rows, ["a", "b", "c", "d"]);
  await wait(15);
  assert.deepEqual(starts, [0, 2, 0, 2]);
  assert.deepEqual(rows, ["a", "c", "d"]);
  feed.stop();
});

test("fresh cached photos skip the first read and can append on scroll", async () => {
  const starts: number[] = [];
  const feed = watchScroll(async start => {
    starts.push(start);
    return { entries: entries("c"), more: false };
  }, () => {}, { keepPrevious: true, fresh: true, cached: { entries: entries("a", "b"), more: true, offset: 2 } });
  await wait(5);
  assert.deepEqual(starts, []);
  feed.more();
  await wait(5);
  assert.deepEqual(starts, [2]);
  feed.stop();
});
test("only forward movement near the end qualifies, never initial layout", () => {
  assert.equal(nearEnd(0, 0, 600, 320), false);
  assert.equal(nearEnd(230, 0, 600, 2300), false);
  assert.equal(nearEnd(1450, 1600, 600, 2300), false);
  assert.equal(nearEnd(1450, 1400, 600, 2300), true);
});

test("infinite browsing appends once, deduplicates a moving boundary and keeps its place during uploads", async () => {
  const starts: number[] = [];
  let last: ScrollPage<{ id: string }> | undefined;
  const feed = watchScroll(async start => {
    starts.push(start);
    return { entries: start === 0 ? entries("a","b") : start === 2 ? entries("b","c") : entries("d"), more: start < 4 };
  }, state => { last = state.page; }, { keepPrevious: true });
  await wait(15);
  assert.deepEqual(starts, [0]);
  for (let i = 0; i < 20; i++) feed.more();
  assert.deepEqual(last?.entries, entries("a","b"));
  await wait(15);
  feed.changed();
  await wait(15);
  assert.deepEqual(starts, [0,2]);
  feed.more();
  await wait(15);
  feed.more();
  await wait(15);
  assert.deepEqual(starts, [0,2,4]);
  assert.deepEqual(last?.entries, entries("a","b","c","d"));
  feed.stop();
});

test("a failed append preserves the first page and retries the same offset", async () => {
  let fail = true;
  const starts: number[] = [];
  let rows: string[] = [];
  const feed = watchScroll(async start => {
    starts.push(start);
    if (start && fail) throw Error("network");
    return { entries: entries(String(start)), more: true };
  }, state => { rows = state.page?.entries.map(row => row.id) ?? []; }, { keepPrevious: true, retryDelay: 1 });
  await wait(15);
  feed.more();
  await wait(25);
  assert.deepEqual(rows, ["0"]);
  fail = false;
  feed.refresh();
  await wait(15);
  assert.deepEqual(starts, [0,1,1,1]);
  assert.deepEqual(rows, ["0","1"]);
  feed.stop();
});

test("a shared-access poll arriving during pagination revalidates after the append", async () => {
  const starts: number[] = [];
  let rows: string[] = [];
  let finish!: () => void;
  const rechecked = new Promise<void>(resolve => { finish = resolve; });
  let first!: () => void;
  const initial = new Promise<void>(resolve => { first = resolve; });
  const feed = watchScroll(async start => {
    starts.push(start);
    if (starts.length > 2) return { entries: entries("remaining"), more: false };
    return { entries: entries(start ? "remaining" : "revoked"), more: !start };
  }, state => {
    if (state.loading) return;
    rows = state.page?.entries.map(row => row.id) ?? [];
    if (starts.length === 1) first();
    if (starts.length === 3) finish();
  }, { keepPrevious: false });
  await initial;
  feed.more();
  feed.revalidate();
  feed.revalidate();
  await rechecked;
  assert.deepEqual(starts, [0, 1, 0]);
  assert.deepEqual(rows, ["remaining"]);
  feed.stop();
});
