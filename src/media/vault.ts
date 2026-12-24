import { AppState, Platform } from "react-native";
import { useWorkspace } from "../services/workspace";
import { nativeMedia } from "./native";

export type VaultRow = {
  name: string;
  id: string;
  status: "Device only" | "Pending" | "Synced" | "Cloud";
};
type Result = {
  rows?: VaultRow[];
  local?: boolean;
  legacy?: boolean;
  legacyError?: boolean;
  exists?: boolean;
  recovery?: string;
  failed?: number;
  changed?: number;
};
export const supportsVault = Platform.OS === "android" && Number(Platform.Version) >= 29 && !!nativeMedia?.privateVault;
export async function vault(account: string, action: string, data: Record<string,string> = {}): Promise<Result> {
  const state = useWorkspace.getState();
  if (!nativeMedia?.privateVault || account !== state.mediaAccount || state.locked) throw Error("Locked");
  const result = await nativeMedia.privateVault(account, action, JSON.stringify(data), !!state.prefs["Wi-Fi only"]);
  const current = useWorkspace.getState();
  if (current.mediaAccount !== account || current.locked) throw Error("Locked");
  return JSON.parse(result);
}

const running = new Map<string,Promise<Result>>();
export function syncVault(account:string) {
  const existing = running.get(account);
  if (existing) return existing;
  const job = vault(account,"sync").finally(() => running.delete(account));
  running.set(account,job);
  return job;
}
export function observeVault(account:string) {
  if (!supportsVault) return;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let generation = 0;
  let delay = 120000;
  function refresh() {
    clearTimeout(timer);
    const ticket = ++generation;
    if (AppState.currentState !== "active") return;
    void syncVault(account).then(result => {
      delay = result.changed || result.failed ? 120000 : Math.min(600000, delay * 2);
    }, () => { delay = 120000; }).finally(() => {
      if (ticket === generation) timer = setTimeout(refresh, delay);
    });
  }
  refresh();
  const sub = AppState.addEventListener("change", refresh);
  return () => { generation++; clearTimeout(timer); sub.remove(); };
}
