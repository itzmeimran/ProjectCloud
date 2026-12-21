import { requireNativeModule } from "expo-modules-core";

type Request = { account: string; wifi?: boolean } & (
  | {
      direction: "upload";
      source: string;
      name: string;
      kind: "document" | "image" | "video" | "audio" | "other";
      parent?: string | null;
      partSize?: number;
      segment?: 65536 | 1048576;
    }
  | { direction: "download"; version: string }
);

type Command = "pause" | "resume" | "retry" | "cancel";
export type TransferStatus = {
  account: string;
  direction: Request["direction"];
  version: string;
  state: "running" | "paused" | "cancelling" | "cancelled" | "failed" | "complete";
  total: number;
  done: number;
  speed?: number;
  etaSeconds?: number | null;
  verifying?: boolean;
  uploadedAt?: number;
  path?: string;
};

const native = requireNativeModule<{
  enqueue(request: string): Promise<string>;
  command(id: string, action: Command): Promise<void>;
  status(id: string): Promise<string>;
  list(account: string): Promise<string[]>;
}>("CloudStorage");

export const storageQueue = {
  enqueue: (request: Request) => native.enqueue(JSON.stringify(request)),
  command: (id: string, action: Command) => native.command(id, action),
  list: (account: string) => native.list(account),
  async status(id: string): Promise<TransferStatus> {
    return JSON.parse(await native.status(id));
  },
};
