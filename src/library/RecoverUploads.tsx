import { useConfirmation } from "../ConfirmationSheet";
import React, { useEffect, useMemo, useState } from "react";
import { AppState, View } from "react-native";
import { requireOptionalNativeModule } from "expo-modules-core";
import { FileCheck, FolderOpen, RotateCcw, Upload, X } from "lucide-react-native";
import { useMediaAccount } from "../media/session";
import { recoverOriginals, useWorkspace } from "../services/workspace";
import { Action, Label, Sheet, report } from "../ui";
import { chooseDocuments } from "./chooseDocuments";
import { pickFolder } from "./deviceFolder";
import { Import } from "./Import";
import { kindFromName, makeEntry, type Entry } from "./model";
import { needsOriginal, recoveryMatches } from "./uploadRecovery";

type Selection = { files: Entry[]; skipped: number };
const receiver = requireOptionalNativeModule<{
  incomingFiles?(account: string): Promise<string>;
  addListener(event: "filesShared", fn: () => void): { remove(): void };
}>("CloudStorage");

export function RecoverUploads({ account, shared }: { account: string; shared?: Entry[] }) {
  const { confirm, confirmation } = useConfirmation();
  const jobs = useWorkspace(s => s.jobs);
  const failed = jobs.filter(job => needsOriginal(job, account));
  const [selected, setSelected] = useState<Entry[]>();
  const [busy, setBusy] = useState("");
  const [result, setResult] = useState("");
  const files = shared ?? selected;
  const matches = useMemo(() => files ? recoveryMatches(jobs, files, account) : [], [jobs, files, account]);
  if (!failed.length && !result && !busy) return null;

  async function pick(folder: boolean) {
    setBusy("Reading originals…");
    setResult("");
    setSelected(undefined);
    try {
      const entries = folder ? await pickFolder(account, null) : await chooseDocuments();
      if (entries?.length && useWorkspace.getState().mediaAccount === account) setSelected(entries);
    } catch (error) { report(error); }
    finally { setBusy(""); }
  }
  function recover() {
    const unverified = matches.filter(m => !m.job.hasDigest).length;
    const moved = matches.filter(m => !m.exact).length;
    confirm("recover", `Recover ${matches.length} failed uploads?`,
      "Only failed jobs will be retried in their original destinations. Existing files will be skipped." +
      (moved ? ` ${moved} have a different location but a unique matching name and size.` : "") +
      (unverified ? ` For ${unverified} files there is no saved checksum. Confirm these are the unchanged originals.` : ""),
      () => {
        setBusy("Checking destinations…");
        setResult("");
        void recoverOriginals(account, matches, n => setBusy(`Checking originals · ${n} of ${matches.length}`))
          .then(n => {
            setResult(`${n} returned to the queue. ${matches.length - n} skipped because they already exist, changed or couldn’t be read.`);
            setSelected(undefined);
          }).catch(report).finally(() => setBusy(""));
      });
  }
  return (
    <View style={{ gap: 8 }}>
      <Label strong>Recover failed uploads · {failed.length}</Label>
      <Label muted size={13}>Select the original folder or files, or share them again to Project Cloud. Completed uploads stay untouched.</Label>
      {!shared && !busy && !!failed.length && <>
        <Action outline small title="Choose original folder" icon={FolderOpen} onPress={() => void pick(true)} />
        <Action outline small title="Choose original files" icon={FileCheck} onPress={() => void pick(false)} />
      </>}
      {!!files && !busy && !!failed.length && <>
        <Label size={13}>{matches.length} matched · {failed.length - matches.length} unmatched or ambiguous</Label>
        {!!matches.length && <Action primary icon={RotateCcw} title={`Recover ${matches.length} failed`} onPress={recover} />}
      </>}
      {!!busy && <Label muted>{busy}</Label>}
      {!!result && <Label>{result}</Label>}
      {confirmation}
    </View>
  );
}

// Cold launch and subsequent shares both go through the unlocked account.
// Opening the app or receiving an intent never starts an upload by itself.
export function IncomingUploads({ account }: { account: string }) {
  const active = useMediaAccount();
  const jobs = useWorkspace(s => s.jobs);
  const [selections, setSelections] = useState<Selection[]>([]);
  const [adding, setAdding] = useState(false);
  useEffect(() => {
    if (!receiver?.incomingFiles || active !== account) return;
    let mounted = true;
    const read = async () => {
      const raw = await receiver.incomingFiles!(account);
      if (!mounted || useWorkspace.getState().mediaAccount !== account) return;
      const { files, skipped } = JSON.parse(raw) as {
        files: { name: string; uri: string; size: number; mime: string }[]; skipped: number;
      };
      if (!files.length && !skipped) return;
      const entries = files.map(({ name, uri, size, mime }) => ({
        ...makeEntry(name, mime.startsWith("image/") ? "image" : mime.startsWith("video/") ? "video" :
          mime.startsWith("audio/") ? "audio" : kindFromName(name), null, size), uri,
      }));
      setSelections(prev => [...prev, { files: entries, skipped }]);
    };
    const pull = () => { void read().catch(() => { if (mounted) report(Error("Couldn’t open the share. Please share the originals again.")); }); };
    const sub = receiver.addListener("filesShared", pull);
    const foreground = AppState.addEventListener("change", state => { if (state === "active") pull(); });
    pull();
    return () => { mounted = false; sub.remove(); foreground.remove(); };
  }, [account, active]);
  const selection = selections[0];
  if (!selection || active !== account) return null;
  // Never offer a second import of a batch that overlaps queue history.
  // A deliberate new copy can still be started separately via Add files.
  const names = new Set(selection.files.map(file => file.name));
  const uris = new Set(selection.files.map(file => file.uri));
  const overlaps = jobs.some(job => job.direction === "Upload" && job.file.owner === account &&
    job.status !== "Cancelled" && (names.has(job.file.name) || (!!job.file.uri && uris.has(job.file.uri))));
  const close = () => { setAdding(false); setSelections(prev => prev.slice(1)); };
  return (
    <Sheet title={adding ? "Upload destination" : "Shared to Project Cloud"} close={close}>
      {adding ? <Import entries={selection.files} parent={null} cancel={close} finish={close} /> : <>
        <Label strong>{selection.files.length} files received</Label>
        {!!selection.skipped && <Label muted>{selection.skipped} unavailable. Choose the original folder instead.</Label>}
        {!!selection.files.length && <>
          <RecoverUploads account={account} shared={selection.files} />
          {overlaps ? <Label muted>This selection overlaps your upload history. To avoid duplicate uploads, only failed files can be recovered here.</Label>
            : <Action outline icon={Upload} title="Review as new upload" onPress={() => setAdding(true)} />}
        </>}
        <Action plain icon={X} title="Close" onPress={close} />
      </>}
    </Sheet>
  );
}
