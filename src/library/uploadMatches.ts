import type { Entry } from "./model";

export type Peer = {
  origin: "cloud" | "queue" | "selection" | "device";
  name: string;
  file?: Entry;
  photoId?: string;
};
export type Decision = "keep" | "skip";
export type Match = {
  key: string;
  incoming: Entry;
  peer: Peer;
  reason: "identical" | "name" | "folder";
  decision?: Decision;
  proposed: string;
};

export function chooseMatches(
  choices: Map<string, Decision>, matches: Match[], current: Match, choice: Decision, all: boolean,
) {
  const next = new Map(choices);
  next.set(current.key, choice);
  if (all && current.reason !== "folder") {
    for (const match of matches) {
      if (!match.decision && match.reason === current.reason) next.set(match.key, choice);
    }
  }
  return next;
}

// Use an opaque group ID so file fingerprints never leave this comparison.
export async function sourceGroups(
  entries: Entry[],
  fingerprint?: (uri: string) => Promise<string>,
  signal?: AbortSignal,
  photos?: Map<string,string>,
) {
  const files = entries.filter(file => file.kind !== "folder" && file.uri);
  const sizes = new Map<number, number>();
  for (const file of files) sizes.set(file.size, (sizes.get(file.size) ?? 0) + 1);
  const hashes = new Map<string, string>();
  const sources = new Map<string, string>();
  const groups = new Map<string, string>();
  for (const file of files) {
    if (signal?.aborted) break;
    const uri = file.uri!;
    let group = sources.get(uri);
    const photo = photos && file.kind === "image";
    if ((!group || photo) && fingerprint && (photo || sizes.has(0) || sizes.get(file.size)! > 1)) {
      const hash = await fingerprint(uri).catch(() => undefined);
      if (photo && !hash) throw Error("Could not read " + file.name);
      if (hash) {
        if (photo) photos.set(file.id, hash);
        group = hashes.get(hash) ?? file.id;
        hashes.set(hash, group);
      }
    }
    group ??= file.id;
    sources.set(uri, group);
    groups.set(file.id, group);
  }
  return groups;
}

export function planUploads(
  entries: Entry[],
  target: string | null,
  groups: Map<string, string>,
  existing: Peer[],
  choices: Map<string, Decision>,
  saved?: Map<string,Peer>,
) {
  const folders = new Set(entries.filter(f => f.kind === "folder").map(f => f.id));
  const destination = (file: Entry) => file.parent && folders.has(file.parent) ? file.parent : target;
  // A generated suffix must not take another selected file's original name.
  const requested = new Map<string | null, Set<string>>();
  for (const file of entries) {
    const parent = destination(file);
    if (!requested.has(parent)) requested.set(parent, new Set());
    requested.get(parent)!.add(file.name.toLowerCase());
  }
  const siblings = new Map<string | null, Map<string, Peer>>();
  const root = new Map(existing.map(peer => [peer.name.toLowerCase(), peer]));
  siblings.set(target, root);
  const retained = new Map<string, Peer>();
  const skipped = new Set<string>();
  const matches: Match[] = [];
  const batch: Entry[] = [];
  const renamed: string[] = [];
  for (const incoming of entries) {
    const parent = destination(incoming);
    if (parent && skipped.has(parent)) {
      skipped.add(incoming.id);
      continue;
    }
    const names = siblings.get(parent) ?? new Map<string, Peer>();
    siblings.set(parent, names);
    const group = groups.get(incoming.id);
    const identical = saved?.get(incoming.id) ?? (group ? retained.get(group) : undefined);
    const collision = names.get(incoming.name.toLowerCase());
    const peer = identical ?? collision;
    let name = incoming.name;
    if (peer) {
      const reason = identical ? "identical" : incoming.kind === "folder" ? "folder" : "name";
      const key = JSON.stringify([incoming.id, reason, peer.origin, peer.file?.id ?? peer.photoId, peer.name]);
      const decision = choices.get(key);
      const dot = incoming.kind === "folder" ? -1 : name.lastIndexOf(".");
      const base = dot > 0 ? name.slice(0, dot) : name;
      const ext = dot > 0 ? name.slice(dot) : "";
      if (collision) {
        let n = 2;
        do { name = base + " (" + n++ + ")" + ext; }
        while (names.has(name.toLowerCase()) || requested.get(parent)!.has(name.toLowerCase()));
      }
      matches.push({ key, incoming, peer, reason, decision, proposed: name });
      if (decision === "skip") {
        skipped.add(incoming.id);
        continue;
      }
    }
    if (parent === target && name !== incoming.name) renamed.push(name);
    const file = { ...incoming, parent, name };
    const kept: Peer = { origin: "selection", name, file };
    batch.push(file);
    names.set(name.toLowerCase(), kept);
    // Skipping a name conflict must never remove the only retained copy of a group.
    if (group && !identical) retained.set(group, kept);
  }
  const files = batch.filter(file => file.kind !== "folder").length;
  return { matches, batch, renamed, files, skipped: entries.length - folders.size - files };
}
