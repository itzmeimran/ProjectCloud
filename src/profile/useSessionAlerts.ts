import { useEffect } from "react";
import { AppState } from "react-native";
import { api } from "../services/supabase";
import { useWorkspace } from "../services/workspace";
import { notify } from "../feedback";

export function useSessionAlerts(account?: string) {
  const enabled = useWorkspace((s) => s.prefs["Sign-in alerts"] !== false);
  useEffect(() => {
    if (!account || !enabled) return;
    let stopped = false,
      busy = false;
    const seen = new Set<string>();
    async function refresh() {
      if (stopped || busy || AppState.currentState !== "active") return;
      busy = true;
      try {
        const { data, error } = await api.rpc("cloud_connected_devices");
        if (
          error ||
          stopped ||
          !Array.isArray(data) ||
          useWorkspace.getState().mediaAccount !== account
        )
          return;
        const recent = data.filter(
          (row) =>
            !row.is_current &&
            Date.parse(row.signed_in_at) > Date.now() - 86400000,
        );
        if (recent.some((row) => !seen.has(row.signed_in_at)))
          notify(
            "Recent sign-in on another device. Review Connected devices.",
            undefined,
            account,
          );
        recent.forEach((row) => seen.add(row.signed_in_at));
      } finally {
        busy = false;
      }
    }
    const check = () => void refresh().catch(() => {});
    check();
    const timer = setInterval(check, 120000);
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") check();
    });
    return () => {
      stopped = true;
      clearInterval(timer);
      subscription.remove();
    };
  }, [account, enabled]);
}
