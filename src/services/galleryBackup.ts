import { useEffect } from "react";
import { AppState, Platform } from "react-native";
import { requireOptionalNativeModule } from "expo-modules-core";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { StorageAccessFramework } from "expo-file-system/legacy";
import { create } from "zustand";
import { useMediaAccount } from "../media/session";
import { makeEntry } from "../library/model";
import { useWorkspace, workspace } from "./workspace";

type GalleryFile = { id: string; uri: string; mime: string; name: string; size: number; modified: number };
export const galleryStorage = requireOptionalNativeModule<{
  folderDisplayName?(account: string, tree: string): Promise<string | null>;
  galleryChildren?(account: string, tree: string, parent: string | null): Promise<GalleryFile[]>;
}>("CloudStorage");
export const supportsGalleryFolders = Platform.OS === "android" && !!galleryStorage?.galleryChildren;
export const useBackupStatus = create(() => ({ account: "", message: "" }));

export async function connectGalleryFolder() {
  const account = useWorkspace.getState().mediaAccount;
  if (!account || !supportsGalleryFolders) throw Error("Folder backup requires the updated Android app.");
  const grant = await StorageAccessFramework.requestDirectoryPermissionsAsync();
  if (!grant.granted) return;
  const current = useWorkspace.getState();
  if (current.mediaAccount !== account || current.locked) return;
  const uri = grant.directoryUri;
  const name = await galleryStorage?.folderDisplayName?.(account, uri).catch(() => null) ||
    decodeURIComponent(uri.split("/").pop() || "").split(/[:/]/).filter(Boolean).pop() || "Gallery";
  if (useWorkspace.getState().mediaAccount !== account || useWorkspace.getState().locked) return;
  await workspace.preferences({ galleryFolders: [...current.galleryFolders.filter(f => f.uri !== uri), { uri, name }] });
}

let scanning = false;
export function useGalleryBackup() {
  const account = useWorkspace(s => s.mediaAccount);
  const enabled = useWorkspace(s => !!s.prefs["Automatic backup"] && s.signedIn && !s.locked);
  const folders = useWorkspace(s => s.galleryFolders);
  const nativeAccount = useMediaAccount();
  useEffect(() => {
    if (!account || nativeAccount !== account || !enabled || !folders.length || !galleryStorage?.galleryChildren) return;
    const owner = account;
    const list = galleryStorage.galleryChildren.bind(galleryStorage);
    let active = true;
    const allowed = () => {
      const state = useWorkspace.getState();
      return active && state.mediaAccount === owner && state.signedIn && !state.locked &&
        state.prefs["Automatic backup"] && AppState.currentState === "active";
    };
    async function scan() {
      if (scanning || !allowed()) return;
      scanning = true;
      try {
        for (const folder of folders) {
          if (!allowed()) return;
          const pending: (string | null)[] = [null];
          const visited = new Set<string | null>();
          while (pending.length && allowed()) {
            const parent = pending.pop()!;
            if (visited.has(parent)) continue;
            visited.add(parent);
            for (const item of await list(owner, folder.uri, parent)) {
              if (!allowed()) return;
              if (item.mime === "vnd.android.document/directory") { pending.push(item.id); continue; }
              const video = item.mime.startsWith("video/");
              if (!item.mime.startsWith("image/") && !(video && useWorkspace.getState().prefs["Include videos"])) continue;
              const key = "gallery-backup:" + owner + ":" + item.uri;
              const version = item.size + ":" + item.modified;
              if (await AsyncStorage.getItem(key) === version) continue;
              if (!allowed()) return;
              const state = useWorkspace.getState();
              const job = state.jobs.find(job => job.direction === "Upload" &&
                job.file.uri === item.uri && job.file.backupVersion === version);
              if (job?.status === "Complete") await AsyncStorage.setItem(key, version);
              if (job) continue;
              const entry = makeEntry(item.name, video ? "video" : "image", null, item.size);
              await workspace.transfer("Upload", [{ ...entry, uri: item.uri, backupVersion: version,
                backupWhileCharging: state.prefs["Only while charging"] !== false }]);
            }
          }
        }
        if (allowed()) useBackupStatus.setState({ account: owner, message: "Folders checked. See the upload queue for progress." });
      } catch {
        if (allowed()) useBackupStatus.setState({ account: owner, message: "Could not check a folder. Reconnect it and check the upload queue." });
      } finally {
        scanning = false;
      }
    }
    void scan();
    const timer = setInterval(scan, 60000);
    const listener = AppState.addEventListener("change", state => { if (state === "active") void scan(); });
    return () => { active = false; clearInterval(timer); listener.remove(); };
  }, [account, enabled, folders, nativeAccount]);
}
