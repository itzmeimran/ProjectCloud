import {Match} from "./SearchTools";
import { HoldPreview } from "./GalleryExtras";
import { SelectionMark } from "./GallerySelection";
import { ThumbnailAnchor } from "../media/ThumbnailZoom";
import React from "react";
import { Animated, StyleSheet, View, type GestureResponderEvent } from "react-native";
import { Heart, Play } from "lucide-react-native";
import { FileIcon } from "./FileIcon";
import { GalleryThumbnail } from "../media/GalleryThumbnail";
import { useWorkspace } from "../services/workspace";
import { ButtonSurface, Label, useColors } from "../ui";
import { waterfall, type MediaLayout } from "./browseLayouts";
import type { Entry } from "./model";

export const compactGap = 2;

export function MediaRow({
  autoVideo,previewVideos, items, columns, mode = "Tiles", open, longPress, selected, caption, captionIncludesName, zoomScale, startOnTile,
}: {
  autoVideo?:string;previewVideos?:boolean;
  items: Entry[];
  columns: number;
  zoomScale?: Animated.Value;
  startOnTile?: (event: GestureResponderEvent,id:string) => void;
  mode?: MediaLayout;
  open: (file: Entry) => void;
  longPress?: (file: Entry) => void;
  selected?: (file: Entry) => boolean;
  caption?: (file: Entry) => React.ReactNode;
  captionIncludesName?: boolean;
}) {
  const c = useColors();
  const owner = useWorkspace(s => s.mediaAccount);
  const [held,hold]=React.useState<string>();
  const compact = mode === "Compact thumbnails";
  const placements = mode === "Waterfall" ? waterfall(items) : undefined;
  const gap = compact ? compactGap : 6;
  const [rowWidth, setRowWidth] = React.useState(0);
  const tileWidth = (rowWidth - gap * (columns - 1)) / columns;

  function tile(file: Entry, aspect: number) {
    const shortEdge = tileWidth / Math.max(1, aspect);
    const iconSize = Math.max(20, Math.round(shortEdge * 0.48));
    const playSize = Math.max(16, Math.round(shortEdge * 0.28));
    const checked = selected?.(file);
    const playable = file.kind === "video" || file.kind === "audio";
    const icon = (
      <>
        <FileIcon file={file} size={iconSize} />
        {!compact && !captionIncludesName && !file.trashed && !file.deletionPending && (
          <View style={styles.filename}>
            <Label size={10} muted center lines={1}><Match name={file.name}/></Label>
          </View>
        )}
      </>
    );
    const detail = caption?.(file);
    return (
      <Animated.View key={file.id} style={{ gap: 4, transform: zoomScale ? [{ scale: zoomScale }] : undefined }}>
        <ButtonSurface
          onTouchStart={startOnTile?e=>startOnTile(e,file.id):undefined}
          accessibilityLabel={[file.name, file.kind === "audio" ? "Audio" : playable ? "Video" : "Photo", file.favorite && "Favorite", file.sharingSummary].filter(Boolean).join(", ")}
          accessibilityState={{ selected: checked, disabled: file.deletionPending }}
          disabled={file.deletionPending}
          onPress={() => open(file)}
          onPressOut={()=>hold(undefined)}
          onLongPress={longPress ? () => previewVideos && file.kind==="video" && file.owner===owner && !file.shared ? hold(file.id) : longPress(file) : undefined}
          style={{
            width: "100%", aspectRatio: aspect, overflow: "hidden",
            borderRadius: compact ? 0 : 7, backgroundColor: c.card,
            alignItems: "center", justifyContent: "center",
          }}
        >
          {owner && !file.trashed && !file.deletionPending ? (
            <GalleryThumbnail square file={file} owner={owner}
              edge={compact && columns > 3 ? 128 : 256} icon={icon}
              overlay={playable && (
                <View pointerEvents="none" style={[styles.play, { width: playSize, height: playSize, borderRadius: playSize / 2 }]}>
                  <Play size={Math.round(playSize / 2)} color="white" fill="white" />
                </View>
              )} />
          ) : icon}
          {(file.kind === "image" || file.kind === "video") && <ThumbnailAnchor id={file.id} />}
          {previewVideos && (held===file.id || autoVideo===file.id) && <HoldPreview file={file} automatic={held!==file.id}/>}
          {compact && <View pointerEvents="none" style={[StyleSheet.absoluteFill, { borderWidth: 1, borderColor: c.line }]} />}
          {checked ? <SelectionMark /> : file.favorite && (
            <View pointerEvents="none" style={[styles.badge, { backgroundColor: "#ffffffec" }]}>
              <Heart size={12} color="#c82147" fill="#c82147" />
            </View>
          )}
        </ButtonSurface>
        {detail ?? (file.sharingSummary && <Label size={11} muted lines={2}>{file.sharingSummary}</Label>)}
      </Animated.View>
    );
  }

  return (
    <View onLayout={event => setRowWidth(event.nativeEvent.layout.width)}
      style={{ flexDirection: "row", gap, overflow: zoomScale ? "hidden" : "visible" }}>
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
    position: "absolute", paddingLeft: 2,
    alignItems: "center", justifyContent: "center", backgroundColor: "#0c1739b3",
    borderWidth: 1, borderColor: "#ffffff94",
  },
  badge: {
    position: "absolute", top: 5, right: 5, width: 19, height: 19, borderRadius: 7,
    alignItems: "center", justifyContent: "center",
  },
});
