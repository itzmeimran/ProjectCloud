import { useEffect, useState } from "react";
import type { Entry } from "../library/model";
import { useWorkspace } from "../services/workspace";
import { nativeMedia } from "./native";

type Jobs = ReturnType<typeof useWorkspace.getState>["jobs"];
const completed = new WeakMap<Jobs, Map<string, Jobs[number]>>();
// All mounted cells share one index for each immutable queue snapshot.
export function completedTransfer(jobs: Jobs, direction: "Upload" | "Download", id: string) {
  let index = completed.get(jobs);
  if (!index) {
    index = new Map();
    for (const job of jobs) {
      if (job.status !== "Complete") continue;
      const key = job.direction + job.file.id;
      if (!index.has(key)) index.set(key, job);
    }
    completed.set(jobs, index);
  }
  return index.get(direction + id);
}

// Only the worker can promote a completed private download after integrity verification.
export function useLocalOriginal(file?: Entry) {
  const account = useWorkspace((s) => s.mediaAccount);
  const job = useWorkspace(
    (s) =>
      file && completedTransfer(s.jobs, "Download", file.id)?.id,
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
