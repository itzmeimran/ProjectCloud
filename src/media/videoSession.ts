import React, { useLayoutEffect } from "react";
import { attachVideo, detachVideo, empty, matchesVideo, useVideoSession } from "./videoState";
import type { Entry } from "../library/model";
import { useWorkspace } from "../services/workspace";

// The navigation screen owns the request until it explicitly hands it to the mini-player.
export function useFullscreenVideo(file?: Entry) {
  const video = file?.kind === "video" ? file : undefined;
  const id = video?.id;
  const account = useWorkspace(s => s.mediaAccount);
  const session = useVideoSession();
  const current = session.request;
  const same = matchesVideo(current, video, account);
  const latest = React.useRef(video);
  useLayoutEffect(() => { latest.current = video; }, [video]);
  useLayoutEffect(() => {
    const entry = latest.current;
    if (!entry) return;
    attachVideo(entry, account);
    return () => detachVideo(entry.id);
  }, [id, account, video?.modified, video?.uri, video?.shared]);
  return same ? session : empty;
}
