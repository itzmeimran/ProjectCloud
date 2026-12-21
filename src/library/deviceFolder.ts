import { StorageAccessFramework as saf } from "expo-file-system/legacy";
import { galleryStorage } from "../services/galleryBackup";
import { kindFromName, makeEntry, type Entry } from "./model";

export async function pickFolder(account: string | undefined, parent: string | null): Promise<Entry[]> {
  if (!account || !galleryStorage?.folderDisplayName || !galleryStorage.galleryChildren)
    throw Error("Folder uploads require the updated Android app.");
  const grant = await saf.requestDirectoryPermissionsAsync();
  if (!grant.granted) return [];
  const tree = grant.directoryUri;
  const name = await galleryStorage.folderDisplayName(account, tree);
  if (!name?.trim()) throw Error("The folder provider did not return a folder name.");

  const root = makeEntry(name, "folder", parent);
  const entries = [root];
  const pending: { directory: string | null; parent: string }[] = [{ directory: null, parent: root.id }];
  const visited = new Set<string | null>([null]);
  while (pending.length) {
    const { directory, parent } = pending.pop()!;
    for (const child of await galleryStorage.galleryChildren(account, tree, directory)) {
      if (visited.has(child.id)) continue;
      visited.add(child.id);
      const kind = child.mime === "vnd.android.document/directory" ? "folder"
        : child.mime.startsWith("image/") ? "image"
          : child.mime.startsWith("video/") ? "video" : kindFromName(child.name);
      const item = makeEntry(child.name, kind, parent, child.size);
      if (kind === "folder") pending.push({ directory: child.id, parent: item.id });
      else item.uri = child.uri;
      entries.push(item);
    }
  }
  return entries;
}
