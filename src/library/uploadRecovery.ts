import type { Entry } from "./model";
import type { Transfer } from "../services/workspace";

export type RecoveryMatch = { job: Transfer; file: Entry; exact: boolean };

export function needsOriginal(job: Transfer, account: string) {
  return job.direction === "Upload" && job.status === "Failed" && !job.verifying &&
    job.file.owner === account && !!job.file.uri && !job.hasSnapshot;
}

// SAF represents the same document differently when picked by itself and
// when reached through a directory. Never compare just the last path segment.
function identity(uri?: string) {
  if (!uri) return;
  const parts = /^content:\/\/([^/]+)\/(?:tree\/[^/]+\/)?document\/([^/?#]+)$/.exec(uri);
  return parts ? parts[1] + "/" + parts[2] : uri;
}

function key(file: Entry) {
  return JSON.stringify([file.name, file.size]);
}

export function recoveryMatches(jobs: Transfer[], files: Entry[], account: string) {
  const sources = new Map<string, Entry>();
  const byName = new Map<string, Entry[]>();
  for (const file of files) {
    if (!file.uri?.startsWith("content://") || file.kind === "folder") continue;
    const id = identity(file.uri)!;
    if (sources.has(id)) continue;
    sources.set(id, file);
    const group = byName.get(key(file)) ?? [];
    group.push(file);
    byName.set(key(file), group);
  }
  const uploads = jobs.filter(job => job.direction === "Upload" && job.file.owner === account);
  const failed = uploads.filter(job => needsOriginal(job, account));
  const blocked = new Set<string>();
  const names = new Map<string, number>();
  const destinations = new Map<string, number>();
  const destination = (file: Entry) => JSON.stringify([file.parent, file.name.toLowerCase()]);
  for (const job of uploads) {
    if (job.status === "Cancelled") continue;
    const name = key(job.file);
    names.set(name, (names.get(name) ?? 0) + 1);
    const dest = destination(job.file);
    destinations.set(dest, (destinations.get(dest) ?? 0) + 1);
    if (!needsOriginal(job, account) && job.file.uri) blocked.add(identity(job.file.uri)!);
  }
  const candidates: RecoveryMatch[] = [];
  const used = new Map<string, number>();
  for (const job of failed) {
    if (destinations.get(destination(job.file)) !== 1) continue;
    const same = sources.get(identity(job.file.uri)!);
    const name = key(job.file);
    const possible = byName.get(name);
    const file = same ?? (job.file.size > 0 && names.get(name) === 1 && possible?.length === 1 ? possible[0] : undefined);
    if (!file || file.size <= 0 || (job.file.size > 0 && file.size !== job.file.size) ||
        (job.file.name !== file.name && !job.hasDigest)) continue;
    const id = identity(file.uri)!;
    if (blocked.has(id)) continue;
    used.set(id, (used.get(id) ?? 0) + 1);
    candidates.push({ job, file, exact: !!same });
  }
  return candidates.filter(({ file }) => used.get(identity(file.uri)!) === 1);
}
