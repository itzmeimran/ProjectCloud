import AsyncStorage from "@react-native-async-storage/async-storage";
import { requireOptionalNativeModule } from "expo-modules-core";
import { Platform } from "react-native";

interface WorkspaceFiles {
  readWorkspace(account: string): Promise<string | null>;
  readLegacyWorkspace(account: string): Promise<string>;
  writeWorkspace(account: string, json: string): Promise<void>;
}

const storage = Platform.OS === "android"
  ? requireOptionalNativeModule<Partial<WorkspaceFiles>>("CloudStorage") : null;
const files = storage?.readWorkspace && storage.writeWorkspace && storage.readLegacyWorkspace
  ? storage as WorkspaceFiles : null;
const key = (account: string) => "cloudspace.workspace." + account;

export function writeWorkspace(account: string, json: string) {
  return files ? files.writeWorkspace(account, json) : AsyncStorage.setItem(key(account), json);
}

// Run on the same queue as saves and sign-out so migration cannot restore stale history.
export async function readWorkspace(account: string) {
  const legacyKey = key(account);
  if (!files) return AsyncStorage.getItem(legacyKey);
  let json = await files.readWorkspace(account);
  if (json === null) {
    json = await AsyncStorage.getItem(legacyKey).catch(() => files.readLegacyWorkspace(account));
    if (json === null) return null;
    await files.writeWorkspace(account, json);
    if (await files.readWorkspace(account) !== json) throw Error("Workspace migration failed.");
  }
  // Also completes cleanup after an interrupted migration. Only this account's
  // legacy entry is removed, leaving gallery backup markers and other accounts alone.
  await AsyncStorage.removeItem(legacyKey);
  return json;
}
