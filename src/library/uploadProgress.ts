import type { Transfer } from "../services/workspace";

function isUpload(job: Transfer) {
  return job.direction === "Upload" && job.file.kind !== "folder";
}

function unfinished(job: Transfer) {
  return job.status === "Running" || job.status === "Paused" || job.status === "Cancelling";
}

// Files stacked while a queue is running stay in the same overall count.
export function uploadSession(jobs: Transfer[], firstId: string) {
  return jobs.find(job => isUpload(job) && unfinished(job) && job.session)?.session
    ?? firstId + ":" + Date.now();
}

export function uploadProgress(jobs: Transfer[]) {
  const uploads = jobs.filter(isUpload);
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
  const batch = uploads.filter(job => job.session ? sessions.has(job.session) : unfinished(job));
  const counts = {
    completed: 0, uploading: 0, verifying: 0, queued: 0, retrying: 0, waiting: 0,
    paused: 0, failed: 0, cancelling: 0, cancelled: 0,
  };
  for (const job of batch) {
    switch (job.status) {
      case "Complete": counts.completed++; break;
      case "Failed": counts.failed++; break;
      case "Paused": counts.paused++; break;
      case "Cancelling": counts.cancelling++; break;
      case "Cancelled": counts.cancelled++; break;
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
  return { batch, completed, total: batch.length, details, active: pending.length > 0 };
}
