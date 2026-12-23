import type { Transfer } from "../services/workspace";
import type { Entry } from "./model";

export type OfflineCopy = { file: Entry & { uri: string }; savedAt?: number };

// Native checks the account, file ID, completed transfer and readable local path.
// Try older downloads too if the latest copy was deleted outside the app.
export async function readableDownloads(
  account: string,
  downloads: Transfer[],
  resolve: (account: string, job: string, item: string) => Promise<string>,
  signal: AbortSignal,
) {
  const copies = new Map<string, OfflineCopy>();
  const newest = [...downloads].sort((a, b) => (b.finishedAt ?? 0) - (a.finishedAt ?? 0));
  for (const job of newest) {
    if (signal.aborted) break;
    const { file } = job;
    if (job.direction !== "Download" || job.status !== "Complete" || file.kind === "folder" ||
        file.shared === "with" || (file.owner && file.owner !== account) || copies.has(file.id)) continue;
    const uri = await resolve(account, job.id, file.id).catch(() => undefined);
    if (!uri || !/^(content|file):\/\//.test(uri)) continue;
    copies.set(file.id, { file: { ...file, uri, offline: true }, savedAt: job.finishedAt });
  }
  return [...copies.values()];
}
