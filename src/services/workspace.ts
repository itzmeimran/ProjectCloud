import AsyncStorage from "@react-native-async-storage/async-storage";
import { create } from "zustand";
import { Entry, Change, applyChange, newId } from "../library/model";
import { initialFiles } from "../library/seed";

export type Appearance = "System" | "Light" | "Dark";
interface Transfer {
  id: string;
  file: Entry;
  direction: "Upload" | "Download";
  progress: number;
  status: "Running" | "Paused" | "Complete" | "Cancelled" | "Failed";
  error?: string;
}
interface Snapshot {
  devices: string[];
  prefs: Record<string, boolean>;
  language: string;
  plan: number;
  logged: boolean;
  files: Entry[];
  theme: Appearance;
  grid: boolean;
  name: string;
  twoFactor: boolean;
  notices: { id: string; text: string; read: boolean }[];
  jobs: Transfer[];
}
function initial(): Snapshot {
  return {
    logged: true,
    devices: ["This device", "Studio laptop"],
    prefs: { "Upload notifications": true, "Wi-Fi only": true },
    language: "English",
    plan: 100,
    files: initialFiles(),
    theme: "System",
    grid: false,
    name: "Alex Morgan",
    twoFactor: false,
    notices: [],
    jobs: [],
  };
}
const key = "project-cloud.demo.v1";
const delay = () => new Promise<void>((resolve) => setTimeout(resolve, 180));
interface Workspace extends Snapshot {
  ready: boolean;
  signedIn: boolean;
  failure: string;
}
export const useWorkspace = create<Workspace>(() => ({
  ...initial(),
  ready: false,
  signedIn: false,
  failure: "",
}));
let queue = Promise.resolve();
function commit(update: (current: Snapshot) => Partial<Snapshot>) {
  const task = queue.then(async () => {
    const { ready, signedIn, failure, ...current } = useWorkspace.getState();
    if (!ready || failure) throw Error("Workspace is unavailable.");
    const next = { ...current, ...update(current) };
    await AsyncStorage.setItem(key, JSON.stringify(next));
    useWorkspace.setState(next);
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
        | "name"
        | "twoFactor"
        | "devices"
        | "prefs"
        | "language"
        | "plan"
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
  async load() {
    try {
      const raw = await AsyncStorage.getItem(key);
      const snapshot: Snapshot = raw ? JSON.parse(raw) : initial();
      if (
        !Array.isArray(snapshot.files) ||
        !Array.isArray(snapshot.jobs) ||
        !Array.isArray(snapshot.notices)
      )
        throw Error();
      useWorkspace.setState({
        ...snapshot,
        signedIn: snapshot.logged,
        ready: true,
        failure: "",
      });
    } catch {
      useWorkspace.setState({
        ready: false,
        failure:
          "Could not open the saved workspace. Check device storage and retry.",
      });
    }
  },
  async change(command) {
    await delay();
    await commit((s) => ({
      files: applyChange(s.files, command, s.plan * 1e9),
    }));
  },
  preferences: (values) => commit(() => values),
  async transfer(direction, files) {
    await commit((s) => ({
      jobs: [
        ...files.map((file) => ({
          id: newId(),
          file,
          direction,
          progress: 0,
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
        const progress = Math.min(100, job.progress + 25);
        if (progress < 100) return { ...job, progress };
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
          ? { ...j, status: j.status === "Running" ? "Paused" : "Running" }
          : j,
      ),
    })),
  cancel: (id) =>
    commit((s) => ({
      jobs: s.jobs.map((j) =>
        j.id === id && j.status === "Running"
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
export interface AuthService {
  enter(): Promise<void>;
  recovery(email: string): Promise<void>;
  logout(): Promise<void>;
}
export const auth: AuthService = {
  async enter() {
    await commit(() => ({ logged: true }));
    useWorkspace.setState({ signedIn: true });
  },
  async recovery(email) {
    if (!/^\S+@\S+\.\S+$/.test(email))
      throw Error("Enter a valid email address.");
    await delay();
  },
  async logout() {
    await commit(() => ({ logged: false }));
    useWorkspace.setState({ signedIn: false });
  },
};
