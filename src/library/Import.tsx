import { api } from "../services/supabase";
import { invalidateLibrary, useLibraryPage, usePath } from "../services/library";
import { Choice } from "./Browse";
import { PageNavigation } from "./PageNavigation";
import React, { useEffect, useMemo, useRef, useState } from "react";
import { FolderPlus, Images, RotateCcw, Upload, X } from "lucide-react-native";
import { Entry, formatSize } from "./model";
import { ActivityIndicator, View } from "react-native";
import { Action, Field, Label, layout, report, useColors } from "../ui";
import { useWorkspace, workspace } from "../services/workspace";
import { findDuplicateUploads } from "../services/libraryQueue";
import { chooseMatches, planUploads, type Decision, type Peer } from "./uploadMatches";
import { UploadReview } from "./UploadReview";

async function findExisting(parent: string | null, names: string[], signal?: AbortSignal) {
  const found: Peer[] = [];
  for (let offset = 0; offset < names.length; offset += 500) {
    const request = api.rpc("cloud_existing_names", { parent, names: names.slice(offset, offset + 500) });
    if (signal) request.abortSignal(signal);
    const { data, error } = await request;
    if (error) throw Error(error.message);
    for (const name of data as string[]) found.push({ name, origin: "cloud" });
  }
  return found;
}

function reserved(target: string | null) {
  const { files, jobs } = useWorkspace.getState();
  const peers: Peer[] = [];
  for (const file of files) {
    if (!file.trashed && file.parent === target) peers.push({ file, name: file.name, origin: "device" });
  }
  for (const job of jobs) {
    if (job.direction === "Upload" && ["Running", "Paused"].includes(job.status) && job.file.parent === target)
      peers.push({ file: job.file, name: job.file.name, origin: "queue" });
  }
  return peers;
}

export function Import({
  entries,
  parent,
  finish,
  cancel,
}: {
  entries: Entry[];
  parent: string | null;
  finish: (count: number, destination: string | null, queued: Entry[]) => void;
  cancel: () => void;
}) {
  const c = useColors();
  const account = useWorkspace(s => s.mediaAccount);
  const [target, setTarget] = useState(parent);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [choices, setChoices] = useState(new Map<string, Decision>());
  const [review, setReview] = useState<string>();
  const [attempt, setAttempt] = useState(0);
  const submitting = useRef(false);
  const [queued, setQueued] = useState({ count: 0, total: 0 });
  const rootNames = useMemo(() => {
    const folders = new Set(entries.filter(f => f.kind === "folder").map(f => f.id));
    return [...new Set(entries.filter(f => !f.parent || !folders.has(f.parent)).map(f => f.name))];
  }, [entries]);
  const [sources, setSources] = useState<{ entries: Entry[]; account?:string; attempt:number;
    result?:Awaited<ReturnType<typeof findDuplicateUploads>>; error?:string }>();
  useEffect(() => {
    const controller = new AbortController();
    void findDuplicateUploads(account, entries, controller.signal).then(result => {
      if (!controller.signal.aborted) setSources({ entries, account, attempt, result });
    }).catch(error=>{
      if(!controller.signal.aborted)setSources({entries,account,attempt,error:error.message || "Could not check photos."});
    });
    return () => controller.abort();
  }, [account, entries,attempt]);
  const [destination, setDestination] = useState<{
    target: string | null; entries: Entry[]; attempt: number; peers?: Peer[];
  }>();
  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    const timer = setTimeout(() => controller.abort(), 10000);
    void findExisting(target, rootNames, controller.signal).then(found => {
      if (active) setDestination({ entries, target, attempt, peers: [...reserved(target), ...found] });
    }).catch(() => {
      if (active) setDestination({ entries, target, attempt });
    }).finally(() => clearTimeout(timer));
    return () => { active = false; clearTimeout(timer); controller.abort(); };
  }, [entries, rootNames, target, attempt]);

  const sourceCheck = sources?.entries === entries && sources.account === account && sources.attempt === attempt ? sources : undefined;
  const scan = sourceCheck?.result;
  const checkError = sourceCheck?.error;
  const groups=scan?.groups;
  const checked = destination?.target === target && destination.entries === entries &&
    destination.attempt === attempt ? destination : undefined;
  const peers = checked?.peers;
  const plan = useMemo(() => groups && peers ? planUploads(entries, target, groups, peers, choices,scan?.saved) : undefined,
    [entries, target, groups, peers, choices,scan]);
  const matches = plan?.matches ?? [];
  const pending = matches.filter(match => !match.decision);
  const index = matches.findIndex(match => match.key === review);
  const identical = matches.filter(match => match.reason === "identical").length;
  const destinations = useLibraryPage({
    scope: "folder", parent: target, category: "folder", ordering: "Name",
  });
  const path = usePath(target ?? undefined);
  function decide(choice: Decision, all: boolean) {
    if (!peers || !groups || index < 0) return;
    const next = chooseMatches(choices, matches, matches[index], choice, all);
    const remaining = planUploads(entries, target, groups, peers, next,scan?.saved).matches;
    setChoices(next);
    setReview(remaining.find(match => !match.decision)?.key);
    setMessage("");
  }
  async function submit() {
    if (submitting.current || !groups || !plan?.batch.length || pending.length) return;
    submitting.current = true;
    setBusy(true);
    setMessage("");
    setQueued({ count: 0, total: 0 });
    try {
      // Recheck original and generated names in batches before creating any jobs.
      const names = new Set([...rootNames, ...plan.renamed]);
      const found = await findExisting(target, [...names]);
      const fresh = [...reserved(target), ...found];
      if(!scan)return;
      const saved=await scan.lookup();
      let updated = planUploads(entries, target, groups, fresh, choices,saved);
      while (true) {
        const extra = updated.renamed.filter(name => !names.has(name));
        if (!extra.length) break;
        extra.forEach(name => names.add(name));
        const occupied = await findExisting(target, extra);
        if (!occupied.length) break;
        fresh.push(...occupied);
        updated = planUploads(entries, target, groups, fresh, choices,saved);
      }
      if (updated.matches.some(m => !m.decision) || updated.batch.length !== plan.batch.length ||
          updated.batch.some((file, i) => file.id !== plan.batch[i].id || file.name !== plan.batch[i].name)) {
        setDestination({ target, entries, attempt, peers: fresh });
        setSources({entries,account,attempt,result:{...scan,saved}});
        setMessage("The destination changed. Check the updated upload summary.");
        return;
      }
      if (account !== useWorkspace.getState().mediaAccount) throw Error("Account changed.");
      const total = updated.files;
      setQueued({ count: 0, total });
      let latest = 0;
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        await workspace.transfer("Upload", updated.batch, count => {
          latest = count;
          if (count === 1 || count === total) {
            clearTimeout(timer);
            setQueued({ count, total });
          } else if (!timer) {
            timer = setTimeout(() => {
              timer = undefined;
              setQueued({ count: latest, total });
            }, 120);
          }
        });
      } finally {
        clearTimeout(timer);
      }
      finish(total, target, updated.batch);
    } catch (e) {
      report(e);
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }
  const [newName, setNewName] = useState<string>();
  const [creating, setCreating] = useState(false);
  const [targetName, setTargetName] = useState("");
  function selectFolder(id: string | null, name: string) {
    setTarget(id);
    setTargetName(name);
    setChoices(new Map());
    setReview(undefined);
    setMessage("");
    setNewName(undefined);
  }
  async function createFolder() {
    const name = newName?.trim();
    if (!name || creating || busy) return;
    setCreating(true);
    try {
      const { data, error } = await api.rpc("cloud_add_folder", { parent: target, label: name });
      if (error || !data) throw Error(error?.message ?? "Could not create folder.");
      invalidateLibrary();
      selectFolder(data, name);
    } catch (error) {
      report(error);
    } finally {
      setCreating(false);
    }
  }
  if (busy) return (
    <View style={{ gap: 12, paddingVertical: 16, alignItems: "center" }}>
      <ActivityIndicator color={c.accent} />
      <Label strong>{queued.total ? `Queued ${queued.count} of ${queued.total} files` : "Preparing upload…"}</Label>
      {queued.total > 0 && (
        <View style={{ width: "100%", height: 6, backgroundColor: c.tint, borderRadius: 3 }}>
          <View style={{ width: `${100 * queued.count / queued.total}%`, height: 6, backgroundColor: c.accent, borderRadius: 3 }} />
        </View>
      )}
      <Label muted size={13}>{queued.total && queued.count === queued.total ? "Finishing queue…" : "Keep the app open while files are added."}</Label>
    </View>
  );
  const files = plan ? plan.batch : entries;
  const selected = plan?.files ?? entries.filter(file => file.kind !== "folder").length;
  const totalBytes = files.reduce((sum, file) => sum + (file.kind === "folder" ? 0 : file.size), 0);
  // The picker supplies the root first. Only its parent is selectable in the cloud.
  const root = entries[0]?.kind === "folder" ? entries[0] : undefined;
  const rootName = root && (files.find(file => file.id === root.id)?.name ?? root.name);
  const current = path.length ? path.map(p => p.name).join(" / ") : targetName || "Current folder";
  const options = [
    { id: "", label: "My files" },
    ...path.slice(0, -1).map(p => ({ id: p.id, label: p.name })),
    ...(target ? [{ id: target, label: current }] : []),
    ...destinations.entries.map(f => ({ id: f.id, label: f.name })),
  ];
  return (
    <>
      <Label strong size={16}>
        {selected} {selected === 1 ? "file" : "files"} · {formatSize(totalBytes)}
      </Label>
      <View pointerEvents={creating ? "none" : "auto"} style={{ gap: 8 }}>
        <Choice
          title="Destination"
          value={target ?? ""}
          change={id => selectFolder(id || null, options.find(o => o.id === id)?.label ?? "")}
          options={options}
          selectedLabel={rootName && (target ? current + " / " + rootName : rootName)}
        />
        {(destinations.error || destinations.previous || destinations.next) && <PageNavigation page={destinations} />}
        {newName === undefined ? (
          <Action small plain icon={FolderPlus} title="New folder" onPress={() => setNewName("")} />
        ) : (
          <>
            <Field hint="Folder name" value={newName} onChangeText={setNewName} />
            <View style={layout.row}>
              <Action small plain icon={X} title="Dismiss" onPress={() => setNewName(undefined)} />
              <Action small outline icon={FolderPlus} title={creating ? "Creating…" : "Create folder"}
                disabled={creating || !newName.trim()} onPress={createFolder} />
            </View>
          </>
        )}
      </View>
      {checkError || (checked && !peers) ? (
        <View style={{ gap: 6 }}>
          <Label muted>{checkError || "Couldn’t check the destination for matching names."}</Label>
          <Action outline icon={RotateCcw} title="Try again" onPress={() => setAttempt(n => n + 1)} />
        </View>
      ) : null}
      {!!message && <Label muted>{message}</Label>}
      {plan && matches.length > 0 && (
        <View style={[layout.card, { backgroundColor: c.tint, gap: 8 }]}>
          <Label strong size={17}>{pending.length ? "Review before uploading" : "Upload summary"}</Label>
          <Label muted size={14}>
            {identical} identical · {matches.length - identical} matching names
          </Label>
          {!pending.length && <Label strong>{plan.files} to upload · {plan.skipped} skipped</Label>}
          <Action outline icon={Images} title={pending.length ? "Review matches (" + pending.length + ")" : "Change decisions"}
            onPress={() => setReview((pending[0] ?? matches[0]).key)} />
        </View>
      )}
      <View style={layout.row}>
        <Action outline icon={X} title={plan && !plan.batch.length ? "Done" : "Cancel"} style={{ flex: 1 }} disabled={creating} onPress={cancel} />
        <Action primary icon={Upload} title={!checked || !groups ? "Checking…" : "Upload"}
          style={{ flex: 1 }} disabled={creating || newName !== undefined || !plan?.batch.length || !!pending.length} onPress={submit} />
      </View>
      {account && index >= 0 && <UploadReview
        owner={account} target={target} matches={matches} index={index} decide={decide}
        show={i => setReview(matches[i].key)} close={() => setReview(undefined)} />}
    </>
  );
}
