import { ProfileHeader, StorageSummary } from "./ProfileHeader";
import { UpdateRow } from "../updates/AppUpdates";
import { SettingsGroup, SettingsRow } from "./SettingsGroup";
import React from "react";
import { ConfirmationSheet } from "../ConfirmationSheet";
import {
  ArrowUpDown,
  Bell,
  BookOpen,
  Clock,
  CloudUpload,
  FileText,
  Globe,
  HelpCircle,
  LogOut,
  Monitor,
  Share2,
  Sun,
  Shield,
  Trash2,
  UserRound,
  WifiOff,
} from "lucide-react-native";
import { Action, Page, report } from "../ui";
import { auth } from "../services/workspace";
import { Routes } from "../routes";
type Destination = Routes["Utility"]["page"] | "Shared";
export function Account({ go }: { go: (p: Destination) => void }) {
  const [confirmLogout, setConfirmLogout] = React.useState(false);
  const groups = [
    {
      title: "Account",
      items: [
        ["Account settings", "Profile", UserRound],
        ["Security and privacy", "Security", Shield],
        ["Connected devices", "Connected devices", Monitor],
        ["Login activity", "Login activity", Clock],
      ],
    },
    {
      title: "Your cloud",
      items: [
        ["Offline files", "Offline files", WifiOff],
        ["Shared", "Shared", Share2],
        ["Trash", "Trash", Trash2],
        ["Transfers", "Transfers", ArrowUpDown],
      ],
    },
    {
      title: "Preferences",
      items: [
        ["Appearance", "Settings", Sun],
        ["Notification preferences", "Notification preferences", Bell],
        ["Backup", "Automatic backup", CloudUpload],
        ["Language", "Language", Globe],
      ],
    },
    {
      title: "Support",
      items: [
        ["Help and support", "Help and support", HelpCircle],
        ["Privacy policy", "Privacy policy", BookOpen],
        ["Terms", "Terms", FileText],
      ],
    },
  ] as const;
  return (
    <Page transparent gap={22} bottom={80}>
      <ProfileHeader onEdit={() => go("Edit profile")} />
      <StorageSummary onPress={() => go("Storage")} />
      {groups.map(({ title, items }) => (
        <SettingsGroup key={title} title={title}>
          {title === "Support" && <UpdateRow />}
          {items.map(([label, page, icon]) => (
            <SettingsRow key={page} title={label} icon={icon} onPress={() => go(page)} />
          ))}
        </SettingsGroup>
      ))}
      <Action outline danger icon={LogOut} title="Log out" style={{ minHeight: 50 }}
        onPress={() => setConfirmLogout(true)} />
      {confirmLogout && (
        <ConfirmationSheet
          title="Log out?"
          message="You’ll need to sign in again to access your account on this device."
          icon={LogOut}
          confirmLabel="Log out"
          onCancel={() => setConfirmLogout(false)}
          onConfirm={() => {
            setConfirmLogout(false);
            void auth.logout().catch(report);
          }}
        />
      )}
    </Page>
  );
}
