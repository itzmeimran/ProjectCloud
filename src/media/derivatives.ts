export type MediaIdentity = Readonly<{
  owner: string;
  file: string;
  version: string;
}>;
export type Thumbnail = {
  uri: string;
  mime: string;
  width: number;
  height: number;
  bytes: number;
};
export type Variant = 128 | 256 | 512 | 1024 | 2048;

/** Reserve atomically under the source ACL and a platform byte budget.
 * The transfer adapter encrypts to an independent object and verifies provider completion.
 * Repeated completion must reconcile an already committed reservation. */
export interface DerivativeStore {
  reserve(
    source: MediaIdentity,
    edge: Variant,
    signal: AbortSignal,
  ): Promise<{ ticket: string } | null>;
  encryptAndCommit(
    ticket: string,
    image: Thumbnail,
    signal: AbortSignal,
  ): Promise<void>;
  abandon(ticket: string): Promise<void>;
}
export interface LocalRenderer {
  render(): Promise<Thumbnail>;
  release(image: Thumbnail): Promise<void>;
}
export async function generateThumbnail(
  source: MediaIdentity,
  edge: Variant,
  renderer: LocalRenderer,
  store: DerivativeStore,
  signal: AbortSignal,
) {
  const reservation = await store.reserve(source, edge, signal);
  if (!reservation) return;
  let image: Thumbnail | undefined;
  try {
    if (signal.aborted) throw Error("Cancelled");
    image = await renderer.render();
    if (signal.aborted) throw Error("Cancelled");
    await store.encryptAndCommit(reservation.ticket, image, signal);
  } catch (error) {
    await store.abandon(reservation.ticket);
    throw error;
  } finally {
    if (image) await renderer.release(image);
  }
}

/** Single consumer owns each queued operation. Duplicate subscribers share its result. */
export class ThumbnailQueue {
  private readonly pending = new Map<string, Promise<void>>();
  private readonly waiting: (() => void)[] = [];
  private running = 0;
  constructor(private readonly limit = 2) {
    if (!Number.isInteger(limit) || limit < 1)
      throw Error("Invalid concurrency");
  }
  schedule(
    source: MediaIdentity,
    edge: Variant,
    work: () => Promise<void>,
  ): Promise<void> {
    const key = JSON.stringify([
      source.owner,
      source.file,
      source.version,
      edge,
    ]);
    const existing = this.pending.get(key);
    if (existing) return existing;
    const ready = new Promise<void>((resolve) => {
      if (this.running < this.limit) {
        this.running++;
        resolve();
      } else this.waiting.push(resolve);
    });
    const result = ready.then(work).finally(() => {
      this.pending.delete(key);
      const next = this.waiting.shift();
      if (next) next();
      else this.running--;
    });
    this.pending.set(key, result);
    return result;
  }
}
