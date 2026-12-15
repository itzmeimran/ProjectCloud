import { Directory } from "expo-file-system";
import { StorageAccessFramework as saf } from "expo-file-system/legacy";
import { Entry, Kind, makeEntry } from "./model";

function displayName(uri: string) {
  const tail = decodeURIComponent(uri.slice(uri.lastIndexOf("/") + 1));
  return tail.split(/[:/]/).filter(Boolean).pop() || "Imported folder";
}
function classify(name: string): Kind {
  const extension = name.split(".").pop()?.toLowerCase() ?? "";
  if (["jpg", "jpeg", "png", "webp", "heic", "gif"].includes(extension))
    return "image";
  if (["mp4", "mov", "mkv", "webm"].includes(extension)) return "video";
  if (["mp3", "wav", "ogg", "m4a"].includes(extension)) return "audio";
  if (["pdf", "txt", "csv", "doc", "docx", "pptx", "xlsx"].includes(extension))
    return "document";
  return "other";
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
        child instanceof Directory ? "folder" : classify(name),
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
