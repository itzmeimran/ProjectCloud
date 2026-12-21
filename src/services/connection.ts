import { create } from "zustand";
import type * as Network from "expo-network";

type NetworkSource = Pick<typeof Network, "getNetworkStateAsync" | "addNetworkStateListener">;
export const useOffline = create<boolean>(() => false);

// A handoff between Wi-Fi and mobile data can produce a late initial reading.
// Give live events precedence, and don't treat an unknown reading as a disconnect.
export function watchConnection(network: NetworkSource, reconnect: () => void) {
  let revision = 0;
  let stopped = false;
  function accept(state: Network.NetworkState) {
    if (stopped) return;
    const online = state.isInternetReachable ?? state.isConnected;
    if (online == null) return;
    const offline = !online;
    if (offline === useOffline.getState()) return;
    useOffline.setState(offline, true);
    if (!offline) reconnect();
  }
  const subscription = network.addNetworkStateListener(state => {
    revision++;
    accept(state);
  });
  async function refresh() {
    const ticket = ++revision;
    const state = await network.getNetworkStateAsync().catch(() => undefined);
    if (state && ticket === revision) accept(state);
  }
  void refresh();
  return {
    refresh,
    stop() {
      stopped = true;
      subscription.remove();
    },
  };
}
