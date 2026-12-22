import { ProfilePage } from "./ProfilePage";
import { useIsFocused } from "@react-navigation/native";
import React, { useMemo, useState } from "react";
import { StyleSheet, View } from "react-native";
import { Archive, ChevronRight, Copy, Ellipsis, FileText, Image, Music, Trash2, Video } from "lucide-react-native";
import { MediaRow } from "../library/MediaRow";
import { browseRows } from "../library/browseLayouts";
import { StorageCard } from "../library/Home";
import { Controls } from "../library/Controls";
import { activeFiles, Entry, formatSize, isPdf } from "../library/model";
import { invalidateLibrary, useLibraryPage } from "../services/library";
import type { Props } from "../routes";
import { Action, ButtonSurface, Label, layout, useColors } from "../ui";

const types = {
  Video: [Video, "#6955cd"], Archive: [Archive, "#6b7890"], Photo: [Image, "#147cac"],
  PDF: [FileText, "#bc516d"], Audio: [Music, "#a4640d"], Trash: [Trash2, "#557295"],
  Presentation: [FileText, "#ba6c28"], Spreadsheet: [FileText, "#28846d"],
  Document: [FileText, "#4179be"], Other: [FileText, "#707891"],
} as const;

function fileType(file: Entry): keyof typeof types {
  if (file.kind === "image") return "Photo";
  if (file.kind === "video") return "Video";
  if (file.kind === "audio") return "Audio";
  if (isPdf(file)) return "PDF";
  if (/\.(zip|rar|7z|tar|gz)$/i.test(file.name)) return "Archive";
  if (/\.(pptx?|odp|key)$/i.test(file.name)) return "Presentation";
  if (/\.(xlsx?|csv|ods)$/i.test(file.name)) return "Spreadsheet";
  return file.kind === "document" ? "Document" : "Other";
}

export function StorageScreen({ navigation, inventory, open }: {
  navigation: Props<"Utility">["navigation"];
  inventory?: { files: Entry[]; error?: string };
  open: (file: Entry) => void;
}) {
  const c = useColors();
  const [selected, setSelected] = useState<Entry>();
  const focused = useIsFocused();
  const largest = useLibraryPage({ scope: "uploads", ordering: "Size" }, focused, false, 5);
  const groups = useMemo(() => {
    const files = inventory?.files ?? [];
    const live = new Set(activeFiles(files));
    const totals = new Map<keyof typeof types, number>();
    for (const file of files) {
      if (file.kind === "folder") continue;
      const type = live.has(file) ? fileType(file) : "Trash";
      totals.set(type, (totals.get(type) ?? 0) + file.size);
    }
    return [...totals].sort((a, b) => b[1] - a[1]);
  }, [inventory?.files]);
  const sum = groups.reduce((total, [, bytes]) => total + bytes, 0);
  const panel = [styles.panel, { backgroundColor: c.card, borderColor: c.line }];
  const go = (page: Props<"Utility">["route"]["params"]["page"]) => navigation.push("Utility", { page });
  return (
    <ProfilePage title="Storage" navigation={navigation}>
        <StorageCard inventory={inventory?.error ? undefined : inventory?.files} loading={!inventory} />
        <View style={styles.section}>
          <Label size={18} strong>Storage breakdown</Label>
          <View style={[panel, styles.breakdown]}>
            {groups.map(([type, bytes]) => (
              <View key={type} style={{ gap: 4 }}>
                <View style={layout.row}>
                  <View style={{ flex: 1 }}><Label size={14}>{type}</Label></View>
                  <Label size={12} muted>{formatSize(bytes)}</Label>
                </View>
                <View style={[styles.track, { backgroundColor: c.line }]}>
                  <View style={{ height: "100%", borderRadius: 4, backgroundColor: types[type][1],
                    width: sum ? `${bytes / sum * 100}%` : "0%", minWidth: bytes ? 2 : 0 }} />
                </View>
              </View>
            ))}
            {!groups.length && <Label muted>{inventory?.error ?? (inventory ? "No files in storage." : "Loading storage details…")}</Label>}
            {inventory?.error && <ButtonSurface onPress={invalidateLibrary}><Label strong>Retry</Label></ButtonSurface>}
          </View>
        </View>
        <View style={styles.section}>
          <Label size={18} strong>Free up space</Label>
          <View>
            {(["Duplicates", "Trash"] as const).map((page, index) => {
              const Icon = index ? Trash2 : Copy;
              return <ButtonSurface key={page} onPress={() => go(page)} style={[styles.row, { borderColor: c.line, borderTopWidth: index ? 1 : 0 }]}>
                <View style={[styles.icon, { backgroundColor: c.tint }]}><Icon size={18} color={c.accent} /></View>
                <View style={{ flex: 1 }}><Label strong size={13}>Review {page.toLowerCase()}</Label></View>
                <ChevronRight size={17} color={c.muted} />
              </ButtonSurface>;
            })}
          </View>
        </View>
        <View style={styles.section}>
          <Label size={18} strong>Largest files</Label>
          <View style={panel}>
            {browseRows(largest.entries.slice(0, 5), 3).map((row, index) => {
              const file = row.items[0];
              if (row.media) return (
                <View key={file.id} style={{ padding: 8 }}>
                  <MediaRow items={row.items} columns={3} open={open} longPress={setSelected}
                    caption={item => (
                      <View>
                        <Label strong size={12} lines={1}>{item.name}</Label>
                        <View style={[layout.row, { gap: 0, justifyContent: "space-between" }]}>
                          <Label size={11} muted>{formatSize(item.size)}</Label>
                          <Action small plain iconOnly title={"Actions for " + item.name} icon={Ellipsis} onPress={() => setSelected(item)} />
                        </View>
                      </View>
                    )} />
                </View>
              );
              const type = fileType(file);
              const [Icon, color] = types[type];
              return <View key={file.id} style={[styles.row, { borderColor: c.line, borderTopWidth: index ? 1 : 0 }]}>
                <ButtonSurface onPress={() => open(file)} style={[layout.row, { flex: 1 }]}>
                  <View style={[styles.icon, { backgroundColor: color + "20" }]}><Icon size={18} color={c.card === "#ffffff" ? color : c.ink} /></View>
                  <View style={{ flex: 1, gap: 3 }}>
                    <Label size={14} strong lines={1}>{file.name}</Label>
                    <Label size={11} muted>{type} · {formatSize(file.size)} · {new Date(file.modified).toLocaleDateString(undefined, { month: "short", day: "numeric" })}</Label>
                  </View>
                </ButtonSurface>
                <Action plain iconOnly title={"Actions for " + file.name} icon={Ellipsis} onPress={() => setSelected(file)} />
              </View>;
            })}
            {!largest.entries.length && <View style={styles.breakdown}>
              <Label muted>{largest.error || (largest.busy ? "Loading files…" : "No files in storage.")}</Label>
              {!!largest.error && <ButtonSurface onPress={largest.refresh}><Label strong>Retry</Label></ButtonSurface>}
            </View>}
          </View>
          <ButtonSurface onPress={() => go("Storage plans")} style={[panel, styles.compare]}>
            <Label size={15} strong>Compare storage plans</Label>
          </ButtonSurface>
        </View>
      {selected && <Controls initial="actions" ids={[selected.id]} items={[selected]} parent={selected.parent}
        close={() => setSelected(undefined)} done={() => setSelected(undefined)} transfers={() => go("Transfers")} />}
    </ProfilePage>
  );
}

const styles = StyleSheet.create({
  section: { marginTop: 12, gap: 10 },
  panel: { borderRadius: 15, borderWidth: 1, overflow: "hidden" },
  breakdown: { padding: 16, gap: 13 },
  track: { height: 6, borderRadius: 4, overflow: "hidden" },
  row: { paddingHorizontal: 10, paddingVertical: 8, minHeight: 60, flexDirection: "row", alignItems: "center", gap: 10 },
  icon: { width: 40, height: 40, borderRadius: 12, alignItems: "center", justifyContent: "center" },
  compare: { alignItems: "center", justifyContent: "center", minHeight: 44 },
});
