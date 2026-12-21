import React, { useState } from "react";
import { Linking, Platform, StyleSheet, Switch, Text, View } from "react-native";
import { Check, X } from "lucide-react-native";
import { chooseGalleryMedia } from "../library/Controls";
import { Import } from "../library/Import";
import type { Entry } from "../library/model";
import type { Props } from "../routes";
import { connectGalleryFolder, supportsGalleryFolders, useBackupStatus } from "../services/galleryBackup";
import { useWorkspace, workspace } from "../services/workspace";
import { brand, ButtonSurface, fonts, Label, report, Sheet, useColors } from "../ui";
import { ProfilePage } from "./ProfilePage";

export function ProfilePreferences({ page, navigation }: {
  page: "Settings" | "Automatic backup" | "Notification preferences";
  navigation: Props<"Utility">["navigation"];
}) {
  const c = useColors();
  const appearance = page === "Settings";
  const theme = useWorkspace(s => s.theme);
  const concurrency = useWorkspace(s => s.concurrency);
  const videoAndFileConcurrency = concurrency === 1 ? 1 : 2;
  const prefs = useWorkspace(s => s.prefs);
  const folders = useWorkspace(s => s.galleryFolders);
  const account = useWorkspace(s => s.mediaAccount);
  const status = useBackupStatus(s => s.account === account ? s.message : "");
  const [gallery, setGallery] = useState<Entry[]>([]);
  const [connecting, setConnecting] = useState(false);
  const queue = () => navigation.push("Workspace", { tab: "Profile", queue: true });
  const outline = [styles.button, { backgroundColor: c.card, borderColor: c.line }];

  function toggle(title: string, key: string, fallback = false) {
    const value = prefs[key] ?? fallback;
    return <View style={[styles.toggle, { borderColor: c.line }]}>
      <View style={{ flex: 1 }}><Label size={14}>{title}</Label></View>
      <Switch accessibilityLabel={title} value={value} trackColor={{ false: c.line, true: c.accent }}
        thumbColor="#ffffff" ios_backgroundColor={c.line}
        onValueChange={next => workspace.preferences({ prefs: { ...useWorkspace.getState().prefs, [key]: next } }).catch(report)} />
    </View>;
  }
  async function connect() {
    setConnecting(true);
    try { await connectGalleryFolder(); } catch (e) { report(e); } finally { setConnecting(false); }
  }
  if (page === "Notification preferences") {
    return (
      <ProfilePage title={page} navigation={navigation}>
        {toggle("Upload notifications", "Upload notifications", true)}
        {toggle("Sharing notifications", "Sharing notifications")}
        {toggle("Storage alerts", "Storage alerts")}
        {Platform.OS === "android" && <ButtonSurface style={outline} onPress={() => Linking.openSettings().catch(report)}>
          <Label size={14} strong>Open Android app settings</Label>
        </ButtonSurface>}
      </ProfilePage>
    );
  }
  return (
    <ProfilePage title={appearance ? "Appearance" : "Backup"} navigation={navigation}>
      {appearance ? <>
        <View style={{ marginVertical: 12 }}><Label muted size={14}>Choose how {brand} looks on this device.</Label></View>
        <View accessibilityRole="radiogroup" style={{ gap: 8 }}>
          {(["Light", "Dark", "System"] as const).map(option => {
            const selected = option === theme;
            return <ButtonSurface key={option} accessibilityRole="radio" accessibilityState={{ checked: selected }}
              onPress={() => workspace.preferences({ theme: option }).catch(report)}
              style={[styles.choice, { backgroundColor: selected ? c.tint : "transparent" }]}>
              <Text style={{ flex: 1, fontFamily: fonts.medium, fontSize: 14, color: selected ? c.accent : c.ink }}>{option}</Text>
              {selected && <Check size={17} color={c.accent} />}
            </ButtonSurface>;
          })}
        </View>
        {toggle("Animated background", "Animated background", true)}
        <ButtonSurface style={outline} onPress={() =>
          workspace.preferences({ concurrency: videoAndFileConcurrency === 1 ? 2 : 1 }).catch(report)}>
          <Label size={14} strong>Simultaneous video and file uploads · {videoAndFileConcurrency}</Label>
        </ButtonSurface>
        {toggle("Wi-Fi only", "Wi-Fi only", true)}
      </> : <>
        {toggle("Automatic photo backup", "Automatic backup")}
        {toggle("Only while charging", "Only while charging", true)}
        {toggle("Wi-Fi only", "Wi-Fi only", true)}
        {toggle("Back up videos", "Include videos")}
        <View style={[styles.card, { borderColor: c.line, backgroundColor: c.card }]}>
          <Label size={18} strong>Folders to back up</Label>
          <Label muted size={14}>Add DCIM, Downloads, Pictures, or another folder with photos. Backup checks for existing and new photos while the app is open.</Label>
          {folders.length ? folders.map(folder => (
            <View key={folder.uri} style={styles.folder}>
              <View style={{ flex: 1 }}><Label size={14} strong>{folder.name}</Label></View>
              <ButtonSurface hitSlop={6} accessibilityLabel={"Disconnect " + folder.name} onPress={() =>
                workspace.preferences({ galleryFolders: folders.filter(f => f.uri !== folder.uri) }).catch(report)}>
                <X size={18} color={c.muted} />
              </ButtonSurface>
            </View>
          )) : <Label size={12} muted>No folders connected</Label>}
          {supportsGalleryFolders && <ButtonSurface disabled={connecting} style={outline} onPress={connect}>
            <Label size={14} strong>{connecting ? "Opening folder picker…" : "Add or reconnect folder"}</Label>
          </ButtonSurface>}
          <View style={[styles.status, { backgroundColor: c.tint }]}>
            <Text style={{ fontSize: 13, color: c.accent, fontFamily: fonts.medium }}>
              {!supportsGalleryFolders ? "Folder backup requires the updated Android app. You can choose media below." :
                !folders.length ? "Choose a gallery folder to start." : !prefs["Automatic backup"]
                  ? "Turn on automatic photo backup to check connected folders." : status || "Checking connected folders…"}
            </Text>
          </View>
        </View>
        <ButtonSurface style={outline} onPress={() => chooseGalleryMedia(null).then(setGallery).catch(report)}><Label size={15} strong>Choose photos and videos</Label></ButtonSurface>
        <ButtonSurface style={outline} onPress={queue}><Label size={15} strong>View upload queue</Label></ButtonSurface>
        {!!gallery.length && <Sheet title="Upload destination" close={() => setGallery([])}>
          <Import entries={gallery} parent={null} cancel={() => setGallery([])} finish={() => { setGallery([]); queue(); }} />
        </Sheet>}
      </>}
    </ProfilePage>
  );
}

const styles = StyleSheet.create({
  toggle: { flexDirection: "row", gap: 10, alignItems: "center", minHeight: 53, borderBottomWidth: 1 },
  choice: { paddingHorizontal: 12, minHeight: 46, borderRadius: 9, flexDirection: "row", alignItems: "center" },
  card: { padding: 16, gap: 16, borderWidth: 1, borderRadius: 16 },
  button: { borderWidth: 1, borderRadius: 12, minHeight: 45, alignItems: "center", justifyContent: "center" },
  folder: { minHeight: 40, flexDirection: "row", alignItems: "center" },
  status: { padding: 12, borderRadius: 9 },
});
