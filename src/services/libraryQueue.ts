import type * as Expo from "expo-modules-core";
import type { Entry } from "../library/model";
import type { Transfer } from "./workspace";
import { sharedDetail } from "./sharing";
import { api } from "./supabase";

export interface UploadProgress {
  verifying?: boolean;
  id: string;
  account: string;
  generation: number;
  done: number;
  total: number;
  speed: number;
}
export interface QueueStatus {
  generation?: number;
  direction: "upload" | "download";
  source?: string;
  backupVersion?: string;
  version: string;
  account: string;
  verifying?: boolean;
  waitingFor?: Transfer["waitingFor"];
  name?: string;
  kind?: Entry["kind"];
  parent?: string | null;
  state:
    "running" | "paused" | "complete" | "failed" | "cancelled" | "cancelling";
  total: number;
  done: number;
  speed?: number;
}
interface NativeQueue {
  addListener?(name: "uploadProgress", listener: (sample: UploadProgress) => void): { remove(): void };
  setConcurrency?(account: string, limit: number): Promise<void>;
  setWifiOnly(account: string, wifi: boolean): Promise<void>;
  setUploadNotifications?(account: string, enabled: boolean): Promise<void>;
  uploadFingerprint?(account: string, source: string): Promise<string>;
  enqueue(request: string): Promise<string>;
  status(id: string): Promise<string | null>;
  list(account: string): Promise<string[]>;
  command(
    id: string,
    action: "pause" | "resume" | "retry" | "cancel",
  ): Promise<void>;
}
function optionalQueue() {
  const { requireOptionalNativeModule } =
    // eslint-disable-next-line @typescript-eslint/no-require-imports -- load native bindings only when invoked
    require("expo-modules-core") as typeof Expo;
  return requireOptionalNativeModule<NativeQueue>("CloudStorage");
}
export function observeUploadProgress(listener: (sample: UploadProgress) => void) {
  const subscription = optionalQueue()?.addListener?.("uploadProgress", listener);
  return () => subscription?.remove();
}
function queue() {
  const engine = optionalQueue();
  if (!engine)
    throw Error(
      "Secure transfers require an Android build with CloudStorage installed.",
    );
  return engine;
}
export async function setTransferConcurrency(account: string, limit: number) {
  const native = queue();
  if (!native.setConcurrency) throw Error("Update the Android app to change the transfer limit.");
  await native.setConcurrency(account, limit);
}

export async function setTransferWifiOnly(account: string, wifi: boolean) {
  await optionalQueue()?.setWifiOnly(account, wifi);
}

export async function setUploadNotifications(account: string, enabled: boolean) {
  await optionalQueue()?.setUploadNotifications?.(account, enabled);
}

export async function findDuplicateUploads(account: string | undefined, entries: Entry[]) {
  const files = entries.filter(file => file.kind !== "folder" && file.uri);
  const sizes = new Map<number, number>();
  for (const file of files) sizes.set(file.size, (sizes.get(file.size) ?? 0) + 1);
  const native = optionalQueue();
  const hashes = new Set<string>();
  const sources = new Set<string>();
  const duplicates = new Set<string>();
  const unknownSizes = sizes.has(0);
  for (const file of files) {
    const uri = file.uri!;
    if (sources.has(uri)) {
      duplicates.add(file.id);
      continue;
    }
    sources.add(uri);
    if ((!unknownSizes && sizes.get(file.size) === 1) || !account || !native?.uploadFingerprint) continue;
    const hash = await native.uploadFingerprint(account, uri).catch(() => undefined);
    if (!hash) continue;
    if (hashes.has(hash)) duplicates.add(file.id);
    hashes.add(hash);
  }
  return duplicates;
}
export async function enqueueCopies(
  account: string,
  wifi: boolean,
  ids: string[],
  destination: string | null,
  remember: (job: Transfer) => Promise<void>,
  sharedSource = false,
) {
  queue(); // Require native support before the server creates any folders.
  if (sharedSource && ids.length === 1) {
    const { file } = await sharedDetail(ids[0]);
    if (file.kind === "folder") throw Error("Select an individual shared file to copy.");
    await enqueue(account, wifi, "Upload", [{ ...file, parent: destination }], remember, true);
    return;
  }
  const { data, error } = await api.rpc("cloud_prepare_copy", {
    ids,
    destination,
  });
  if (error) throw Error(error.message);
  const files: Entry[] = data.map(
    (
      row: Pick<Entry, "id" | "owner" | "parent" | "name" | "size" | "kind">,
    ) => {
      if (row.owner !== account) throw Error("Account changed.");
      return { ...row, favorite: false, trashed: false, modified: Date.now() };
    },
  );
  await enqueue(account, wifi, "Upload", files, remember, true);
}
export async function enqueue(
  account: string,
  wifi: boolean,
  direction: Transfer["direction"],
  files: Entry[],
  remember: (job: Transfer) => Promise<void>,
  copy = false,
) {
  const native = queue();
  const parents = new Map<string, string>();
  let accepted = 0;
  try {
    for (const file of files) {
      const parent = parents.get(file.parent ?? "") ?? file.parent;
      if (file.kind === "folder") {
        if (direction === "Download")
          throw Error("Select the files inside the folder for download.");
        const { data, error } = await api.rpc("cloud_add_folder", {
          parent,
          label: file.name,
        });
        if (error) throw Error(error.message);
        parents.set(file.id, data);
        continue;
      }
      if (direction === "Upload" && !copy && !file.uri)
        throw Error("The selected file has no readable source.");
      const details =
        direction === "Upload"
          ? {
              direction: "upload",
              requiresCharging: file.backupWhileCharging,
              backupVersion: file.backupVersion,
              ...(copy ? { copyFrom: file.id, ...(file.shared === "with" ? { copyOwner: file.owner } : {}) } : { source: file.uri }),
              parent,
              name: file.name,
              kind: file.kind,
            }
          : { direction: "download", version: file.id };
      const id = await native.enqueue(
        JSON.stringify({ ...details, account, wifi }),
      );
      accepted++;
      await remember({ id, file, direction, progress: 0, status: "Running",
        waitingFor: direction === "Upload" ? "queue" : undefined });
    }
  } catch (e) {
    throw Error(
      (accepted ? accepted + " transfer(s) queued. " : "") +
        (e instanceof Error ? e.message : "Transfer unavailable."),
    );
  }
}
async function statusFor(native: NativeQueue, id: string): Promise<QueueStatus | null> {
  const value = await native.status(id);
  return value === null ? null : JSON.parse(value);
}

async function readNative(job: Transfer): Promise<Transfer> {
  const status = await statusFor(queue(), job.id).catch(error => {
    if (!job.verifying) throw error;
    return null;
  });
  return status ? fromNative(job, status) : job;
}
function needsServerStatus(job: Transfer) {
  return job.direction === "Upload" && job.status === "Running" && job.verifying &&
    job.waitingFor !== "network" && Date.now() - (job.measuredAt ?? 0) >= 1500;
}
export async function readQueue(job: Transfer): Promise<Transfer> {
  const next = await readNative(job);
  if (!needsServerStatus(next)) return next;
  const measuredAt = Date.now();
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);
  const { data } = await Promise.resolve(api.from("cloud_transfers").select("status")
    .eq("user_id", next.file.owner).eq("id", next.file.id).abortSignal(controller.signal).maybeSingle())
    .finally(() => clearTimeout(timeout));
  return reconcileServerStatus(next, data?.status, measuredAt);
}
function reconcileServerStatus(next: Transfer, status: string | undefined, measuredAt: number): Transfer {
  if (status === "complete")
    return { ...next, status: "Complete", verifying: false, waitingFor: undefined, transferredBytes: next.file.size, progress: 100 };
  if (status === "failed" || status === "cancelled")
    return { ...next, status: status === "failed" ? "Failed" : "Cancelled", waitingFor: undefined, verifying: false };
  return { ...next, measuredAt };
}
export async function readQueueBatch(account: string, jobs: Transfer[]): Promise<Transfer[]> {
  const snapshots = await Promise.all(jobs.map(job => readNative(job).catch(() => job)));
  const pending = snapshots.filter(job => job.file.owner === account && needsServerStatus(job));
  const checked = new Map<string, Transfer>();
  for (let start = 0; start < pending.length; start += 80) {
    const group = pending.slice(start, start + 80);
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 8000);
    try {
      const { data, error } = await api.from("cloud_transfers").select("id,status")
        .eq("user_id", account).in("id", group.map(job => job.file.id)).abortSignal(controller.signal);
      if (error || !data) continue;
      const statuses = new Map(data.map(row => [row.id, row.status]));
      const measuredAt = Date.now();
      for (const job of group) checked.set(job.id, reconcileServerStatus(job, statuses.get(job.file.id), measuredAt));
    } catch {
      // Keep the native snapshot until the server can be reached again.
    } finally {
      clearTimeout(timeout);
    }
  }
  return snapshots.map(job => checked.get(job.id) ?? job);
}
function fromNative(job: Transfer, s: QueueStatus): Transfer {
  const states = {
    running: "Running",
    paused: "Paused",
    complete: "Complete",
    failed: "Failed",
    cancelled: "Cancelled",
    cancelling: "Cancelling",
  } as const;
  return {
    ...job,
    file: {
      ...job.file,
      id: s.version,
      owner: s.direction === "upload" ? s.account : job.file.owner ?? s.account,
      size: s.total || job.file.size,
      uri: s.direction === "download" ? undefined : s.source ?? job.file.uri,
      backupVersion: s.backupVersion ?? job.file.backupVersion,
    },
    status: states[s.state],
    generation: s.generation,
    error: undefined,
    speed: s.verifying || s.waitingFor ? 0 : s.speed,
    waitingFor: s.state === "running" ? s.waitingFor : undefined,
    transferredBytes: s.done,
    verifying: s.verifying,
    progress:
      s.state === "complete"
        ? 100
        : s.total > 0
          ? Math.floor((100 * s.done) / s.total)
          : 0,
  };
}
export async function restoreQueue(account: string, cached: Transfer[]) {
  const native = optionalQueue();
  if (!native) return cached;
  const jobs: Transfer[] = [];
  const old = new Map(cached.map((job) => [job.id, job]));
  for (const id of await native.list(account)) {
    const state = await statusFor(native, id).catch(() => null);
    if (!state) {
      // One unreadable status must not prevent the other jobs from recovering.
      const previous = old.get(id);
      if (previous) jobs.push(previous);
      continue;
    }
    if (state.account !== account) continue;
    const previous = old.get(id);
    if (previous?.status === "Complete" && previous.file.id === state.version &&
        previous.direction === "Upload" && state.verifying && state.state === "running") {
      jobs.push(previous);
      continue;
    }
    const file = previous?.file ?? {
      id: state.version,
      name: state.name ?? "Downloaded file",
      kind: state.kind ?? "other",
      parent: state.parent ?? null,
      size: state.total,
      modified: 0,
      favorite: false,
      trashed: false,
    };
    jobs.push(
      fromNative(
        previous ?? {
          id,
          file,
          direction: state.direction === "upload" ? "Upload" : "Download",
          status: "Running",
          progress: 0,
        },
        state,
      ),
    );
  }
  return jobs;
}
export async function controlQueue(
  id: string,
  action: "pause" | "resume" | "retry" | "cancel",
) {
  await queue().command(id, action);
}
