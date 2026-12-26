import { formatDate } from "../dates";
import type { Entry } from "./model";

export function timelineRange(viewport: number, content: number) {
  // Keep the thumb above the floating add button.
  return { scroll: Math.max(0, content - viewport), travel: Math.max(0, viewport - 12 - 52 - 80) };
}

export function fraction(position: number, range: number) {
  return range > 0 ? Math.max(0, Math.min(1, position / range)) : 0;
}


export function galleryTimestamp(file: Entry, recent: boolean) {
  const preferred = recent ? file.accessed : file.capturedAt;
  return [preferred, file.created, file.modified].find(time =>
    time !== undefined && Number.isFinite(new Date(time).getTime()));
}

export function timelineDate(file: Entry | undefined, recent: boolean) {
  if (!file) return "";
  const timestamp = galleryTimestamp(file, recent);
  if (timestamp === undefined) return "Date unavailable";
  return formatDate(timestamp);
}

export function relativeGroup(time: number, mode: string, fallback: string, now: Date) {
  const date = new Date(time);
  if (mode === "Year") return fallback;
  if (date.toDateString() === now.toDateString()) return "Today";
  const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
  if (date.toDateString() === yesterday.toDateString()) return "Yesterday";
  return mode === "Month" && date.getFullYear() === now.getFullYear() && date.getMonth() === now.getMonth()
    ? "This month" : fallback;
}

export function memories(files: Entry[], today: Date) {
  return files.filter(file => {
    if (!file.capturedAt || file.trashed || file.deletionPending || file.kind !== "image") return false;
    const date = new Date(file.capturedAt);
    return date.getFullYear() < today.getFullYear() && date.getMonth() === today.getMonth();
  }).sort((a, b) => Math.abs(new Date(a.capturedAt!).getDate() - today.getDate()) -
    Math.abs(new Date(b.capturedAt!).getDate() - today.getDate())).slice(0, 24);
}

export function selectRange(files: Entry[], selected: string[], start: string, end: string) {
  const a = files.findIndex(item => item.id === start);
  const b = files.findIndex(item => item.id === end);
  if (a < 0 || b < 0) return selected;
  const ids = new Set(selected);
  const remove = ids.has(start);
  for (const file of files.slice(Math.min(a, b), Math.max(a, b) + 1)) {
    if (file.deletionPending) continue;
    if (remove) ids.delete(file.id);
    else if (ids.size < 500) ids.add(file.id);
  }
  return [...ids];
}
