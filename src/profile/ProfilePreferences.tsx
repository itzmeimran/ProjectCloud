import { formatDate } from "../dates";
import {requireOptionalNativeModule} from "expo-modules-core";
import {BackupReview} from "./BackupReview";
import {StorageAccessFramework} from "expo-file-system/legacy";
import {TransferLimits} from "./TransferLimits";
import React from "react";
import { AppState, Linking, Platform, View } from "react-native";
import { Camera, CloudUpload, HardDrive, Images, Network, Sparkles, Video, Wifi } from "lucide-react-native";
import { NotificationPreferences } from "./NotificationPreferences";
import { ThemePicker } from "./ThemePicker";
import { SettingsGroup, SettingsRow, SettingsStatus, SettingsToggle } from "./SettingsGroup";
import { mediaPermissions } from "../services/devicePermissions";
import type { Props } from "../routes";
import { galleryStorage,mediaAccess, useBackupStatus } from "../services/galleryBackup";
import { useWorkspace, workspace } from "../services/workspace";
import { Label, report } from "../ui";
import { ProfilePage } from "./ProfilePage";
import { nativeMedia } from "../media/native";

const launcher=requireOptionalNativeModule<{changeIcon?(cloud:boolean):Promise<void>;accentLight?:string}>("CloudStorage");
export function ProfilePreferences({ page, navigation }: {
  page: "Settings" | "Automatic backup" | "Notification preferences";
  navigation: Props<"Utility">["navigation"];
}) {
  const appearance = page === "Settings";
  const theme = useWorkspace(s => s.theme);
  const prefs = useWorkspace(s => s.prefs);
  const account = useWorkspace(s => s.mediaAccount);
  const folders = useWorkspace(s => s.galleryFolders);
  const status = useBackupStatus(s => s.account === account ? s.message : "");
  const jobs=useWorkspace(s=>s.jobs);
  const health=React.useMemo(()=>{
    let pending=0,failed=0,last=0;
    for(const job of jobs){
      if(!job.file.backupVersion || job.direction!=="Upload")continue;
      if(job.status==="Running" || job.status==="Paused")pending++;
      if(job.status==="Failed")failed++;
      if(job.status==="Complete")last=Math.max(last,job.finishedAt??job.uploadedAt??0);
    }
    return pending+" pending · "+failed+" failed · "+(last?"Last saved "+formatDate(last):"No completed backups yet");
  },[jobs]);
  const legacy = !prefs["Device media"] && folders.length > 0;
  const enabled = !!prefs["Automatic backup"];
  const videos = prefs["Include videos"] ?? !legacy;
  const [saving, setSaving] = React.useState(false);
  const [largeCache, setLargeCache] = React.useState<boolean>();
  React.useEffect(() => {
    if (page === "Automatic backup" && Platform.OS === "android")
      void nativeMedia?.largeCache?.().then(setLargeCache).catch(report);
  }, [page]);
  const [access, setAccess] = React.useState<"full" | "limited" | "denied">();
  const wifiOnly = !!prefs["Wi-Fi only"];
  const combined = !wifiOnly && prefs.Multipath !== false;
  React.useEffect(() => {
    if (page !== "Automatic backup" || legacy || Platform.OS !== "android") return;
    let active = true;
    const refresh = () => {
      mediaPermissions(videos).then(result => {
        if (active) setAccess(!result.limited ? "full" : result.images || result.video ? "limited" : "denied");
      }).catch(report);
    };
    refresh();
    const listener = AppState.addEventListener("change", state => { if (state === "active") refresh(); });
    return () => { active = false; listener.remove(); };
  }, [page, legacy, videos, saving]);

  async function updatePreference(key: string, next: boolean) {
    if (saving) return;
    setSaving(true);
    try {
      const updated = { ...prefs, [key]: next };
      if (key === "Wi-Fi only" && next) updated.Multipath = false;
      if (key === "Multipath" && next) updated["Wi-Fi only"] = false;
      if (key === "Camera only" || key === "Device media" || (key === "Automatic backup" && next && !legacy)) {
        updated["Device media"] = true;
        updated["Include videos"] = videos;
      }
      if (updated["Automatic backup"] && updated["Device media"] &&
          (key === "Automatic backup" || key === "Device media" || key === "Include videos" && next || legacy)) {
        const includeVideos = updated["Include videos"] !== false;
        const current = await mediaPermissions(includeVideos);
        await mediaAccess(includeVideos, (!current.images && !current.video) ||
          (key === "Include videos" && !current.video));
      }
      const state = useWorkspace.getState();
      if (!account || state.mediaAccount !== account || state.locked || state.prefs !== prefs) return;
      await workspace.preferences({ prefs: updated });
    } finally {
      setSaving(false);
    }
  }

  async function addFolder(){
    if(!account||!galleryStorage?.folderDisplayName)throw Error("Choose a folder in the Android app.");
    const result=await StorageAccessFramework.requestDirectoryPermissionsAsync();
    if(!result.granted)return;
    const uri=result.directoryUri;
    const name=await galleryStorage.folderDisplayName(account,uri);
    if(!name||useWorkspace.getState().mediaAccount!==account)return;
    const chosen=[...folders.filter(f=>f.uri!==uri),{uri,name}];
    await workspace.preferences({galleryFolders:chosen,prefs:{...prefs,"Device media":false,"Include videos":videos}});
  }
  function setting(key: string, value: boolean) {
    return { value, disabled: saving, onChange: (next: boolean) => updatePreference(key, next).catch(report) };
  }

  if (page === "Notification preferences") {
    return (
      <ProfilePage title={page} navigation={navigation}>
        <NotificationPreferences prefs={prefs} saving={saving} update={updatePreference} />
      </ProfilePage>
    );
  }
  return (
    <ProfilePage title={appearance ? "Appearance" : "Backup"} navigation={navigation}>
      {appearance ? <>
        <ThemePicker value={theme} onChange={next => {
          if (next !== theme) workspace.preferences({ theme: next }).catch(report);
        }} />
        <View style={{ marginTop: 12 }}>
          {!!launcher?.accentLight&&<SettingsToggle icon={Sparkles} title="Device colors" detail="Use the Android accent color" value={!!prefs["Device colors"]} onChange={value=>workspace.preferences({prefs:{...prefs,"Device colors":value}}).catch(report)}/>}
          {!!launcher?.changeIcon&&<SettingsGroup title="Launcher icon">
            {["Classic","Cloud"].map((title,index)=><SettingsRow key={title} icon={index?CloudUpload:HardDrive} title={title}
              detail={index?"Minimal violet cloud":"Original ProjectCloud icon"}
              onPress={()=>launcher.changeIcon!(index===1).catch(report)}/>)}
          </SettingsGroup>}
          <SettingsGroup title="Motion">
            <SettingsToggle icon={Sparkles} title="Animated background"
              detail="Show subtle motion behind your content."
              {...setting("Animated background", prefs["Animated background"] !== false)} />
          </SettingsGroup>
        </View>
      </> : <>
        {enabled && <SettingsStatus icon={CloudUpload}
          title={access === "denied" ? "Backup needs access" : "Automatic backup is on"}
          tone={access === "denied" || access === "limited" ? "attention" : "positive"}
          detail={access === "denied" ? "Allow media access to resume backups." : [status,health].filter(Boolean).join("\n")} />}
        <SettingsGroup>
          <SettingsToggle icon={CloudUpload} title="Automatic backup"
            detail={legacy ? folders.map(f => f.name).join(", ") : "Save new " + (videos ? "photos and videos" : "photos") + " to your cloud."}
            {...setting("Automatic backup", enabled)} />
          {Platform.OS==="android" && <SettingsRow icon={Images} title={legacy?"Add backup folder":"Back up selected folders only"}
            detail="Choose a folder to use selected-folder scanning instead of the full library." onPress={()=>addFolder().catch(report)}/>}
          {legacy && folders.length>1 && folders.map(f=><SettingsRow key={f.uri} title={f.name} detail="Remove from future scans" icon={Images}
            onPress={()=>workspace.preferences({galleryFolders:folders.filter(v=>v.uri!==f.uri)}).catch(report)}/>)}
          {legacy && <SettingsRow title="Switch to all device folders" icon={Images} disabled={saving}
            onPress={() => updatePreference("Device media", true).catch(report)} />}
          {!legacy && <SettingsToggle icon={Camera} title="Camera folder only"
            detail={prefs["Camera only"] ? "Only DCIM/Camera" : "All accessible folders, including screenshots"}
            {...setting("Camera only", !!prefs["Camera only"])} />}
          <SettingsToggle icon={Video} title="Back up videos" {...setting("Include videos", videos)} />
          {!legacy && access && access !== "full" && <SettingsRow title="Photo and video access" icon={Images}
            detail={access === "limited" ? "Limited access · Change in settings" : "Not allowed · Open settings"}
            onPress={() => Linking.openSettings().catch(report)} />}
        </SettingsGroup>
        <Label muted size={12}>Changes apply to future scans. Manage queued uploads in Transfers.</Label>
        <SettingsGroup><SettingsToggle icon={CloudUpload} title="Clean up transfer history" detail="Hide completed entries after 30 days. Offline files and backup receipts stay intact." {...setting("Clean history",!!prefs["Clean history"])}/></SettingsGroup>
        {account && <BackupReview key={account}/>}
        <TransferLimits/>
        {largeCache !== undefined && <SettingsGroup title="Device storage">
          <SettingsToggle icon={HardDrive} title="Use a larger cache" value={largeCache} disabled={saving}
            detail={`Keep up to ${largeCache ? 500 : 250} MiB of encrypted previews on this device. Older items are removed automatically.`}
            onChange={next => {
              if (!nativeMedia?.resizeCache || saving) return;
              setSaving(true);
              void nativeMedia.resizeCache(next).then(() => setLargeCache(next)).catch(report).finally(() => setSaving(false));
            }} />
        </SettingsGroup>}
        <SettingsGroup title="Transfer network">
          <SettingsToggle icon={Network} title="Use Wi-Fi and mobile data together" {...setting("Multipath", combined)} />
          <SettingsToggle icon={Wifi} title="Wi-Fi only" {...setting("Wi-Fi only", wifiOnly)} />
        </SettingsGroup>
        <Label muted size={13}>{wifiOnly ? "Transfers wait for Wi-Fi."
          : combined ? "On supported devices, uploads can use mobile data even while connected to Wi-Fi. Data charges may apply."
          : "Transfers can use mobile data when Wi-Fi is unavailable. Data charges may apply."}</Label>
      </>}
    </ProfilePage>
  );
}
