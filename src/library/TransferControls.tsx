import React from "react";
import { Text, View, type StyleProp, type ViewStyle } from "react-native";
import { Activity, AlertCircle, ArrowUpDown, CircleCheck, CloudUpload, Download,
  FilePlus2, FolderDown, Pause, Play, Upload, X } from "lucide-react-native";
import { AnimatedEmptyState } from "../AnimatedEmptyState";
import { Action, ButtonSurface, fonts, layout, typeSize, useColors } from "../ui";
import type { Transfer } from "../services/workspace";

const tabs = {
  Active: { icon: Activity, illustration: ArrowUpDown, title: "No active transfers",
    detail: "Uploads and downloads appear here while they’re in progress." },
  Uploaded: { icon: Upload, illustration: CloudUpload, title: "No uploads yet",
    detail: "Files you upload to ProjectCloud will appear here." },
  Downloaded: { icon: Download, illustration: FolderDown, title: "No downloads yet",
    detail: "Files you download to this device will appear here." },
  Failed: { icon: AlertCircle, illustration: CircleCheck, title: "No failed transfers",
    detail: "Failed or cancelled transfers will appear here." },
};
export type TransferTab = keyof typeof tabs;

export function TransferTabs({ selected, onChange }: {
  selected: TransferTab;
  onChange: (tab: TransferTab) => void;
}) {
  const c = useColors();
  return (
    <View style={{ flexDirection: "row", backgroundColor: c.card, borderColor: c.line,
      borderWidth: 1, padding: 4, borderRadius: 16 }}>
      {(Object.keys(tabs) as TransferTab[]).map(tab => {
        const Icon = tabs[tab].icon;
        const active = selected === tab;
        const color = active ? c.accent : c.muted;
        return (
          <ButtonSurface key={tab} onPress={() => onChange(tab)} accessibilityLabel={tab}
            accessibilityRole="tab" accessibilityState={{ selected: active }}
            style={{ flex: 1, minHeight: 56, gap: 5, paddingVertical: 6, paddingHorizontal: 2,
              alignItems: "center", justifyContent: "center", borderRadius: 12,
              backgroundColor: active ? c.tint : "transparent" }}>
            <Icon size={18} color={color} strokeWidth={active ? 2.2 : 1.8} />
            <Text numberOfLines={1} adjustsFontSizeToFit style={{ color, fontFamily: active ? fonts.bold : fonts.medium,
              fontSize: typeSize(12), maxWidth: "100%", includeFontPadding: false }}>{tab}</Text>
          </ButtonSurface>
        );
      })}
    </View>
  );
}

export function EmptyTransfers({ tab, choose }: { tab: TransferTab; choose: () => void }) {
  const { illustration, title, detail } = tabs[tab];
  return (
    <AnimatedEmptyState icon={illustration} title={title} detail={detail}>
      {(tab === "Active" || tab === "Uploaded") && (
        <Action primary icon={FilePlus2} title="Choose files" onPress={choose} />
      )}
    </AnimatedEmptyState>
  );
}

export function TransferCard({ children, style }: { children: React.ReactNode; style?: StyleProp<ViewStyle> }) {
  const c = useColors();
  return <View style={[{ padding: 14, gap: 12, borderRadius: 16, borderWidth: 1,
    backgroundColor: c.card, borderColor: c.line }, style]}>{children}</View>;
}

export function TransferActions({ job, disabled, onToggle, onCancel }: {
  job: Transfer;
  disabled: boolean;
  onToggle: () => void;
  onCancel: () => void;
}) {
  if (job.verifying || (job.status !== "Running" && job.status !== "Paused")) return null;
  const paused = job.status === "Paused";
  if (job.direction === "Download") return (
    <View style={[layout.row, { flexWrap: "wrap", gap: 8 }]}>
      <Action small outline icon={paused ? Play : Pause} title={paused ? "Resume" : "Pause"}
        disabled={disabled} onPress={onToggle} />
      <Action small plain danger icon={X} title="Cancel" disabled={disabled} onPress={onCancel} />
    </View>
  );
  return (
    <View style={{ flexDirection: "row", alignItems: "center" }}>
      <Action iconOnly icon={paused ? Play : Pause} title={(paused ? "Resume " : "Pause ") + job.file.name}
        disabled={disabled} onPress={onToggle} />
      <Action plain danger iconOnly icon={X} title={"Cancel " + job.file.name} disabled={disabled} onPress={onCancel} />
    </View>
  );
}
