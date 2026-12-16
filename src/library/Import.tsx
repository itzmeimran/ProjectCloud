import { Choice } from "./Browse";
import React, { useState } from "react";
import { Check, Folder } from "lucide-react-native";
import { Entry, activeFiles, formatSize } from "./model";
import { Action, Label, report, Row } from "../ui";
import { useWorkspace, workspace } from "../services/workspace";
export function Import({
  entries,
  parent,
  finish,
}: {
  entries: Entry[];
  parent: string | null;
  finish: () => void;
}) {
  const state = useWorkspace(),
    [target, setTarget] = useState(parent),
    [policy, setPolicy] = useState<"rename" | "skip">("rename"),
    [busy, setBusy] = useState(false);
  const folders = activeFiles(state.files).filter((f) => f.kind === "folder");
  async function submit() {
    setBusy(true);
    try {
      const existing = reservedNames();
      const batch: Entry[] = [];
      for (const file of entries) {
        let name = file.name;
        if (existing.has(name.toLowerCase()) && policy === "skip") continue;
        let n = 1;
        const dot = name.lastIndexOf(".");
        const base = dot > 0 ? name.slice(0, dot) : name;
        const ext = dot > 0 ? name.slice(dot) : "";
        while (existing.has(name.toLowerCase()))
          name = base + " (" + ++n + ")" + ext;
        existing.add(name.toLowerCase());
        batch.push({ ...file, name, parent: target });
      }
      if (!batch.length)
        throw Error(
          "All selected files already exist. Choose Keep both or pick a different folder.",
        );
      await workspace.transfer("Upload", batch);
      finish();
    } catch (e) {
      report(e);
    } finally {
      setBusy(false);
    }
  }
  function reservedNames() {
    return new Set([
      ...state.files
        .filter((f) => !f.trashed && f.parent === target)
        .map((f) => f.name.toLowerCase()),
      ...state.jobs
        .filter(
          (j) =>
            j.direction === "Upload" &&
            ["Running", "Paused"].includes(j.status) &&
            j.file.parent === target,
        )
        .map((j) => j.file.name.toLowerCase()),
    ]);
  }
  const existing = reservedNames();
  const totalBytes = entries.reduce((s, e) => s + e.size, 0);
  const duplicate = entries.some((f) => {
    const key = f.name.toLowerCase();
    if (existing.has(key)) return true;
    existing.add(key);
    return false;
  });
  return (
    <>
      <Label muted size={14}>
        {entries.length} selected ·{" "}
        {totalBytes >= 1000 && totalBytes < 1000000
          ? Math.round(totalBytes / 1000) + " KB"
          : formatSize(totalBytes)}
      </Label>
      <Choice
        title="Destination folder"
        value={target ?? ""}
        change={(id) => setTarget(id || null)}
        options={[
          { id: "", label: "All files" },
          ...folders.map((f) => ({ id: f.id, label: f.name })),
        ]}
      />
      {duplicate && (
        <>
          <Label strong>When a name already exists</Label>
          <Row
            title="Keep both"
            icon={policy === "rename" ? Check : Folder}
            onPress={() => setPolicy("rename")}
          />
          <Row
            title="Skip duplicates"
            icon={policy === "skip" ? Check : Folder}
            onPress={() => setPolicy("skip")}
          />
        </>
      )}
      <Action primary title="Start upload" disabled={busy} onPress={submit} />
    </>
  );
}
