export type Kind =
  "folder" | "document" | "image" | "video" | "audio" | "other";
export interface Entry {
  singleViewConfirmed?: boolean;
  passwordRevision?: string;
  shareOptions?: import("../services/shareTools").ShareOptions;
  previewOnly?: boolean;
  backupVersion?: string;
  deletionPending?: boolean;
  owner?: string;
  sharingSummary?: string;
  shareAccess?: { permission: string; inherited?: boolean; recipients?: number; expires?: string };
  mime?: string;
  children?: number;
  id: string;
  parent: string | null;
  name: string;
  kind: Kind;
  size: number;
  modified: number;
  created?: number;
  capturedAt?: number;
  favorite: boolean;
  trashed: boolean;
  trashedAt?: number;
  accessed?: number;
  offline?: boolean;
  shared?: string;
  aspectRatio?:number;sourceId?: string;
  access?: "Restricted" | "Anyone with the link";
  people?: { email: string; role: "Viewer" | "Editor" }[];
  uri?: string;
  excerpt?: string;
}
export const capacity = 100 * 1000 ** 3;
export function formatSize(bytes: number) {
  const units = ["B", "KB", "MB", "GB", "TB"];
  const i = Math.min(
    4,
    Math.floor(Math.log(Math.max(1, bytes)) / Math.log(1000)),
  );
  return Number((bytes / 1000 ** i).toFixed(1)) + " " + units[i];
}
export function newId() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2);
}
export function makeEntry(
  name: string,
  kind: Kind,
  parent: string | null,
  size = 0,
): Entry {
  return {
    name,
    kind,
    parent,
    size,
    id: newId(),
    created: Date.now(),
    modified: Date.now(),
    favorite: false,
    trashed: false,
  };
}
export function subtree(files: Pick<Entry, "id" | "parent">[], roots: string[]): Set<string> {
  const children = new Map<string, string[]>();
  for (const file of files)
    if (file.parent) {
      if (!children.has(file.parent)) children.set(file.parent, []);
      children.get(file.parent)!.push(file.id);
    }
  const found = new Set<string>();
  const queue = [...roots];
  while (queue.length) {
    const id = queue.pop()!;
    if (found.has(id)) continue;
    found.add(id);
    for (const child of children.get(id) ?? []) queue.push(child);
  }
  return found;
}
export type Change =
  | { type: "create"; entry: Entry }
  | { type: "rename"; id: string; name: string }
  | { type: "move" | "copy"; ids: string[]; parent: string | null }
  | { type: "trash" | "restore" | "purge" | "favorite"; ids: string[] };
function validName(
  files: Entry[],
  parent: string | null,
  name: string,
  exclude?: string,
) {
  if (!name.trim() || /[\\/]/.test(name))
    throw Error("Enter a name without path separators.");
  if (
    files.some(
      (f) =>
        f.id !== exclude &&
        !f.trashed &&
        f.parent === parent &&
        f.name.toLowerCase() === name.trim().toLowerCase(),
    )
  )
    throw Error("That name already exists here.");
}
export function applyChange(
  files: Entry[],
  change: Change,
  quota = capacity,
): Entry[] {
  function destination(parent: string | null) {
    if (
      parent !== null &&
      !activeFiles(files).some((f) => f.id === parent && f.kind === "folder")
    )
      throw Error("Choose an available folder.");
  }
  if (change.type === "create") {
    const e = change.entry;
    destination(e.parent);
    validName(files, e.parent, e.name);
    if (files.reduce((s, f) => s + f.size, 0) + e.size > quota)
      throw Error("Your workspace is full.");
    return [...files, { ...e, name: e.name.trim() }];
  }
  if (change.type === "rename") {
    const f = files.find((e) => e.id === change.id && !e.trashed);
    if (!f) throw Error("File unavailable.");
    validName(files, f.parent, change.name, f.id);
    return files.map((e) =>
      e === f ? { ...e, name: change.name.trim(), modified: Date.now() } : e,
    );
  }
  const chosen = new Set(change.ids);
  const all = subtree(files, change.ids);
  if (change.type === "purge") return files.filter((f) => !all.has(f.id));
  if (change.type === "favorite")
    return files.map((f) =>
      chosen.has(f.id) ? { ...f, favorite: !f.favorite } : f,
    );
  if (change.type === "trash")
    return files.map((f) => (chosen.has(f.id) ? { ...f, trashed: true } : f));
  if (change.type === "restore") {
    let result = [...files];
    for (const f of files.filter((f) => chosen.has(f.id) && f.trashed)) {
      const parent = activeFiles(result).some((e) => e.id === f.parent)
        ? f.parent
        : null;
      const name = uniqueName(result, parent, f.name);
      result = result.map((e) =>
        e.id === f.id ? { ...f, parent, name, trashed: false } : e,
      );
    }
    return result;
  }
  if (change.type !== "move" && change.type !== "copy") return files;
  destination(change.parent);
  if (change.parent && all.has(change.parent))
    throw Error("Choose a destination outside the selection.");
  const live = activeFiles(files);
  const roots = live.filter(
    (f) => chosen.has(f.id) && !(f.parent && all.has(f.parent)),
  );
  let out = [...files];
  if (change.type === "move") {
    for (const f of roots) {
      validName(out, change.parent, f.name, f.id);
      out = out.map((e) =>
        e === f ? { ...e, parent: change.parent, modified: Date.now() } : e,
      );
    }
    return out;
  }
  const ids = new Map(
    live.filter((f) => all.has(f.id)).map((f) => [f.id, newId()]),
  );
  const rootIds = new Set(roots.map((f) => f.id));
  for (const f of live.filter((f) => ids.has(f.id))) {
    const root = rootIds.has(f.id);
    const parent = root ? change.parent : ids.get(f.parent!)!;
    out.push({
      ...f,
      id: ids.get(f.id)!,
      parent,
      name: root ? uniqueName(out, parent, f.name) : f.name,
      created: Date.now(),
      modified: Date.now(),
    });
  }
  if (out.reduce((sum, f) => sum + f.size, 0) > quota)
    throw Error("Your workspace is full.");
  return out;
}
function uniqueName(files: Entry[], parent: string | null, base: string) {
  const names = new Set(
    files
      .filter((f) => f.parent === parent && !f.trashed)
      .map((f) => f.name.toLowerCase()),
  );
  let name = base;
  let n = 1;
  while (names.has(name.toLowerCase())) name = base + " (" + ++n + ")";
  return name;
}
export function activeFiles<T extends Pick<Entry, "id" | "parent" | "trashed">>(files: T[]) {
  const hidden = subtree(
    files,
    files.filter((f) => f.trashed).map((f) => f.id),
  );
  return files.filter((f) => !hidden.has(f.id));
}

export function storageTotals(files: Pick<Entry, "id" | "parent" | "trashed" | "size" | "kind">[]) {
  const totals = { image: 0, video: 0, document: 0, audio: 0, other: 0, trash: 0 };
  const live = new Set(activeFiles(files));
  for (const file of files) {
    if (file.kind !== "folder") totals[live.has(file) ? file.kind : "trash"] += file.size;
  }
  return totals;
}

export function isPdf(file: Pick<Entry, "mime" | "name">) {
  if (file.mime && file.mime !== "application/octet-stream") return file.mime.toLowerCase() === "application/pdf";
  return /\.pdf$/i.test(file.name);
}

export function kindFromName(name: string): Kind {
  const extension = name.split(".").pop()?.toLowerCase() ?? "";
  if (["jpg", "jpeg", "png", "webp", "heic", "gif"].includes(extension))
    return "image";
  if (["mp4", "mov", "mkv", "webm"].includes(extension)) return "video";
  if (["mp3", "wav", "ogg", "m4a"].includes(extension)) return "audio";
  if (["pdf", "txt", "csv", "doc", "docx", "pptx", "xlsx"].includes(extension))
    return "document";
  return "other";
}
