import { isPdf } from "../library/model";
import { useEffect, useRef, useState } from "react";
import { Platform } from "react-native";
import type { Entry } from "../library/model";
import { useWorkspace } from "../services/workspace";
import { nativeMedia } from "./native";
import { useMediaAccount } from "./session";

import { takePhotoSource, rememberPhotoSource } from "./recentPhotoSources";

export const supportsCloudPreview =
  !!nativeMedia && Platform.OS === "android" && Number(Platform.Version) >= 26;

export function useRemoteOriginal(file?: Entry, attempt = 0) {
  const account = useMediaAccount();
  const wifi = useWorkspace((s) => !!s.prefs["Wi-Fi only"]);
  const kind = file && isPdf(file) ? "pdf" : file?.kind;
  const id =
    file?.owner && !file.uri && !file.trashed && !file.deletionPending
      ? file.id
      : undefined;
  const reusable = kind === "image" && file?.owner === account && attempt === 0;
  const key = JSON.stringify([account, id, wifi, kind, reusable, attempt]);
  const [source, setSource] = useState<{ key: string; uri: string }>();
  const discardUri = useRef("");
  useEffect(() => {
    const engine = nativeMedia;
    if (
      !engine ||
      !supportsCloudPreview ||
      !id ||
      !account ||
      !kind ||
      !["pdf", "image", "audio", "video"].includes(kind)
    )
      return;
    let active = true;
    let uri = "";
    try {
      uri = (reusable && takePhotoSource(key)) || engine.issueSource(account, id, kind, wifi);
    } catch {
      // Surface source creation failures through the preview's retry action.
    }
    queueMicrotask(() => {
      if (active) setSource({ key, uri });
    });
    return () => {
      active = false;
      if (!uri) return;
      if (reusable && discardUri.current !== uri && useMediaAccount.getState() === account)
        rememberPhotoSource(key, account, id, uri);
      else engine.releaseSource(uri);
    };
  }, [account, id, kind, key, wifi, reusable]);
  return {
    file: file && source?.key === key && source.uri ? { ...file, uri: source.uri } : file,
    pending: !!id && !!account && supportsCloudPreview && source?.key !== key,
    failed: source?.key === key && !source.uri,
    discard: () => {
      if (source?.key === key) discardUri.current = source.uri;
    },
  };
}
