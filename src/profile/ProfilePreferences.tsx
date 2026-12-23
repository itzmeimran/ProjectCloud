import React from "react";
import { Linking, Platform, StyleSheet, Switch, Text, View } from "react-native";
import { Check, Images, Settings } from "lucide-react-native";
import type { Props } from "../routes";
import { mediaAccess, useBackupStatus } from "../services/galleryBackup";
import { useWorkspace, workspace } from "../services/workspace";
import { Action, brand, ButtonSurface, fonts, Label, report, typeSize, useColors } from "../ui";
import { ProfilePage } from "./ProfilePage";

export function ProfilePreferences({ page, navigation }: {
  page: "Settings" | "Automatic backup" | "Notification preferences";
  navigation: Props<"Utility">["navigation"];
}) {
  const c = useColors();
  const appearance = page === "Settings";
  const theme = useWorkspace(s => s.theme);
  const prefs = useWorkspace(s => s.prefs);
  const outline = [styles.button, { backgroundColor: c.card, borderColor: c.line }];
  const account = useWorkspace(s => s.mediaAccount);
  const folders = useWorkspace(s => s.galleryFolders);
  const status = useBackupStatus(s => s.account === account ? s.message : "");
  const legacy = !prefs["Device media"] && folders.length > 0;
  const enabled = !!prefs["Automatic backup"];
  const videos = prefs["Include videos"] ?? !legacy;
  const [saving, setSaving] = React.useState(false);

  async function updatePreference(key: string, next: boolean) {
    if (saving) return;
    setSaving(true);
    try {
      const updated = { ...prefs, [key]: next };
      if (key === "Wi-Fi only" && next) updated.Multipath = false;
      if (key === "Camera only" || key === "Device media" || (key === "Automatic backup" && next && !legacy)) {
        updated["Device media"] = true;
        updated["Include videos"] = videos;
      }
      if (updated["Automatic backup"] && updated["Device media"] &&
          (key === "Automatic backup" || key === "Device media" || key === "Include videos" && next || legacy)) {
        await mediaAccess(updated["Include videos"] !== false, true);
      }
      const state = useWorkspace.getState();
      if (!account || state.mediaAccount !== account || state.locked || state.prefs !== prefs) return;
      await workspace.preferences({ prefs: updated });
    } finally {
      setSaving(false);
    }
  }

  function toggle(title: string, key: string, fallback = false) {
    const value = prefs[key] ?? fallback;
    return <View style={[styles.toggle, { borderColor: c.line }]}>
      <View style={{ flex: 1 }}><Label size={14}>{title}</Label></View>
      <Switch disabled={saving} accessibilityLabel={title} value={value} trackColor={{ false: c.line, true: c.accent }}
        thumbColor="#ffffff" ios_backgroundColor={c.line}
        onValueChange={next => updatePreference(key, next).catch(report)} />
    </View>;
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
              <Text style={{ flex: 1, fontFamily: fonts.medium, fontSize: typeSize(14), color: selected ? c.accent : c.ink }}>{option}</Text>
              {selected && <Check size={17} color={c.accent} />}
            </ButtonSurface>;
          })}
        </View>
        {toggle("Animated background", "Animated background", true)}
      </> : <>
        <Label muted size={14}>{legacy
          ? "Backing up selected folders only · " + folders.map(f => f.name).join(", ")
          : prefs["Camera only"] ? "Only media in DCIM/Camera will be backed up."
          : "Back up accessible photos and videos from all device folders, including screenshots, downloads and messaging apps."}</Label>
        {toggle("Automatic backup", "Automatic backup")}
        {legacy && <Action title="Switch to all device folders" icon={Images} outline disabled={saving}
          onPress={() => updatePreference("Device media", true).catch(report)} />}
        {toggle("Camera folder only", "Camera only")}
        {toggle("Back up videos", "Include videos", videos)}
        {toggle("Only while charging", "Only while charging", true)}
        {enabled && !!status && <Label muted size={13}>{status}</Label>}
        {!legacy && Platform.OS === "android" && <Action title="Manage photo and video access" icon={Settings}
          outline onPress={() => Linking.openSettings().catch(report)} />}
        <Label muted size={13}>Changes to backup sources affect future scans. Manage existing uploads in the queue.</Label>
        <View style={{ marginTop: 18 }}><Label strong>Transfer network</Label></View>
        {toggle("Wi-Fi only", "Wi-Fi only", true)}
        {prefs["Wi-Fi only"] === false && toggle("Use Wi-Fi and mobile data together", "Multipath")}
        <Label muted size={13}>{prefs["Wi-Fi only"] !== false
          ? "Turn off Wi-Fi only to allow mobile data and enable multipath uploads."
          : "Multipath can use mobile data even on Wi-Fi. Data charges may apply. Speed depends on both connections and device support."}</Label>
      </>}
    </ProfilePage>
  );
}

const styles = StyleSheet.create({
  toggle: { flexDirection: "row", gap: 10, alignItems: "center", minHeight: 53, borderBottomWidth: 1 },
  choice: { paddingHorizontal: 12, minHeight: 46, borderRadius: 9, flexDirection: "row", alignItems: "center" },
  button: { borderWidth: 1, borderRadius: 12, minHeight: 45, alignItems: "center", justifyContent: "center" },
});
