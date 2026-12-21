import {
  ThumbnailQueue,
  type MediaIdentity,
  type Variant,
} from "./derivatives";

type Work = { active: number; ready: Promise<string | undefined> };
export class ThumbnailPool {
  private jobs = new Map<string, Work>();
  private queue = new ThumbnailQueue(2);
  private idle = new Map<string, { timer: ReturnType<typeof setTimeout>; remove: () => void }>();
  private generation = 0;

  clear() {
    this.generation++;
    for (const entry of this.idle.values()) entry.remove();
    this.idle.clear();
  }

  acquire(
    identity: MediaIdentity,
    edge: Variant,
    render: () => Promise<string>,
    dispose: (uri: string) => Promise<unknown>,
    retain = false,
  ) {
    const generation = this.generation;
    const key = JSON.stringify([
      generation,
      identity.owner,
      identity.file,
      identity.version,
      edge,
    ]);
    const cached = this.idle.get(key);
    if (cached) {
      clearTimeout(cached.timer);
      this.idle.delete(key);
    }
    let job = this.jobs.get(key);
    if (!job) {
      const entry: Work = { active: 0, ready: Promise.resolve(undefined) };
      let output: string | undefined;
      entry.ready = this.queue
        .schedule({ ...identity, version: key }, edge, async () => {
          if (entry.active) output = await render();
        })
        .then(() => output)
        .catch((error) => {
          if (this.jobs.get(key) === entry) this.jobs.delete(key);
          throw error;
        });
      this.jobs.set(key, entry);
      job = entry;
    }
    const lease = job;
    lease.active++;
    let released = false;
    return {
      ready: lease.ready,
      release: () => {
        if (released) return;
        released = true;
        lease.active--;
        void lease.ready
          .then((uri) => {
            if (lease.active || this.jobs.get(key) !== lease || this.idle.has(key)) return;
            const remove = () => {
              clearTimeout(this.idle.get(key)?.timer);
              this.idle.delete(key);
              this.jobs.delete(key);
              if (uri) void dispose(uri).catch(() => {});
            };
            if (!retain || !uri || generation !== this.generation) return remove();
            this.idle.set(key, { timer: setTimeout(remove, 45000), remove });
            if (this.idle.size > 36) this.idle.values().next().value?.remove();
          })
          .catch(() => {});
      },
    };
  }
}

export const galleryPool = new ThumbnailPool();
