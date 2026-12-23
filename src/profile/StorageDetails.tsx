import React, { useState } from "react";
import { View } from "react-native";
import { ChevronDown, ChevronUp, Copy, Ellipsis, Trash2 } from "lucide-react-native";
import { FileIcon, fileTypeStyles } from "../library/FileIcon";
import { fileType } from "../library/fileFormat";
import { formatSize, type Entry } from "../library/model";
import { typeLabels, type storageInsights } from "../library/storageInsights";
import { GalleryThumbnail } from "../media/GalleryThumbnail";
import { useWorkspace } from "../services/workspace";
import { Action, ButtonSurface, Label, layout, useColors } from "../ui";
import { SettingsGroup, SettingsRow } from "./SettingsGroup";

type Insights = ReturnType<typeof storageInsights>;
const fileCount = (n: number) => n + (n === 1 ? " file" : " files");

function UsageRow({ group, total }: { group: Insights["groups"][number]; total: number }) {
  const c = useColors();
  const { type, count, size } = group;
  const [Icon, color] = type === "Trash" ? [Trash2, c.muted] : fileTypeStyles[type];
  return (
    <View style={[layout.row, { gap: 14, paddingHorizontal: 16, paddingVertical: 12 }]}>
      <View style={{ backgroundColor: color + "18", borderRadius: 11, width: 34, height: 34,
        alignItems: "center", justifyContent: "center" }}>
        <Icon color={color} size={18} strokeWidth={1.8} />
      </View>
      <View style={{ flex: 1, gap: 7 }}>
        <View style={[layout.row, { flexWrap: "wrap", gap: 4 }]}>
          <Label strong size={14}>{typeLabels[type]}</Label>
          <Label muted size={12}>· {count}</Label>
          <View style={{ flex: 1 }} />
          <Label strong size={13}>{formatSize(size)}</Label>
        </View>
        <View style={{ height: 5, borderRadius: 3, backgroundColor: c.line }}>
          <View style={{ height: 5, borderRadius: 3, backgroundColor: color,
            width: `${total ? size / total * 100 : 0}%`, minWidth: size ? 2 : 0 }} />
        </View>
      </View>
    </View>
  );
}

export function StorageBreakdown({ insights }: { insights: Insights }) {
  const [expanded, setExpanded] = useState(false);
  const { groups, total } = insights;
  const top = groups[0];
  const percent = total ? Math.round(top.size / total * 100) : 0;
  const count = groups.reduce((sum, group) => sum + group.count, 0);
  return (
    <SettingsGroup title="Storage breakdown">
      {total > 0 && (
        <View style={{ paddingHorizontal: 16, paddingVertical: 13 }}>
          <Label strong size={15}>{typeLabels[top.type]} · {percent}% of stored bytes</Label>
          <Label muted size={12}>{fileCount(count)} in total, including Trash</Label>
        </View>
      )}
      {(expanded ? groups : groups.slice(0, 3)).map(group => (
        <UsageRow key={group.type} group={group} total={total} />
      ))}
      {groups.length > 3 && (
        <Action plain small icon={expanded ? ChevronUp : ChevronDown} iconPosition="end"
          title={expanded ? "Show less" : `Show all ${groups.length} categories`} onPress={() => setExpanded(!expanded)} />
      )}
    </SettingsGroup>
  );
}

export function CleanupSuggestions({ insights, open }: {
  insights?: Insights;
  open: (page: "Duplicates" | "Trash") => void;
}) {
  const copies = insights?.duplicates;
  const trash = insights?.trash;
  return (
    <SettingsGroup title="Cleanup suggestions">
      <SettingsRow icon={Copy} title="Possible duplicates" onPress={() => open("Duplicates")}
        detail={!copies ? "Review files with matching names and sizes." : copies.count
          ? `${fileCount(copies.count)} · ${formatSize(copies.size)} with matching names and sizes`
          : "No matching files found"} />
      <SettingsRow icon={Trash2} title="Review Trash" onPress={() => open("Trash")}
        detail={!insights ? "Check items before removal." : trash
          ? `${fileCount(trash.count)} · ${formatSize(trash.size)} in Trash` : "No files in Trash"} />
    </SettingsGroup>
  );
}

export function StorageFileRow({ file, open, actions }: {
  file: Entry;
  open: (file: Entry) => void;
  actions: (file: Entry) => void;
}) {
  const account = useWorkspace(s => s.mediaAccount);
  const c = useColors();
  return (
    <View style={[layout.row, { gap: 6, paddingLeft: 14, paddingRight: 6, paddingVertical: 7 }]}>
      <ButtonSurface style={[layout.row, { flex: 1, minHeight: 44 }]}
        onPress={() => open(file)} onLongPress={() => actions(file)}>
        <View style={{ width: 38, height: 38, alignItems: "center", justifyContent: "center",
          borderRadius: 10, overflow: "hidden", backgroundColor: c.tint }}>
          {account && (file.kind === "image" || file.kind === "video")
            ? <GalleryThumbnail owner={account} file={file} square edge={128} allowVideoGeneration={false}
                icon={<FileIcon file={file} size={32} />} />
            : <FileIcon file={file} size={32} />}
        </View>
        <View style={{ flex: 1, gap: 3 }}>
          <Label strong size={14} lines={1}>{file.name}</Label>
          <Label muted size={12}>{formatSize(file.size)} · {fileType(file)} · {new Date(file.modified).toLocaleDateString(undefined, { month: "short", day: "numeric" })}</Label>
        </View>
      </ButtonSurface>
      <Action plain iconOnly icon={Ellipsis} title={"Actions for " + file.name} onPress={() => actions(file)} />
    </View>
  );
}
