import { useEffect, useState } from "react";
import { nativeMedia } from "./native";
import { ThumbnailPool } from "./thumbnailPool";
import type { Variant } from "./derivatives";

const previews = new ThumbnailPool();
export function useImagePreview(
  owner: string,
  file: string,
  version: string,
  uri: string | undefined,
  edge: Variant,
  enabled: boolean,
) {
  const [image, setImage] = useState<{ key: string; uri: string }>();
  const key = JSON.stringify([owner, file, version, uri, edge]);
  useEffect(() => {
    const engine = nativeMedia;
    if (!engine || !enabled || !uri || !/^(file|content):/.test(uri)) return;
    let active = true;
    const lease = previews.acquire(
      { owner, file, version },
      edge,
      async () => (await engine.thumbnail(owner, uri, "image", edge)).uri,
      (output) => engine.release(owner, output),
    );
    lease.ready
      .then((output) => {
        if (active && output) setImage({ key, uri: output });
      })
      .catch(() => {});
    return () => {
      active = false;
      lease.release();
    };
  }, [owner, file, version, uri, edge, enabled, key]);
  return image?.key === key && enabled ? { uri: image.uri } : undefined;
}
