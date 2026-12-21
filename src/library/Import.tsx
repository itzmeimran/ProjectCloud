import { api } from "../services/supabase";
import { useLibraryPage, usePath } from "../services/library";
import { PageNavigation } from "./PageNavigation";
import { Choice, Options } from "./Browse";
import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Upload, X } from "lucide-react-native";
import { Entry, formatSize } from "./model";
import { View } from "react-native";
import { Action, Label, layout, report } from "../ui";
import { useWorkspace, workspace } from "../services/workspace";
import { findDuplicateUploads } from "../services/libraryQueue";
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
    [policy, setPolicy] = useState<"rename" | "skip">(),
    [busy, setBusy] = useState(false);
  const submitting = useRef(false);
  const folderIds = useMemo(() => new Set(entries.filter(file => file.kind === "folder").map(file => file.id)), [entries]);
  const rootNames = useMemo(() => entries.filter(file => !file.parent || !folderIds.has(file.parent)).map(file => file.name), [entries, folderIds]);
  const [sourceCheck, setSourceCheck] = useState<{ entries: Entry[]; duplicates: Set<string> }>();
  const sourceDuplicates = sourceCheck?.entries === entries ? sourceCheck.duplicates : undefined;
  const account = state.mediaAccount;
  useEffect(() => {
    let current = true;
    void findDuplicateUploads(account, entries).then(duplicates => {
      if (current) setSourceCheck({ entries, duplicates });
    });
    return () => { current = false; };
  }, [account, entries]);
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
    setPolicy(undefined);
    findExisting(target, rootNames).then(found => {
      if (current) setConflict(found.size ? { target, entries } : null);
    }).catch(() => { /* Submit retries the destination lookup. */ });
    return () => { current = false; };
  }, [entries, rootNames, target]);
  async function submit() {
    if (submitting.current || !sourceDuplicates || (duplicate && !policy)) return;
    submitting.current = true;
    setBusy(true);
    try {
      const existing = reservedNames();
      const found = await findExisting(target, rootNames);
      if (found.size && !duplicate) {
        setConflict({ target, entries });
        return;
      }
      for (const name of found) existing.add(name);
      const siblingNames = new Map<string | null, Set<string>>([[target, existing]]);
      const skipped = new Set<string>();
      const batch: Entry[] = [];
      for (const file of entries) {
        const nested = !!file.parent && folderIds.has(file.parent);
        const parent = nested ? file.parent : target;
        if (parent && skipped.has(parent)) {
          skipped.add(file.id);
          continue;
        }
        const names = siblingNames.get(parent) ?? new Set<string>();
        siblingNames.set(parent, names);
        let name = file.name;
        if (policy === "skip" && (names.has(name.toLowerCase()) || sourceDuplicates.has(file.id))) {
          skipped.add(file.id);
          continue;
        }
        let n = 1;
        const dot = file.kind === "folder" ? -1 : name.lastIndexOf(".");
        const base = dot > 0 ? name.slice(0, dot) : name;
        const ext = dot > 0 ? name.slice(dot) : "";
        while (
          names.has(name.toLowerCase()) ||
          (!nested && n > 1 && (await findExisting(target, [name])).size > 0)
        )
          name = base + " (" + ++n + ")" + ext;
        names.add(name.toLowerCase());
        batch.push({ ...file, name, parent });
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
      submitting.current = false;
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
  const siblings = new Map<string | null, Set<string>>([[target, reservedNames()]]);
  const totalBytes = entries.reduce((s, e) => s + e.size, 0);
  const duplicate = !!sourceDuplicates?.size || (conflict?.target === target && conflict.entries === entries) || entries.some(file => {
    const parent = file.parent && folderIds.has(file.parent) ? file.parent : target;
    const names = siblings.get(parent) ?? new Set<string>();
    siblings.set(parent, names);
    const key = file.name.toLowerCase();
    if (names.has(key)) return true;
    names.add(key);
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
      {!sourceDuplicates && <Label muted>Checking for duplicate files…</Label>}
      {duplicate && (
        <View pointerEvents={busy ? "none" : "auto"}>
          <Label strong>Duplicates found</Label>
          <Options items={["Keep both", "Skip duplicates"]}
            selected={policy === "rename" ? "Keep both" : policy === "skip" ? "Skip duplicates" : ""}
            choose={value => setPolicy(value === "Keep both" ? "rename" : "skip")} />
        </View>
      )}
      <View style={layout.row}>
        <Action outline icon={X} title="Cancel" style={{ flex: 1 }} disabled={busy} onPress={cancel} />
        <Action primary icon={Upload} title="Upload" style={{ flex: 1 }} disabled={busy || !sourceDuplicates || (duplicate && !policy)} onPress={submit} />
      </View>
    </>
  );
}
