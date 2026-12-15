import React from "react";
import { View } from "react-native";
import {
  ArrowDownUp,
  Bell,
  BookOpen,
  Clock,
  CloudUpload,
  Database,
  FileText,
  Globe,
  HardDrive,
  HelpCircle,
  LogOut,
  Monitor,
  Palette,
  Shield,
  Trash2,
  UserRound,
  WifiOff,
} from "lucide-react-native";
import { confirm, Label, Page, report, Row } from "../ui";
import { auth, useWorkspace } from "../services/workspace";
import { Routes } from "../routes";
type Destination = Routes["Utility"]["page"];
export function Account({ go }: { go: (p: Destination) => void }) {
  const name = useWorkspace((s) => s.name);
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
        ["Storage", "Storage", HardDrive],
        ["Offline files", "Offline files", WifiOff],
        ["Trash", "Trash", Trash2],
        ["Upload queue", "Transfers", ArrowDownUp],
      ],
    },
    {
      title: "Preferences",
      items: [
        ["Appearance", "Settings", Palette],
        ["Notification preferences", "Notification preferences", Bell],
        ["Automatic backup", "Automatic backup", CloudUpload],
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
    <Page>
      <Label size={28} strong>
        Profile
      </Label>
      <Row
        title={name}
        detail="Local demo profile"
        icon={UserRound}
        onPress={() => go("Profile")}
      />
      {groups.map((g) => (
        <View key={g.title} style={{ gap: 5 }}>
          <Label size={18} strong>
            {g.title}
          </Label>
          {g.items.map(([label, page, icon]) => (
            <Row
              title={label}
              icon={icon}
              key={page}
              onPress={() => go(page)}
            />
          ))}
        </View>
      ))}
      <Row
        title="Replay onboarding"
        icon={Database}
        onPress={() => auth.logout().catch(report)}
      />
      <Row
        title="Log out"
        icon={LogOut}
        onPress={() =>
          confirm("Log out?", "Your demo files will stay on this device.", () =>
            auth.logout().catch(report),
          )
        }
      />
    </Page>
  );
}
