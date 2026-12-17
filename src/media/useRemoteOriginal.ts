import { isPdf } from "../library/model";
import { useEffect, useState } from "react";
import { Platform } from "react-native";
import type { Entry } from "../library/model";
import { useWorkspace } from "../services/workspace";
import { nativeMedia } from "./native";
import { useMediaAccount } from "./session";

import { takePhotoSource, rememberPhotoSource } from "./recentPhotoSources";

export function useRemoteOriginal(file?: Entry) {
  const account = useMediaAccount();
  const wifi = useWorkspace((s) => !!s.prefs["Wi-Fi only"]);
  const kind =
    file?.kind === "document" && isPdf(file) ? "pdf" : file?.kind;
  const id =
    file?.owner && !file.uri && !file.trashed && !file.deletionPending
      ? file.id
      : undefined;
  const reusable = kind === "image" && file?.owner === account;
  const key = JSON.stringify([account, id, wifi, kind, reusable]);
  const [source, setSource] = useState<{ key: string; uri: string }>();
  useEffect(() => {
    const engine = nativeMedia;
    if (
      !engine ||
      Platform.OS !== "android" ||
      Number(Platform.Version) < 26 ||
      !id ||
      !account ||
      !kind ||
      !["pdf", "image", "audio", "video"].includes(kind)
    )
      return;
    const uri = (reusable && takePhotoSource(key)) || engine.issueSource(account, id, kind, wifi);
    setSource({ key, uri });
    return () => {
      if (reusable && useMediaAccount.getState() === account)
        rememberPhotoSource(key, account, id, uri);
      else engine.releaseSource(uri);
    };
  }, [account, id, kind, key, wifi, reusable]);
  return file && source?.key === key ? { ...file, uri: source.uri } : file;
}
