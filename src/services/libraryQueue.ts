import type * as Expo from "expo-modules-core";
import type { Entry } from "../library/model";
import type { Transfer } from "./workspace";
import { api } from "./supabase";

export interface QueueStatus {
  direction: "upload" | "download";
  version: string;
  state:
    "running" | "paused" | "complete" | "failed" | "cancelled" | "cancelling";
  total: number;
  done: number;
  speed?: number;
  verifying?: boolean;
}
interface NativeQueue {
  enqueue(request: string): Promise<string>;
  status(id: string): Promise<string>;
  command(id: string, action: "pause" | "resume" | "retry" | "cancel"): Promise<void>;
}
function queue() {
  const { requireOptionalNativeModule } =
    require("expo-modules-core") as typeof Expo;
  const engine = requireOptionalNativeModule<NativeQueue>("CloudStorage");
  if (!engine)
    throw Error(
      "Secure transfers require an Android build with CloudStorage installed.",
    );
  return engine;
}
export async function enqueue(
  account: string,
  wifi: boolean,
  direction: Transfer["direction"],
  files: Entry[],
  remember: (job: Transfer) => Promise<void>,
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
      if (direction === "Upload" && !file.uri)
        throw Error("The selected file has no readable source.");
      const details =
        direction === "Upload"
          ? {
              direction: "upload",
              source: file.uri,
              parent,
              name: file.name,
              kind: file.kind,
            }
          : { direction: "download", version: file.id };
      const id = await native.enqueue(
        JSON.stringify({ ...details, account, wifi }),
      );
      accepted++;
      await remember({ id, file, direction, progress: 0, status: "Running" });
    }
  } catch (e) {
    throw Error(
      (accepted ? accepted + " transfer(s) queued. " : "") +
        (e instanceof Error ? e.message : "Transfer unavailable."),
    );
  }
}
export async function readQueue(job: Transfer): Promise<Transfer> {
  const s: QueueStatus = JSON.parse(await queue().status(job.id));
  const states = {
    running: "Running",
    paused: "Paused",
    complete: "Complete",
    failed: "Failed",
    cancelled: "Cancelled",
    cancelling: "Running",
  } as const;
  return {
    ...job,
    status: states[s.state],
    speed: s.verifying ? 0 : s.speed,
    transferredBytes: s.done,
    verifying: s.verifying,
    file: s.total ? { ...job.file, size: s.total } : job.file,
    progress:
      s.state === "complete"
        ? 100
        : s.total > 0
          ? Math.floor((100 * s.done) / s.total)
          : 0,
  };
}
export async function controlQueue(
  id: string,
  action: "pause" | "resume" | "retry" | "cancel",
) {
  await queue().command(id, action);
}
