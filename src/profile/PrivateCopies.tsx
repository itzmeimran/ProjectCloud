import React, { useEffect, useRef, useState } from "react";
import { AppState, View } from "react-native";
import { CloudDownload, CloudUpload, Copy, Download, KeyRound, Lock, Plus, RefreshCw, Trash2 } from "lucide-react-native";
import { getDocumentAsync } from "expo-document-picker";
import { SettingsRow } from "./SettingsGroup";
import { useWorkspace, auth } from "../services/workspace";
import { nativeMedia } from "../media/native";
import { supportsVault, vault, syncVault, type VaultRow } from "../media/vault";
import { Action, Field, Label, layout, Sheet, notify } from "../ui";
import { useConfirmation } from "../ConfirmationSheet";

type Mode = "closed" | "start" | "create" | "unlock" | "recover" | "files" | "legacy";
export function PrivateCopies() {
  const owner = useWorkspace(s => s.mediaAccount);
  const locked = useWorkspace(s => s.locked);
  if (!owner || locked || !supportsVault) return null;
  return <VaultSession key={owner} account={owner} />;
}

function VaultSession({ account }: { account: string }) {
  const [mode, setMode] = useState<Mode>("closed");
  const [rows, setRows] = useState<VaultRow[]>([]);
  const [legacy, setLegacy] = useState(false);
  const [password, setPassword] = useState("");
  const [repeat, setRepeat] = useState("");
  const [key, setKey] = useState("");
  const [saved, setSaved] = useState("");
  const [message, setMessage] = useState("");
  const [busy, wait] = useState(false);
  const epoch = useRef(0);
  const mounted = useRef<AbortSignal | undefined>(undefined);
  const { confirm, confirmation, dismiss } = useConfirmation();
  const clear = React.useCallback(() => {
    setPassword(""); setRepeat(""); setKey(""); setSaved(""); setMessage("");
  }, []);
  const close = React.useCallback(() => {
    dismiss();
    epoch.current++;
    clear(); setMode("closed"); setRows([]); setLegacy(false);
  }, [clear, dismiss]);
  useEffect(() => {
    const lifetime = new AbortController();
    mounted.current = lifetime.signal;
    const sub = AppState.addEventListener("change", state => {
      if (state === "background") close();
    });
    return () => { lifetime.abort(); sub.remove(); };
  }, [close]);
  useEffect(() => {
    if (mode === "closed") return;
    const timeout = setTimeout(close, mode === "files" || mode === "legacy" ? 30000 : 300000);
    return () => clearTimeout(timeout);
  }, [mode, rows, close]);

  async function run(action:string, row?:VaultRow) {
    if (busy) return;
    let ticket = epoch.current;
    const active = () => !mounted.current?.aborted && ticket === epoch.current && AppState.currentState === "active" &&
      useWorkspace.getState().mediaAccount === account && !useWorkspace.getState().locked;
    wait(true); setMessage("");
    try {
      const args:Record<string,string> = row ? { id:row.id } : {};
      if (action === "open") {
        const status = await vault(account,"status");
        if (!active()) return;
        setLegacy(!!status.legacy);
        setMode("start");
        action = status.local ? "list" : "keys";
      }
      if (action === "keys") {
        const result = await vault(account,"keys");
        if (!active()) return;
        clear();
        if (result.exists) setMode("unlock");
        else {
          const generated = await vault(account,"generate");
          if (active()) { setKey(generated.recovery!); setMode("create"); }
        }
        return;
      }
      if (action === "add") {
        close();
        const file = await getDocumentAsync({copyToCacheDirectory:false,multiple:false});
        if (mounted.current?.aborted || file.canceled || useWorkspace.getState().mediaAccount !== account) return;
        ticket = epoch.current;
        args.uri = file.assets[0].uri; args.name = file.assets[0].name;
        setMode("start");
      }
      if (action === "create" || action === "recover" || action === "unlock") {
        args.password = password;
        if (action !== "unlock") args.recovery = key.trim();
      }
      let offline = false;
      const refreshing = action === "refresh";
      if (refreshing) {
        const sync = await syncVault(account).catch(() => undefined);
        offline = !sync || !!sync.failed;
        action = "list";
      }
      if (!active()) return;
      await auth.verifyDevice();
      if (!active()) return;
      let result = await vault(account,action,args);
      if (action === "legacyExport" || action === "legacyDelete")
        result = await vault(account,mode === "legacy" ? "legacy" : "list");
      if (!active()) return;
      clear();
      const old = action === "legacy" || (mode === "legacy" && action.startsWith("legacy"));
      setMode(old ? "legacy" : "files");
      setRows(result.rows ?? []);
      if (result.legacyError) setMessage("Some copies could not be unlocked.");
      if (action === "export" || action === "legacyExport") notify("Readable copy saved to Downloads");
      if (offline) setMessage("Sync paused. Check Wi-Fi, cloud space and your connection. Pending files are only on this phone.");
      if (!old && action !== "delete" && !offline && !refreshing) {
        setMessage("Checking cloud copies…");
        const sync = await syncVault(account).catch(() => undefined);
        if (!active()) return;
        if (!sync || sync.failed) {
          setMessage("Sync paused. Check your connection and available storage. Pending files are only on this phone.");
          return;
        }
        const fresh = await vault(account,"list").catch(() => undefined);
        if (active()) {
          if (fresh?.rows) setRows(fresh.rows);
          setMessage(!fresh ? "Sync finished. Unlock again to see changes." :
            fresh.legacyError ? "Some copies could not be unlocked." : "Cloud sync complete");
        }
      }
    } catch {
      if (active()) setMessage(action === "unlock" || action === "recover"
        ? "Could not unlock. Check your credentials, device verification and connection."
        : "Could not complete this action. Check device unlock, storage and your connection.");
    } finally { wait(false); }
  }

  const creating = mode === "create";
  const resetting = mode === "recover";
  const valid = mode === "unlock" ? !!password :
    password.trim().length >= 12 && password.length <= 1024 && password === repeat &&
    (creating ? !!key && saved.trim() === key.slice(-6) : key.trim().length === 43);
  return <>
    <SettingsRow title="Private vault" detail="End-to-end encrypted files" icon={Lock} disabled={busy} onPress={() => run("open")} />
    {mode !== "closed" && <Sheet title="Private vault" close={close}>
      {mode === "start" && !busy && <>
        <Action icon={RefreshCw} title="Try again" onPress={() => run("open")} />
        <Action plain icon={KeyRound} title="Set up or restore from cloud" onPress={() => run("keys")} />
      </>}
      {(creating || resetting || mode === "unlock") && <>
        <Label strong>{creating ? "Create your vault" : resetting ? "Reset your vault password" : "Restore your vault"}</Label>
        <Label muted>Use a separate password. If you lose both your password and recovery key, we cannot restore your files on a new phone.</Label>
        {creating && <>
          <Label strong>Save this recovery key outside the app. It will only be shown once.</Label>
          <Label>{key}</Label>
          <Action plain small icon={Copy} title="Copy recovery key" onPress={() =>
            nativeMedia?.copySetupKey?.(key).then(() => notify("Recovery key copied")).catch(() => setMessage("Copy failed"))} />
          <Field hint="Confirm the last 6 characters of the key" secret value={saved} onChangeText={setSaved} />
        </>}
        {resetting && <Field hint="Recovery key" secret value={key} onChangeText={setKey} />}
        <Field hint={mode === "unlock" ? "Vault password" : "New vault password (12+ characters)"} secret value={password} onChangeText={setPassword} />
        {mode !== "unlock" && <Field hint="Confirm password" secret value={repeat} onChangeText={setRepeat} />}
        <Action primary icon={Lock} disabled={busy || !valid} title={creating ? "Create vault" : resetting ? "Reset password" : "Unlock vault"} onPress={() => run(mode)} />
        {!creating && <Action plain icon={KeyRound} disabled={busy} title={resetting ? "Use password" : "Use recovery key"}
          onPress={() => { clear(); setMode(resetting ? "unlock" : "recover"); }} />}
      </>}
      {legacy && mode !== "files" && mode !== "legacy" &&
        <Action plain icon={Lock} title="Open device-only copies" disabled={busy} onPress={() => run("legacy")} />}
      {!!message && <Label muted>{message}</Label>}
      {busy && !message && <Label muted>Working…</Label>}
      {(mode === "files" || mode === "legacy") && <>
        {mode === "files" && <>
          <Label muted size={13}>Synced files can be restored on another phone. Download cloud files for offline access. This vault closes after 30 seconds.</Label>
          <Action primary icon={Plus} title="Add a private copy" disabled={busy} onPress={() => run("add")} />
          <Action small plain icon={RefreshCw} title="Sync now" disabled={busy} onPress={() => run("refresh")} />
        </>}
        {!rows.length && <Label muted>No private copies on this device.</Label>}
        {rows.map(row => {
          const old = row.status === "Device only";
          const cloud = row.status === "Cloud";
          return <View key={row.id} style={layout.row}>
            <View style={{flex:1}}><Label lines={2}>{row.name}</Label><Label muted size={12}>{row.status}</Label></View>
            {old && mode === "files" && <Action iconOnly plain title="Copy to encrypted cloud vault" icon={CloudUpload} disabled={busy}
              onPress={() => run("import",row)} />}
            {cloud ? <Action iconOnly plain title="Keep offline" icon={CloudDownload} disabled={busy} onPress={() => run("download",row)} /> :
              <Action iconOnly plain title="Export to Downloads" icon={Download} disabled={busy} onPress={() =>
                confirm("exportCopy","Export a readable copy?","This creates an unencrypted file in Downloads.",() => void run(old ? "legacyExport" : "export",row))} />}
            <Action iconOnly plain danger title="Delete private copy" icon={Trash2} disabled={busy} onPress={() =>
              confirm("purge","Delete private copy?",old ? "This permanently removes the device-only copy." :
                "This permanently deletes the vault copy from the cloud and synced devices.",() => void run(old ? "legacyDelete" : "delete",row))} />
          </View>;
        })}
        {confirmation}
      </>}
    </Sheet>}
  </>;
}
