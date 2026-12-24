import { makeEntry, type Entry, type Kind } from "./model";
function kind(file: File): Kind {
  const mime = file.type.split("/")[0];
  if (mime === "video" || mime === "image" || mime === "audio") return mime;
  return mime === "text" || file.type === "application/pdf"
    ? "document"
    : "other";
}
export async function pickFolder(_account: string | undefined, parent: string | null): Promise<Entry[]> {
  const picker = document.createElement("input");
  picker.type = "file";
  picker.multiple = true;
  picker.setAttribute("webkitdirectory", "");
  const files = await new Promise<File[]>((resolve) => {
    picker.onchange = () => resolve(Array.from(picker.files ?? []));
    picker.oncancel = () => resolve([]);
    picker.click();
  });
  const entries: Entry[] = [],
    folders = new Map<string, string>();
  for (const file of files) {
    const parts = file.webkitRelativePath.split("/").slice(0, -1);
    let path = "",
      target = parent;
    for (const part of parts) {
      path += "/" + part;
      let id = folders.get(path);
      if (!id) {
        const folder = makeEntry(part, "folder", target);
        entries.push(folder);
        folders.set(path, folder.id);
        id = folder.id;
      }
      target = id;
    }
    entries.push({
      ...makeEntry(file.name, kind(file), target, file.size),
      uri: URL.createObjectURL(file),
    });
  }
  return entries;
}
