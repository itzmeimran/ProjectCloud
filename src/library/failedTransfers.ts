import type { Transfer } from "../services/workspace";
import { transferTime } from "./transferHistory";

export type Reason = "retry" | "destination" | "conflict" | "locate" | "space" | "unknown";
export type Evidence = { digest?: string; missing: boolean; space: boolean };
export type Failure = { job: Transfer; reason: Reason; needsSource?: boolean };
export const labels: Record<Reason, string> = {
  retry: "Interrupted",
  destination: "Folder unavailable",
  conflict: "Name in use",
  locate: "Original unavailable",
  space: "Phone storage full",
  unknown: "Not verified",
};

export function failedJobs(jobs: Transfer[], dismissed: Record<string, number> = {}) {
  return jobs
    .filter((j) => j.status === "Failed" && dismissed[j.id] !== (j.generation ?? 1))
    .sort((a, b) => transferTime(b) - transferTime(a));
}

export async function reconcile(
  jobs: Transfer[],
  signal: AbortSignal,
  inspect: (job: Transfer) => Promise<Evidence>,
  check: (
    items: { version: string; parent: string | null; name: string; digest?: string }[],
  ) => Promise<unknown>,
) {
  const result = new Map<string, Reason | "resolved">();
  const needsSource = new Set<string>();
  const uploads = jobs.filter((j) => j.direction === "Upload");
  for (let i = 0; i < uploads.length; i += 500) {
    const batch = uploads.slice(i, i + 500);
    const evidence: (Evidence | undefined)[] = [];
    for (const job of batch) {
      if (signal.aborted) throw Error("Stopped");
      evidence.push(await inspect(job).catch(() => undefined));
    }
    if (signal.aborted) throw Error("Stopped");
    const states = await check(
      batch.map((j, k) => ({
        version: j.file.id,
        parent: j.file.parent ?? null,
        name: j.file.name,
        digest: evidence[k]?.digest,
      })),
    );
    if (!Array.isArray(states) || states.length !== batch.length) throw Error("Incomplete check");
    batch.forEach((job, k) => {
      const state = states[k],
        proof = evidence[k];
      if (proof?.missing || !job.file.uri) needsSource.add(job.id);
      if (state === "resolved") result.set(job.id, "resolved");
      else if (!proof || !["retry", "conflict", "destination"].includes(state)) result.set(job.id, "unknown");
      else if (state !== "retry") result.set(job.id, state);
      else if (proof.space) result.set(job.id, "space");
      else result.set(job.id, proof.missing ? "locate" : "retry");
    });
  }
  return jobs.flatMap((job): Failure[] => {
    const reason = result.get(job.id) ?? "retry";
    return reason === "resolved" ? [] : [{ job, reason, needsSource: needsSource.has(job.id) }];
  });
}
