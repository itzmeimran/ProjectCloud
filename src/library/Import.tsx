import React, { useState } from "react";
import { Check, Folder, Upload } from "lucide-react-native";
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
      const existing = new Set([
        ...state.files
          .filter((f) => f.parent === target && !f.trashed)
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
  return (
    <>
      <Label>
        {entries.length} selected ·{" "}
        {formatSize(entries.reduce((s, e) => s + e.size, 0))}
      </Label>
      <Label strong>Destination</Label>
      <Row
        title="All files"
        icon={target === null ? Check : Folder}
        onPress={() => setTarget(null)}
      />
      {folders.map((f) => (
        <Row
          key={f.id}
          title={f.name}
          icon={target === f.id ? Check : Folder}
          onPress={() => setTarget(f.id)}
        />
      ))}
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
      <Action
        primary
        icon={Upload}
        title="Start upload"
        disabled={busy}
        onPress={submit}
      />
    </>
  );
}
