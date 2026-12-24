import React, { useEffect } from "react";
import { AppState, View } from "react-native";
import { requireOptionalNativeModule } from "expo-modules-core";
import { Check, Download, RefreshCw, Settings, ShieldCheck, X } from "lucide-react-native";
import { useStore } from "zustand";
import { SettingsRow } from "../profile/SettingsGroup";
import { Action, Label, Sheet, useColors } from "../ui";
import { useOffline } from "../services/connection";
import { api } from "../services/supabase";
import { AndroidUpdates, updateController } from "./controller";

const native = requireOptionalNativeModule<AndroidUpdates>("AppUpdates");
const updates = native && updateController(native, async code => {
  const { data, error } = await api.functions.invoke("android-download", { body: {} });
  if (error || data?.versionCode !== code || typeof data.url !== "string") throw Error("Download unavailable");
  return data.url;
});

export function checkForUpdates() {
  void updates?.check(true);
}

export function UpdateRow() {
  if (!native) return null;
  return <SettingsRow title="Check for updates" icon={RefreshCw}
    detail={`Installed version ${native.version}`} onPress={checkForUpdates} />;
}

export function AppUpdates() {
  if (!updates) return null;
  return <UpdatePrompt client={updates} />;
}

function UpdatePrompt({ client }: { client: ReturnType<typeof updateController> }) {
  const screen = useStore(client.state);
  const c = useColors();
  const offline = useOffline();
  useEffect(() => {
    function refresh() {
      if (AppState.currentState === "active") client.resume();
    }
    refresh();
    const listener = AppState.addEventListener("change", refresh);
    const timer = setInterval(refresh, 30 * 60_000);
    return () => { listener.remove(); clearInterval(timer); };
  }, [client, offline]);

  if (screen.phase === "hidden") return null;
  const phase = screen.phase;
  const release = "release" in screen ? screen.release : null;
  const installing = phase === "installing";
  return (
    <Sheet title={release ? "Update available" : "App updates"} close={client.close} dismissible={!installing}>
      <View style={{ gap: 14, paddingTop: 8 }}>
        {release && <View style={{ gap: 6 }}>
          <Label strong size={21}>Project Cloud {release.version}</Label>
          <Label muted size={13}>Installed {native?.version}  ·  {(release.bytes / 1048576).toFixed(1)} MB</Label>
          {!!release.notes && <Label>{release.notes}</Label>}
        </View>}
        {phase === "current" && <Label>You’re up to date. Project Cloud {native?.version} is installed.</Label>}
        {phase === "checking" && <Label>Checking for updates…</Label>}
        {phase === "incompatible" && <Label>This release requires a compatible device and the same Android signing key as your installed app.</Label>}
        {phase === "failed" && <Label>Couldn’t check for updates. Check your connection and try again.</Label>}
        {phase === "available" && <Action title="Download update" icon={Download} primary onPress={client.download} />}
        {screen.phase === "downloading" && <>
          <Label>{screen.percent === 100 ? "Verifying update…" : `Downloading · ${screen.percent}%`}</Label>
          <View accessibilityRole="progressbar" accessibilityLabel="Update download"
            accessibilityValue={{ min: 0, max: 100, now: screen.percent }}
            style={{ height: 7, borderRadius: 4, backgroundColor: c.tint, overflow: "hidden" }}>
            <View style={{ width: `${screen.percent}%`, height: 7, backgroundColor: c.accent }} />
          </View>
        </>}
        {screen.phase === "permission" && <>
          <Label>{screen.error || "Update verified. Turn on “Allow from this source” for Project Cloud, then return here to install."}</Label>
          <Action title="Open Android settings" icon={Settings} primary onPress={client.install} />
        </>}
        {(phase === "ready" || installing) && <>
          <Label>Update verified. Finish any active transfers first. Android will ask you to confirm and may close the app.</Label>
          <Action title={installing ? "Opening installer…" : "Install update"} disabled={installing}
            icon={ShieldCheck} primary onPress={client.install} />
        </>}
        {phase === "retry" && <Label>Couldn’t download, verify or open the update. Check that you’re signed in, have a connection and enough free space.</Label>}
        {(phase === "retry" || phase === "failed") && <Action title="Try again" icon={RefreshCw} primary onPress={client.retry} />}
        {!installing && <Action plain icon={phase === "current" ? Check : X}
          title={phase === "downloading" ? "Cancel download" : release ? "Skip this version" : "Close"}
          onPress={client.close} />}
        {release && !installing && <Label muted size={12} center>You can return to this update from Profile → Check for updates.</Label>}
      </View>
    </Sheet>
  );
}
