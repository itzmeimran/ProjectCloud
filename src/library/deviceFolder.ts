import { Directory } from "expo-file-system";
import { StorageAccessFramework as saf } from "expo-file-system/legacy";
import { Entry, kindFromName, makeEntry } from "./model";

function displayName(uri: string) {
  const tail = decodeURIComponent(uri.slice(uri.lastIndexOf("/") + 1));
  return tail.split(/[:/]/).filter(Boolean).pop() || "Imported folder";
}
export async function pickFolder(parent: string | null): Promise<Entry[]> {
  const grant = await saf.requestDirectoryPermissionsAsync();
  if (!grant.granted) return [];
  const source = new Directory(grant.directoryUri);
  const root = makeEntry(displayName(source.uri), "folder", parent);
  const entries = [root];
  const pending = [{ source, parent: root.id }];
  const visited = new Set<string>();
  while (pending.length) {
    const directory = pending.pop()!;
    if (visited.has(directory.source.uri)) continue;
    visited.add(directory.source.uri);
    for (const child of directory.source.list()) {
      const name = displayName(child.uri);
      const item = makeEntry(
        name,
        child instanceof Directory ? "folder" : kindFromName(name),
        directory.parent,
        child instanceof Directory ? 0 : child.size,
      );
      if (child instanceof Directory)
        pending.push({ source: child, parent: item.id });
      else item.uri = child.uri;
      entries.push(item);
      if (entries.length % 32 === 0)
        await new Promise<void>((resolve) => setTimeout(resolve, 0));
    }
  }
  return entries;
}
