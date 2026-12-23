import React, { useContext } from "react";
import { View } from "react-native";
import { CalendarDays, Clock3, Folder, Frame, HardDrive, Scan, UserRound, Video, type LucideIcon } from "lucide-react-native";
import { MediaMetadata } from "../media/MediaMetadata";
import { clock } from "../media/videoTime";
import { Label, layout, useColors } from "../ui";
import type { Entry } from "./model";

function date(value?: number) {
  return value && Number.isFinite(value) ? new Date(value).toLocaleString(undefined, {
    month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit",
  }) : undefined;
}

export function MediaDetails({ file, path }: { file: Entry; path: { id: string; name: string }[] }) {
  const c = useColors();
  const { width, height, duration, fps } = useContext(MediaMetadata);
  const video = file.kind === "video";
  const extension = file.name.match(/\.([a-z0-9]{2,8})$/i)?.[1];
  const format = extension?.toUpperCase() ?? file.mime?.split("/")[1]?.toUpperCase();
  const folder = path.filter(item => item.id !== file.id).map(item => item.name).join(" / ");
  function row(Icon: LucideIcon, title: string, value?: string) {
    if (!value) return null;
    return (
      <View style={[layout.row, { paddingVertical: 9, gap: 12 }]}>
        <Icon size={17} color={c.muted} />
        <Label size={13} muted>{title}</Label>
        <View style={{ flex: 1, alignItems: "flex-end" }}><Label size={13} strong>{value}</Label></View>
      </View>
    );
  }
  return (
    <View style={{ gap: 10, paddingBottom: 8 }}>
      <View style={{ backgroundColor: c.bg, borderRadius: 16, paddingHorizontal: 16, paddingVertical: 6 }}>
        {row(video ? Video : Frame, "Format", format || (video ? "Video" : "Photo"))}
        {row(Scan, "Resolution", width && height ? width + " \u00d7 " + height : undefined)}
        {video && row(Clock3, "Duration", duration && duration > 0 ? clock(duration) : undefined)}
        {video && row(Frame, "Frame rate", fps && fps > 0 ? Number(fps.toFixed(2)) + " fps" : undefined)}
        {row(HardDrive, "Storage", file.previewOnly ? (file.sourceId ? "Sample" : "On this device") :
          file.offline ? "Available offline" : file.shared === "with" ? "Shared with you" : "ProjectCloud")}
      </View>
      {!file.previewOnly && <View style={{ paddingHorizontal: 6 }}>
        {row(CalendarDays, video ? "Recorded" : "Taken", date(file.capturedAt))}
        {row(CalendarDays, "Created", date(file.created))}
        {file.modified !== file.created && row(Clock3, "Modified", date(file.modified))}
        {row(Folder, "Folder", folder)}
        {row(UserRound, "Owner", file.shared === "with" ? file.owner : file.owner ? "You" : undefined)}
      </View>}
    </View>
  );
}
