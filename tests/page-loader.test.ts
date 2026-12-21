import assert from "node:assert/strict";
import test from "node:test";
import { setTimeout as wait } from "node:timers/promises";
import { watchPage, type PageState } from "../src/services/pageLoader";

test("a fresh owned page opens without fetching and explicit refresh still works", async () => {
  let reads = 0;
  const states: PageState<string>[] = [];
  const loader = watchPage(async () => String(++reads), state => states.push(state),
    { keepPrevious: true, cached: "saved", fresh: true });
  try {
    await wait(0);
    assert.deepEqual(states, [{ page: "saved", loading: false, error: "" }]);
    assert.equal(reads, 0);
    loader.refresh();
    await wait(5);
    assert.equal(reads, 1);
    assert.equal(states.at(-1)?.page, "1");
  } finally {
    loader.stop();
  }
});

test("upload bursts leave the first read alive and schedule a single fresh page", async () => {
  let reads = 0;
  let finish!: (value: string) => void;
  const first = new Promise<string>(resolve => { finish = resolve; });
  const states: PageState<string>[] = [];
  const loader = watchPage(async () => ++reads === 1 ? first : "new uploads",
    state => states.push(state), { keepPrevious: true });
  try {
    await wait(0);
    for (let i = 0; i < 20; i++) loader.refresh();
    assert.equal(reads, 1);
    finish("first page");
    await wait(0);
    await wait(0);
    assert.equal(reads, 2);
    assert.deepEqual(states.map(state => state.page), [
      undefined, "first page", "first page", "new uploads",
    ]);
  } finally {
    loader.stop();
  }
});

test("a stalled session read times out even when it ignores abort, then retry recovers", async () => {
  const attempts: AbortSignal[] = [];
  let offline = true;
  let settle!: (state: PageState<string>) => void;
  const failed = new Promise<PageState<string>>(resolve => { settle = resolve; });
  const loader = watchPage(async signal => {
    attempts.push(signal);
    return offline ? new Promise<string>(() => {}) : "updated";
  }, state => {
    if (!state.loading) settle(state);
  }, { cached: "previous", keepPrevious: true, timeout: 10, retryDelay: 1 });
  try {
    const result = await failed;
    assert.equal(result.page, "previous");
    assert.match(result.error, /refresh/);
    assert.equal(attempts.length, 2);
    assert.ok(attempts.every(signal => signal.aborted));
    offline = false;
    const retried = new Promise<PageState<string>>(resolve => { settle = resolve; });
    loader.refresh();
    assert.deepEqual(await retried, { page: "updated", loading: false, error: "" });
  } finally {
    loader.stop();
  }
});

test("leaving the folder or account discards late results", async () => {
  let finish!: (value: string) => void;
  const states: PageState<string>[] = [];
  const loader = watchPage(() => new Promise<string>(resolve => { finish = resolve; }),
    state => states.push(state));
  await wait(0);
  loader.stop();
  finish("previous folder");
  await wait(0);
  assert.deepEqual(states, [{ page: undefined, loading: true, error: "" }]);
});

test("non-cacheable pages and permission failures never fall back to previous entries", async () => {
  for (const keepPrevious of [false, true]) {
    const states: PageState<string>[] = [];
    const loader = watchPage<string>(async () => {
      throw { code: "42501", message: "Access denied" };
    }, state => states.push(state), { cached: "previous", keepPrevious });
    await wait(0);
    loader.stop();
    assert.equal(states[0].page, keepPrevious ? "previous" : undefined);
    assert.deepEqual(states[1], { page: undefined, loading: false, error: "Access denied" });
  }
});
