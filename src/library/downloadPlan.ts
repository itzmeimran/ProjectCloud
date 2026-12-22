import type { Entry } from "./model";

export type DownloadItem = { file: Entry; path: string };

export async function downloadPlan(roots: Entry[], children: (folder: Entry) => Promise<Entry[]>) {
  const files: DownloadItem[] = [];
  const directories: string[] = [];
  const seen = new Set<string>();
  async function visit(items: Entry[], prefix: string) {
    const used = new Set<string>();
    for (const file of items) {
      if (seen.has(file.id)) continue;
      seen.add(file.id);
      const folder = file.kind === "folder";
      const name = file.name.replace(/[\\/:*?"<>|\p{Cc}]/gu, "_").replace(/[. ]+$/, "") || "_";
      const dot = folder ? -1 : name.lastIndexOf(".");
      const base = dot > 0 ? name.slice(0, dot) : name;
      const ext = dot > 0 ? name.slice(dot) : "";
      let unique = name;
      for (let n = 2; used.has(unique.toLowerCase()); n++) unique = base + " (" + n + ")" + ext;
      used.add(unique.toLowerCase());
      const path = prefix + unique;
      if (folder) {
        directories.push(path + "/");
        await visit(await children(file), path + "/");
      } else files.push({ file, path });
    }
  }
  await visit(roots, "");
  return { files, directories };
}
