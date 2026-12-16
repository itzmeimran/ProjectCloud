import type { Entry } from "../library/model";

export type GalleryQuery = Readonly<{
  collection: "photos" | "videos" | "favorites" | "recent";
  folder?: string;
  order: "date" | "name" | "size";
  descending: boolean;
}>;
/** Implement using the existing authenticated file/search service with a stable (sort value, id) cursor. */
export interface MediaCatalog {
  page(
    query: GalleryQuery,
    cursor: string | undefined,
    limit: number,
    signal: AbortSignal,
  ): Promise<{ items: Entry[]; next?: string }>;
}

export class GalleryPages {
  private controller = new AbortController();
  private next?: string;
  private ended = false;
  private loading?: Promise<Entry[]>;
  constructor(
    private catalog: MediaCatalog,
    private query: GalleryQuery,
  ) {}
  fetch(): Promise<Entry[]> {
    if (this.loading) return this.loading;
    if (this.ended || this.controller.signal.aborted)
      return Promise.resolve([]);
    const request = this.catalog
      .page(this.query, this.next, 48, this.controller.signal)
      .then((page) => {
        if (this.controller.signal.aborted) return [];
        if (
          page.items.length > 48 ||
          (page.next !== undefined && page.next === this.next)
        )
          throw Error("Invalid gallery page");
        this.next = page.next;
        this.ended = page.next === undefined;
        return page.items;
      })
      .finally(() => {
        this.loading = undefined;
      });
    this.loading = request;
    return request;
  }
  close() {
    this.controller.abort();
  }
}
