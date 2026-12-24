import React, { useEffect, useMemo, useState } from "react";
import { FlatList, View } from "react-native";
import { useIsFocused } from "@react-navigation/native";
import { ChevronDown, ChevronUp, FileSearch, FolderOpen, RotateCcw, X } from "lucide-react-native";
import { ConfirmationSheet, useConfirmation } from "../ConfirmationSheet";
import { useOffline } from "../services/connection";
import { useLibraryRevision } from "../services/library";
import { failedEvidence } from "../services/libraryQueue";
import { api } from "../services/supabase";
import {
  dismissFailures,
  recoverOriginals,
  useWorkspace,
  workspace,
  type Transfer,
} from "../services/workspace";
import { Action, Label, layout, notify, report, Sheet, useColors } from "../ui";
import { chooseDocuments } from "./chooseDocuments";
import { failedJobs, labels, reconcile, type Failure, type Evidence } from "./failedTransfers";
import { Import } from "./Import";
import { makeEntry, type Entry } from "./model";
import { transferTime } from "./transferHistory";
import { recoveryMatches } from "./uploadRecovery";

type Review = { entries: Entry[]; originals: Map<string, Transfer>; parent: string | null };
type Checked = { token: string; failures: Failure[]; unavailable?: boolean };

function cloudCheck(signal: AbortSignal): Parameters<typeof reconcile>[3] {
  return async (items) => {
    const { data, error } = await api.rpc("cloud_check_failed_uploads", { items }).abortSignal(signal);
    if (error) throw error;
    return data;
  };
}

function useFailures(account: string) {
  const focused = useIsFocused();
  const offline = useOffline();
  const revision = useLibraryRevision();
  const jobs = useWorkspace((s) => s.jobs);
  const dismissed = useWorkspace((s) => s.dismissedFailures);
  const [attempt, refresh] = useState(0);
  const [checked, setChecked] = useState<Checked>();
  const evidence = React.useRef(new Map<string, Evidence>());
  useEffect(() => {
    evidence.current.clear();
  }, [account, focused, attempt]);
  const completed = jobs.reduce((n, j) => n + Number(j.direction === "Upload" && j.status === "Complete"), 0);
  const [settled, setSettled] = useState(completed);
  useEffect(() => {
    if (!focused || settled === completed) return;
    const timer = setTimeout(() => setSettled(completed), 2500);
    return () => clearTimeout(timer);
  }, [completed, settled, focused]);
  // Progress on unrelated transfers must not restart a large cloud check.
  const token = useMemo(
    () =>
      JSON.stringify([
        account,
        revision,
        settled,
        attempt,
        offline,
        focused,
        failedJobs(jobs).map((j) => [j.id, j.generation, j.file.id, j.file.parent, j.file.name]),
      ]),
    [account, revision, settled, attempt, offline, focused, jobs],
  );
  useEffect(() => {
    if (!focused) return;
    const controller = new AbortController();
    const { signal } = controller;
    const state = useWorkspace.getState();
    const rows = failedJobs(state.jobs, state.dismissedFailures);
    async function run() {
      try {
        if (offline && rows.some((j) => j.direction === "Upload")) throw Error("Offline");
        const failures = await reconcile(
          rows,
          signal,
          async (j) => {
            const key = JSON.stringify([j.id, j.generation, j.file.id, j.file.uri]);
            const cached = evidence.current.get(key);
            if (cached) return cached;
            const proof = await failedEvidence(account, j, signal);
            if (!signal.aborted) evidence.current.set(key, proof);
            return proof;
          },
          cloudCheck(signal),
        );
        if (!signal.aborted) setChecked({ token, failures });
      } catch {
        if (!signal.aborted)
          setChecked({
            token,
            unavailable: true,
            failures: rows.map((job) => ({ job, reason: job.direction === "Upload" ? "unknown" : "retry" })),
          });
      }
    }
    void run();
    return () => controller.abort();
  }, [account, token, focused, offline]);
  const failures =
    checked?.token === token
      ? checked.failures.filter(({ job }) => dismissed?.[job.id] !== (job.generation ?? 1))
      : undefined;
  async function verifyRetry(uploads: Transfer[]) {
    const signal = new AbortController().signal;
    const pending = await reconcile(
      uploads,
      signal,
      async (j) => {
        const proof = evidence.current.get(JSON.stringify([j.id, j.generation, j.file.id, j.file.uri]));
        if (!proof) throw Error("Transfer changed.");
        return proof;
      },
      cloudCheck(signal),
    );
    const ready = pending.filter((f) => f.reason === "retry" || f.reason === "space");
    if (ready.length !== uploads.length) refresh((n) => n + 1);
    return ready.map((f) => f.job);
  }
  return {
    failures,
    offline,
    verifyRetry,
    unavailable: checked?.unavailable,
    refresh: () => refresh((n) => n + 1),
  };
}

export function FailedTransfersScreen({ account, header }: { account: string; header: React.ReactNode }) {
  const c = useColors();
  const { failures, offline, verifyRetry, unavailable, refresh } = useFailures(account);
  const { confirm, confirmation } = useConfirmation();
  const [busy, setBusy] = useState(false);
  const [expanded, expand] = useState(false);
  const [clear, setClear] = useState<Transfer[]>();
  const [review, setReview] = useState<Review>();
  const verified = failures?.filter((f) => f.reason !== "unknown") ?? [];
  const unknown = (failures?.length ?? 0) - verified.length;
  const eligible = verified.filter((f) => f.reason === "retry");
  const relocate = verified.filter((f) => f.reason === "destination" && !f.needsSource);
  const locate = verified.filter(
    (f) =>
      f.reason === "locate" || (f.needsSource && (f.reason === "destination" || f.reason === "conflict")),
  );
  const [cutoff] = useState(() => Date.now() - 7 * 86400000);
  const recent = verified.filter((f) => transferTime(f.job) >= cutoff);
  const older = verified.length - recent.length;
  const data = expanded ? verified : recent;
  const current = () => useWorkspace.getState().mediaAccount === account;
  async function run(action: () => Promise<void>) {
    if (busy || !current()) return;
    setBusy(true);
    try {
      await action();
    } catch (error) {
      if (current()) report(error);
    } finally {
      setBusy(false);
    }
  }
  function retry(rows: Failure[]) {
    void run(async () => {
      const uploads = rows.filter((f) => f.job.direction === "Upload").map((f) => f.job);
      // Files may have finished uploading elsewhere while this screen was open.
      if (uploads.length) {
        const ready = await verifyRetry(uploads);
        if (ready.length && current()) await workspace.controlUploads(ready, "retry");
      }
      for (const { job } of rows) {
        if (current() && job.direction === "Download") await workspace.control(job.id, "retry");
      }
    });
  }
  function chooseDestination(rows: Failure[]) {
    const originals = new Map<string, Transfer>();
    const entries = rows.map(({ job }) => {
      const { name, kind, size, uri } = job.file;
      const entry = { ...makeEntry(name, kind, null, size), uri };
      originals.set(entry.id, job);
      return entry;
    });
    setReview({ entries, originals, parent: rows[0].reason === "conflict" ? rows[0].job.file.parent : null });
  }
  function pick(rows: Failure[]) {
    void run(async () => {
      const files = await chooseDocuments();
      if (!files?.length || !current()) return;
      const matches = recoveryMatches(
        rows.map((f) => f.job),
        files,
        account,
      );
      if (!matches.length) throw Error("No matching originals found.");
      confirm(
        "recover",
        "Recover " + matches.length + (matches.length === 1 ? " file?" : " files?"),
        matches.some((m) => !m.job.hasDigest)
          ? "Confirm these are the unchanged originals."
          : "Already uploaded files will be skipped.",
        () =>
          void run(async () => {
            // A picker grant may be the first time we can read an old original.
            // Check the actual bytes before offering it for upload again.
            const byId = new Map(matches.map((m) => [m.job.id, m]));
            const signal = new AbortController().signal;
            const remaining = await reconcile(
              matches.map((m) => m.job),
              signal,
              (j) => {
                const uri = byId.get(j.id)?.file.uri;
                if (!uri || !current()) throw Error("Original unavailable.");
                return failedEvidence(account, j, signal, uri);
              },
              cloudCheck(signal),
            );
            if (!current()) return;
            const pending = new Set(remaining.map((f) => f.job.id));
            const saved = matches.filter((m) => !pending.has(m.job.id)).map((m) => m.job);
            if (saved.length) await dismissFailures(account, saved);
            const retryable = remaining.filter((f) => f.reason === "retry").map((f) => byId.get(f.job.id)!);
            const redirect = remaining
              .filter((f) => f.reason === "destination" || f.reason === "conflict")
              .map((f) => byId.get(f.job.id)!);
            const count = retryable.length ? await recoverOriginals(account, retryable, () => {}) : 0;
            if (!current()) return;
            if (redirect.length)
              setReview({
                entries: redirect.map((m) => m.file),
                parent: null,
                originals: new Map(redirect.map((m) => [m.file.id, m.job])),
              });
            if (remaining.some((f) => f.reason === "unknown"))
              report(Error("Some originals changed or couldn’t be opened."));
            else if (count || saved.length) notify(count + " queued · " + saved.length + " already saved");
            else if (!redirect.length) report(Error("Couldn’t retry these files."));
            refresh();
          }),
      );
    });
  }
  function action(f: Failure) {
    if (f.reason === "retry" || f.reason === "space")
      return (
        <Action
          small
          plain
          icon={RotateCcw}
          title="Retry"
          disabled={busy || offline}
          onPress={() => retry([f])}
        />
      );
    if (f.reason === "locate" || f.needsSource)
      return (
        <Action small plain icon={FileSearch} title="Locate" disabled={busy} onPress={() => pick([f])} />
      );
    return (
      <Action
        small
        plain
        icon={FolderOpen}
        title={f.reason === "conflict" ? "Review" : "Folder"}
        disabled={busy}
        onPress={() => chooseDestination([f])}
      />
    );
  }
  return (
    <>
      <FlatList
        data={data}
        keyExtractor={(f) => f.job.id}
        initialNumToRender={10}
        contentContainerStyle={{
          paddingHorizontal: 22,
          paddingTop: 12,
          paddingBottom: 80,
          width: "100%",
          maxWidth: 800,
          alignSelf: "center",
        }}
        ListHeaderComponent={
          <View style={{ gap: 12, paddingBottom: 8 }}>
            {header}
            {!failures ? (
              <Label muted center>
                Checking cloud…
              </Label>
            ) : !failures.length ? (
              <Label muted center>
                Nothing needs attention
              </Label>
            ) : (
              <>
                {!!unknown && (
                  <View style={layout.row}>
                    <View style={{ flex: 1 }}>
                      <Label muted>
                        {offline ? "Offline" : unavailable ? "Cloud unavailable" : "Check incomplete"} ·{" "}
                        {unknown} pending
                      </Label>
                    </View>
                    {!offline && (
                      <Action
                        small
                        plain
                        icon={RotateCcw}
                        title="Check again"
                        onPress={refresh}
                        disabled={busy}
                      />
                    )}
                  </View>
                )}
                {!!verified.length && (
                  <View style={[layout.row, { flexWrap: "wrap", gap: 6 }]}>
                    <Label strong size={14}>
                      {verified.length} failed
                    </Label>
                    <View style={{ flex: 1 }} />
                    {eligible.length > 1 && (
                      <Action
                        small
                        outline
                        icon={RotateCcw}
                        title={"Retry all (" + eligible.length + ")"}
                        disabled={busy || offline}
                        onPress={() => retry(eligible)}
                      />
                    )}
                    {relocate.length > 1 && (
                      <Action
                        small
                        outline
                        icon={FolderOpen}
                        title={"Folder (" + relocate.length + ")"}
                        disabled={busy}
                        onPress={() => chooseDestination(relocate)}
                      />
                    )}
                    {locate.length > 1 && (
                      <Action
                        small
                        outline
                        icon={FileSearch}
                        title={"Locate (" + locate.length + ")"}
                        disabled={busy}
                        onPress={() => pick(locate)}
                      />
                    )}
                    <Action
                      small
                      plain
                      icon={X}
                      title="Clear"
                      disabled={busy}
                      onPress={() => setClear(verified.map((f) => f.job))}
                    />
                  </View>
                )}
              </>
            )}
          </View>
        }
        renderItem={({ item: f, index }) => (
          <>
            {index === recent.length && (
              <Label muted size={12}>
                Older
              </Label>
            )}
            <View style={[layout.row, { minHeight: 66, gap: 4, borderBottomWidth: 1, borderColor: c.line }]}>
              <View style={{ flex: 1, gap: 3 }}>
                <Label strong size={13} lines={1}>
                  {f.job.file.name}
                </Label>
                <Label muted size={12}>
                  {f.job.direction === "Download" ? "Download interrupted" : labels[f.reason]}
                </Label>
              </View>
              {action(f)}
              <Action
                small
                plain
                iconOnly
                icon={X}
                title={"Dismiss " + f.job.file.name}
                disabled={busy}
                onPress={() => void run(() => dismissFailures(account, [f.job]))}
              />
            </View>
          </>
        )}
        ListFooterComponent={
          older ? (
            <Action
              plain
              small
              icon={expanded ? ChevronUp : ChevronDown}
              title={(expanded ? "Hide older" : "Older") + " (" + older + ")"}
              onPress={() => expand(!expanded)}
            />
          ) : undefined
        }
      />
      {clear && (
        <ConfirmationSheet
          title={"Clear " + clear.length + " failures?"}
          icon={X}
          confirmLabel="Clear"
          message="Files on your phone and in the cloud stay untouched."
          busy={busy}
          onCancel={() => setClear(undefined)}
          onConfirm={() =>
            void run(async () => {
              await dismissFailures(account, clear);
              setClear(undefined);
            })
          }
        />
      )}
      {review && (
        <Sheet title="Upload destination" close={() => setReview(undefined)}>
          <Import
            entries={review.entries}
            parent={review.parent}
            cancel={() => setReview(undefined)}
            finish={(_, __, queued) => {
              setReview(undefined);
              const accepted = queued.flatMap((file) => review.originals.get(file.id) ?? []);
              if (accepted.length) void run(() => dismissFailures(account, accepted));
            }}
          />
        </Sheet>
      )}
      {confirmation}
    </>
  );
}
