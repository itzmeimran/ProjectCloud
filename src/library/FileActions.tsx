import React from "react";
import { View } from "react-native";
import {
  Copy, Download, Ellipsis, ExternalLink, EyeOff, FileArchive, FolderInput, Heart,
  Info,  RotateCw, Share2, Trash2, type LucideIcon,
} from "lucide-react-native";
import { ButtonSurface, Label, MenuItem, useColors } from "../ui";
import { Organize } from "./Organize";
import { FolderStyle } from "./FileTools";
import { nativeMedia } from "../media/native";
import { useLocalOriginal } from "../media/useLocalOriginal";
import type { Entry } from "./model";
import { useFavoriteState } from "./favoriteSelection";
import { api } from "../services/supabase";
import { passwordStatus } from "../services/sharing";
import { useWorkspace } from "../services/workspace";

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

export function FileActions({ files, done, busy, navigate, download, favorite, remove, hide, rotate, run }: {
  done: () => void;
  files: Entry[];
  busy: boolean;
  navigate: (mode: "move" | "copy" | "info" | "share" | "access" | "rename") => void;
  download: (zip: boolean) => void;
  favorite: () => void;
  remove: () => void;
  hide: () => void;
  rotate?: () => void;
  run: (task: () => Promise<void>) => void;
}) {
  const [expanded, setExpanded] = React.useState(false);
  const c = useColors();
  const first = files[0];
  const single = files.length === 1;
  const owned = files.every(file => file.shared !== "with");
  const account = useWorkspace(s => s.mediaAccount);
  const ids = JSON.stringify(files.filter(file => file.shared === "with").map(file => file.id));
  const [allowed, setAllowed] = React.useState<string>();
  React.useEffect(() => {
    if (owned || !account) return;
    let active = true;
    const resources = JSON.parse(ids) as string[];
    void Promise.all([
      api.from("cloud_single_views").select("item_id").eq("recipient_id", account).in("item_id", resources).limit(1),
      passwordStatus(resources),
    ]).then(([{ data, error }, passwords]) => {
      if (active && !error && !data.length && !passwords.length) setAllowed(ids);
    }).catch(() => { /* Keep export actions hidden until verified. */ });
    return () => { active = false; };
  }, [ids, account, owned]);
  const canExport = owned || allowed === ids;
  const folder = first.kind === "folder";
  const firstStarred = useFavoriteState(first);
  const starred = single ? firstStarred : files.every(file => file.favorite);
  const local = useLocalOriginal(single && owned && !folder ? first : undefined);
  const uri = local?.uri;
  const external = nativeMedia && uri && /^(file|content):/.test(uri) && !uri.includes(".privateMedia/");
  const shortcuts: Shortcut[] = [];
  if (single) shortcuts.push({
    title: owned ? "Share" : "Access", label: owned ? "Share and manage access" : "View your permissions",
    icon: owned ? Share2 : Info, press: () => navigate(owned ? "share" : "access"),
  });
  if (canExport) shortcuts.push({ title: "Download", icon: Download, label: owned ? "Download for offline use" : "Download", press: () => download(false) });
  if (canExport && (!single || folder)) shortcuts.push({ title: "Save ZIP", icon: FileArchive, press: () => download(true) });
  if (owned) {
    shortcuts.push({ title: starred ? "Favorited" : "Favorite", label: starred ? "Remove from favorites" : "Add to favorites",
      icon: Heart, filled: starred, press: favorite });
    if (single && !folder) shortcuts.push({ title: "Info", icon: Info, press: () => navigate("info") });
  }
  return (
    <View style={{ opacity: busy ? 0.6 : 1 }} pointerEvents={busy ? "none" : "auto"}>
      <View style={{ paddingVertical: 10 }}>
        <ActionShortcuts items={shortcuts} disabled={busy} />
      </View>
      {owned && <Organize files={files} done={done} />}
      {owned && <MenuItem icon={FolderInput} title="Move to folder" onPress={() => navigate("move")} />}
      {canExport && (owned || (single && !folder)) &&
        <MenuItem icon={Copy} title={owned ? "Copy to folder" : "Save an independent copy"} onPress={() => navigate("copy")} />}
      {single && (owned || rotate || external) && (
        <MenuItem title="More options" icon={Ellipsis} expanded={expanded}
          onPress={() => setExpanded(value => !value)} />
      )}
      {single && expanded && (
        <View style={{ backgroundColor: c.tint, borderRadius: 14, padding: 4, marginBottom: 6 }}>
          {owned && folder && <MenuItem title="Folder information" icon={Info} onPress={() => navigate("info")} />}
          {rotate && <MenuItem title="Rotate photo" icon={RotateCw} onPress={rotate} />}
          {external && <MenuItem title="Open in another app" icon={ExternalLink}
            onPress={() => run(() => nativeMedia!.openExternal(uri, first.name.split(".").pop() ?? ""))} />}
          {owned && folder && <FolderStyle file={first} />}
          {owned && <Organize files={files} done={done} extras />}
        </View>
      )}
      {owned ? <MenuItem divider danger title="Move to Trash" icon={Trash2} onPress={remove} />
        : single ? <MenuItem divider danger title="Hide from Shared" icon={EyeOff} onPress={hide} />
        : <Label muted size={13}>Open a shared item individually to review its access or hide it.</Label>}
    </View>
  );
}
