export type PageState<T> = { page?: T; loading: boolean; error: string };

// A burst of upload completions should cause at most one follow-up read.
// Let the current read finish so a busy queue can't starve the first page.
export function watchPage<T>(
  read: (signal: AbortSignal) => Promise<T>,
  publish: (state: PageState<T>) => void,
  { cached, fresh = false, keepPrevious = false, delay = 0, timeout = 10000, retryDelay = 400 }: {
    keepPrevious?: boolean;
    cached?: T;
    fresh?: boolean;
    delay?: number;
    timeout?: number;
    retryDelay?: number;
  } = {},
) {
  let stopped = false;
  let pending = false;
  let running = false;
  let last = keepPrevious ? cached : undefined;
  let controller: AbortController | undefined;
  let timer: ReturnType<typeof setTimeout>;

  async function load(retry = false) {
    if (stopped) return;
    running = true;
    pending = false;
    const attempt = new AbortController();
    controller = attempt;
    // Supabase may still be awaiting SecureStore before fetch sees the signal.
    const aborted = new Promise<never>((_, reject) => {
      attempt.signal.addEventListener("abort", () => reject(Error("Timeout")), { once: true });
    });
    const deadline = setTimeout(() => attempt.abort(), timeout);
    try {
      const page = await Promise.race([read(attempt.signal), aborted]);
      if (stopped) return;
      if (keepPrevious) last = page;
      publish({ page, loading: false, error: "" });
    } catch (error) {
      if (stopped) return;
      const failure = error as { code?: string; message?: string } | null;
      const timedOut = attempt.signal.aborted || failure?.code === "57014";
      const transient = timedOut || !failure?.code ||
        /fetch|network|timeout|connection/i.test(failure.message ?? "");
      if (transient && !retry) {
        timer = setTimeout(() => void load(true), retryDelay);
        return;
      }
      if (!transient) last = undefined;
      publish({
        page: last,
        loading: false,
        error: last ? "Couldn't refresh. Showing the last loaded files."
          : timedOut ? "Loading files timed out."
          : failure?.message || "Library unavailable.",
      });
    } finally {
      clearTimeout(deadline);
    }
    running = false;
    if (pending) refresh();
  }

  function refresh() {
    if (stopped) return;
    if (running) {
      pending = true;
      return;
    }
    running = true;
    publish({ page: last, loading: true, error: "" });
    timer = setTimeout(() => void load(), delay);
  }
  if (fresh && cached !== undefined) publish({ page: cached, loading: false, error: "" });
  else refresh();
  return {
    refresh,
    stop() {
      stopped = true;
      clearTimeout(timer);
      controller?.abort();
    },
  };
}
