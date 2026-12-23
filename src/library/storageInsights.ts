import { fileType } from "./fileFormat";
import { activeFiles, type Entry } from "./model";

export const typeLabels = {
  Photo: "Photos", Video: "Videos", Document: "Documents", PDF: "PDFs",
  Audio: "Audio", Archive: "Archives", Presentation: "Presentations",
  Spreadsheet: "Spreadsheets", Other: "Other files", Trash: "Trash",
};

// A matching name and size is a review hint, not proof of identical contents.
export function possibleDuplicates(live: Entry[]) {
  const seen = new Set<string>();
  return live.filter(file => {
    if (file.kind === "folder") return false;
    const key = file.name + "|" + file.size;
    if (seen.has(key)) return true;
    seen.add(key);
    return false;
  });
}

export function storageInsights(files: Entry[]) {
  const live = activeFiles(files);
  const visible = new Set(live);
  type Group = { type: keyof typeof typeLabels; size: number; count: number };
  const groups = new Map<Group["type"], Group>();
  let total = 0;
  for (const file of files) {
    if (file.kind === "folder") continue;
    const type = visible.has(file) ? fileType(file) : "Trash";
    const group = groups.get(type) ?? { type, size: 0, count: 0 };
    group.size += file.size;
    group.count++;
    groups.set(type, group);
    total += file.size;
  }
  const candidates = possibleDuplicates(live);
  return {
    total,
    groups: [...groups.values()].sort((a, b) => b.size - a.size),
    trash: groups.get("Trash"),
    duplicates: { count: candidates.length, size: candidates.reduce((sum, file) => sum + file.size, 0) },
  };
}
