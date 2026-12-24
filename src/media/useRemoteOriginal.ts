import { isPdf } from "../library/model";
import { useEffect, useRef, useState } from "react";
import { AppState, Platform } from "react-native";
import { api } from "../services/supabase";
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
  const revision = file?.passwordRevision;
  const key = JSON.stringify([account, id, wifi, kind, reusable, attempt, revision]);
  const [unlocked, allow] = useState<string>();
  const [source, setSource] = useState<{ key: string; uri: string }>();
  const discardUri = useRef("");
  const received = file?.shared === "with";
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
    const sourceId = received && uri.includes(".privateMedia/") ? uri.split("/").pop() : undefined;
    function presence(state: "active" | "idle" | "closed") {
      if (sourceId) void api.rpc("cloud_view_presence", { resource: id, source_id: sourceId, state }).then(() => {});
    }
    const subscription = sourceId ? AppState.addEventListener("change", state =>
      presence(state === "active" ? "active" : "idle")) : undefined;
    const timer = sourceId ? setInterval(() => {
      if (AppState.currentState === "active") presence("active");
    }, 15000) : undefined;
    return () => {
      subscription?.remove();
      clearInterval(timer);
      presence("closed");
      active = false;
      if (!uri) return;
      if (reusable && discardUri.current !== uri && useMediaAccount.getState() === account)
        rememberPhotoSource(key, account, id, uri);
      else engine.releaseSource(uri);
    };
  }, [account, id, kind, key, wifi, reusable, received]);
  const uri = source?.key === key ? source.uri : undefined;
  const locked = !!revision && (!uri || unlocked !== uri);
  const sourceId = uri?.includes(".privateMedia/") ? uri.split("/").pop() : undefined;
  return {
    unlock: locked && sourceId && id && file && uri ? {
      sourceId, id, name: file.name, accept: () => allow(uri),
    } : undefined,
    file: locked ? undefined : file && uri ? { ...file, uri } : file,
    pending: !!id && !!account && supportsCloudPreview && source?.key !== key,
    failed: source?.key === key && (!source.uri || (!!revision && !sourceId)),
    discard: () => {
      if (source?.key === key) discardUri.current = source.uri;
    },
  };
}
