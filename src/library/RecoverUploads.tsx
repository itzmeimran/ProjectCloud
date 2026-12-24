import React, { useEffect, useState } from "react";
import { AppState } from "react-native";
import { requireOptionalNativeModule } from "expo-modules-core";
import { Upload, X } from "lucide-react-native";
import { useMediaAccount } from "../media/session";
import { useWorkspace } from "../services/workspace";
import { Action, Label, Sheet, report } from "../ui";
import { Import } from "./Import";
import { kindFromName, makeEntry, type Entry } from "./model";

type Selection = { files: Entry[]; skipped: number };
const receiver = requireOptionalNativeModule<{
  incomingFiles?(account: string): Promise<string>;
  addListener(event: "filesShared", fn: () => void): { remove(): void };
}>("CloudStorage");

// Cold launch and subsequent shares both go through the unlocked account.
// Opening the app or receiving an intent never starts an upload by itself.
export function IncomingUploads({ account }: { account: string }) {
  const active = useMediaAccount();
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
  const close = () => { setAdding(false); setSelections(prev => prev.slice(1)); };
  return (
    <Sheet title={adding ? "Upload destination" : "Shared to Project Cloud"} close={close}>
      {adding ? <Import entries={selection.files} parent={null} cancel={close} finish={close} /> : <>
        <Label strong>{selection.files.length} files received</Label>
        {!!selection.skipped && <Label muted>{selection.skipped} unavailable. Choose the original folder instead.</Label>}
        {!!selection.files.length && <>
          <Action outline icon={Upload} title="Review as new upload" onPress={() => setAdding(true)} />
        </>}
        <Action plain icon={X} title="Close" onPress={close} />
      </>}
    </Sheet>
  );
}
