import { isPdf } from "../library/model";
import { useEffect, useState } from "react";
import { Platform } from "react-native";
import type { Entry } from "../library/model";
import { useWorkspace } from "../services/workspace";
import { nativeMedia } from "./native";
import { useMediaAccount } from "./session";

export function useRemoteOriginal(file?: Entry) {
  const account = useMediaAccount();
  const wifi = useWorkspace((s) => !!s.prefs["Wi-Fi only"]);
  const kind = file && isPdf(file) ? "pdf" : file?.kind;
  const id =
    file?.owner && !file.uri && !file.trashed && !file.deletionPending
      ? file.id
      : undefined;
  const key = JSON.stringify([account, id, wifi, kind]);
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
    const uri = engine.issueSource(account, id, kind, wifi);
    setSource({ key, uri });
    return () => engine.releaseSource(uri);
  }, [account, id, kind, key, wifi]);
  return file && source?.key === key ? { ...file, uri: source.uri } : file;
}
