import React from "react";
import { StyleSheet, Text, View } from "react-native";
import { Bell, BellDot, CircleAlert, CloudDownload, CloudUpload, HardDrive, MailCheck, Share2 } from "lucide-react-native";
import { activityDescription, type Activity } from "../services/activity";
import { Action, ButtonSurface, fonts, Label, layout, typeSize, useColors } from "../ui";

const icons = {
  upload: CloudUpload, download: CloudDownload, failure: CircleAlert,
  storage: HardDrive, sharing: Share2, notice: Bell,
};
const clock = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" });

export function NotificationToolbar({ unreadOnly, select, count, markAll, busy }: {
  unreadOnly: boolean;
  select: (unread: boolean) => void;
  count: number;
  markAll?: () => void;
  busy: boolean;
}) {
  return (
    <View style={[layout.row, { flexWrap: "wrap", gap: 6 }]}>
      <Action small plain={unreadOnly} selected={!unreadOnly} accessibilityRole="tab"
        icon={Bell} title="All" onPress={() => select(false)} />
      <Action small plain={!unreadOnly} selected={unreadOnly} accessibilityRole="tab"
        icon={BellDot} title={count ? `Unread (${count})` : "Unread"} onPress={() => select(true)} />
      {markAll && <Action small plain icon={MailCheck} title="Mark all read" style={{ marginLeft: "auto" }}
        disabled={busy} onPress={markAll} />}
    </View>
  );
}

export function NotificationRow({ item, first, last, markRead }: {
  item: Activity;
  first: boolean;
  last: boolean;
  markRead?: () => void;
}) {
  const c = useColors();
  const { kind, title, detail } = activityDescription(item.text);
  const Icon = icons[kind];
  const color = kind === "failure" ? c.danger : item.read ? c.muted : c.accent;
  const time = clock.format(item.createdAt);
  return (
    <View style={{ backgroundColor: c.card, overflow: "hidden", borderColor: c.line,
      borderLeftWidth: 1, borderRightWidth: 1, borderTopWidth: first ? 1 : 0, borderBottomWidth: last ? 1 : 0,
      borderTopLeftRadius: first ? 16 : 0, borderTopRightRadius: first ? 16 : 0,
      borderBottomLeftRadius: last ? 16 : 0, borderBottomRightRadius: last ? 16 : 0 }}>
      {!first && <View style={{ marginLeft: 64, backgroundColor: c.line, height: StyleSheet.hairlineWidth }} />}
      <ButtonSurface accessible accessibilityRole={markRead ? "button" : "text"}
        accessibilityLabel={`${item.read ? "Read" : "Unread"}, ${title}, ${detail}, ${time}`}
        accessibilityHint={markRead ? "Mark as read" : undefined}
        disabled={!markRead} onPress={markRead} style={[layout.row, { padding: 14, alignItems: "flex-start" }]}>
        <View style={{ width: 38, height: 38, borderRadius: 12, alignItems: "center", justifyContent: "center",
          backgroundColor: color + "15" }}>
          <Icon size={20} color={color} strokeWidth={1.8} />
        </View>
        <View style={{ flex: 1, gap: 4 }}>
          <View style={[layout.row, { gap: 6 }]}>
            <Text style={{ flex: 1, color: c.ink, fontFamily: item.read ? fonts.medium : fonts.bold,
              fontSize: typeSize(15) }}>{title}</Text>
            <Label muted size={11}>{time}</Label>
            {!item.read && <View style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: c.accent }} />}
          </View>
          <Label muted size={13}>{detail}</Label>
        </View>
      </ButtonSurface>
    </View>
  );
}
