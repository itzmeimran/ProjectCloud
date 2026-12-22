import React from "react";
import { Linking, Platform, StyleSheet, Switch, Text, View } from "react-native";
import { Check } from "lucide-react-native";
import type { Props } from "../routes";
import { connectGalleryFolder, supportsGalleryFolders } from "../services/galleryBackup";
import { useWorkspace, workspace } from "../services/workspace";
import { brand, ButtonSurface, fonts, Label, report, typeSize, useColors } from "../ui";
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

  async function updatePreference(key: string, next: boolean) {
    const state = useWorkspace.getState();
    if (key === "Automatic backup" && next && supportsGalleryFolders && !state.galleryFolders.length) {
      await connectGalleryFolder();
      const current = useWorkspace.getState();
      if (current.mediaAccount !== state.mediaAccount || current.locked || !current.galleryFolders.length) return;
    }
    await workspace.preferences({ prefs: { ...useWorkspace.getState().prefs, [key]: next } });
  }

  function toggle(title: string, key: string, fallback = false) {
    const value = prefs[key] ?? fallback;
    return <View style={[styles.toggle, { borderColor: c.line }]}>
      <View style={{ flex: 1 }}><Label size={14}>{title}</Label></View>
      <Switch accessibilityLabel={title} value={value} trackColor={{ false: c.line, true: c.accent }}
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
        {toggle("Automatic photo backup", "Automatic backup")}
        {toggle("Only while charging", "Only while charging", true)}
        {toggle("Wi-Fi only", "Wi-Fi only", true)}
        {toggle("Back up videos", "Include videos")}
      </>}
    </ProfilePage>
  );
}

const styles = StyleSheet.create({
  toggle: { flexDirection: "row", gap: 10, alignItems: "center", minHeight: 53, borderBottomWidth: 1 },
  choice: { paddingHorizontal: 12, minHeight: 46, borderRadius: 9, flexDirection: "row", alignItems: "center" },
  button: { borderWidth: 1, borderRadius: 12, minHeight: 45, alignItems: "center", justifyContent: "center" },
});
