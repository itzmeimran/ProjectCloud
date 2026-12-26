import React, { useEffect } from "react";
import { AppState, View, Modal, ScrollView } from "react-native";
import { requireOptionalNativeModule } from "expo-modules-core";
import { SafeAreaView } from "react-native-safe-area-context";
import { Clock, Wifi, FlaskConical, ArrowLeft, Check, Download, RefreshCw, Settings, ShieldCheck, X } from "lucide-react-native";
import { useStore } from "zustand";
import { SettingsGroup, SettingsRow, SettingsToggle } from "../profile/SettingsGroup";
import { Action, Label, Sheet, useColors } from "../ui";
import { useOffline } from "../services/connection";
import { api } from "../services/supabase";
import { AndroidUpdates, updateController } from "./controller";

const native = requireOptionalNativeModule<AndroidUpdates>("AppUpdates");
const updates = native && updateController(native, async code => {
  const { data, error } = await api.functions.invoke("android-download", { body: { beta:native.preferences?.().beta,installedCode:native.installedCode } });
  if (error || data?.versionCode !== code || typeof data.url !== "string") throw Error("Download unavailable");
  return JSON.stringify({url:data.url,patch:data.patch});
});

export function checkForUpdates() {
  void updates?.check(true);
}

export function UpdateRow() {
  const [open,setOpen]=React.useState(false);
  const [prefs,setPrefs]=React.useState(()=>native?.preferences?.() ?? {wifi:true,beta:false});
  const c=useColors();
  if (!native || !updates) return null;
  function toggle(key:"wifi"|"beta") {
    const next={...prefs,[key]:!prefs[key]};
    native?.configure?.(next.wifi,next.beta);
    setPrefs(next);
  }
  return <>
    <SettingsRow title="App updates" icon={RefreshCw}
      detail={`Installed version ${native.version}`} onPress={()=>setOpen(true)} />
    <Modal visible={open} animationType="slide" onRequestClose={()=>setOpen(false)}>
      <SafeAreaView style={{flex:1,backgroundColor:c.bg}}>
        <ScrollView contentContainerStyle={{padding:20,gap:24}}>
          <View style={{flexDirection:"row",alignItems:"center",gap:8}}>
            <Action plain iconOnly title="Back" icon={ArrowLeft} onPress={()=>setOpen(false)}/>
            <Label strong size={24}>App updates</Label>
          </View>
          <View style={{gap:12,padding:22,backgroundColor:c.card,borderRadius:20,alignItems:"center"}}>
            <ShieldCheck color={c.accent} size={46}/>
            <Label strong size={22}>Project Cloud {native.version}</Label>
            <Label muted>{prefs.beta?"Beta and stable":"Stable"} · Build {native.installedCode}</Label>
            <Action primary title="Check for updates" icon={RefreshCw} onPress={()=>{setOpen(false);checkForUpdates()}}/>
          </View>
          <SettingsGroup title="Download preferences">
            <SettingsToggle icon={Wifi} value={prefs.wifi} title="Wi-Fi only" detail="Turn off to allow mobile data." onChange={()=>toggle("wifi")}/>
            <SettingsToggle icon={FlaskConical} value={prefs.beta} title="Join beta" detail="Try early releases that may have bugs." onChange={()=>toggle("beta")}/>
          </SettingsGroup>
          <Label muted>Leaving beta keeps your installed version until a newer stable build is available.</Label>
        </ScrollView>
      </SafeAreaView>
    </Modal>
  </>;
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
    if (offline) return;
    let live = true;
    const changed = () => { if (live) client.releaseChanged(); };
    const channel = api.channel("android-release-changes")
      .on("postgres_changes", {
        event: "UPDATE", schema: "public", table: "android_update_signal",
      }, changed)
      .subscribe(status => {
        // Catch publications missed while disconnected, including during startup.
        if (status === "SUBSCRIBED") changed();
      });
    return () => {
      live = false;
      void api.removeChannel(channel);
    };
  }, [client, offline]);
  useEffect(() => {
    function refresh() {
      if (AppState.currentState === "active") client.resume();
    }
    refresh();
    const listener = AppState.addEventListener("change", refresh);
    const timer = setInterval(refresh, 30 * 60_000);
    return () => { listener.remove(); clearInterval(timer); };
  }, [client, offline]);

  if (screen.phase === "hidden" || (screen.phase==="downloading" && screen.minimized)) return null;
  if (screen.phase==="updated") return <Sheet title="What’s new" close={client.close}>
    <View style={{gap:16}}><Label strong size={21}>Updated to Project Cloud {native?.version}</Label>
    {!!screen.notes && <Label>{screen.notes}</Label>}
    <Action primary icon={Check} title="Got it" onPress={client.close}/></View>
  </Sheet>;
  const phase = screen.phase;
  const release = "release" in screen ? screen.release : null;
  const installing = phase === "installing";
  return (
    <Sheet title={release ? "Update available" : "App updates"} close={phase==="downloading"?client.minimize:client.close} dismissible={!installing}>
      <View style={{ gap: 14, paddingTop: 8 }}>
        {release && <View style={{ gap: 6 }}>
          <Label strong size={21}>Project Cloud {release.version}{release.channel==="beta"?" · Beta":""}</Label>
          <Label muted size={13}>Installed {native?.version}  ·  {(release.bytes / 1048576).toFixed(1)} MB</Label>
          {!!release.patchBytes && phase==="available" && <Label muted size={13}>Smaller download · {(release.patchBytes/1048576).toFixed(1)} MB. The full APK may be needed if verification fails.</Label>}
          {!!release.notes && <Label>{release.notes}</Label>}
        </View>}
        {phase === "current" && <Label>You’re up to date. Project Cloud {native?.version} is installed.</Label>}
        {phase === "checking" && <Label>Checking for updates…</Label>}
        {phase === "incompatible" && <Label>This release requires a compatible device and the same Android signing key as your installed app.</Label>}
        {phase === "failed" && <Label>Couldn’t check for updates. Check your connection and try again.</Label>}
        {phase === "available" && <Action title={release?.partial?"Resume download":"Download update"} icon={Download} primary onPress={client.download} />}
        {screen.phase === "downloading" && <>
          <Action plain title="Continue in background" icon={Download} onPress={client.minimize}/>
          <Label>{screen.waiting?"Waiting for Wi-Fi…":screen.percent === 100 ? "Verifying update…" : `Downloading · ${screen.percent}%`}</Label>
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
        {release && !installing && phase!=="downloading" && <Action plain icon={Clock} title="Remind me in 24 hours" onPress={client.later}/>}
        {!installing && <Action plain icon={phase === "current" ? Check : X}
          title={phase === "downloading" ? "Cancel download" : release ? "Skip this version" : "Close"}
          onPress={client.close} />}
        {release && !installing && <Label muted size={12} center>You can return to this update from Profile → App updates.</Label>}
      </View>
    </Sheet>
  );
}
