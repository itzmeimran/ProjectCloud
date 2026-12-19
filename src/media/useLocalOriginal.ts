import { useEffect, useState } from "react";
import type { Entry } from "../library/model";
import { useWorkspace } from "../services/workspace";
import { nativeMedia } from "./native";

// Only the worker can promote a completed private download after integrity verification.
export function useLocalOriginal(file?: Entry) {
  const account = useWorkspace((s) => s.mediaAccount);
  const job = useWorkspace(
    (s) =>
      s.jobs.find(
        (j) =>
          j.status === "Complete" &&
          j.direction === "Download" &&
          j.file.id === file?.id,
      )?.id,
  );
  const [result, setResult] = useState<{ key: string; uri: string }>();
  const key = JSON.stringify([account, job, file?.id]);
  const id = file?.shared === "with" ? undefined : file?.id;
  const local = file?.uri;
  useEffect(() => {
    if (!nativeMedia || !account || !job || !id || local) return;
    let active = true;
    nativeMedia
      .completedDownload(account, job, id)
      .then((uri) => {
        if (active && uri) setResult({ key, uri });
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [account, job, id, key, local]);
  return file && id && result?.key === key && !local
    ? { ...file, uri: result.uri }
    : file;
}
