import type { Mode } from "../library/Browse";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { create } from "zustand";
import { Entry, Change, applyChange, newId } from "../library/model";
import { AppState, Platform } from "react-native";
import * as SecureStore from "expo-secure-store";
import * as LocalAuthentication from "expo-local-authentication";
import { api, checked } from "./supabase";

export type Appearance = "System" | "Light" | "Dark";
export const tickMs = 380;
export interface Transfer {
  group?: { id: string; name: string };
  speed?: number;
  measuredAt?: number;
  id: string;
  file: Entry;
  direction: "Upload" | "Download";
  progress: number;
  status: "Running" | "Paused" | "Complete" | "Cancelled" | "Failed";
  error?: string;
}
interface Snapshot {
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
  notices: { id: string; text: string; read: boolean }[];
  jobs: Transfer[];
}
function initial(): Snapshot {
  return {
    consumed: 0,
    available: 0,
    prefs: { "Upload notifications": true, "Wi-Fi only": true },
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
let unlocked = "";
let backgroundAt = 0;
const cacheKey = (id: string) => "cloudspace.workspace." + id;
const lockKey = (id: string) => "cloudspace.lock." + id;
function clear() {
  owner = "";
  generation++;
  useWorkspace.setState({
    ...initial(),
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
const delay = () => new Promise<void>((resolve) => setTimeout(resolve, 180));
interface Workspace extends Snapshot {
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
// Keep session-derived identity, quota and MFA state out of AsyncStorage.
function localData(snapshot: Snapshot, endingSession = false) {
  const { files, avatar, theme, grid, language, prefs, fileMode, photoMode } =
    snapshot;
  const jobs = endingSession
    ? snapshot.jobs.filter(
        (job) => job.status === "Running" || job.status === "Paused",
      )
    : snapshot.jobs;
  return {
    files,
    avatar,
    theme,
    grid,
    language,
    prefs,
    fileMode,
    photoMode,
    jobs,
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
    const raw = await AsyncStorage.getItem(cacheKey(id));
    if (!raw) return;
    const saved = localData({ ...initial(), ...JSON.parse(raw) }, true);
    await AsyncStorage.setItem(cacheKey(id), JSON.stringify(saved));
  });
  queue = cleanup.catch(() => {
    useWorkspace.setState({
      ready: false,
      failure: "Could not clear the local account cache.",
    });
  });
  return cleanup;
}

function commit(update: (current: Snapshot) => Partial<Snapshot>) {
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
    const next = { ...current, ...changes };
    await AsyncStorage.setItem(cacheKey(id), JSON.stringify(localData(next)));
    if (version !== generation) return;
    useWorkspace.setState(changes);
  });
  queue = task.catch(() => {});
  return task;
}
export interface WorkspaceService {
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
        | "prefs"
        | "language"
      >
    >,
  ): Promise<void>;
  transfer(direction: Transfer["direction"], files: Entry[]): Promise<void>;
  tick(): Promise<void>;
  pause(id: string): Promise<void>;
  cancel(id: string): Promise<void>;
  markRead(): Promise<void>;
  share(file: Entry): Promise<string>;
  tag(
    id: string,
    values: Partial<
      Pick<Entry, "accessed" | "offline" | "shared" | "access" | "people">
    >,
  ): Promise<void>;
}
export const workspace: WorkspaceService = {
  load: validate,
  async change(command) {
    await commit((s) => ({
      files: applyChange(s.files, command, s.plan * 1e9),
    }));
  },
  preferences: async (values) => {
    await commit(() => values);
  },
  async transfer(direction, files) {
    const group =
      direction === "Upload" && files[0]?.kind === "folder"
        ? { id: files[0].id, name: files[0].name }
        : undefined;
    await commit((s) => ({
      jobs: [
        ...files.map((file) => ({
          id: newId(),
          group,
          file,
          direction,
          progress: 0,
          measuredAt: Date.now(),
          status: "Running" as const,
        })),
        ...s.jobs,
      ],
    }));
  },
  tick: () =>
    commit((s) => {
      let files = s.files;
      const notices = [...s.notices];
      const jobs = s.jobs.map((job) => {
        if (job.status !== "Running") return job;
        const progress = Math.min(100, job.progress + 8);
        const measuredAt = Date.now(),
          elapsed = measuredAt - (job.measuredAt ?? measuredAt - tickMs),
          speed =
            ((Math.floor((job.file.size * progress) / 100) -
              Math.floor((job.file.size * job.progress) / 100)) *
              1000) /
            Math.max(1, elapsed);
        if (progress < 100) return { ...job, progress, measuredAt, speed };
        try {
          if (job.direction === "Upload")
            files = applyChange(
              files,
              { type: "create", entry: job.file },
              s.plan * 1e9,
            );
          if (job.direction !== "Upload" || s.prefs["Upload notifications"])
            notices.unshift({
              id: newId(),
              text: job.direction + " complete · " + job.file.name,
              read: false,
            });
          return { ...job, progress, status: "Complete" as const };
        } catch (e) {
          return {
            ...job,
            status: "Failed" as const,
            error: (e as Error).message,
          };
        }
      });
      return { files, jobs, notices };
    }),
  pause: (id) =>
    commit((s) => ({
      jobs: s.jobs.map((j) =>
        j.id === id && (j.status === "Paused" || j.status === "Running")
          ? {
              ...j,
              measuredAt: Date.now(),
              speed: undefined,
              status: j.status === "Running" ? "Paused" : "Running",
            }
          : j,
      ),
    })),
  cancel: (id) =>
    commit((s) => ({
      jobs: s.jobs.map((j) =>
        j.id === id && (j.status === "Running" || j.status === "Paused")
          ? { ...j, status: "Cancelled" }
          : j,
      ),
    })),
  markRead: () =>
    commit((s) => ({ notices: s.notices.map((n) => ({ ...n, read: true })) })),
  tag: (id, values) =>
    commit((s) => ({
      files: s.files.map((f) => (f.id === id ? { ...f, ...values } : f)),
    })),
  async share(file) {
    await delay();
    return "Demo share · " + file.name + "\nLocal workspace preview only.";
  },
};
async function validate() {
  const ticket = ++validation;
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
    const factors = checked(await api.auth.mfa.listFactors()).totp;
    const level = checked(await api.auth.mfa.getAuthenticatorAssuranceLevel());
    if (ticket !== validation) return;
    if (factors.length && level.currentLevel !== "aal2") {
      clear();
      useWorkspace.setState({ challenge: factors[0].id });
      return;
    }
    const result = await api.rpc("cloud_account");
    if (ticket !== validation) return;
    if (result.error) throw Error();
    if (!Array.isArray(result.data) || result.data.length !== 1) {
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
      clear();
      useWorkspace.setState({ locked: true });
      return;
    }
    let saved: Partial<Snapshot> = {};
    if (owner !== user.id) {
      await queue;
      const raw = await AsyncStorage.getItem(cacheKey(user.id));
      if (raw) saved = localData({ ...initial(), ...JSON.parse(raw) });
    }
    if (ticket !== validation) return;
    owner = user.id;
    useWorkspace.setState({
      ...saved,
      name: row.display_name,
      email: user.email,
      plan: row.quota_bytes / 1e9,
      consumed: row.committed_bytes,
      available: row.available_bytes,
      twoFactor: !!factors.length,
      lockMinutes: setting === null ? -1 : Number(setting),
      locked: false,
      challenge: "",
      failure: "",
      ready: true,
      signedIn: true,
    });
  } catch {
    if (ticket !== validation) return;
    clear();
    useWorkspace.setState({
      ready: false,
      failure:
        "Could not verify your session. Check your connection and CloudSpace database setup.",
    });
  }
}
export function observeSession() {
  let active = true;
  const { data } = api.auth.onAuthStateChange((event, session) => {
    validation++;
    if (!session || (sessionOwner && sessionOwner !== session.user.id)) {
      void endSession();
    }
    if (session)
      setTimeout(() => {
        if (active && AppState.currentState !== "background") void validate();
      }, 0);
  });
  if (AppState.currentState === "active") void api.auth.startAutoRefresh();
  // A server-side revocation can arrive while the user keeps the app open.
  const recheck = setInterval(() => {
    if (active && AppState.currentState === "active" && owner) void validate();
  }, 60000);
  const sub = AppState.addEventListener("change", (state) => {
    if (state === "active") {
      if (backgroundAt && Date.now() - backgroundAt >= lastLockMinutes * 60000)
        unlocked = "";
      backgroundAt = 0;
      void api.auth.startAutoRefresh();
      void validate();
    } else if (state === "background") {
      validation++;
      void api.auth.stopAutoRefresh();
      const { lockMinutes } = useWorkspace.getState();
      if (lockMinutes >= 0) {
        backgroundAt = Date.now();
        lastLockMinutes = lockMinutes;
        clear();
        useWorkspace.setState({ ready: false });
      }
    }
  });
  return () => {
    active = false;
    clearInterval(recheck);
    validation++;
    data.subscription.unsubscribe();
    sub.remove();
    void api.auth.stopAutoRefresh();
  };
}
let lastLockMinutes = -1;
export const auth = {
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
    const { user } = checked(await api.auth.getUser());
    if (!user) throw Error("Sign in again.");
    await deviceCredential();
    unlocked = user.id;
    await validate();
  },
  async logout() {
    validation++;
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
