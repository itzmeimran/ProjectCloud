import React, { useEffect, useState } from "react";
import { Image, View } from "react-native";
import type { Entry } from "../library/model";
import { picture, localUri } from "../library/media";
import { nativeMedia } from "./native";
import { ThumbnailPool } from "./thumbnailPool";
const pool = new ThumbnailPool();
// Namespace reserved for the single unauthenticated demo workspace in this branch.
export const localWorkspace = "00000000-0000-4000-8000-000000000001";
export function GalleryThumbnail({
  file,
  owner,
  edge,
  icon,
}: {
  file: Entry;
  owner: string;
  edge: 128 | 256 | 512;
  icon: React.ReactNode;
}) {
  const [loaded, setLoaded] = useState<{ key: string; uri: string }>();
  const source = localUri(file.uri);
  const kind =
    file.kind === "document" && /\.pdf$/i.test(file.name) ? "pdf" : file.kind;
  const key = JSON.stringify([owner, file.id, file.modified, source, edge]);
  useEffect(() => {
    const engine = nativeMedia;
    if (
      !engine ||
      !source ||
      !["audio", "video", "image", "pdf"].includes(kind)
    )
      return;
    let active = true;
    const lease = pool.acquire(
      { owner, file: file.id, version: key },
      edge,
      async () =>
        (
          await engine.thumbnail(
            owner,
            source,
            kind as "audio" | "video" | "image" | "pdf",
            edge,
          )
        ).uri,
      (uri) => engine.release(owner, uri),
    );
    lease.ready
      .then((uri) => {
        if (active && uri) setLoaded({ key, uri });
      })
      .catch(() => {});
    return () => {
      active = false;
      lease.release();
    };
  }, [source, kind, owner, file.id, key, edge]);
  const image =
    loaded?.key === key
      ? { uri: loaded.uri }
      : file.kind === "image" && (!source || !nativeMedia)
        ? picture(file)
        : undefined;
  return image ? (
    <Image
      source={image}
      resizeMethod="resize"
      style={{
        width: "100%",
        height: edge === 128 ? 64 : edge === 256 ? 90 : 180,
        borderRadius: 10,
      }}
    />
  ) : (
    <View>{icon}</View>
  );
}
