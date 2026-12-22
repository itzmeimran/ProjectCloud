import type { Entry } from "./model";

export const fileLayouts = ["Compact list", "Folder view"] as const;
export const mediaLayouts = ["Compact thumbnails", "Waterfall"] as const;
type Layout = (typeof fileLayouts)[number] | (typeof mediaLayouts)[number];

// Keep existing preference values readable by earlier installed clients.
export const storedMode = {
  "Compact list": "Compact list",
  "Folder view": "Large grid",
  "Compact thumbnails": "Compact list",
  Waterfall: "Masonry",
} as const;
export type Mode = (typeof storedMode)[Layout];

export function selectedLayout(media: boolean, saved?: string, grid = false): Layout {
  if (media) return saved === "Masonry" ? "Waterfall" : "Compact thumbnails";
  return (saved ? !saved.endsWith("list") : grid) ? "Folder view" : "Compact list";
}

// Balance each virtualized block independently so appending another page
// never rearranges earlier blocks. Older cloud records lack dimensions.
export function waterfall(items: Entry[]) {
  const heights = [0, 0];
  return items.map((file, i) => {
    const column = heights[0] <= heights[1] ? 0 : 1;
    const fallback = [0.8, 1.25, 1, 1.25, 0.8, 1, 1.25, 0.8][i % 8];
    const aspect = Math.max(0.6, Math.min(1.8, file.aspectRatio || fallback));
    heights[column] += 1 / aspect;
    return { column, aspect };
  });
}
