import React from "react";
import { StyleSheet, View } from "react-native";
import { Check, Heart, Image as Photo, Play, Video } from "lucide-react-native";
import { GalleryThumbnail } from "../media/GalleryThumbnail";
import { useWorkspace } from "../services/workspace";
import { ButtonSurface, Label, useColors } from "../ui";
import { waterfall, type MediaLayout } from "./browseLayouts";
import type { Entry } from "./model";

export function MediaRow({
  items, columns, mode = "Tiles", open, longPress, selected, caption, captionIncludesName,
}: {
  items: Entry[];
  columns: number;
  mode?: MediaLayout;
  open: (file: Entry) => void;
  longPress?: (file: Entry) => void;
  selected?: (file: Entry) => boolean;
  caption?: (file: Entry) => React.ReactNode;
  captionIncludesName?: boolean;
}) {
  const c = useColors();
  const owner = useWorkspace(s => s.mediaAccount);
  const compact = mode === "Compact thumbnails";
  const placements = mode === "Waterfall" ? waterfall(items) : undefined;
  const gap = compact ? StyleSheet.hairlineWidth : 6;

  function tile(file: Entry, aspect: number) {
    const checked = selected?.(file);
    const video = file.kind === "video";
    const Icon = video ? Video : Photo;
    const icon = file.trashed || file.deletionPending ? <Icon size={24} color={c.muted} /> : (
      <>
        {!video && <Photo size={compact ? 20 : 24} color={c.muted} />}
        {!captionIncludesName && (
          <View style={styles.filename}>
            <Label size={10} muted center lines={1}>{file.name}</Label>
          </View>
        )}
      </>
    );
    const detail = caption?.(file);
    return (
      <View key={file.id} style={{ gap: 4 }}>
        <ButtonSurface
          accessibilityLabel={[file.name, video ? "Video" : "Photo", file.favorite && "Favorite", file.sharingSummary].filter(Boolean).join(", ")}
          accessibilityState={{ selected: checked, disabled: file.deletionPending }}
          disabled={file.deletionPending}
          onPress={() => open(file)}
          onLongPress={longPress ? () => longPress(file) : undefined}
          style={{
            width: "100%", aspectRatio: aspect, overflow: "hidden",
            borderRadius: compact ? 0 : 7, backgroundColor: c.tint,
            alignItems: "center", justifyContent: "center",
          }}
        >
          {owner && !file.trashed && !file.deletionPending ? (
            <GalleryThumbnail square allowVideoGeneration={false} file={file} owner={owner}
              edge={compact ? 128 : 256} icon={icon} />
          ) : icon}
          {video && !file.trashed && !file.deletionPending && (
            <View pointerEvents="none" style={[styles.play, compact && styles.smallPlay]}>
              <Play size={compact ? 11 : 15} color="white" fill="white" />
            </View>
          )}
          {checked && <View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: c.accent + "59" }]} />}
          {(checked || file.favorite) && (
            <View pointerEvents="none" style={[styles.badge, { backgroundColor: checked ? c.accent : "#ffffffec" }]}>
              {checked ? <Check size={14} strokeWidth={3} color="white" /> : <Heart size={12} color="#c82147" fill="#c82147" />}
            </View>
          )}
        </ButtonSurface>
        {detail ?? (file.sharingSummary && <Label size={11} muted lines={2}>{file.sharingSummary}</Label>)}
      </View>
    );
  }

  return (
    <View style={{ flexDirection: "row", gap }}>
      {Array.from({ length: columns }, (_, i) => (
        <View key={i} style={{ flex: 1, gap }}>
          {placements
            ? placements.map(({ column, aspect }, k) => column === i ? tile(items[k], aspect) : null)
            : items[i] && tile(items[i], compact ? 1 : 5 / 6)}
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  filename: { position: "absolute", bottom: 6, left: 4, right: 4 },
  play: {
    position: "absolute", width: 32, height: 32, borderRadius: 16, paddingLeft: 2,
    alignItems: "center", justifyContent: "center", backgroundColor: "#0c1739b3",
    borderWidth: 1, borderColor: "#ffffff94",
  },
  smallPlay: { width: 22, height: 22, borderRadius: 11 },
  badge: {
    position: "absolute", top: 5, right: 5, width: 19, height: 19, borderRadius: 7,
    alignItems: "center", justifyContent: "center",
  },
});
