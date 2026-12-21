import test from "node:test";
import assert from "node:assert/strict";
import { useOffline, watchConnection } from "../src/services/connection";
import type { NetworkState } from "expo-network";

test("a late network snapshot never overwrites a live event or triggers duplicate reconnects", async () => {
  let emit!: (event: NetworkState) => void;
  let finish!: (event: NetworkState) => void;
  let reconnects = 0;
  let removed = false;
  const initial = new Promise<NetworkState>(resolve => { finish = resolve; });
  const watch = watchConnection({
    getNetworkStateAsync: () => initial,
    addNetworkStateListener(listener) {
      emit = listener;
      return { remove() { removed = true; } };
    },
  }, () => { reconnects++; });
  emit({ isConnected: true, isInternetReachable: false });
  finish({ isInternetReachable: true });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(useOffline.getState(), true);
  emit({});
  assert.equal(useOffline.getState(), true);
  emit({ isInternetReachable: true });
  emit({ isInternetReachable: true });
  assert.equal(useOffline.getState(), false);
  assert.equal(reconnects, 1);
  watch.stop();
  emit({ isConnected: false });
  assert.ok(removed);
  assert.equal(useOffline.getState(), false);
});
