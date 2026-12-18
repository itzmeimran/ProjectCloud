import { api } from "../services/supabase";
import { useLibraryPage, usePath } from "../services/library";
import { PageNavigation } from "./PageNavigation";
import { Choice, Options } from "./Browse";
import React, { useEffect, useState } from "react";
import {
  Upload, X } from "lucide-react-native";
import { Entry, formatSize } from "./model";
import { View } from "react-native";
import { Action, Label, layout, report } from "../ui";
import { useWorkspace, workspace } from "../services/workspace";
async function findExisting(parent: string | null, names: string[]) {
  const found = new Set<string>();
  for (let offset = 0; offset < names.length; offset += 500) {
    const { data, error } = await api.rpc("cloud_existing_names", {
      parent, names: names.slice(offset, offset + 500),
    });
    if (error) throw Error(error.message);
    for (const name of data as string[]) found.add(name.toLowerCase());
  }
  return found;
}

export function Import({
  entries,
  parent,
  finish,
  cancel,
}: {
  entries: Entry[];
  parent: string | null;
  finish: () => void;
  cancel: () => void;
}) {
  const state = useWorkspace(),
    [target, setTarget] = useState(parent),
    [policy, setPolicy] = useState<"rename" | "skip">("rename"),
    [busy, setBusy] = useState(false);
  const destinations = useLibraryPage({
    scope: "folder",
    parent: target,
    category: "folder",
    ordering: "Name",
  });
  const path = usePath(target ?? undefined);
  const [conflict, setConflict] = useState<{ target: string | null; entries: Entry[] } | null>(null);
  useEffect(() => {
    let current = true;
    findExisting(target, entries.map(file => file.name)).then(found => {
      if (current) setConflict(found.size ? { target, entries } : null);
    }).catch(() => { /* Submit retries the destination lookup. */ });
    return () => { current = false; };
  }, [entries, target]);
  async function submit() {
    setBusy(true);
    try {
      const existing = reservedNames();
      const found = await findExisting(target, entries.map(file => file.name));
      if (found.size && !duplicate) {
        setConflict({ target, entries });
        return;
      }
      for (const name of found) existing.add(name);
      const batch: Entry[] = [];
      for (const file of entries) {
        let name = file.name;
        if (existing.has(name.toLowerCase()) && policy === "skip") continue;
        let n = 1;
        const dot = name.lastIndexOf(".");
        const base = dot > 0 ? name.slice(0, dot) : name;
        const ext = dot > 0 ? name.slice(dot) : "";
        while (
          existing.has(name.toLowerCase()) ||
          (n > 1 && (await findExisting(target, [name])).size > 0)
        )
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
  const duplicate = (conflict?.target === target && conflict.entries === entries) || entries.some((f) => {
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
      <View pointerEvents={busy ? "none" : "auto"}>
        <Choice
          title={
            "Destination · " +
            ["My files", ...path.map((p) => p.name)].join(" / ")
          }
          value={target ?? ""}
          change={(id) => setTarget(id || null)}
          options={[
            { id: "", label: "All files" },
            ...(target
              ? [
                  {
                    id: target,
                    label: path[path.length - 1]?.name ?? "Current folder",
                  },
                ]
              : []),
            ...destinations.entries.map((f) => ({ id: f.id, label: f.name })),
          ]}
        />
        <PageNavigation page={destinations} />
      </View>
      {duplicate && (
        <View pointerEvents={busy ? "none" : "auto"}>
          <Label strong>Duplicate names</Label>
          <Options items={["Keep both", "Skip duplicates"]}
            selected={policy === "rename" ? "Keep both" : "Skip duplicates"}
            choose={value => setPolicy(value === "Keep both" ? "rename" : "skip")} />
        </View>
      )}
      <View style={layout.row}>
        <Action outline icon={X} title="Cancel" style={{ flex: 1 }} disabled={busy} onPress={cancel} />
        <Action primary icon={Upload} title="Upload" style={{ flex: 1 }} disabled={busy} onPress={submit} />
      </View>
    </>
  );
}
