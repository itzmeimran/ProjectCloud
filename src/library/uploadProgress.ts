import type { Transfer } from "../services/workspace";

export function uploadTime(uploadedAt: number | undefined, now: number) {
  if (!uploadedAt || !Number.isFinite(uploadedAt)) return { label: "Uploaded" };
  const elapsed = Math.max(0, now - uploadedAt);
  if (elapsed < 1000) return { label: "Uploaded just now", refreshIn: 1000 - elapsed };
  const [unit, name] = elapsed >= 86400000 ? [86400000, "day"] as const
    : elapsed >= 3600000 ? [3600000, "hour"] as const
    : elapsed >= 60000 ? [60000, "min"] as const
    : [1000, "sec"] as const;
  const count = Math.floor(elapsed / unit);
  const suffix = count === 1 || name === "sec" ? "" : "s";
  return {
    label: `Uploaded ${count} ${name}${suffix} ago`,
    refreshIn: unit - (elapsed % unit),
  };
}

function isUpload(job: Transfer) {
  return job.direction === "Upload" && job.file.kind !== "folder";
}

function uploadPriority(job: Transfer) {
  if (job.verifying) return 3;
  if (job.waitingFor === "queue") return 2;
  return job.waitingFor ? 1 : 0;
}

// Jobs are newest first. Prefer a file sending bytes over a newly queued one.
export function currentUploads(jobs: Transfer[]) {
  let latest: Transfer | undefined;
  let count = 0;
  for (const job of jobs) {
    if (!isUpload(job) || job.status !== "Running") continue;
    count++;
    if (!latest || uploadPriority(job) < uploadPriority(latest)) latest = job;
  }
  return { latest, count };
}

function unfinished(job: Transfer) {
  return job.status === "Running" || job.status === "Paused" || job.status === "Cancelling";
}

export type BatchAction = "pause" | "resume" | "cancel" | "retry";
export interface BatchResult {
  changes: Record<string, { state: "paused" | "running" | "cancelled" | "cancelling"; generation: number }>;
  failures: number;
}

export function uploadBatches(jobs: Transfer[]) {
  const groups = new Map<string, Transfer[]>();
  for (const job of jobs) {
    if (!isUpload(job) || job.verifying || (job.status !== "Running" && job.status !== "Paused")) continue;
    // Pre-update jobs only have a progress session. Keep backups separate.
    const key = job.selection ?? (job.file.backupVersion ? "backup:" : "legacy:") + (job.session ?? "");
    const group = groups.get(key) ?? [];
    group.push(job);
    groups.set(key, group);
  }
  return [...groups].filter(([, rows]) => rows.length > 1 || rows.some(job => job.batchPaused))
    .map(([key, rows]) => ({
      key, rows,
      running: rows.filter(job => job.status === "Running"),
      paused: rows.filter(job => job.status === "Paused" && job.batchPaused),
    }));
}

export function applyBatchChanges(jobs: Transfer[], changes: BatchResult["changes"]): Transfer[] {
  const states = { paused: "Paused", running: "Running", cancelled: "Cancelled", cancelling: "Cancelling" } as const;
  return jobs.map(job => {
    const change = changes[job.id];
    if (!change || !isUpload(job) || job.verifying || (!["Running", "Paused"].includes(job.status) &&
        !(job.status==="Failed" && change.state==="running")) ||
        (job.generation ?? 1) >= change.generation) return job;
    return { ...job, generation: change.generation, status: states[change.state],
      ...(job.status==="Failed" ? {error:undefined,finishedAt:undefined} : {}),
      batchPaused: change.state === "paused" || undefined, speed: 0,
      waitingFor: change.state === "running" ? "queue" : undefined };
  });
}

// Files stacked while a queue is running stay in the same overall count.
export function uploadSession(jobs: Transfer[], firstId: string) {
  return jobs.find(job => isUpload(job) && unfinished(job) && job.session)?.session
    ?? firstId + ":" + Date.now();
}

export function uploadProgress(jobs: Transfer[]) {
  const uploads = jobs.filter(job => isUpload(job) && !job.alreadyBackedUp && job.status !== "Cancelled");
  const pending = uploads.filter(unfinished);
  const sessions = new Set(pending.map(job => job.session).filter(Boolean));
  // Native restore may enumerate job directories in any order. Session IDs end
  // with their creation time, so the most recent batch remains visible at rest.
  if (!pending.length) {
    let newest = -1;
    let latest: string | undefined;
    for (const { session } of uploads) {
      if (!session) continue;
      const time = Number(session.slice(session.lastIndexOf(":") + 1)) || 0;
      if (time > newest) {
        newest = time;
        latest = session;
      }
    }
    if (latest) sessions.add(latest);
  }
  // Only completed uploads have a stable cloud version. Separate selections
  // can share a source, so never merge live jobs by URI, name or size.
  const versions = new Set<string>();
  const batch = uploads.filter(job => {
    if (job.session ? !sessions.has(job.session) : !unfinished(job)) return false;
    if (job.status !== "Complete" || !job.file.id) return true;
    if (versions.has(job.file.id)) return false;
    versions.add(job.file.id);
    return true;
  });
  const counts = {
    completed: 0, uploading: 0, verifying: 0, queued: 0, retrying: 0, waiting: 0,
    paused: 0, failed: 0, cancelling: 0,
  };
  let completedBytes = 0;
  for (const job of batch) {
    switch (job.status) {
      case "Complete":
        counts.completed++;
        completedBytes += job.file.size;
        break;
      case "Failed": counts.failed++; break;
      case "Paused": counts.paused++; break;
      case "Cancelling": counts.cancelling++; break;
      case "Running":
        if (job.verifying) counts.verifying++;
        else if (job.waitingFor === "queue") counts.queued++;
        else if (job.waitingFor === "storage" || job.waitingFor === "limit") counts.retrying++;
        else if (job.waitingFor) counts.waiting++;
        else counts.uploading++;
    }
  }
  const { completed, ...remaining } = counts;
  const details = Object.entries(remaining)
    .filter(([, count]) => count > 0)
    .map(([label, count]) => count + " " + label)
    .join(" · ");
  return { batch, completed, completedBytes, total: batch.length, details, active: pending.length > 0 };
}
