import React from "react";
import { StyleSheet, Text, View } from "react-native";
import { ArrowRight, ArrowUpDown, FolderPlus, Image as PhotoIcon, ScanLine, Search } from "lucide-react-native";
import { StorageCard } from "./StorageCard";
import { ButtonSurface, fonts, typeSize, Label, layout, useColors } from "../ui";
import { Entry, formatSize } from "./model";
import { useWorkspace } from "../services/workspace";
import { FileIcon } from "./FileIcon";
import { LatestUpload } from "./UploadQueue";
import { MediaRow } from "./MediaRow";
import { browseRows } from "./browseLayouts";
import { useHomeStorage } from "../services/library";

export type AddMode = "add" | "folder" | "gallery" | "scan";
interface Props {
  focused: boolean;
  recentFiles: Entry[];
  favoriteFiles: Entry[];
  recentUploads: Entry[];
  open: (f: Entry) => void;
  add: (m: AddMode) => void;
  search: () => void;
  storage: () => void;
  recent: () => void;
  favorites: () => void;
  uploads: () => void;
  transfers: () => void;
}
export function Home({
  focused,
  recentFiles,
  favoriteFiles,
  recentUploads,
  open,
  add,
  search,
  storage,
  recent,
  favorites,
  uploads,
  transfers,
}: Props) {
  const c = useColors(),
    name = useWorkspace((s) => s.name);
  const summary = useHomeStorage(focused);
  const h = new Date().getHours();
  function section(title: string, action?: () => void) {
    return (
      <View
        style={[layout.row, styles.sectionHeader]}
      >
        <View style={{ flex: 1 }}>
          <Label strong size={17}>
            {title}
          </Label>
        </View>
        {action && (
          <ButtonSurface accessibilityLabel={"View all " + title.toLowerCase()} onPress={action} style={styles.manage}>
            <Text style={{ color: c.accent, fontFamily: fonts.bold, fontSize: typeSize(12) }}>View all</Text>
            <ArrowRight size={14} color={c.accent} />
          </ButtonSurface>
        )}
      </View>
    );
  }
  function row(f: Entry) {
    return (
      <ButtonSurface
        key={f.id}
        accessibilityRole="button"
        onPress={() => open(f)}
        style={[
          layout.row,
          {
            padding: 12,
            backgroundColor: c.card,
            borderColor: c.line,
            borderWidth: 1,
            borderRadius: 12,
          },
        ]}
      >
        <FileIcon file={f} size={38} />
        <View style={{ flex: 1 }}>
          <Label strong size={14} lines={1}>
            {f.name}
          </Label>
          <Label size={12} muted>
            {f.kind === "folder" ? "Folder" : formatSize(f.size)}
          </Label>
        </View>
      </ButtonSurface>
    );
  }
  function preview(entries: Entry[]) {
    return browseRows(entries.slice(0, 3), 3).map(group =>
      group.media
        ? <MediaRow key={group.items[0].id} items={group.items} columns={3} open={open} />
        : row(group.items[0]),
    );
  }
  const quick = [
    { title: "Transfer", mode: "transfer", icon: ArrowUpDown },
    { title: "New folder", mode: "folder", icon: FolderPlus },
    { title: "Scan", mode: "scan", icon: ScanLine },
    { title: "Add photos", mode: "gallery", icon: PhotoIcon },
  ] as const;
  return (
    <View style={styles.home}>
      <Label strong size={26}>
        {h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening"},{" "}
        {name.split(" ")[0]}.
      </Label>
      <ButtonSurface accessibilityRole="button" accessibilityLabel="Search files and folders" onPress={search} style={[layout.row, styles.search, { backgroundColor: c.card, borderColor: c.line }]}>
        <Search size={17} color={c.muted} />
        <Label size={13} muted>Search files and folders</Label>
      </ButtonSurface>
      <StorageCard storage={storage} totals={summary.totals} loading={summary.loading} />
      {section("Quick actions")}
      <View style={styles.quickRow}>
        {quick.map(({ title, mode, icon: Icon }) => (
          <ButtonSurface key={mode} onPress={mode === "transfer" ? transfers : () => add(mode)} style={styles.quickAction}>
            <View style={[styles.tile, { backgroundColor: mode === "transfer" ? c.tint : c.card, borderColor: mode === "transfer" ? c.tint : c.line }]}>
              <Icon size={20} strokeWidth={1.7} color={mode === "transfer" ? c.accent : c.muted} />
            </View>
            <Label center size={11} strong>{title}</Label>
          </ButtonSurface>
        ))}
      </View>
      {focused && <LatestUpload open={transfers} />}
      {section("Recently opened", recent)}
      {preview(recentFiles)}
      {favoriteFiles.length > 0 && (
        <>
          {section("Favorites", favorites)}
          {preview(favoriteFiles)}
        </>
      )}
      {section("Recent uploads", uploads)}
      {preview(recentUploads)}
    </View>
  );
}

const styles = StyleSheet.create({
  home: { gap: 12, paddingTop: 3 },
  sectionHeader: { marginTop: 12, minHeight: 24 },
  search: { minHeight: 42, paddingHorizontal: 14, borderWidth: 1, borderRadius: 11 },
  quickRow: { flexDirection: "row", gap: 4 },
  quickAction: { flex: 1, alignItems: "center", gap: 6 },
  tile: { width: 43, height: 43, borderRadius: 12, borderWidth: 1, justifyContent: "center", alignItems: "center" },
  manage: { minHeight: 30, flexDirection: "row", alignItems: "center", gap: 5 },
});
