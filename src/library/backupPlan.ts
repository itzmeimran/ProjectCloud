import type { Transfer } from "../services/workspace";
import type { Entry } from "./model";

export type GalleryFile = {
  id: string; uri: string; mime: string; name: string; size: number; modified: number; revision?: number;
};

export function backupKey(uri: string, version: string) {
  return JSON.stringify([uri, version]);
}

export function backupVersion(item: GalleryFile) {
  return [item.size, item.modified, item.revision].filter(value => value !== undefined).join(":");
}

// Keep a user's cancellation, paused job or recoverable failure until the
// original changes. A completed record is only a hint when the cloud is online.
export function knownBackups(jobs: Transfer[], cloud?: Set<string>) {
  const known = new Set<string>();
  for (const { direction, status, file } of jobs) {
    if (direction !== "Upload" || !file.uri || !file.backupVersion) continue;
    if (status === "Complete" && cloud && !cloud.has(file.id)) continue;
    known.add(backupKey(file.uri, file.backupVersion));
  }
  return known;
}

// A partial response must never cause a whole library to be queued again.
// Only check completed backup versions actually present on this device.
export async function confirmedBackups(
  jobs: Transfer[],
  owner: string,
  allowed: () => boolean,
  missing: (ids: string[]) => Promise<unknown>,
) {
  const ids = [...new Set(jobs.filter(j => j.direction === "Upload" && j.status === "Complete"
    && j.file.backupVersion && j.file.uri && (!j.file.owner || j.file.owner === owner))
    .map(j => j.file.id))];
  const present = new Set(ids);
  for (let start = 0; start < ids.length; start += 2000) {
    if (!allowed()) return;
    const batch = ids.slice(start, start + 2000);
    const absent = await missing(batch);
    if (!allowed() || !Array.isArray(absent)) return;
    const requested = new Set(batch);
    for (const id of absent) {
      if (typeof id !== "string" || !requested.has(id)) return;
      present.delete(id);
    }
  }
  return present;
}

export function interleaveMedia<T>(images: T[], videos: T[]) {
  const result: T[] = [];
  for (let i = 0; i < Math.max(images.length, videos.length); i++) {
    if (i < images.length) result.push(images[i]);
    if (i < videos.length) result.push(videos[i]);
  }
  return result;
}

// A picker can return every video before the first photo. Start both lanes
// before staging large videos. Keep folder creation ahead of its descendants.
export function fairIntake(files: Entry[]) {
  if (!files.some(file => file.kind === "image") || !files.some(file => file.kind === "video")) return files;
  const folders = files.filter(file => file.kind === "folder");
  const images = files.filter(file => file.kind === "image");
  const rest = files.filter(file => file.kind !== "folder" && file.kind !== "image");
  return folders.concat(interleaveMedia(images, rest));
}
