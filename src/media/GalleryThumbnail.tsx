import { isPdf } from "../library/model";
import { useLocalOriginal } from "./useLocalOriginal";
import React, { useEffect, useState } from "react";
import { Image, StyleSheet, View } from "react-native";
import type { Entry } from "../library/model";
import { picture, localUri } from "../library/media";
import { nativeMedia } from "./native";
import { ThumbnailPool } from "./thumbnailPool";
import { useMediaAccount } from "./session";
import { useWorkspace } from "../services/workspace";
const pool = new ThumbnailPool();

export function GalleryThumbnail({
  file,
  owner,
  edge,
  icon,
  square = false,
  contain = false,
}: {
  file: Entry;
  owner: string;
  edge: 128 | 256 | 512;
  icon: React.ReactNode;
  square?: boolean;
  contain?: boolean;
}) {
  const [loaded, setLoaded] = useState<{ key: string; uri: string }>();
  const source = localUri(useLocalOriginal(file)?.uri);
  const account = useMediaAccount();
  const wifi = useWorkspace((s) => !!s.prefs["Wi-Fi only"]);
  const kind =
    isPdf(file) ? "pdf" : file.kind;
  const remote =
    !!file.owner && !file.trashed && !file.deletionPending && owner === account;
  const key = JSON.stringify([
    owner,
    file.id,
    file.modified,
    source,
    edge,
    remote,
    wifi,
  ]);
  useEffect(() => {
    const engine = nativeMedia;
    if (
      !engine ||
      (!source && !remote) ||
      (kind !== "image" &&
        kind !== "video" &&
        kind !== "pdf" &&
        kind !== "audio")
    )
      return;
    let active = true;
    const lease = pool.acquire(
      { owner, file: file.id, version: key },
      edge,
      async () => {
        if (source)
          return (await engine.thumbnail(owner, source, kind, edge)).uri;
        return engine.fetchThumbnail(owner, file.id, wifi);
      },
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
  }, [source, kind, owner, file.id, key, edge, remote, wifi]);
  const image =
    loaded?.key === key
      ? { uri: loaded.uri }
      : file.kind === "image" && (!source || !nativeMedia)
        ? picture(file)
        : undefined;
  return image ? (
    <Image
      source={image}
      resizeMode={contain ? "contain" : "cover"}
      resizeMethod="resize"
      style={{ width: "100%", height: "100%", borderRadius: square ? 0 : 10 }}
    />
  ) : (
    <View pointerEvents="none" style={styles.placeholder}>{icon}</View>
  );
}

const styles = StyleSheet.create({
  placeholder: {
    ...StyleSheet.absoluteFillObject,
    alignItems: "center",
    justifyContent: "center",
  },
});
