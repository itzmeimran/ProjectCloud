import { useWorkspace } from "../services/workspace";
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
  attempt: number,
) {
  const [image, setImage] = useState<{ key: string; uri: string }>();
  const wifi = useWorkspace((s) => !!s.prefs["Wi-Fi only"]);
  const remote = !!uri?.includes(".privateMedia/");
  const key = JSON.stringify([owner, file, version, uri, edge, wifi, attempt]);
  const [failed, setFailed] = useState<string>();
  useEffect(() => {
    const engine = nativeMedia;
    if (!engine || !enabled || !uri || !/^(file|content):/.test(uri)) return;
    let active = true;
    const lease = previews.acquire(
      { owner, file, version: key },
      edge,
      async () =>
        remote && edge === 256
          ? engine.fetchThumbnail(owner, file, wifi)
          : (await engine.thumbnail(owner, uri, "image", edge)).uri,
      (output) => engine.release(owner, output),
    );
    lease.ready
      .then((output) => {
        if (active && output) setImage({ key, uri: output });
        else if (active) setFailed(key);
      })
      .catch(() => {
        if (active) setFailed(key);
      });
    return () => {
      active = false;
      lease.release();
    };
  }, [owner, file, version, uri, edge, enabled, key, remote, wifi]);
  return {
    image: image?.key === key && enabled ? { uri: image.uri } : undefined,
    pending:
      !!nativeMedia &&
      enabled &&
      !!uri &&
      /^(file|content):/.test(uri) &&
      image?.key !== key &&
      failed !== key,
  };
}
