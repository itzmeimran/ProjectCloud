import { watchPage, type PageState } from "./pageLoader";

export type ScrollPage<T> = { entries: T[]; more: boolean; offset?: number; extended?: boolean };
type State<T> = PageState<ScrollPage<T>> & { appending?: boolean };

// Only genuine forward scrolling requests another page. Layout, focus,
// thumbnail sizing and an upload changing the list length must not trigger it.
export function nearEnd(position: number, previous: number, visible: number, content: number) {
  return visible > 0 && position > Math.max(0, previous) &&
    content - visible - position <= Math.max(160, visible * 0.6);
}

export function watchScroll<T extends { id: string }>(
  read: (start: number, signal: AbortSignal) => Promise<ScrollPage<T>>,
  publish: (state: State<T>) => void,
  options: { cached?: ScrollPage<T>; fresh?: boolean; revalidateOnOpen?: boolean; delay?: number; retryDelay?: number; keepPrevious: boolean },
) {
  let current = options.cached;
  let operation: ReturnType<typeof watchPage> | undefined;
  let stopped = false;
  let retryAppend = false;
  let appending = false;
  let pendingMore = false;
  let pendingChange = false;
  function load(append: boolean) {
    if (stopped || (append && !current?.more)) return;
    if (operation) {
      if (append && !appending) pendingMore = true;
      return;
    }
    appending = append;
    const start = append ? current?.offset ?? 0 : 0;
    const previous = current;
    operation = watchPage(async signal => {
      const page = await read(start, signal);
      const offset = start + page.entries.length;
      const items = new Map((append ? previous?.entries ?? [] : []).map(item => [item.id, item]));
      for (const item of page.entries) items.set(item.id, item);
      return { entries: [...items.values()], more: page.more && offset > start, offset, extended: append };
    }, state => {
      if (stopped) return;
      if (!state.loading) {
        operation = undefined;
        retryAppend = !!state.error && append && !!state.page;
        current = state.page;
      }
      publish({ ...state, appending: append && state.loading,
        error: retryAppend && state.error ? "Couldn’t load more files." : state.error });
      if (!state.loading) {
        const more = pendingMore && !!current?.more;
        const changed = pendingChange && !current?.extended;
        pendingMore = pendingChange = false;
        if (!state.error && (more || changed)) load(more);
      }
    }, { cached: previous, keepPrevious: options.keepPrevious || append,
      delay: append ? 0 : options.delay, retryDelay: options.retryDelay });
  }
  if (current && options.keepPrevious && (options.fresh || (current.extended && !options.revalidateOnOpen))) {
    // An owned list restored from the short-lived cache already has its first page.
    publish({ page: current, loading: false, error: "" });
  } else load(false);
  return {
    more() { if (!retryAppend) load(true); },
    refresh() { load(retryAppend); },
    // Quiet updates never replace an extended list while someone is browsing it.
    changed() {
      if (current?.extended || retryAppend) return;
      if (operation) pendingChange = true;
      else load(false);
    },
    stop() { stopped = true; operation?.stop(); },
  };
}
