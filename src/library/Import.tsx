import { api } from "../services/supabase";
import { useLibraryPage, usePath } from "../services/library";
import { Choice } from "./Browse";
import { PageNavigation } from "./PageNavigation";
import React, { useEffect, useMemo, useRef, useState } from "react";
import { Images, RotateCcw, Upload, X } from "lucide-react-native";
import { Entry, formatSize } from "./model";
import { View } from "react-native";
import { Action, Label, layout, report, useColors } from "../ui";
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
  finish: () => void;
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
  const [sources, setSources] = useState<{ entries: Entry[]; groups: Map<string, string> }>();
  useEffect(() => {
    const controller = new AbortController();
    void findDuplicateUploads(account, entries, controller.signal).then(groups => {
      if (!controller.signal.aborted) setSources({ entries, groups });
    });
    return () => controller.abort();
  }, [account, entries]);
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

  const groups = sources?.entries === entries ? sources.groups : undefined;
  const checked = destination?.target === target && destination.entries === entries &&
    destination.attempt === attempt ? destination : undefined;
  const peers = checked?.peers;
  const plan = useMemo(() => groups && peers ? planUploads(entries, target, groups, peers, choices) : undefined,
    [entries, target, groups, peers, choices]);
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
    const remaining = planUploads(entries, target, groups, peers, next).matches;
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
      let updated = planUploads(entries, target, groups, fresh, choices);
      while (true) {
        const extra = updated.renamed.filter(name => !names.has(name));
        if (!extra.length) break;
        extra.forEach(name => names.add(name));
        const occupied = await findExisting(target, extra);
        if (!occupied.length) break;
        fresh.push(...occupied);
        updated = planUploads(entries, target, groups, fresh, choices);
      }
      if (updated.matches.some(m => !m.decision) || updated.batch.length !== plan.batch.length ||
          updated.batch.some((file, i) => file.id !== plan.batch[i].id || file.name !== plan.batch[i].name)) {
        setDestination({ target, entries, attempt, peers: fresh });
        setMessage("The destination changed. Check the updated upload summary.");
        return;
      }
      if (account !== useWorkspace.getState().mediaAccount) throw Error("Account changed.");
      const total = updated.files;
      setQueued({ count: 0, total });
      await workspace.transfer("Upload", updated.batch, count => setQueued({ count, total }));
      finish();
    } catch (e) {
      report(e);
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }
  const selected = entries.filter(file => file.kind !== "folder").length;
  const wifiOnly=useWorkspace(s=>s.prefs["Wi-Fi only"]);
  const totalBytes = entries.reduce((sum, file) => sum + file.size, 0);
  return (
    <>
      {!wifiOnly && totalBytes>=50000000 && <Label muted size={13}>If sent entirely over mobile, these files use about {formatSize(totalBytes)} plus overhead and retries.</Label>}
      <Label muted size={14}>
        {selected} {selected === 1 ? "file" : "files"} selected · {formatSize(totalBytes)}
      </Label>
      {entries.some(file => file.uri && !file.uri.includes("/tree/")) && (
        <Label muted size={12}>Keep the app open while files are copied into the queue. Temporary copies use phone storage until upload or cancellation.</Label>
      )}
      <View pointerEvents={busy ? "none" : "auto"}>
        <Choice
          title={
            "Destination · " +
            ["My files", ...path.map((p) => p.name)].join(" / ")
          }
          value={target ?? ""}
          change={(id) => { setChoices(new Map()); setTarget(id || null); setMessage(""); }}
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
      {checked && !peers ? (
        <View style={{ gap: 6 }}>
          <Label muted>Couldn’t check the destination for matching names.</Label>
          <Action outline icon={RotateCcw} title="Try again" onPress={() => setAttempt(n => n + 1)} />
        </View>
      ) : !plan && <Label muted>Checking for matching files…</Label>}
      {!!message && <Label muted>{message}</Label>}
      {busy && <Label muted>{queued.total ? `Queued ${queued.count} of ${queued.total} files…` : "Preparing upload…"}</Label>}
      {!busy && plan && matches.length > 0 && (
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
        <Action outline icon={X} title={plan && !plan.batch.length ? "Done" : "Cancel"} style={{ flex: 1 }} disabled={busy} onPress={cancel} />
        <Action primary icon={Upload} title={plan?.files && !pending.length ? "Upload " + plan.files : "Upload"}
          style={{ flex: 1 }} disabled={busy || !plan?.batch.length || !!pending.length} onPress={submit} />
      </View>
      {account && index >= 0 && <UploadReview
        owner={account} target={target} matches={matches} index={index} decide={decide}
        show={i => setReview(matches[i].key)} close={() => setReview(undefined)} />}
    </>
  );
}
