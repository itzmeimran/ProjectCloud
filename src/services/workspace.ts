import { formatDate } from "../dates";
import { startOfWeekWindow, type Notice } from "./activity";
import { withPlaybackPosition } from "../media/playbackPosition";
import { applyBatchChanges, uploadSession, type BatchAction } from "../library/uploadProgress";
import { observeUploadProgress, setTransferConcurrency, setTransferPolicy, setUploadNotifications, enqueueCopies, enqueueDownloads, restoreQueue, enqueue, readQueueBatch, readQueue, controlQueue, controlUploads, reconnectUpload } from "./libraryQueue";
import * as library from "./library";
import { downloadPlan } from "../library/downloadPlan";
import {clearThumbnailStore,thumbnailAfterImport} from "../media/importThumbnail";
import type { Mode } from "../library/Browse";
import { readProfileSettings, saveProfileSettings } from "./profileSettings";
import { readWorkspace, writeWorkspace } from "./workspaceCache";
import { create } from "zustand";
import { Entry, Change } from "../library/model";
import { AppState, Platform } from "react-native";
import * as SecureStore from "expo-secure-store";
import * as LocalAuthentication from "expo-local-authentication";
import { api, checked } from "./supabase";
import { passwordStatus } from "./sharing";
import { useOffline, watchConnection } from "./connection";
import type { BackgroundTransfers } from "./libraryQueue";
import type { RecoveryMatch } from "../library/uploadRecovery";

export type Appearance = "System" | "Light" | "Dark" | "OLED";
// Reconcile terminal states, connectivity and background transfers.
export const tickMs = 3000;
export const networkWaitLabels = {
  daily:"Daily data limit reached · Waiting for Wi-Fi",battery:"Paused for low battery",
  window:"Waiting for backup hours",
  queue: "Queued",
  wifi: "Waiting for unmetered Wi-Fi",
  network: "Waiting for a connection",
  match: "Waiting for an identical upload to finish",
  storage: "Storage request failed · Retrying automatically",
  limit: "Cloud service limit reached · Retrying every 15 minutes",
};
export interface Transfer {
  queuedAt?:number;
  priorityAt?: number;
  retryAt?: number;
  alreadyBackedUp?: boolean;
  hasSnapshot?: boolean;
  hasDigest?: boolean;
  selection?: string;
  batchPaused?: boolean;
  thumbnailVersion?: string;
  generation?: number;
  session?: string;
  group?: { id: string; name: string };
  speed?: number;
  measuredAt?: number;
  transferredBytes?: number;
  uploadedAt?: number;
  finishedAt?: number;
  verifying?: boolean;
  waitingFor?: keyof typeof networkWaitLabels;
  id: string;
  file: Entry;
  direction: "Upload" | "Download";
  progress: number;
  status: "Running" | "Cancelling" | "Paused" | "Complete" | "Cancelled" | "Failed";
  error?: string;
}
export interface Personal {
  tags?:Record<string,string[]>;
  guards?:string[];pins?:string[];
  covers?:Record<string,string>;
  sorting?:Record<string,string>;
  visits?: Record<string,{ count:number; at:number }>;
  samples?: { day:string; bytes:number }[];
  styles?: Record<string,{ icon:number; color:string }>;
  searches?: { term:string; criteria:import("../library/Browse").Criteria }[];
  hinted?: boolean;
}
export function personalize(update:(p:Personal)=>Personal) {
  return commit(s=>({personal:update(s.personal)}));
}
interface Snapshot {
  dismissedFailures?: Record<string, number>;
  personal: Personal;
  concurrency: number;
  positions: Record<string, number>;
  searches: string[];
  galleryFolders: { uri: string; name: string }[];
  prefs: Record<string, boolean>;
  language: string;
  plan: number;
  consumed: number;
  available: number;
  files: Entry[];
  theme: Appearance;
  grid: boolean;
  fileMode?: Mode;
  photoMode?: Mode;
  name: string;
  email?: string;
  avatar?: string;
  twoFactor: boolean;
  notices: Notice[];
  jobs: Transfer[];
}
function initial(): Snapshot {
  return {
    dismissedFailures: undefined,
    personal: {}, positions: {},
    searches: [],
    consumed: 0,
    available: 0,
    galleryFolders: [],
    concurrency: 2,
    prefs: { "Upload notifications": true, "Wi-Fi only": false, Multipath: true },
    language: "English",
    plan: 100,
    files: [],
    theme: "System",
    grid: false,
    name: "",
    avatar: undefined,
    email: "",
    twoFactor: false,
    notices: [],
    jobs: [],
  };
}
let owner = "";
let generation = 0;
let validation = 0;
const accountFreshMs = 60_000;
const modesFreshMs = 5 * 60_000;
let verifiedAt = 0;
let modesReadAt = 0;
let modesVersion = 0;
let themeWrites = Promise.resolve();
let nameVersion = 0;
let checking: { ticket: number; task: Promise<void> } | undefined;
let unlocked = "";
let backgroundAt = 0;
const lockKey = (id: string) => "cloudspace.lock." + id;
let transfers: BackgroundTransfers | undefined;
// Keep the snapshot outside the UI store while locked. Only a verified
// unlock of this same account can restore it, including pending local work.
let suspended: { account: string; local: ReturnType<typeof localData>; cloudAvatar?: string } | undefined;
function clear(suspend = false) {
  verifiedAt = 0;
  modesVersion++;
  if (suspend) {
    if (owner && owner === sessionOwner) {
      const current = useWorkspace.getState();
      suspended = { account: owner, local: localData(current), cloudAvatar: current.cloudAvatar };
    }
    library.suspendLibrary();
  } else {
    suspended = undefined;
    modesReadAt = 0;
    transfers?.clearTransferSession();
    library.setLibraryOwner("");
  }
  clearThumbnailStore();
  clearTimeout(thumbnailTimer);
  thumbnailTimer = undefined;
  publishedThumbnails.clear();
  deferredThumbnails.clear();
  owner = "";
  generation++;
  useWorkspace.setState({
    ...initial(),
    cacheAccount: suspended?.account,
    mediaAccount:undefined,
    mediaNeighbors:undefined,
    preview: undefined,
    cloudAvatar: undefined,
    avatar: undefined,
    fileMode: undefined,
    photoMode: undefined,
    signedIn: false,
    ready: true,
    failure: "",
    challenge: "",
    locked: false,
    lockMinutes: -1,
  });
}

interface Workspace extends Snapshot {
  cacheAccount?: string;
  cloudAvatar?: string;
  preview?: Entry;
  mediaNeighbors?: Entry[];
  mediaAccount?: string;
  ready: boolean;
  signedIn: boolean;
  challenge: string;
  locked: boolean;
  lockMinutes: number;
  failure: string;
}
export const useWorkspace = create<Workspace>(() => ({
  ...initial(),
  challenge: "",
  locked: false,
  lockMinutes: -1,
  ready: false,
  signedIn: false,
  failure: "",
}));
let queue = Promise.resolve();

// Files and unfinished local work are the user's only copy of the library index.
// Keep session-derived identity, quota and MFA state out of local snapshots.
function localData(snapshot: Snapshot, endingSession = false) {
  const { files, avatar, theme, grid, language, prefs, fileMode, photoMode } =
    snapshot;
  const jobs = endingSession
    ? snapshot.jobs.filter(
        (job) => job.status === "Running" || job.status === "Cancelling" || job.status === "Paused",
      )
    : snapshot.jobs;
  return {
    dismissedFailures: snapshot.dismissedFailures,
    files,
    avatar,
    theme,
    grid,
    language,
    prefs,
    fileMode,
    photoMode,
    jobs,
    galleryFolders: snapshot.galleryFolders,
    concurrency: snapshot.concurrency,
    personal: endingSession ? {tags:snapshot.personal.tags,guards:snapshot.personal.guards,pins:snapshot.personal.pins,covers:snapshot.personal.covers,sorting:snapshot.personal.sorting,styles:snapshot.personal.styles, hinted:snapshot.personal.hinted, samples:snapshot.personal.samples} : snapshot.personal,
    positions: endingSession ? {} : snapshot.positions,
    searches: endingSession ? [] : snapshot.searches,
    notices: endingSession ? [] : snapshot.notices,
  };
}

let sessionOwner = "";
function endSession() {
  const id = sessionOwner;
  sessionOwner = "";
  unlocked = "";
  clear();
  if (!id) return queue;
  // Wait for an already-running write before stripping transient history.
  const cleanup = queue.then(async () => {
    const raw = await readWorkspace(id);
    if (!raw) return;
    const profile = await readProfileSettings(id).catch(() => undefined);
    const saved = localData({ ...initial(), ...JSON.parse(raw), ...profile }, true);
    await writeWorkspace(id, JSON.stringify(saved));
  });
  queue = cleanup.catch(() => {
    useWorkspace.setState({
      ready: false,
      failure: "Could not clear the local account cache.",
    });
  });
  return cleanup;
}

function transferNotices(current: Snapshot, jobs: Transfer[]) {
  const before = new Map(current.jobs.map(job => [job.id, job.status]));
  const notices: Snapshot["notices"] = [];
  for (const job of jobs) {
    const previous = before.get(job.id);
    if (!previous || previous === job.status || (job.status !== "Complete" && job.status !== "Failed")) continue;
    if (job.direction === "Upload" && current.prefs["Upload notifications"] === false) continue;
    const result = job.status === "Complete" ? "complete" : "failed";
    notices.push({
      id: `${job.id}:${job.generation ?? 1}:${result}`,
      text: `${job.direction} ${result} · ${job.file.name}`,
      createdAt: job.finishedAt ?? (job.status === "Complete" ? job.uploadedAt : undefined) ?? Date.now(),
      read: false,
    });
  }
  if (!notices.length) return current.notices;
  const ids = new Set(notices.map(notice => notice.id));
  const start = startOfWeekWindow(new Date());
  return [...notices, ...current.notices.filter(notice =>
    !ids.has(notice.id) && (notice.createdAt === undefined || notice.createdAt >= start))];
}

function commit(
  update: (current: Snapshot) => Partial<Snapshot>,
  persist = true,
  applyProfile?: (next: Snapshot) => Promise<void>,
) {
  const id = owner,
    version = generation;
  const task = queue.then(async () => {
    const {
      ready,
      signedIn,
      failure,
      challenge,
      locked,
      lockMinutes,
      ...current
    } = useWorkspace.getState();
    if (!signedIn || !id || generation !== version || !ready || failure)
      throw Error("Workspace is unavailable.");
    const changes = update(current);
    if (applyProfile) {
      const next = { ...current, ...changes };
      await applyProfile(next);
      await saveProfileSettings(id, next);
      if (generation !== version && suspended?.account === id)
        Object.assign(suspended.local, changes);
    }
    if (persist) {
      if (changes.jobs) changes.notices = transferNotices(current, changes.jobs);
      const local = localData({ ...current, ...changes });
      await writeWorkspace(id, JSON.stringify(local));
      if (generation !== version && suspended?.account === id) suspended.local = local;
    }
    if (version !== generation) return;
    useWorkspace.setState(changes);
  });
  queue = task.catch(() => {});
  return task;
}
export function dismissFailures(account: string, rows: Transfer[]) {
  if (!account || owner !== account) throw Error("Account changed.");
  const selected = new Map(rows.map(j=>[j.id,j.generation ?? 1]));
  return commit(s=>{
    const dismissedFailures = {...s.dismissedFailures};
    for (const j of s.jobs) {
      if (j.status==="Failed" && selected.get(j.id)===(j.generation ?? 1))
        dismissedFailures[j.id]=j.generation ?? 1;
    }
    return {dismissedFailures};
  });
}
export interface WorkspaceService {
  savePosition(account: string, id: string, seconds: number): Promise<void>;
  saveSearch(term: string): Promise<void>;
  clearSearches(term?:string): Promise<void>;
  load(): Promise<void>;
  change(command: Change): Promise<void>;
  preferences(
    values: Partial<
      Pick<
        Snapshot,
        | "theme"
        | "grid"
        | "fileMode"
        | "photoMode"
        | "name"
        | "avatar"
        | "galleryFolders"
        | "concurrency"
        | "prefs"
        | "language"
      >
    >,
  ): Promise<void>;
  transfer(direction: Transfer["direction"], files: Entry[], onQueued?: (count: number) => void, zip?: boolean, sync?:boolean): Promise<void>;
  tick(): Promise<void>;
  control(id: string, action: "pause" | "resume" | "retry"): Promise<void>;
  controlUploads(jobs: Transfer[], action: BatchAction): Promise<void>;
  cancel(id: string): Promise<void>;
  markRead(ids: ReadonlySet<string>): Promise<void>;
  share(file: Entry): Promise<string>;
  tag(
    id: string,
    values: Partial<
      Pick<Entry, "accessed" | "offline" | "shared" | "access" | "people">
    >,
  ): Promise<void>;
}
export async function saveVersion(file:Entry,name:string){
  const account=owner,ticket=generation,state=useWorkspace.getState();
  if(!account||!state.signedIn||state.locked||file.owner!==account||file.shared||file.kind==="folder")throw Error("Unlock the owner account first.");
  const session=uploadSession(state.jobs,file.id);
  await enqueue(account,!!state.prefs["Wi-Fi only"],"Upload",[{...file,name}],async job=>{
    if(owner!==account||ticket!==generation)throw Error("Account changed.");
    await commit(s=>({jobs:[{...job,session},...s.jobs]}));
  },true,session);
}

export async function copyEncrypted(ids: string[], destination: string | null, sharedSource = false) {
  const account = owner;
  const ticket = generation;
  const state = useWorkspace.getState();
  if (!account || !state.signedIn || state.locked) throw Error("Unlock your account first.");
  const session = uploadSession(state.jobs, ids[0]);
  await enqueueCopies(account, !!state.prefs["Wi-Fi only"], ids, destination, async job => {
    if (account !== owner || ticket !== generation) throw Error("Account changed.");
    await commit(s => ({ jobs: [{ ...job, session }, ...s.jobs] }));
  }, sharedSource, session);
}

// A burst of completed thumbnails should produce one history write per poll interval.
const publishedThumbnails = new Map<string, string>();
const deferredThumbnails = new Set<string>();
let thumbnailTimer: ReturnType<typeof setTimeout> | undefined;

function scheduleThumbnails(account: string, jobs: Iterable<Transfer>) {
  const all = useWorkspace.getState().jobs;
  const busy = all.some(job => job.direction === "Upload" && job.status === "Running" && !job.verifying);
  for (const job of jobs) {
    if (job.direction !== "Upload" || job.status !== "Complete" || job.alreadyBackedUp || job.thumbnailVersion === job.file.id) continue;
    if (busy) deferredThumbnails.add(job.id);
    else publishCompletedThumbnail(account, job);
  }
  if (!busy && deferredThumbnails.size) {
    for (const job of all) if (deferredThumbnails.has(job.id)) publishCompletedThumbnail(account, job);
    deferredThumbnails.clear();
  }
}

function publishCompletedThumbnail(account: string, job: Transfer) {
  if (job.direction !== "Upload" || job.status !== "Complete" || job.thumbnailVersion === job.file.id) return;
  const ticket = generation;
  const version = job.file.id;
  const publication = thumbnailAfterImport(account, version, job.file);
  if (!publication) return;
  void publication.then(() => {
    if (account !== owner || ticket !== generation) return;
    publishedThumbnails.set(job.id, version);
    if (thumbnailTimer !== undefined) return;
    thumbnailTimer = setTimeout(() => {
      thumbnailTimer = undefined;
      if (account !== owner || ticket !== generation) return;
      const batch = new Map(publishedThumbnails);
      publishedThumbnails.clear();
      void commit(state => ({
        jobs: state.jobs.map(current => batch.get(current.id) === current.file.id
          ? { ...current, thumbnailVersion: current.file.id } : current),
      })).catch(() => { /* Recovery can republish unacknowledged thumbnails. */ });
    }, tickMs);
  }).catch(() => {
    // The persisted completed transfer is the retry record until publication succeeds.
  });
}

export function observeSentUploads(account: string) {
  return observeUploadProgress(sample => {
    if (sample.account !== owner || sample.account !== account) return;
    if (sample.notificationAction) {
      // A paused job isn't polled. Wake it up when Android resumes or cancels it.
      const status = ({ pause: "Paused", resume: "Running", cancel: "Cancelling" } as const)[sample.notificationAction];
      void commit(state => ({
        jobs: state.jobs.map(job => job.id === sample.id && job.direction === "Upload" &&
          (job.status === "Running" || job.status === "Paused") && (job.generation ?? 1) < sample.generation
          ? { ...job, status, generation: sample.generation, speed: 0, waitingFor: undefined, batchPaused: false }
          : job),
      })).catch(() => { /* The native queue remains authoritative on restore. */ });
      return;
    }
    if (!sample.verifying) return;
    void commit(state => ({
      jobs: state.jobs.map(job => job.id === sample.id && job.direction === "Upload" &&
        job.status === "Running" && !job.verifying && (job.generation ?? 1) === sample.generation
        ? { ...job, verifying: true, uploadedAt: sample.uploadedAt || Date.now(),
            waitingFor: undefined, progress: 100, transferredBytes: sample.done,
            file: { ...job.file, size: sample.total }, speed: 0 }
        : job),
    })).catch(() => { /* Native status also restores this transition on the next poll. */ });
  });
}

export async function recoverTransfers(account: string) {
  const ticket = generation;
  if (owner !== account) return;
  const before = useWorkspace.getState().jobs;
  await setUploadNotifications(account, useWorkspace.getState().prefs["Upload notifications"] !== false);
  await setTransferPolicy(account, useWorkspace.getState().prefs);
  const recovered = await restoreQueue(account, before);
  if (ticket !== generation || owner !== account) return;
  const previous = new Map(before.map(job => [job.id, job]));
  await commit(state => {
    // Preserve any enqueue or status changes made while native storage was read.
    const changed = state.jobs.filter(job => previous.get(job.id) !== job);
    const ids = new Set(changed.map(job => job.id));
    return { jobs: [...changed, ...recovered.filter(job => !ids.has(job.id))] };
  });
  if (ticket === generation && owner === account) {
    const jobs = useWorkspace.getState().jobs;
    scheduleThumbnails(account, jobs);
    if (jobs.some(job =>
      job.direction === "Upload" && job.status === "Complete" && previous.get(job.id)?.status !== "Complete")) {
      library.refreshAfterUpload();
    }
  }
}

export async function recoverOriginals(account: string, matches: RecoveryMatch[], progress: (count: number) => void) {
  const ticket = generation;
  const current = () => account === owner && generation === ticket && useWorkspace.getState().signedIn;
  if (!current()) throw Error("Unlock the original account first.");
  const groups = new Map<string | null, RecoveryMatch[]>();
  for (const match of matches) {
    const parent = match.job.file.parent;
    const group = groups.get(parent) ?? [];
    group.push(match);
    groups.set(parent, group);
  }
  const selected: RecoveryMatch[] = [];
  // Check the actual destination even if the local library is paginated.
  for (const [parent, rows] of groups) {
    for (let i = 0; i < rows.length; i += 500) {
      if (!current()) throw Error("Account changed.");
      const batch = rows.slice(i, i + 500);
      const { data, error } = await api.rpc("cloud_existing_names", { parent, names: batch.map(m => m.job.file.name) });
      if (error || !Array.isArray(data)) throw Error("Couldn’t check existing uploads. Try again when online.");
      const occupied = new Set(data.map((name: string) => name.toLowerCase()));
      selected.push(...batch.filter(m => !occupied.has(m.job.file.name.toLowerCase())));
    }
  }
  let restored = 0;
  const accepted = new Map<string, RecoveryMatch>();
  async function flush() {
    if (!accepted.size || !current()) return;
    await commit(s => ({ jobs: s.jobs.map(job => {
      const match = accepted.get(job.id);
      if (!match || job.status !== "Failed" || job.generation !== match.job.generation) return job;
      return { ...job, status: "Running", waitingFor: "queue", error: undefined,
        generation: (job.generation ?? 1) + 1, hasSnapshot: true, hasDigest: true,
        file: { ...job.file, uri: match.file.uri, size: match.file.size } };
    }) }));
    accepted.clear();
  }
  for (const [index, match] of selected.entries()) {
    if (!current()) break;
    const ok = await reconnectUpload(account, match).catch(() => false);
    if (ok) {
      restored++;
      accepted.set(match.job.id, match);
    }
    if (accepted.size >= 50) await flush();
    progress(index + 1);
  }
  await flush();
  return restored;
}

export const workspace: WorkspaceService = {
  load: validate,
  async change(command) {
    await library.manage(
      command,
      useWorkspace
        .getState()
        .files.filter((f) => "ids" in command && command.ids.includes(f.id)),
    );
  },
  savePosition: (account, id, seconds) => {
    if (owner !== account || !Number.isFinite(seconds) || seconds < 0) return Promise.resolve();
    return commit(({ positions }) => ({ positions: withPlaybackPosition(positions, id, seconds) }));
  },
  saveSearch: (term) => {
    const query = term.trim().slice(0, 256);
    if (!query) return Promise.resolve();
    return commit(({ searches }) => ({
      searches: [query, ...searches.filter((q) => q.toLowerCase() !== query.toLowerCase())].slice(0, 8),
    }));
  },
  clearSearches: term => commit(s => ({ searches: term?s.searches.filter(q=>q!==term):[] })),
  preferences: async (values) => {
    const account = owner;
    const version = generation;
    const previous = useWorkspace.getState().prefs;
    const changed = Object.entries(values.prefs ?? {}).filter(([key, value]) => previous[key] !== value);
    if(values.theme && account){
      const theme=values.theme;
      modesVersion++;
      themeWrites=themeWrites.then(async()=>{
        if(owner!==account||generation!==version)return;
        const {error}=await api.from("cloud_preferences").update({visual_theme:theme}).eq("user_id",account);
        if(error && owner===account)modesReadAt=0;
      }).catch(()=>{modesReadAt=0});

    }
    if (values.fileMode || values.photoMode) {
      const ticket = generation;
      modesVersion++;
      const { error } = await api
        .from("cloud_preferences")
        .update({ file_mode: values.fileMode, photo_mode: values.photoMode })
        .eq("user_id", owner);
      if (error) throw Error(error.message);
      if (owner !== account || generation !== ticket) throw Error("Account changed.");
      modesVersion++;
      modesReadAt = Date.now();
    }
    if (owner !== account || version !== generation) throw Error("Account changed.");
    if (values.name !== undefined) nameVersion++;
    const profile = values.prefs !== undefined || values.theme !== undefined || values.language !== undefined ||
      values.galleryFolders !== undefined || values.grid !== undefined || values.concurrency !== undefined;
    const workspaceFields = values.avatar !== undefined || values.name !== undefined ||
      values.fileMode !== undefined || values.photoMode !== undefined;
    // Queue the user's choice immediately, before awaiting any native policy calls.
    // Merge changed keys only so two controls saving together cannot undo each other.
    const apply = async (next: Snapshot) => {
      if (values.concurrency !== undefined) await setTransferConcurrency(account, values.concurrency);
      if (changed.some(([key]) => key === "Wi-Fi only" || key === "Multipath" || /^(rate|window|daily|battery)[0-9]/.test(key)))
        await setTransferPolicy(account, next.prefs);
      if (changed.some(([key]) => key === "Upload notifications"))
        await setUploadNotifications(account, next.prefs["Upload notifications"] !== false);
    };
    await commit(current => values.prefs
      ? { ...values, prefs: { ...current.prefs, ...Object.fromEntries(changed) } }
      : values, workspaceFields, profile ? apply : undefined);
  },
  async transfer(direction, files, onQueued, zip = false, sync = false) {
    const account = owner;
    if (!account || !useWorkspace.getState().signedIn)
      throw Error("Sign in again.");
    const session = direction === "Upload" ? uploadSession(useWorkspace.getState().jobs, files[0]?.id) : undefined;
    const ticket = generation;
    const accepted: Transfer[] = [];
    const policy = useWorkspace.getState().prefs;
    let count = 0;
    // Native enqueue durably saves each file. Batch the secondary UI cache writes.
    async function flush() {
      if (!accepted.length || owner !== account || generation !== ticket) return;
      const batch = accepted.splice(0).reverse();
      await commit(s => {
        const existing = new Set(s.jobs.map(job => job.id));
        return { jobs: [...batch.filter(job => !existing.has(job.id)), ...s.jobs] };
      });
    }
    async function remember(job: Transfer) {
      if (owner !== account || generation !== ticket) throw Error("Account changed.");
      accepted.push({ ...job, session });
      // Native storage has accepted this file, independently of the UI cache flush.
      onQueued?.(++count);
      if (job.file.backupVersion && useWorkspace.getState().prefs !== policy) throw Error("Backup settings changed.");
      if (accepted.length >= (job.file.backupVersion ? 100 : 25)) await flush();
    }
    try {
      const wifi = !!useWorkspace.getState().prefs["Wi-Fi only"];
      if (direction === "Download") {
        const plan = await downloadPlan(files, library.downloadChildren);
        const shared = plan.files.filter(({ file }) => file.shared === "with").map(({ file }) => file.id);
        for (let start = 0; start < shared.length; start += 100) {
          const { data, error } = await api.from("cloud_single_views").select("item_id")
            .eq("recipient_id", account).in("item_id", shared.slice(start, start + 100)).limit(1);
          if (error) throw Error(error.message);
          if (data.length) throw Error("View-once files can’t be downloaded.");
          if ((await passwordStatus(shared.slice(start, start + 100))).length)
            throw Error("Password-protected files can’t be downloaded.");
        }
        if (owner !== account || generation !== ticket) throw Error("Account changed.");
        if(sync){
          const {nativeMedia}=await import("../media/native");
          const skip=new Set<string>();
          const ids=new Set(plan.files.map(row=>row.file.id));
          for(const job of useWorkspace.getState().jobs){
            if(job.direction!=="Download"||!ids.has(job.file.id))continue;
            if(job.status==="Running"||job.status==="Paused"||
              (job.status==="Complete" && await nativeMedia?.completedDownload(account,job.id,job.file.id).catch(()=>null)))skip.add(job.file.id);
          }
          plan.files=plan.files.filter(row=>!skip.has(row.file.id));
          plan.directories=[];
          if(owner!==account||generation!==ticket)throw Error("Account changed.");
        }
        await enqueueDownloads(account, wifi, plan, zip, remember);
      } else await enqueue(account, wifi, direction, files, remember, false, session);
    } finally {
      await flush();
    }
    // Folders are created during enqueue. Files appear only after completion.
    if (direction === "Upload" && files.some(file => file.kind === "folder"))
      library.refreshLibrary();
  },
  async tick() {
    const account = owner;
    const updates = new Map<string, Transfer>();
    const polled = new Map<string, Transfer>();
    if (!account) return;
    const active = useWorkspace.getState().jobs.filter(j => j.status === "Running" || j.status === "Cancelling");
    const snapshots = await readQueueBatch(account, active, useWorkspace.getState().prefs);
    active.forEach((job, index) => {
      if (snapshots[index] === job) return;
      polled.set(job.id, job);
      updates.set(job.id, snapshots[index]);
    });
    if (!updates.size || account !== owner) return;
    // Android already checkpoints bytes. Only durable transitions need a workspace write.
    const persist = [...updates.values()].some(next => {
      const prev = polled.get(next.id)!;
      return prev.status !== next.status || prev.file.id !== next.file.id ||
        prev.generation !== next.generation || !!prev.verifying !== !!next.verifying;
    });
    await commit((s) => ({ jobs: s.jobs.map((j) => polled.get(j.id) === j ? updates.get(j.id) ?? j : j) }), persist);
    if (account === owner) {
      scheduleThumbnails(account, updates.values());
    }
    if (account === owner && [...updates.values()].some(j =>
      j.direction === "Upload" && j.status === "Complete"))
      library.refreshAfterUpload();
  },
  async controlUploads(jobs, action) {
    const account = owner;
    const ticket = generation;
    if (!account || !useWorkspace.getState().signedIn) throw Error("Unlock your account first.");
    const result = await controlUploads(account, jobs, action);
    if (account !== owner || ticket !== generation) return;
    await commit(s => ({ jobs: applyBatchChanges(s.jobs, result.changes) }));
    if (result.failures) throw Error("Some transfers couldn’t be updated. Check the remaining items and try again.");
  },
  async control(id, action) {
    const job = useWorkspace.getState().jobs.find((j) => j.id === id);
    if (!job) throw Error("Transfer unavailable.");
    const account = owner;
    await controlQueue(id, action);
    // Acknowledged retries and resumes must remain eligible for the next poll.
    const acknowledged: Transfer = {
      ...job,
      status: action === "pause" ? "Paused" : "Running",
      finishedAt: undefined,
      waitingFor: undefined,
      error: undefined,
    };
    const next = await readQueue(acknowledged).catch(() => acknowledged);
    if (owner !== account) return;
    await commit((s) => ({
      jobs: s.jobs.map((j) => j.id === id && j.status !== "Cancelling" &&
        j.status !== "Complete" && j.status !== "Cancelled" ? next : j),
    }));
  },
  async cancel(id) {
    const account = owner;
    await controlQueue(id, "cancel");
    if (owner !== account) return;
    // Poll the acknowledged command even if native status is briefly unavailable.
    await commit((s) => ({
      jobs: s.jobs.map((j) => j.id === id && !["Complete", "Cancelled"].includes(j.status)
        ? { ...j, status: "Cancelling", finishedAt: undefined, waitingFor: undefined, error: undefined }
        : j),
    }));
  },
  markRead: ids =>
    commit(s => ({ notices: s.notices.map(n => !n.read && ids.has(n.id) ? { ...n, read: true } : n) })),
  tag: async (id, values) => {
    if (values.accessed) return library.recordAccess(id);
    throw Error("This action requires the secure storage or sharing service.");
  },
  share: library.share,
};
let connection: ReturnType<typeof watchConnection> | undefined;
// Only a live, unlocked workspace may reuse a successful check on a short
// resume. Explicit refreshes, account changes, unlock and reconnect verify again.
function validate(force = true): Promise<void> {
  if (useOffline.getState()) return Promise.resolve();
  if (checking?.ticket === validation) return checking.task;
  const age = Date.now() - verifiedAt;
  if (!force && owner && owner === sessionOwner && useWorkspace.getState().signedIn &&
      age >= 0 && age < accountFreshMs) return Promise.resolve();
  const ticket = ++validation;
  const task = verifyAccount(ticket).finally(() => {
    if (checking?.ticket === ticket) checking = undefined;
  });
  checking = { ticket, task };
  return task;
}

async function syncModes(account: string) {
  const age = Date.now() - modesReadAt;
  if (modesReadAt && age >= 0 && age < modesFreshMs) return;
  modesReadAt = Date.now();
  await themeWrites;
  if(owner!==account)return;
  const ticket = ++modesVersion;
  const { data, error } = await api.from("cloud_preferences")
    .select("*").eq("user_id", account).maybeSingle();
  if (ticket !== modesVersion || owner !== account) return;
  if (error || !data) {
    modesReadAt = 0;
    return;
  }
  modesReadAt = Date.now();
  const current = useWorkspace.getState();
  if(["System","Dark","Light","OLED"].includes(data.visual_theme)&&data.visual_theme!==current.theme)
    useWorkspace.setState({theme:data.visual_theme});
  const fileMode = data.file_mode ?? current.fileMode;
  const photoMode = data.photo_mode ?? current.photoMode;
  if (fileMode !== current.fileMode || photoMode !== current.photoMode)
    useWorkspace.setState({ fileMode, photoMode });
}

async function verifyAccount(ticket: number) {
  const nameAtStart = nameVersion;
  let readingCache = false;
  try {
    const { session } = checked(await api.auth.getSession());
    if (ticket !== validation) return;
    if (!session) {
      await endSession();
      return;
    }
    const user = checked(await api.auth.getUser()).user;
    if (!user || user.id !== session.user.id) throw Error();
    if (ticket !== validation) return;
    if (sessionOwner && sessionOwner !== user.id) await endSession();
    if (ticket !== validation) return;
    sessionOwner = user.id;
    // listFactors() calls getUser() again. Use the same verified response.
    const factor = user.factors?.find(f => f.factor_type === "totp" && f.status === "verified");
    if (factor) {
      const level = checked(await api.auth.mfa.getAuthenticatorAssuranceLevel());
      if (ticket !== validation) return;
      if (level.currentLevel !== "aal2") {
        clear();
        useWorkspace.setState({ challenge: factor.id });
        return;
      }
    }
    const result = await api.rpc("cloud_account");
    if (ticket !== validation) return;
    if (result.error) throw Error();
    if (!Array.isArray(result.data) || result.data.length !== 1) {
      const request=await api.rpc("cloud_device_control",{op:"request"});
      if(ticket!==validation)return;
      if(request.data?.code){
        clear();
        useWorkspace.setState({ready:false,failure:"Approve code "+request.data.code+" in Connected devices on your trusted device, then tap Retry. Protection expires "+formatDate(request.data.expires)+"."});
        return;
      }
      await auth.logout();
      return;
    }
    const row = result.data[0] as {
      display_name: string;
      quota_bytes: number;
      committed_bytes: number;
      available_bytes: number;
    };
    const setting =
      Platform.OS === "web"
        ? null
        : await SecureStore.getItemAsync(lockKey(user.id));
    if (ticket !== validation) return;
    if (setting !== null && unlocked !== user.id) {
      clear(true);
      useWorkspace.setState({ locked: true });
      return;
    }
    let saved: Partial<Snapshot> = {};
    let cloudAvatar = useWorkspace.getState().cloudAvatar;
    if (owner !== user.id) {
      if (suspended?.account === user.id) {
        await queue;
        if (ticket !== validation) return;
        saved = suspended.local;
        cloudAvatar = suspended.cloudAvatar;
      } else {
        cloudAvatar = undefined;
        readingCache = true;
        const restore = queue.then(() => ticket === validation
          ? Promise.all([readWorkspace(user.id), readProfileSettings(user.id)])
          : null);
        queue = restore.then(() => {}, () => {});
        const [raw, profile] = (await restore) ?? [];
        readingCache = false;
        try {
          if (raw) saved = localData({ ...initial(), ...JSON.parse(raw) });
        } catch {
          // A device-cache error must not prevent the verified cloud account from loading.
        }
        if (profile) saved = { ...saved, ...profile };
      }
    }
    if (ticket !== validation) return;
    const newAccountSession = owner !== user.id;
    const changedUsage = owner === user.id && useWorkspace.getState().consumed !== row.committed_bytes;
    suspended = undefined;
    owner = user.id;
    verifiedAt = Date.now();
    library.setLibraryOwner(owner);
    useWorkspace.setState({
      ...saved,
      cloudAvatar,
      cacheAccount: user.id,
      name: nameAtStart === nameVersion ? row.display_name : useWorkspace.getState().name,
      email: user.email,
      plan: row.quota_bytes / 1e9,
      consumed: row.committed_bytes,
      available: row.available_bytes,
      twoFactor: !!factor,
      lockMinutes: setting === null ? -1 : Number(setting),
      locked: false,
      challenge: "",
      failure: "",
      ready: true,
      mediaAccount:user.id,
      signedIn: true,
    });
    // A slow preferences read must not stall the verified account or its queue.
    if (newAccountSession) void api.rpc("cloud_record_login").then(() => {}, () => {});
    void syncModes(owner).catch(() => { /* Retry on the next account check. */ });
    if (changedUsage) library.refreshAfterUpload();
  } catch {
    if (ticket !== validation) return;
    // A failed request can arrive before Android's connectivity callback.
    await connection?.refresh();
    if (ticket !== validation || useOffline.getState()) return;
    clear();
    useWorkspace.setState({
      ready: false,
      failure: readingCache
        ? "Couldn’t open your saved workspace on this device. Check free space and retry."
        : "Couldn’t verify your session. Please try again.",
    });
  }
}
export function observeSession(network?: Parameters<typeof watchConnection>[0], background?: BackgroundTransfers) {
  let active = true;
  transfers = background;
  let refreshing = false;
  const request = background?.addListener("transferSessionNeeded", ({ account }) => {
    if (!active || refreshing || account !== sessionOwner || useOffline.getState()) return;
    refreshing = true;
    // Native service timers still run with the screen locked. Let Supabase's
    // existing session lock serialize any token rotation with the foreground.
    void api.auth.getSession().then(({ data, error }) => {
      if (!active || account !== sessionOwner || error) return;
      const session = data.session;
      if (session?.user.id !== account || !session.expires_at) {
        background.clearTransferSession();
        return;
      }
      background.renewTransferSession(account, session.access_token, session.expires_at);
    }).catch(() => { /* The next service check can retry after network recovery. */ })
      .finally(() => { refreshing = false; });
  });
  connection = network && watchConnection(network, () => {
    if (active && AppState.currentState !== "background") void validate();
  });
  const { data } = api.auth.onAuthStateChange((event, session) => {
    const repeat = event === "INITIAL_SESSION" && !!session && sessionOwner === session.user.id;
    if (!repeat) validation++;
    if (!session || (sessionOwner && sessionOwner !== session.user.id)) {
      void endSession();
    }
    if (session)
      setTimeout(() => {
        if (active && AppState.currentState !== "background") void validate(!repeat);
      }, 0);
  });
  if (AppState.currentState === "active") void api.auth.startAutoRefresh();
  // A server-side revocation can arrive while the user keeps the app open.
  const recheck = setInterval(() => {
    if (active && AppState.currentState === "active" && owner) void validate();
  }, accountFreshMs);
  const sub = AppState.addEventListener("change", (state) => {
    if (state === "active") {
      if (backgroundAt && Date.now() - backgroundAt >= lastLockMinutes * 60000)
        unlocked = "";
      backgroundAt = 0;
      void api.auth.startAutoRefresh();
      void connection?.refresh();
      void validate(false);
    } else if (state === "background") {
      validation++;
      void api.auth.stopAutoRefresh();
      const { lockMinutes } = useWorkspace.getState();
      if (lockMinutes >= 0) {
        backgroundAt = Date.now();
        lastLockMinutes = lockMinutes;
        clear(true);
        useWorkspace.setState({ ready: false });
      }
    }
  });
  return () => {
    active = false;
    request?.remove();
    background?.clearTransferSession();
    transfers = undefined;
    connection?.stop();
    connection = undefined;
    clearInterval(recheck);
    validation++;
    data.subscription.unsubscribe();
    sub.remove();
    void api.auth.stopAutoRefresh();
  };
}
let lastLockMinutes = -1;
export const auth = {
  lockIdle(){
    if(!owner||useWorkspace.getState().lockMinutes<0)return;
    validation++;
    unlocked="";
    clear(true);
    useWorkspace.setState({locked:true});
  },
  async verifyDevice(){
    const id=owner;
    await deviceCredential();
    if(!id||owner!==id)throw Error("Account changed.");
  },
  async configureLock(minutes: number) {
    const id = owner;
    if (!id || Platform.OS === "web")
      throw Error("Device unlock requires Android.");
    await deviceCredential();
    if (owner !== id) throw Error("Sign in again.");
    if (minutes < 0) await SecureStore.deleteItemAsync(lockKey(id));
    else await SecureStore.setItemAsync(lockKey(id), String(minutes));
    unlocked = id;
    useWorkspace.setState({ lockMinutes: minutes });
  },
  async unlock() {
    // The lock is bound to the previously verified account. validate() checks
    // the live user, MFA and account access before restoring any workspace.
    const account = sessionOwner;
    if (!account) throw Error("Sign in again.");
    await deviceCredential();
    if (sessionOwner !== account) throw Error("Account changed.");
    unlocked = account;
    await validate();
  },
  async logout() {
    validation++;
    // Finish choices submitted just before the user tapped Sign out.
    await queue;
    const cleanup = endSession();
    useWorkspace.setState({ ready: false });
    try {
      const result = await api.auth.signOut({ scope: "local" });
      if (result.error) throw result.error;
    } catch {
      if (Platform.OS !== "web") {
        await SecureStore.deleteItemAsync("cloudspace.session");
      }
      throw Error(
        "The server could not confirm sign-out. Check your connection.",
      );
    } finally {
      await cleanup;
      clear();
    }
  },
};
async function deviceCredential() {
  const result = await LocalAuthentication.authenticateAsync({
    promptMessage: "Unlock CloudSpace",
    biometricsSecurityLevel: "strong",
    disableDeviceFallback: false,
  });
  if (!result.success)
    throw Error("Device verification was cancelled or unavailable.");
}
