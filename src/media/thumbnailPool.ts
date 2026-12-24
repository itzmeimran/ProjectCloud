import { ThumbnailQueue, type MediaIdentity, type Variant } from "./derivatives";

// Stay below Android's 15-minute temporary-file sweep and leave room for active previews.
const lifetime = 10 * 60_000;
const maxBytes = 20 * 1024 * 1024;
const maxIdle = 200;
type Output = { uri: string; bytes: number };
type Work = {
  identity: MediaIdentity;
  active: number;
  ready: Promise<string | undefined>;
  output?: Output;
  expires: number;
  timer?: ReturnType<typeof setTimeout>;
  dispose: (uri: string) => Promise<unknown>;
};

function cacheKey({ owner, file, version }: MediaIdentity, edge: Variant) {
  return JSON.stringify([owner, file, version, edge]);
}

export class ThumbnailPool {
  private jobs = new Map<string, Work>();
  private queue = new ThumbnailQueue(2);
  private galleryQueue = new ThumbnailQueue(8);
  private idle = new Map<string, Work>();
  private idleBytes = 0;
  private sequence = 0;

  private wake(key: string, job: Work) {
    if (this.idle.get(key) !== job) return;
    clearTimeout(job.timer);
    this.idle.delete(key);
    this.idleBytes -= job.output!.bytes;
  }

  private remove(key: string, job: Work) {
    this.wake(key, job);
    if (this.jobs.get(key) === job) this.jobs.delete(key);
    // Detached jobs can finish, but cannot populate the cache again.
    if (!job.active && job.output) {
      void job.dispose(job.output.uri).catch(() => {});
      job.output = undefined;
    }
  }

  clear() {
    for (const [key, job] of this.jobs) this.remove(key, job);
  }

  invalidate(owner: string, ids: string[]) {
    const files = new Set(ids);
    for (const [key, job] of this.jobs) {
      if (job.identity.owner === owner && files.has(job.identity.file)) this.remove(key, job);
    }
  }

  peek(identity: MediaIdentity, edge: Variant) {
    const job = this.jobs.get(cacheKey(identity, edge));
    return job && job.expires > Date.now() ? job.output?.uri : undefined;
  }

  acquire(
    identity: MediaIdentity,
    edge: Variant,
    render: () => Promise<string | Output>,
    dispose: (uri: string) => Promise<unknown>,
    retain = false,
  ) {
    const key = cacheKey(identity, edge);
    let job = this.jobs.get(key);
    if (job?.output && job.expires <= Date.now()) {
      this.remove(key, job);
      job = undefined;
    }
    if (!job) {
      const entry: Work = { identity, active: 0, ready: Promise.resolve(undefined), expires: 0, dispose };
      // A replacement must not join a still-running render invalidated for the same file.
      entry.ready = (retain ? this.galleryQueue : this.queue)
        .schedule({ ...identity, version: String(++this.sequence) }, edge, async () => {
          if (!entry.active || this.jobs.get(key) !== entry) return;
          const result = await render();
          entry.output = typeof result === "string" ? { uri: result, bytes: 2 * 1024 * 1024 } : result;
          entry.expires = Date.now() + lifetime;
        })
        .then(() => {
          if (this.jobs.get(key) === entry && entry.output) return entry.output.uri;
          this.remove(key, entry);
          return undefined;
        })
        .catch(error => {
          this.remove(key, entry);
          throw error;
        });
      this.jobs.set(key, entry);
      job = entry;
    }
    const lease = job;
    this.wake(key, lease);
    lease.active++;
    let released = false;
    return {
      ready: lease.ready,
      release: () => {
        if (released) return;
        released = true;
        if (--lease.active) return;
        void lease.ready.then(() => {
          if (lease.active || this.idle.get(key) === lease) return;
          const remaining = lease.expires - Date.now();
          if (!retain || !lease.output || remaining <= 0 || this.jobs.get(key) !== lease)
            return this.remove(key, lease);
          lease.timer = setTimeout(() => this.remove(key, lease), remaining);
          this.idle.set(key, lease);
          this.idleBytes += lease.output.bytes;
          while (this.idle.size > maxIdle || this.idleBytes > maxBytes) {
            const [oldest, item] = this.idle.entries().next().value!;
            this.remove(oldest, item);
          }
        }).catch(() => {});
      },
    };
  }
}

export const galleryPool = new ThumbnailPool();
