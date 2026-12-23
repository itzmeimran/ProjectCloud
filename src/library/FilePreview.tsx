import {Match} from "./SearchTools";
import React from "react";
import { View } from "react-native";
import { Files } from "lucide-react-native";
import { GalleryThumbnail } from "../media/GalleryThumbnail";
import { useWorkspace } from "../services/workspace";
import { Label, layout, useColors } from "../ui";
import { FileIcon } from "./FileIcon";
import { formatSize, type Entry } from "./model";

const kinds = { image: "Photo", video: "Video", folder: "Folder", audio: "Audio", document: "Document", other: "File" };

export function FilePreview({ file, large = false, children }: {
  file: Entry;
  large?: boolean;
  children?: React.ReactNode;
}) {
  const owner = useWorkspace(s => s.mediaAccount);
  const size = large ? 54 : 44;
  const icon = <FileIcon file={file} size={size - 4} />;
  const detail = file.previewOnly && !file.size ? "" : file.kind !== "folder" ? formatSize(file.size)
    : file.children == null ? "" : file.children + (file.children === 1 ? " item" : " items");
  return <>
    <View style={{ width: size, height: size, borderRadius: 12, overflow: "hidden", alignItems: "center", justifyContent: "center" }}>
      {owner && file.shared !== "with" && (file.kind === "image" || file.kind === "video")
        ? <GalleryThumbnail owner={owner} square file={file} edge={128} icon={icon} allowVideoGeneration={false} />
        : icon}
    </View>
    <View style={{ flex: 1, gap: 4 }}>
      <Label strong size={large ? 16 : 14} lines={large ? 2 : 1}><Match name={file.name}/></Label>
      <Label muted size={large ? 13 : 12} lines={1}>{[kinds[file.kind], detail, large && file.shared === "with" && "Shared with you"].filter(Boolean).join(" · ")}</Label>
      {children}
    </View>
  </>;
}

export function SelectionPreview({ files }: { files: Entry[] }) {
  const c = useColors();
  if (files.length === 1) return <View style={layout.row}><FilePreview file={files[0]} large /></View>;
  const folders = files.filter(file => file.kind === "folder").length;
  const count = files.length - folders;
  const summary = [
    folders && (folders === 1 ? "1 folder" : folders + " folders"),
    count && (count === 1 ? "1 file" : count + " files"),
    !folders && formatSize(files.reduce((sum, file) => sum + file.size, 0)),
  ].filter(Boolean).join(" · ");
  return (
    <View style={layout.row}>
      <View style={{ width: 52, height: 52, borderRadius: 15, alignItems: "center", justifyContent: "center", backgroundColor: c.tint }}>
        <Files size={24} color={c.accent} />
      </View>
      <View style={{ flex: 1, gap: 4 }}>
        <Label strong size={16}>{files.length} selected</Label>
        <Label muted size={13}>{summary}</Label>
      </View>
    </View>
  );
}
