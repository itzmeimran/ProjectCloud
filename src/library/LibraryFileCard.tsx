import React, { useState } from "react";
import { View } from "react-native";
import { Ellipsis, Heart, Square, SquareCheck, Info, Users, Eye, Pencil, Layers } from "lucide-react-native";
import { GalleryThumbnail } from "../media/GalleryThumbnail";
import { manage } from "../services/library";
import { useWorkspace } from "../services/workspace";
import { Action, ButtonSurface, Label, layout, report, useColors } from "../ui";
import { FileCard } from "./FileCard";
import { FileIcon } from "./FileIcon";
import { formatSize, type Entry } from "./model";

function SharingStatus({ file }: { file: Entry }) {
  const c = useColors();
  const access = file.shareAccess;
  if (!access) return null;
  const received = file.shared === "with";
  const count = access.recipients;
  const role = access.permission === "editor" ? "Editor" : access.permission === "mixed" ? "Mixed access" : "Viewer";
  const Icon = role === "Editor" ? Pencil : role === "Viewer" ? Eye : Layers;
  const expiry = access.expires && new Date(access.expires);
  const context = received ? (access.inherited ? "Inherited" : "Direct")
    : count + (count === 1 ? " person" : " people");
  return (
    <View style={{ gap: 4 }}>
      <View style={[layout.row, { gap: 5, flexWrap: "wrap" }]}>
        <View style={[layout.row, { gap: 4, borderRadius: 8, paddingHorizontal: 7, paddingVertical: 3, backgroundColor: c.tint }]}>
          <Icon size={12} color={c.accent} />
          <Label size={11} strong>{role}</Label>
        </View>
        <Label size={11} muted>{context}</Label>
      </View>
      {!!expiry && <Label size={11} muted>{(received ? "Expires " : "Last expiry ") + expiry.toLocaleDateString()}</Label>}
    </View>
  );
}

export function LibraryFileCard({ file, choosing = false, selected = false, open, select, actions, notify, sharing, quickAction }: {
  file: Entry;
  choosing?: boolean;
  selected?: boolean;
  open: () => void;
  select?: () => void;
  actions: () => void;
  notify?: (message: string) => void;
  sharing?: () => void;
  quickAction?: React.ReactElement;
}) {
  const c = useColors();
  const owner = useWorkspace(s => s.mediaAccount);
  const [busy, setBusy] = useState(false);
  const icon = <FileIcon file={file} size={40} />;
  const Check = selected ? SquareCheck : Square;
  const kind = { image: "Photo", video: "Video", folder: "Folder", audio: "Audio", document: "Document", other: "File" }[file.kind];
  const detail = file.kind !== "folder" ? formatSize(file.size)
    : file.children == null ? "" : file.children + (file.children === 1 ? " item" : " items");

  function toggleFavorite() {
    if (busy) return;
    setBusy(true);
    manage({ type: "favorite", ids: [file.id] }, [file])
      .then(() => notify?.(file.favorite ? "Removed from favorites" : "Added to favorites"))
      .catch(report)
      .finally(() => setBusy(false));
  }

  return (
    <FileCard selected={choosing && selected}>
      <ButtonSurface accessibilityRole="button" accessibilityState={{ selected: choosing && selected }}
        onPress={open} onLongPress={select}
        style={[layout.row, { flex: 1, paddingVertical: 14, paddingLeft: 12, paddingRight: 6, gap: 10 }]}>
        <View style={{ width: 44, height: 44, borderRadius: 12, overflow: "hidden", alignItems: "center", justifyContent: "center" }}>
          {owner && file.shared !== "with" && (file.kind === "image" || file.kind === "video")
            ? <GalleryThumbnail owner={owner} square file={file} edge={128} icon={icon} allowVideoGeneration={false} />
            : icon}
        </View>
        <View style={{ flex: 1, gap: 4 }}>
          <Label strong size={14} lines={1}>{file.name}</Label>
          <Label muted size={12} lines={1}>{[kind, detail].filter(Boolean).join(" · ")}</Label>
          {sharing ? <SharingStatus file={file} /> : !!file.sharingSummary && <Label muted size={11} lines={1}>{file.sharingSummary}</Label>}
        </View>
        {choosing && <Check size={21} color={selected ? c.accent : c.muted} />}
      </ButtonSurface>
      {!choosing && <>
        {quickAction ?? (sharing ? <Action plain iconOnly icon={file.shared === "with" ? Info : Users}
          title={(file.shared === "with" ? "Sharing details for " : "Manage access to ") + file.name} onPress={sharing} /> :
        <ButtonSurface accessibilityRole="button"
          accessibilityLabel={file.favorite ? "Remove " + file.name + " from favorites" : "Add " + file.name + " to favorites"}
          accessibilityState={{ selected: file.favorite, disabled: busy }}
          disabled={busy} onPress={toggleFavorite} style={{ width: 44, height: 44, alignItems: "center", justifyContent: "center" }}>
          <Heart size={19} color={file.favorite ? c.danger : c.muted} fill={file.favorite ? c.danger : "none"} />
        </ButtonSurface>)}
        <Action plain iconOnly icon={Ellipsis} title={"Actions for " + file.name} onPress={actions} />
      </>}
    </FileCard>
  );
}
