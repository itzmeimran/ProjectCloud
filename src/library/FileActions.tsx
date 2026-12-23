import React from "react";
import { View } from "react-native";
import {
  Check, Copy, Download, ExternalLink, EyeOff, FileArchive, FolderInput, Heart,
  Info, PenLine, RotateCw, Share2, Trash2, type LucideIcon,
} from "lucide-react-native";
import { ButtonSurface, Label, MenuItem, useColors } from "../ui";
import { SettingsGroup, SettingsRow } from "../profile/SettingsGroup";
import { nativeMedia } from "../media/native";
import { useLocalOriginal } from "../media/useLocalOriginal";
import type { Entry } from "./model";
import { useFavoriteState } from "./favoriteSelection";

type Shortcut = {
  title: string;
  label?: string;
  icon: LucideIcon;
  filled?: boolean;
  press: () => void;
};

export function ActionShortcuts({ items, disabled }: { items: Shortcut[]; disabled: boolean }) {
  const c = useColors();
  return (
    <View style={{ flexDirection: "row", justifyContent: "center", flexWrap: "wrap", gap: 4 }}>
      {items.map(({ title, label, icon: Icon, filled, press }) => (
        <ButtonSurface key={title} accessibilityLabel={label ?? title} disabled={disabled}
          accessibilityState={{ disabled, selected: filled }} onPress={press}
          style={{ flexGrow: 1, flexBasis: 70, maxWidth: 120, alignItems: "center", gap: 7, paddingVertical: 4 }}>
          <View style={{ width: 46, height: 46, alignItems: "center", justifyContent: "center",
            borderRadius: 16, backgroundColor: filled ? c.danger + "16" : c.tint }}>
            <Icon size={21} strokeWidth={1.8} color={filled ? c.danger : c.accent} fill={filled ? c.danger : "none"} />
          </View>
          <Label center size={12} strong>{title}</Label>
        </ButtonSurface>
      ))}
    </View>
  );
}

export function FileActions({ files, busy, navigate, download, favorite, remove, hide, rotate, select, run }: {
  files: Entry[];
  busy: boolean;
  navigate: (mode: "move" | "copy" | "info" | "share" | "rename") => void;
  download: (zip: boolean) => void;
  favorite: () => void;
  remove: () => void;
  hide: () => void;
  rotate?: () => void;
  select?: () => void;
  run: (task: () => Promise<void>) => void;
}) {
  const first = files[0];
  const single = files.length === 1;
  const owned = files.every(file => file.shared !== "with");
  const folder = first.kind === "folder";
  const firstStarred = useFavoriteState(first);
  const starred = single ? firstStarred : files.every(file => file.favorite);
  const local = useLocalOriginal(single && owned && !folder ? first : undefined);
  const uri = local?.uri;
  const external = nativeMedia && uri && /^(file|content):/.test(uri) && !uri.includes(".privateMedia/");
  const shortcuts: Shortcut[] = [];
  if (single) shortcuts.push({
    title: owned ? "Share" : "Access", label: owned ? "Share and manage access" : "View sharing details",
    icon: owned ? Share2 : Info, press: () => navigate("share"),
  });
  shortcuts.push({ title: "Download", icon: Download, label: owned ? "Download for offline use" : "Download", press: () => download(false) });
  if (!single || folder) shortcuts.push({ title: "Save ZIP", icon: FileArchive, press: () => download(true) });
  if (owned) {
    shortcuts.push({ title: starred ? "Favorited" : "Favorite", label: starred ? "Remove from favorites" : "Add to favorites",
      icon: Heart, filled: starred, press: favorite });
    if (single && !folder) shortcuts.push({ title: "Info", icon: Info, press: () => navigate("info") });
  }
  return (
    <View style={{ gap: 18, paddingTop: 12, opacity: busy ? 0.6 : 1 }} pointerEvents={busy ? "none" : "auto"}>
      <ActionShortcuts items={shortcuts} disabled={busy} />
      {(owned || (single && !folder)) && (
        <SettingsGroup title="Organize">
          {owned && single && <SettingsRow icon={PenLine} title="Rename" onPress={() => navigate("rename")} />}
          {owned && <SettingsRow icon={FolderInput} title="Move to folder" onPress={() => navigate("move")} />}
          <SettingsRow icon={Copy} title={owned ? "Copy to folder" : "Save an independent copy"} onPress={() => navigate("copy")} />
        </SettingsGroup>
      )}
      {single && (rotate || external || select || (owned && folder)) && (
        <SettingsGroup title="More options">
          {owned && folder && <SettingsRow title="Folder information" icon={Info} onPress={() => navigate("info")} />}
          {rotate && <SettingsRow title="Rotate photo" icon={RotateCw} onPress={rotate} />}
          {external && <SettingsRow title="Open in another app" icon={ExternalLink}
            onPress={() => run(() => nativeMedia!.openExternal(uri, first.name.split(".").pop() ?? ""))} />}
          {select && <SettingsRow title="Select item" icon={Check} onPress={select} />}
        </SettingsGroup>
      )}
      {owned ? <MenuItem divider danger title="Move to Trash" icon={Trash2} onPress={remove} />
        : single ? <MenuItem divider danger title="Hide from Shared" icon={EyeOff} onPress={hide} />
        : <Label muted size={13}>Open a shared item individually to review its access or hide it.</Label>}
    </View>
  );
}
