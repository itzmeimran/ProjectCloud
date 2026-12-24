// Share only concurrent reads. Consumers have independent deadlines and
// the underlying request is cancelled once the last subscriber leaves.
export function sharedReads<T>() {
  const active = new Map<string, { controller: AbortController; users: number; promise: Promise<T> }>();
  return (key: string, signal: AbortSignal, load: (signal: AbortSignal) => Promise<T>) => {
    if (signal.aborted) return Promise.reject<T>(new Error("Cancelled"));
    let job = active.get(key);
    if (!job) {
      const controller = new AbortController();
      const promise = load(controller.signal).finally(() => {
        if (active.get(key)?.controller === controller) active.delete(key);
      });
      job = { users: 0, controller, promise };
      active.set(key, job);
    }
    const ref = job;
    ref.users++;
    return new Promise<T>((resolve, reject) => {
      function abort() {
        if (--ref.users === 0 && active.get(key) === ref) {
          active.delete(key);
          ref.controller.abort();
        }
        reject(new Error("Cancelled"));
      }
      signal.addEventListener("abort", abort, { once: true });
      ref.promise.then(resolve, reject).finally(() => signal.removeEventListener("abort", abort));
    });
  };
}
