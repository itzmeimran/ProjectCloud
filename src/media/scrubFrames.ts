// One decode at a time. Skip intermediate requests when the finger moves faster
// than the decoder, but keep showing progress during a continuous drag.
export function scrubFrames<T>(load: (time: number) => Promise<T | undefined>, show: (frame?: T) => void) {
  const cache = new Map<number, T>();
  let session = 0;
  let busy = false;
  let queued: number | undefined;
  let latest: number | undefined;

  async function pump() {
    if (busy || queued === undefined) return;
    busy = true;
    const time = queued;
    const generation = session;
    queued = undefined;
    try {
      const frame = await load(time);
      if (generation !== session) return;
      if (frame !== undefined) {
        cache.set(time, frame);
        if (cache.size > 12) cache.delete(cache.keys().next().value!);
      }
      if (latest === time || (queued !== undefined && frame !== undefined)) show(frame);
    } catch {
      if (generation === session && latest === time) show();
    } finally {
      busy = false;
      if (queued !== undefined) void pump();
    }
  }

  return {
    request(time: number) {
      if (time === latest) return;
      latest = time;
      const hit = cache.get(time);
      if (hit !== undefined) {
        queued = undefined;
        show(hit);
      } else {
        queued = time;
        void pump();
      }
    },
    cancel() {
      session++;
      queued = latest = undefined;
    },
  };
}

export function frameTime(time: number, duration: number) {
  return Math.max(0, Math.min(Math.round(time * 10) / 10, duration - 0.001));
}
