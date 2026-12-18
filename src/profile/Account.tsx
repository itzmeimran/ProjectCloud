import { Avatar } from "./Avatar";
import { AccountDialog } from "./AccountDialog";
import React from "react";
import { View, } from "react-native";
import {
  Pencil,
  ArrowUpDown,
  Bell,
  BookOpen,
  Clock,
  CloudUpload,
  Cloud,
  FileText,
  Globe,
  HardDrive,
  HelpCircle,
  LogOut,
  Monitor,
  Sun,
  Shield,
  Trash2,
  UserRound,
  WifiOff,
} from "lucide-react-native";
import { ButtonSurface,
  layout,
  confirm,
  Label,
  Page,
  report,
  Row,
  useColors,
} from "../ui";
import { auth, useWorkspace } from "../services/workspace";
import { Routes } from "../routes";
type Destination = Routes["Utility"]["page"];
export function Account({ go }: { go: (p: Destination) => void }) {
  const [edit, setEdit] = React.useState(false);
  const c = useColors();
  const email = useWorkspace((s) => s.email ?? "");
  const name = useWorkspace((s) => s.name);
  const avatar = useWorkspace(s => s.avatar);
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
        ["Transfer", "Transfers", ArrowUpDown],
      ],
    },
    {
      title: "Preferences",
      items: [
        ["Appearance", "Settings", Sun],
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
    <Page transparent gap={14} bottom={80}>
      <Label size={28} strong>
        Profile
      </Label>
      <ButtonSurface
        accessibilityLabel="Edit profile"
        accessibilityRole="button"
        onPress={() => setEdit(true)}
        style={[
          layout.row,
          layout.card,
          {
            minHeight: 78,
            gap: 8,
            paddingHorizontal: 16,
            borderWidth: 1,
            borderColor: c.line,
            backgroundColor: c.card,
          },
        ]}
      >
        <Avatar name={name} uri={avatar} />
        <View style={{ flex: 1 }}>
          <Label strong lines={1}>
            {name}
          </Label>
          <Label muted size={12} lines={1}>
            {email}
          </Label>
        </View>
        <Pencil color={c.muted} size={18} />
      </ButtonSurface>
      {edit && (
        <AccountDialog mode="Edit profile" close={() => setEdit(false)} />
      )}
      {groups.map((g) => (
        <View key={g.title} style={{ gap: 12, marginTop: 12 }}>
          <Label size={18} strong>
            {g.title}
          </Label>
          <View
            style={{
              borderWidth: 1,
              borderColor: c.line,
              backgroundColor: c.line,
              gap: 1,
              borderRadius: 14,
              overflow: "hidden",
            }}
          >
            {g.items.map(([label, page, icon]) => (
              <Row
                grouped
                title={label}
                icon={icon}
                key={page}
                onPress={() => go(page)}
              />
            ))}
            {g.title === "Support" && (
              <>
                {" "}
                <Row
                  grouped
                  title="Replay onboarding"
                  icon={Cloud}
                  onPress={() => confirm("Replay onboarding?", "This will sign you out on this device.", () => auth.logout().catch(report))}
                />
                <Row
                  grouped
                  title="Log out"
                  icon={LogOut}
                  onPress={() =>
                    confirm(
                      "Log out?",
                      "End the session on this device?",
                      () => auth.logout().catch(report),
                    )
                  }
                />
              </>
            )}{" "}
          </View>
        </View>
      ))}
    </Page>
  );
}
