import {
  ThumbnailQueue,
  type MediaIdentity,
  type Variant,
} from "./derivatives";

type Work = { active: number; ready: Promise<string | undefined> };
export class ThumbnailPool {
  private jobs = new Map<string, Work>();
  private queue = new ThumbnailQueue(2);
  acquire(
    identity: MediaIdentity,
    edge: Variant,
    render: () => Promise<string>,
    dispose: (uri: string) => Promise<unknown>,
  ) {
    const key = JSON.stringify([
      identity.owner,
      identity.file,
      identity.version,
      edge,
    ]);
    let job = this.jobs.get(key);
    if (!job) {
      const entry: Work = { active: 0, ready: Promise.resolve(undefined) };
      let output: string | undefined;
      entry.ready = this.queue
        .schedule(identity, edge, async () => {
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
          .then(async (uri) => {
            if (lease.active || this.jobs.get(key) !== lease) return;
            this.jobs.delete(key);
            if (uri) await dispose(uri);
          })
          .catch(() => {});
      },
    };
  }
}
