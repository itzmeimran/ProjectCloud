import type { UploadProgress } from "../services/libraryQueue";
import type { Transfer } from "../services/workspace";

export function sent(job: Transfer) {
  const total = job.file.size;
  if (job.status === "Complete" || (job.status === "Running" && job.verifying)) return total;
  const done = job.transferredBytes ?? Math.floor(total * job.progress / 100);
  return Math.max(0, Math.min(total, done));
}

const windowMs = 10000;
const warmupMs = 3000;
const bucketMs = 1000;

// Presentation only. Native checkpoints remain authoritative for retry and resume.
export class TransferMeter {
  private rows = new Map<string, Transfer>();
  private advanced = 0;
  private history: { time: number; bytes: number }[] = [];
  private rate = 0;
  private dirty = true;

  constructor(private account: string | undefined) {}

  private merge(job: Transfer, previous?: Transfer) {
    if (!previous || job.direction !== "Upload" ||
        (job.generation ?? 1) !== (previous.generation ?? 1)) return job;
    // An old poll, an automatic retry, or a quiet network must not undo a
    // live write. Replaying the same range contributes nothing to the rate.
    const before = sent(previous);
    const current = sent(job);
    const size = job.file.size || previous.file.size;
    const done = Math.min(size, Math.max(before, current));
    if (previous.status === "Running") this.advanced += Math.max(0, done - before);
    const verifying = job.status === "Running" && !!(job.verifying || previous.verifying);
    if (done === current && size === job.file.size && verifying === !!job.verifying) return job;
    return {
      ...job, verifying, transferredBytes: done,
      file: size === job.file.size ? job.file : { ...job.file, size },
      progress: size ? Math.floor(100 * done / size) : 0,
    };
  }

  sync(jobs: Transfer[]) {
    const next = new Map<string, Transfer>();
    let overlap = false;
    for (const job of jobs) {
      const previous = this.rows.get(job.id);
      if (previous && (previous.generation ?? 1) === (job.generation ?? 1)) overlap = true;
      next.set(job.id, this.merge(job, previous));
    }
    this.rows = next;
    this.dirty = true;
    if (!overlap) this.resetRate();
  }

  sample(sample: UploadProgress) {
    const job = this.rows.get(sample.id);
    if (!job || sample.account !== this.account || job.direction !== "Upload" ||
        job.status !== "Running" || job.verifying || sample.generation !== (job.generation ?? 1) ||
        !Number.isFinite(sample.done) || !Number.isFinite(sample.total) || sample.total <= 0) return;
    const done = Math.min(sample.total, Math.max(0, sample.done));
    this.rows.set(job.id, this.merge({
      ...job, waitingFor: undefined, verifying: sample.verifying,
      file: { ...job.file, size: sample.total }, transferredBytes: done,
      progress: Math.floor(done * 100 / sample.total),
    }, job));
    this.dirty = true;
  }

  private resetRate() {
    this.history = [];
    this.rate = 0;
    this.advanced = 0;
    this.dirty = true;
  }

  // All concurrent uploads share one elapsed-time denominator. Ignore native
  // per-part speeds, which include short bursts into the HTTP write buffer.
  read(now: number, live: boolean) {
    const last = this.history.at(-1);
    if (!live || (last && (now < last.time || now - last.time > windowMs))) this.resetRate();
    if (live && (!this.history.length || !last || now - last.time >= bucketMs)) {
      this.history.push({ time: now, bytes: this.advanced });
      while (this.history.length > 1 && now - this.history[1].time >= windowMs) this.history.shift();
      const first = this.history[0];
      const elapsed = now - first.time;
      this.rate = elapsed >= warmupMs ? (this.advanced - first.bytes) * 1000 / elapsed : 0;
      this.dirty = true;
    }
    if (!this.dirty) return;
    this.dirty = false;
    return {
      jobs: [...this.rows.values()],
      speed: this.rate,
      measuring: live && now - this.history[0].time < warmupMs,
    };
  }
}

export function aggregate(jobs: Transfer[]) {
  const included = jobs.filter((j) => j.status !== "Cancelled");
  const calculating = included.some(j => j.direction === "Upload" && j.status !== "Complete" &&
    !(Number.isFinite(j.file.size) && j.file.size > 0));
  const total = included.reduce((n, j) => n + j.file.size, 0),
    done = included.reduce((n, j) => n + sent(j), 0);
  const running = included.filter((j) => j.status === "Running");
  const status = !included.length
    ? "Cancelled"
    : running.length
      ? "Running"
      : included.some((j) => j.status === "Cancelling")
        ? "Cancelling"
      : included.some((j) => j.status === "Paused")
        ? "Paused"
        : included.some((j) => j.status === "Failed")
          ? "Failed"
          : "Complete";
  return {
    total,
    done,
    status,
    calculating,
    // The final percent belongs to server confirmation, even after all bytes were sent.
    percent: status === "Complete" ? 100 : calculating || !total ? 0 :
      Math.min(included.some(j => j.direction === "Upload") ? 99 : 100, (done * 100) / total),
    remaining: running.reduce((n, j) => n + (j.verifying ? 0 : Math.max(0, j.file.size - sent(j))), 0),
  };
}
