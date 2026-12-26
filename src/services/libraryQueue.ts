import {limits,outside} from "../library/transferLimits";
import type * as Expo from "expo-modules-core";
import { newId, type Entry } from "../library/model";
import type { Transfer } from "./workspace";
import { sharedDetail } from "./sharing";
import { restrictExport } from "./shareTools";
import { api } from "./supabase";
import { sourceGroups } from "../library/uploadMatches";
import { fairIntake } from "../library/backupPlan";
import type { BatchAction, BatchResult } from "../library/uploadProgress";
import type { RecoveryMatch } from "../library/uploadRecovery";

export interface UploadProgress {
  notificationAction?: "pause" | "resume" | "cancel";
  uploadedAt?: number;
  verifying?: boolean;
  id: string;
  account: string;
  generation: number;
  done: number;
  total: number;
  speed: number;
}
export interface QueueStatus {
  queuedAt?:number;
  priorityAt?: number;
  retryAt?: number;
  alreadyBackedUp?: boolean;
  finishedAt?: number;
  localInput?: string;
  sourceDigest?: string;
  selection?: string;
  batchPaused?: boolean;
  sourceUnavailable?: boolean;
  needsSpace?: boolean;
  uploadedAt?: number;
  uploadBatch?: string;
  generation?: number;
  direction: "upload" | "download";
  source?: string;
  backupVersion?: string;
  version: string;
  account: string;
  verifying?: boolean;
  queued?: boolean;
  waitingFor?: Transfer["waitingFor"] | "charging";
  name?: string;
  kind?: Entry["kind"];
  parent?: string | null;
  state:
    "running" | "paused" | "complete" | "failed" | "cancelled" | "cancelling";
  total: number;
  done: number;
  speed?: number;
}
export interface UploadActivity {
  bytesPerSecond?: number;
  sharedSeconds: number;
  wifi: number;
  mobile: number;
  other: number;
  photos: number;
  photoLimit: number;
  others: number;
  otherLimit: number;
}

export async function prioritizeUpload(account: string, id: string) {
  const engine = optionalQueue();
  if (!engine?.prioritizeUpload) throw Error("Update the Android app to change upload priority.");
  return engine.prioritizeUpload(account, id);
}

export function readUploadActivity(account: string) {
  return optionalQueue()?.uploadActivity?.(account);
}

export async function photoLocation(account:string,job:string){
 const native=optionalQueue();
 if(!native?.photoLocation)throw Error("Photo location search requires an updated Android build.");
 return native.photoLocation(account,job);
}
interface NativeQueue {
  photoLocation?(account:string,job:string):Promise<number[]>;
  prioritizeUpload?(account: string, id: string): Promise<number>;
  uploadActivity?(account: string): Promise<UploadActivity>;
  publicDownloads?: boolean;
  createDownloadFolder?(account: string, path: string): Promise<void>;
  beginSelection?(account: string, rows: string): Promise<string>;
  finishSelection?(account: string, batch: string): Promise<void>;
  reconnectUpload?(account: string, target: string): Promise<boolean>;
  commandUploads?(account: string, targets: string, action: BatchAction): Promise<string>;
  addListener?(name: "uploadProgress", listener: (sample: UploadProgress) => void): { remove(): void };
  setConcurrency?(account: string, limit: number): Promise<void>;
  setWifiOnly(account: string, wifi: boolean): Promise<void>;
  setBudget?(account:string,daily:number,battery:number):Promise<void>;
  setTransferLimits?(account:string,start:number,end:number,rate:number):Promise<void>;
  setUploadPolicy?(account: string, wifi: boolean, combine: boolean, charging: boolean): Promise<void>;
  setUploadNotifications?(account: string, enabled: boolean): Promise<void>;
  uploadFingerprint?(account: string, source: string): Promise<string>;
  enqueue(request: string): Promise<string>;
  status(id: string): Promise<string | null>;
  list(account: string): Promise<string[]>;
  waitingUploads?(account: string): Promise<string[]>;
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
export interface BackgroundTransfers {
  addListener(event: "transferSessionNeeded", listener: (event: { account: string }) => void): { remove(): void };
  renewTransferSession(account: string, token: string, expires: number): void;
  clearTransferSession(): void;
}
export function backgroundTransfers() {
  const engine = optionalQueue() as (NativeQueue & Partial<BackgroundTransfers>) | null;
  return engine?.renewTransferSession && engine.clearTransferSession && engine.addListener
    ? engine as BackgroundTransfers : undefined;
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

export async function setTransferPolicy(account: string, prefs: Record<string, boolean>) {
  const native = optionalQueue();
  const {start,end,rate,daily,battery}=limits(prefs);
  if(native?.setBudget)await native.setBudget(account,daily,battery);
  else if(daily||battery)throw Error("Update Android to use transfer budgets.");
  if(native?.setTransferLimits)await native.setTransferLimits(account,start,end,rate);
  else if(start!==end||rate)throw Error("Update the Android app to use backup hours and mobile limits.");
  const wifi = !!prefs["Wi-Fi only"];
  if (native?.setUploadPolicy) {
    // Clear charging constraints on existing backups in older Android clients.
    await native.setUploadPolicy(account, wifi, !wifi && prefs.Multipath !== false, false);
  } else await native?.setWifiOnly(account, wifi);
}

export async function setUploadNotifications(account: string, enabled: boolean) {
  await optionalQueue()?.setUploadNotifications?.(account, enabled);
}

export async function findDuplicateUploads(account: string | undefined, entries: Entry[], signal?: AbortSignal) {
  const native = optionalQueue();
  const photos = new Map<string,string>();
  const fingerprint = account && native?.uploadFingerprint
    ? (uri:string) => native.uploadFingerprint!(account, uri)
    : typeof window !== "undefined" && typeof crypto !== "undefined" && crypto.subtle
    ? async (uri:string) => {
        if (!uri.startsWith("blob:") && !uri.startsWith("data:")) throw Error("Local image required");
        const bytes = await (await fetch(uri,{signal})).arrayBuffer();
        return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",bytes)), b=>b.toString(16).padStart(2,"0")).join("");
      } : undefined;
  if (!fingerprint && entries.some(e=>e.kind==="image" && e.uri)) throw Error("Update the app to compare photos.");
  const groups=await sourceGroups(entries,fingerprint,signal,photos);
  async function lookup(abort?:AbortSignal) {
    const saved=new Map<string,import("../library/uploadMatches").Peer>();
    const rows=[...photos];
    for(let i=0;i<rows.length;i+=500){
      const batch=rows.slice(i,i+500);
      const request=api.rpc("cloud_photo_matches",{hashes:batch.map(row=>row[1])});
      if(abort) request.abortSignal(abort);
      const {data,error}=await request;
      if(error || !Array.isArray(data)) throw Error("Could not check cloud photos.");
      for(const match of data) saved.set(batch[match.position-1][0],{origin:"cloud",name:match.name,photoId:match.id});
    }
    return saved;
  }
  return {groups,lookup,saved:await lookup(signal)};
}
export async function enqueueCopies(
  account: string,
  wifi: boolean,
  ids: string[],
  destination: string | null,
  remember: (job: Transfer) => Promise<void>,
  sharedSource = false,
  uploadBatch?: string,
) {
  queue(); // Require native support before the server creates any folders.
  if (sharedSource && ids.length === 1) {
    const { file, once, passwordRevision, options } = await sharedDetail(ids[0]);
    if (restrictExport(options)) throw Error("The owner disabled copying.");
    if (passwordRevision) throw Error("Password-protected files can’t be copied.");
    if (once) throw Error("View-once files can’t be copied.");
    if (file.kind === "folder") throw Error("Select an individual shared file to copy.");
    await enqueue(account, wifi, "Upload", [{ ...file, parent: destination }], remember, true, uploadBatch);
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
  await enqueue(account, wifi, "Upload", files, remember, true, uploadBatch);
}
export async function enqueueDownloads(
  account: string, wifi: boolean,
  { files, directories }: Awaited<ReturnType<typeof import("../library/downloadPlan").downloadPlan>>,
  zip: boolean, remember: (job: Transfer) => Promise<void>,
) {
  const native = queue();
  if (!native.publicDownloads) throw Error("Saving to Downloads requires the updated Android app on Android 10 or later.");
  if (!zip) {
    const parents = new Set([...directories.map(path => path.slice(0, -1)), ...files.map(item => item.path)]
      .map(path => path.slice(0, path.lastIndexOf("/") + 1)));
    for (const path of directories) {
      if (!parents.has(path)) await native.createDownloadFolder!(account, path);
    }
  }
  const members = files.map(({ file, path }) => ({ version: file.id, path }));
  const top = new Set([...directories, ...files.map(item => item.path)].map(path => path.split("/")[0]));
  const archive = (top.size === 1 && directories.length ? directories[0].slice(0, -1) : "Downloads") + ".zip";
  const size = files.reduce((sum, item) => sum + item.file.size, 0);
  const jobs = zip ? [{
    file: { ...files[0]?.file, id: newId(), name: archive, kind: "other" as const, size, parent: null,
      modified: Date.now(), favorite: false, trashed: false, uri: undefined },
    path: archive,
  }] : files;
  for (const { file, path } of jobs) {
    const id = await native.enqueue(JSON.stringify({
      account, wifi, direction: "download", version: zip ? members[0]?.version ?? file.id : file.id,
      name: file.name, kind: file.kind, path, size: file.size,
      archive: zip ? { members, directories } : undefined,
    }));
    await remember({ id, file, direction: "Download", progress: 0, status: "Running" });
  }
}

export async function enqueue(
  account: string,
  wifi: boolean,
  direction: Transfer["direction"],
  files: Entry[],
  remember: (job: Transfer) => Promise<void>,
  copy = false,
  uploadBatch?: string,
) {
  const native = queue();
  const parents = new Map<string, { id: string; name: string }>();
  // The progress session can span separate imports. Give each manual
  // selection its own controls, even when a previous import is still running.
  const selection = direction === "Upload" && !files[0]?.backupVersion ? newId() : undefined;
  if (selection && !copy) files = fairIntake(files);
  let accepted = 0;
  let intake: { batch: string; ids: string[] } | undefined;
  if (direction === "Upload" && !copy && selection && files.length > 1 && native.beginSelection && native.finishSelection &&
      files.every(file => file.kind !== "folder" && file.uri)) {
    intake = JSON.parse(await native.beginSelection(account, JSON.stringify(files.map(file => ({
      direction: "upload", account, wifi, selection, uploadBatch, parent: file.parent ?? null,
      name: file.name, kind: file.kind, source: file.uri, size: file.size,
      backupVersion: file.backupVersion,
    })))));
  }
  try {
    for (const file of files) {
      const group = parents.get(file.parent ?? "");
      const parent = group?.id ?? file.parent;
      if (file.kind === "folder") {
        if (direction === "Download")
          throw Error("Select the files inside the folder for download.");
        const { data, error } = await api.rpc("cloud_add_folder", {
          parent,
          label: file.name,
        });
        if (error) throw Error(error.message);
        parents.set(file.id, { id: data, name: file.name });
        continue;
      }
      if (direction === "Upload" && !copy && !file.uri)
        throw Error("The selected file has no readable source.");
      const details =
        direction === "Upload"
          ? {
              direction: "upload",
              uploadBatch,
              selection,
              size: file.size,
              backupVersion: file.backupVersion,
              ...(copy ? { copyFrom: file.id, ...(file.shared === "with" ? { copyOwner: file.owner } : {}) } : { source: file.uri }),
              parent,
              name: file.name,
              kind: file.kind,
            }
          : { direction: "download", version: file.id };
      const id = await native.enqueue(
        JSON.stringify({ ...details, account, wifi, intakeId: intake?.ids[accepted] }),
      );
      accepted++;
      await remember({ id, file, group, direction, selection, progress: 0, status: "Running",
        waitingFor: direction === "Upload" ? "queue" : undefined });
    }
  } catch (e) {
    throw Error(
      (accepted ? accepted + " transfer(s) queued. " : "") +
        (e instanceof Error ? e.message : "Transfer unavailable."),
    );
  } finally {
    if (intake) await native.finishSelection!(account, intake.batch);
  }
}
async function statusFor(native: NativeQueue, id: string): Promise<QueueStatus | null> {
  const value = await native.status(id);
  return value === null ? null : JSON.parse(value);
}

// Read Android's persisted evidence on demand. Never write fingerprints to
// the workspace, send local paths to the server or download cloud originals.
export async function failedEvidence(account:string, job:Transfer, signal:AbortSignal, replacement?: string) {
  const native=queue();
  const state=await statusFor(native,job.id);
  if (!state || state.account!==account || state.version!==job.file.id ||
      state.state!=="failed" || (state.generation??1)!==(job.generation??1))
    throw Error("Transfer changed");
  let digest=state.sourceDigest;
  let missing=!!state.sourceUnavailable;
  if (replacement) {
    if (!native.uploadFingerprint || signal.aborted) throw Error("Unable to check original.");
    const actual = await native.uploadFingerprint(account, replacement);
    if (digest && digest !== actual) throw Error("Original content changed.");
    return {digest:actual,missing:false,space:false};
  }
  if (!digest && !state.localInput && state.source && native.uploadFingerprint && !signal.aborted) {
    try {
      digest=await native.uploadFingerprint(account,state.source);
      missing=false;
    } catch { missing=true; }
  }
  return {digest,missing,space:!!state.needsSpace};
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
    return { ...next, status: "Complete", finishedAt: measuredAt, verifying: false, waitingFor: undefined, transferredBytes: next.file.size, progress: 100 };
  if (status === "failed" || status === "cancelled")
    return { ...next, finishedAt: measuredAt, status: status === "failed" ? "Failed" : "Cancelled", waitingFor: undefined, verifying: false };
  return { ...next, measuredAt };
}
export async function readQueueBatch(account: string, jobs: Transfer[], prefs:Record<string,boolean>={}): Promise<Transfer[]> {
  const native = optionalQueue();
  const waiting = new Set(await native?.waitingUploads?.(account).catch(() => []));
  // Avoid a promise and a native call for every waiting file. Bound the fallback
  // too, for older Android builds without waitingUploads.
  const snapshots = jobs.slice();
  const delayed=outside(prefs,new Date().getHours());
  const indexes: number[] = [];
  jobs.forEach((job, i) => {
    if ((job.waitingFor==="queue"||job.waitingFor==="window") && waiting.has(job.id)){
      const waitingFor=job.file.backupVersion && delayed?"window":"queue";
      if(job.waitingFor!==waitingFor)snapshots[i]={...job,waitingFor};
    }else indexes.push(i);
  });
  for (let start = 0; start < indexes.length; start += 16) {
    await Promise.all(indexes.slice(start, start + 16).map(async i => {
      const job = jobs[i];
      snapshots[i] = await readNative(job).catch(() => job);
    }));
  }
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
function fromNative(job: Transfer, s: QueueStatus, restoring = false): Transfer {
  const states = {
    running: "Running",
    paused: "Paused",
    complete: "Complete",
    failed: "Failed",
    cancelled: "Cancelled",
    cancelling: "Cancelling",
  } as const;
  const terminal = s.state === "complete" || s.state === "failed" || s.state === "cancelled";
  const previousTime = job.file.id === s.version && job.status === states[s.state] ? job.finishedAt : undefined;
  const next: Transfer = {
    ...job,queuedAt:s.queuedAt??job.queuedAt,
    // Older Android clients can only date transitions observed while running.
    finishedAt: terminal ? s.finishedAt ?? previousTime ?? (restoring ? undefined : Date.now()) : undefined,
    session: s.uploadBatch ?? job.session,
    selection: s.selection ?? job.selection,
    batchPaused: s.batchPaused,
    hasSnapshot: !!s.localInput,
    hasDigest: !!s.sourceDigest,
    alreadyBackedUp: s.alreadyBackedUp,
    file: {
      ...job.file,
      name: s.name ?? job.file.name,
      kind: s.kind ?? job.file.kind,
      id: s.version,
      parent: s.direction === "upload" && s.parent !== undefined ? s.parent : job.file.parent,
      owner: s.direction === "upload" ? s.account : job.file.owner ?? s.account,
      size: s.total || job.file.size,
      uri: s.direction === "download" ? undefined : s.source ?? job.file.uri,
      backupVersion: s.backupVersion ?? job.file.backupVersion,
    },
    status: states[s.state],
    uploadedAt: s.direction === "upload" && (s.state === "complete" || s.verifying)
      ? s.uploadedAt ?? (job.file.id === s.version ? job.uploadedAt : undefined)
      : undefined,
    generation: s.generation,
    error: s.state === "failed" && s.needsSpace
      ? "Not enough phone storage. Free space, then reconnect the original."
      : s.state === "failed" && s.sourceUnavailable
      ? "Original unavailable"
      : undefined,
    priorityAt: s.queued ? s.priorityAt : undefined,
    retryAt: s.state === "running" && !s.queued ? s.retryAt : undefined,
    speed: s.verifying || s.queued || s.waitingFor ? 0 : s.speed,
    waitingFor: s.state !== "running" ? undefined :
      s.queued || s.waitingFor === "charging" ? "queue" : s.waitingFor,
    transferredBytes: s.done,
    verifying: s.verifying,
    progress:
      s.state === "complete"
        ? 100
        : s.total > 0
          ? Math.floor((100 * s.done) / s.total)
          : 0,
  };
  // Preserve identity for unchanged snapshots so an idle queue costs no render or disk write.
  if (next.status === job.status && next.progress === job.progress && next.speed === job.speed &&
      next.transferredBytes === job.transferredBytes && next.generation === job.generation &&
      next.priorityAt === job.priorityAt && next.retryAt === job.retryAt &&
      next.uploadedAt === job.uploadedAt && next.finishedAt === job.finishedAt &&
      next.session === job.session && next.selection === job.selection && next.batchPaused === job.batchPaused &&
      next.hasSnapshot === job.hasSnapshot && next.hasDigest === job.hasDigest && next.file.parent === job.file.parent &&
      next.file.name === job.file.name && next.file.kind === job.file.kind && next.alreadyBackedUp === job.alreadyBackedUp &&
      next.waitingFor === job.waitingFor && next.verifying === job.verifying &&
      next.error === job.error && next.file.id === job.file.id && next.file.size === job.file.size &&
      next.file.uri === job.file.uri && next.file.backupVersion === job.file.backupVersion &&
      next.file.owner === job.file.owner) return job;
  return next;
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
        true,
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

export async function controlUploads(account: string, jobs: Transfer[], action: BatchAction): Promise<BatchResult> {
  const native = queue();
  if (!native.commandUploads) throw Error("Update the Android app to manage a batch.");
  const targets = jobs.map(job => ({ id: job.id, generation: job.generation ?? 1 }));
  return JSON.parse(await native.commandUploads(account, JSON.stringify(targets), action));
}

export async function reconnectUpload(account: string, { job, file }: RecoveryMatch) {
  const native = queue();
  if (!native.reconnectUpload) throw Error("Install the updated Android app to reconnect files.");
  return native.reconnectUpload(account, JSON.stringify({
    id: job.id, generation: job.generation ?? 1, original: job.file.uri,
    version: job.file.id, name: job.file.name, parent: job.file.parent ?? null,
    uri: file.uri, size: file.size,
  }));
}
