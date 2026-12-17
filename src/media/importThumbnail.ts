import { isPdf } from "../library/model";
import type { Entry } from "../library/model";

import {
  generateThumbnail,
  ThumbnailQueue,
  type DerivativeStore,
} from "./derivatives";

const queue = new ThumbnailQueue(2);
let binding:
  | { owner: string; store: DerivativeStore; controller: AbortController }
  | undefined;

/** The transfer integration installs the service only when server-side reservation is enabled. */
export function bindThumbnailStore(owner: string, store: DerivativeStore) {
  clearThumbnailStore();
  binding = { owner, store, controller: new AbortController() };
}
export function clearThumbnailStore() {
  binding?.controller.abort();
  binding = undefined;
}

// A committed upload has an immutable version UUID equal to its job ID.
export function thumbnailAfterImport(
  owner: string,
  version: string,
  file: Entry,
) {
  const { nativeMedia: engine } =
    // eslint-disable-next-line @typescript-eslint/no-require-imports -- load native bindings only when invoked
    require("./native") as typeof import("./native");
  const { localUri } =
    // eslint-disable-next-line @typescript-eslint/no-require-imports -- load native bindings only when invoked
    require("../library/media") as typeof import("../library/media");
  const uri = localUri(file.uri);
  const kind =
    file.kind === "document" && isPdf(file) ? "pdf" : file.kind;
  if (
    !engine ||
    !uri ||
    (kind !== "image" && kind !== "video" && kind !== "audio" && kind !== "pdf")
  )
    return;
  const source = { owner, file: version, version };
  const service = binding;
  if (!service || service.owner !== owner) return;
  const signal = service.controller.signal;
  const renderer = {
    render: () => engine.thumbnail(owner, uri, kind, 512),
    release: async (image: { uri: string }) => {
      await engine.release(owner, image.uri);
    },
  };
  return queue.schedule(source, 512, async () => {
    for (let attempt = 0; attempt < 2; attempt++) {
      if (signal.aborted) throw Error("Cancelled");
      try {
        await generateThumbnail(source, 512, renderer, service.store, signal);
        return;
      } catch (error) {
        if (attempt === 1 || signal.aborted) throw error;
        await new Promise((resolve) => setTimeout(resolve, 1000));
      }
    }
  });
}
