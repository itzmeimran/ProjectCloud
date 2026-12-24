import { isPdf } from "../library/model";
import { completedTransfer, useLocalOriginal } from "./useLocalOriginal";
import React, { useEffect, useState } from "react";
import { Image, StyleSheet, View } from "react-native";
import type { Entry } from "../library/model";
import { picture, localUri } from "../library/media";
import { nativeMedia } from "./native";
import { galleryBatches } from "./galleryBatch";
import { galleryPool as pool } from "./thumbnailPool";
import { useMediaAccount } from "./session";
import { useWorkspace } from "../services/workspace";

const batch = galleryBatches((owner,items,wifi,edge) => {
  if (useMediaAccount.getState() !== owner || !nativeMedia?.fetchGalleryBatch)
    return Promise.reject(new Error("Account unavailable"));
  return nativeMedia.fetchGalleryBatch(owner,items,wifi,edge);
});

export function GalleryThumbnail({
  file,
  owner,
  edge,
  icon,
  overlay,
  square = false,
  contain = false,
  allowVideoGeneration = true,
}: {
  file: Entry;
  owner: string;
  edge: 128 | 256 | 512;
  icon: React.ReactNode;
  overlay?: React.ReactNode;
  square?: boolean;
  contain?: boolean;
  allowVideoGeneration?: boolean;
}) {
  const [loaded, setLoaded] = useState<{ key: string; uri: string }>();
  const source = localUri(useLocalOriginal(file)?.uri);
  const account = useMediaAccount();
  const wifi = useWorkspace((s) => !!s.prefs["Wi-Fi only"]);
  const kind =
    isPdf(file) ? "pdf" : file.kind;
  const remote =
    !!file.owner && !file.trashed && !file.deletionPending && owner === account;
  const canCreateVideoThumbnail = allowVideoGeneration && remote && kind === "video" && file.owner === account;
  const upload = useWorkspace((s) =>
    remote && file.owner === account && (kind === "image" || canCreateVideoThumbnail)
      ? completedTransfer(s.jobs, "Upload", file.id) : undefined,
  );
  const uploadedSource = upload?.file.owner === owner ? localUri(upload.file.uri) : undefined;
  const retain = remote && file.owner === account && !file.shared && !file.uri;
  // A new local download or a published thumbnail changes the available sources,
  // but an already rendered preview of this owned file is still valid.
  const key = retain ? JSON.stringify([owner, file.id, file.modified, kind, edge]) : JSON.stringify([
    owner,
    file.id,
    file.modified,
    source,
    uploadedSource,
    // A listing can arrive before the uploader has published its thumbnail.
    upload?.thumbnailVersion,
    edge,
    remote,
    canCreateVideoThumbnail,
    wifi,
  ]);
  const identity = { owner, file: file.id, version: key };
  const [retry, setRetry] = useState<string>();
  const [failedImage, setFailedImage] = useState<string>();
  const cached = retain ? pool.peek(identity, edge) : undefined;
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
        const local = source ?? uploadedSource;
        if (local) {
          try {
            return await engine.thumbnail(owner, local, kind, edge);
          } catch (error) {
            if (!remote || useMediaAccount.getState() !== owner) throw error;
          }
        }
        try {
          if (retain && engine.fetchGalleryBatch)
            return await batch(owner,file.id,wifi,edge);
          if (retain && engine.fetchGalleryThumbnail)
            return await engine.fetchGalleryThumbnail(owner, file.id, wifi, edge);
          return await engine.fetchThumbnail(owner, file.id, wifi);
        } catch (error) {
          if (!active || useMediaAccount.getState() !== owner) throw error;
          // A speculative thumbnail must never open a recipient's original.
          if (kind === "image" && remote && file.shared !== "with") {
            const original = engine.issueSource(owner, file.id, "image", wifi);
            try {
              return await engine.thumbnail(owner, original, "image", edge);
            } finally {
              engine.releaseSource(original);
            }
          }
          if (!canCreateVideoThumbnail) throw error;
        }

        const original = engine.issueSource(owner, file.id, "video", wifi);
        let thumbnail;
        try {
          thumbnail = await engine.thumbnail(owner, original, "video", 512);
        } finally {
          engine.releaseSource(original);
        }
        if (useMediaAccount.getState() === owner) {
          // A thumbnail can still be displayed if cloud publication is unavailable.
          await engine.commitThumbnail(file.id, owner, thumbnail.uri, thumbnail.width, thumbnail.height, wifi)
            .catch(() => {});
        }
        return thumbnail;
      },
      (uri) => engine.release(owner, uri),
      retain,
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
  }, [source, uploadedSource, upload?.thumbnailVersion, kind, owner, file.id, file.shared, key, edge, remote, canCreateVideoThumbnail, wifi, retain, retry]);
  const image =
    cached ? { uri: cached } : loaded?.key === key
      ? { uri: loaded.uri }
      : file.kind === "image"
        ? picture(file)
        : undefined;
  const imageKey = image ? JSON.stringify([key, image]) : undefined;
  return image && imageKey !== failedImage ? (
    <>
      <Image
        source={image}
        fadeDuration={retain || contain ? 0 : undefined}
        onError={() => {
          // Android can reclaim a temporary file before its normal expiry.
          if (!retain || retry === key || (!cached && loaded?.key !== key)) {
            setFailedImage(imageKey);
            return;
          }
          pool.invalidate(owner, [file.id]);
          setLoaded(undefined);
          setRetry(key);
        }}
        resizeMode={contain ? "contain" : "cover"}
        resizeMethod="resize"
        style={{ width: "100%", height: "100%", borderRadius: square ? 0 : 10 }}
      />
      {overlay}
    </>
  ) : (
    <View pointerEvents="none" style={styles.placeholder}>{icon}</View>
  );
}

const styles = StyleSheet.create({
  placeholder: {
    ...StyleSheet.absoluteFill,
    alignItems: "center",
    justifyContent: "center",
  },
});
