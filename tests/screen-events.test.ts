import { test } from "node:test";
import assert from "node:assert/strict";
import { screens, screenCursor } from "../src/services/screenEvents";
import { watchScroll } from "../src/services/scrollPage";

test("account counters ignore duplicates, gaps and stale catch-ups independently", () => {
  const receive = screenCursor();
  const before = screens.getState();
  receive({shares: 7, inbox: 2});
  receive({shares: 7, inbox: 1, devices: 1});
  receive({shares: 3, inbox: 8, devices: 1});
  assert.equal(screens.getState().shares, before.shares + 1);
  assert.equal(screens.getState().inbox, before.inbox + 2);
  assert.equal(screens.getState().devices, before.devices + 1);
  assert.equal(screens.getState().settings, before.settings);
  screenCursor()({shares: 1});
  assert.equal(screens.getState().shares, before.shares + 2);
});

test("fresh shared metadata needs no read and failed grant revalidation drops the list", async () => {
  let calls = 0;
  const cached = {entries:[{id:"old"}],more:false,offset:1};
  let resolve!: () => void;
  const done = new Promise<void>(r => {resolve = r});
  const feed = watchScroll(async () => {
    calls++;
    throw Object.assign(Error("denied"), {code:"42501"});
  }, state => {
    if (state.error) {
      assert.equal(state.page, undefined);
      resolve();
    }
  }, {cached, fresh:true, keepPrevious:false});
  assert.equal(calls,0);
  feed.revalidate();
  await done;
  assert.equal(calls,1);
  feed.stop();
});
