import React, { useEffect, useState } from "react";
import { AppState, Linking, PermissionsAndroid, Platform, View } from "react-native";
import { ShieldAlert, BellOff, CloudUpload, HardDrive, Settings, Share2 } from "lucide-react-native";
import { Label, report } from "../ui";
import { NotificationRow } from "./NotificationRow";
import { SettingsGroup, SettingsRow, SettingsStatus, SettingsToggle } from "./SettingsGroup";

const categories = [
  { title: "Sign-in alerts", icon: ShieldAlert, detail: "In-app alerts for recent sign-ins on other devices", sample: "Review a new sign-in in Connected devices." },
  { title: "Upload notifications", icon: CloudUpload, detail: "Upload progress, completions and failures",
    sample: "Upload complete · Weekend photos.zip" },
  { title: "Sharing notifications", icon: Share2, detail: "New shared files and changes to access",
    sample: "A new item is available in Shared with me" },
  { title: "Storage alerts", icon: HardDrive, detail: "Warnings when your cloud storage is nearly full",
    sample: "Storage is 90% full." },
] as const;

function AndroidNotificationSettings() {
  const [allowed, setAllowed] = useState<boolean>();
  useEffect(() => {
    if (Platform.OS !== "android" || Platform.Version < 33) return;
    let active = true;
    function refresh() {
      PermissionsAndroid.check(PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS)
        .then(value => { if (active) setAllowed(value); }).catch(report);
    }
    refresh();
    const listener = AppState.addEventListener("change", state => { if (state === "active") refresh(); });
    return () => { active = false; listener.remove(); };
  }, []);
  return (
    <SettingsGroup title="On this device">
      <SettingsRow icon={allowed === false ? BellOff : Settings} title="Android notification settings"
        detail={allowed === false ? "Blocked by Android. Allow notifications to see upload alerts."
          : allowed ? "Permission granted. Manage sound and visibility." : "Manage notification access and sound."}
        onPress={() => Linking.openSettings().catch(report)} />
    </SettingsGroup>
  );
}

export function NotificationPreferences({ prefs, saving, update }: {
  prefs: Record<string, boolean>;
  saving: boolean;
  update: (key: string, next: boolean) => Promise<void>;
}) {
  const [createdAt] = useState(Date.now);
  const [preview, setPreview] = useState("");
  const enabled = categories.filter(category => prefs[category.title] !== false);
  const sample = enabled.find(category => category.title === preview) ?? enabled[0];
  return (
    <View style={{ gap: 22 }}>
      <View style={{ gap: 9 }}>
        <Label muted size={13}>Notification preview</Label>
        {sample ? (
          <NotificationRow first last item={{ id: "preview", text: sample.sample, createdAt, read: false }} />
        ) : (
          <SettingsStatus icon={BellOff} tone="attention" title="All three categories are off"
            detail="Turn on a category to preview its alerts." />
        )}
      </View>
      <SettingsGroup title="Notification types">
        {categories.map(({ title, icon, detail }) => (
          <SettingsToggle key={title} title={title} icon={icon} detail={detail}
            value={prefs[title] !== false} disabled={saving}
            onChange={next => {
              if (next) setPreview(title);
              update(title, next).catch(report);
            }} />
        ))}
      </SettingsGroup>
      <Label muted size={13}>Sharing and storage alerts appear in your in-app inbox. Turning them off hides them without marking them as read.</Label>
      {Platform.OS === "android" && <AndroidNotificationSettings />}
    </View>
  );
}
