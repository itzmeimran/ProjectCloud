import type { Entry } from "./model";

export const fileLayouts = ["Basic grid", "Waterfall", "List"] as const;
export const mediaLayouts = ["Compact thumbnails", "Tiles", "Waterfall"] as const;
export type FileLayout = (typeof fileLayouts)[number];
type Layout = FileLayout | (typeof mediaLayouts)[number];

// Keep existing preference values readable by earlier installed clients.
export const storedMode = {
  List: "Compact list",
  "Basic grid": "Large grid",
  "Compact thumbnails": "Compact list",
  Tiles: "Tiles",
  Waterfall: "Masonry",
} as const;
export type Mode = (typeof storedMode)[Layout];

export function selectedLayout(media: true, saved?: string): MediaLayout;
export function selectedLayout(media: false, saved?: string): FileLayout;
export function selectedLayout(media: boolean, saved?: string): Layout {
  if (media) return saved === "Tiles" ? "Tiles" : saved === "Masonry" ? "Waterfall" : "Compact thumbnails";
  if (saved === "Masonry") return "Waterfall";
  return saved?.toLowerCase().endsWith("list") ? "List" : "Basic grid";
}

export type MediaLayout = (typeof mediaLayouts)[number];
export type BrowseRow = { media: boolean; items: Entry[]; label?: string };

export function mediaColumns(width: number, layout: MediaLayout = "Tiles") {
  const available = Math.min(width, 800) - 44;
  if (layout === "Waterfall") return 2;
  if (layout === "Compact thumbnails") return Math.max(1, Math.floor(available / 75));
  return Math.max(3, Math.floor(available / 112));
}

export function fileBlockSize(layout: FileLayout) {
  return layout === "Waterfall" ? 8 : layout === "Basic grid" ? 2 : 1;
}

export function folderRows(entries: Entry[], layout: FileLayout): BrowseRow[] {
  const size = fileBlockSize(layout);
  const rows: BrowseRow[] = [];
  for (let start = 0; start < entries.length; start += size) {
    rows.push({ media: false, items: entries.slice(start, start + size) });
  }
  return rows;
}

// Use the device's calendar day. Keep each day's folders together even if
// another sort order or a page boundary separates them in the response.
export function datedFolderRows(entries: Entry[], layout: FileLayout, mediaBlockSize?: number): BrowseRow[] {
  const date = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", year: "numeric" });
  const days = new Map<string, Entry[]>();
  const files: Entry[] = [];
  for (const file of entries) {
    if (file.kind !== "folder") {
      files.push(file);
      continue;
    }
    const day = file.created != null && Number.isFinite(file.created)
      ? date.format(file.created) : "Date unavailable";
    const group = days.get(day);
    if (group) group.push(file);
    else days.set(day, [file]);
  }
  const rows: BrowseRow[] = [];
  for (const [label, folders] of days) {
    const section = folderRows(folders, layout);
    section[0].label = label;
    rows.push(...section);
  }
  const remaining = mediaBlockSize
    ? browseRows(files, mediaBlockSize, fileBlockSize(layout))
    : folderRows(files, layout);
  if (days.size && remaining.length) remaining[0].label = "Files";
  return rows.concat(remaining);
}

export function folderSummary(entries: Entry[], more: boolean) {
  if (more) return entries.length + " loaded";
  const folders = entries.reduce((n, file) => n + Number(file.kind === "folder"), 0);
  const files = entries.length - folders;
  const count = (n: number, noun: string) => n + " " + noun + (n === 1 ? "" : "s");
  if (!folders) return count(files, "file");
  if (!files) return count(folders, "folder");
  return count(folders, "folder") + " · " + count(files, "file");
}

// Pack adjacent media without moving files across a sort or date boundary.
// Rebuilding from the accumulated entries fills the last row on a page append.
export function browseRows(
  entries: Entry[],
  columns: number,
  fileColumns = 1,
  labelFor?: (entry: Entry) => string,
): BrowseRow[] {
  const rows: BrowseRow[] = [];
  let previous: string | undefined;
  let row: BrowseRow | undefined;
  for (const file of entries) {
    const media = file.kind === "image" || file.kind === "video";
    const label = labelFor?.(file);
    if (!row || row.media !== media || label !== previous ||
      row.items.length === (media ? columns : fileColumns)) {
      row = { media, items: [], label: label !== previous ? label : undefined };
      rows.push(row);
      previous = label;
    }
    row.items.push(file);
  }
  return rows;
}

// Balance each virtualized block independently so appending another page
// never rearranges earlier blocks. Older cloud records lack dimensions.
export function waterfall(items: Entry[], captions = false) {
  const heights = [0, 0];
  return items.map((file, i) => {
    const column = heights[0] <= heights[1] ? 0 : 1;
    const fallback = [0.8, 1.25, 1, 1.25, 0.8, 1, 1.25, 0.8][i % 8];
    const media = file.kind === "image" || file.kind === "video";
    const aspect = media ? Math.max(0.6, Math.min(1.8, file.aspectRatio || fallback)) : 1.7;
    // Include the title and details under folder cards when balancing columns.
    heights[column] += 1 / aspect + (captions ? 0.45 : 0);
    return { column, aspect };
  });
}
