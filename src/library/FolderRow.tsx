import { formatDate } from "../dates";
import {Match} from "./SearchTools";
import { SwipeFileCard } from "./SwipeFileCard";
import { FileViewers, type ViewStatus } from "./FileViewers";
import { ThumbnailAnchor } from "../media/ThumbnailZoom";
import React from "react";
import { StyleSheet, View } from "react-native";
import { Check, Ellipsis, Heart, Play } from "lucide-react-native";
import { FileIcon } from "./FileIcon";
import { GalleryThumbnail } from "../media/GalleryThumbnail";
import { useWorkspace } from "../services/workspace";
import { ButtonSurface, Label, layout, useColors } from "../ui";
import { waterfall, type FileLayout } from "./browseLayouts";
import { formatSize, type Entry } from "./model";

const kindNames = { folder: "Folder", image: "Photo", video: "Video", document: "Document", audio: "Audio", other: "File" };

export function FolderRow({
  items, mode, first, last, choosing, ids, open, longPress, actions, viewers,
}: {
  viewers?: Map<string, ViewStatus>;
  items: Entry[];
  mode: FileLayout;
  first: boolean;
  last: boolean;
  choosing: boolean;
  ids: string[];
  open: (file: Entry) => void;
  longPress: (file: Entry) => void;
  actions: (file: Entry) => void;
}) {
  const c = useColors();
  const owner = useWorkspace(s => s.mediaAccount);
  const list = mode === "List";
  const grid = mode === "Basic grid";
  const masonry = mode === "Waterfall";

  function cell(file: Entry, aspect = 1) {
    const status = viewers?.get(file.id);
    const selected = ids.includes(file.id);
    const folder = file.kind === "folder";
    const timestamp = folder ? file.created : file.modified;
    const media = file.kind === "image" || file.kind === "video";
    const count = file.children ?? 0;
    const detail = folder ? count + (count === 1 ? " item" : " items") : formatSize(file.size);
    const icon = <FileIcon file={file} size={list ? 34 : folder ? 62 : 56} />;
    const menu = choosing ? (
      <View pointerEvents="none" style={styles.control}>
        <View style={[styles.circle, { borderColor: selected ? c.accent : c.muted, backgroundColor: selected ? c.accent : c.card }]}>
          {selected && <Check size={14} color={c.card} strokeWidth={3} />}
        </View>
      </View>
    ) : (
      <ButtonSurface accessibilityLabel={"Actions for " + file.name} onPress={() => actions(file)}
        style={[styles.control, { backgroundColor: masonry && media ? c.card + "ed" : "transparent" }]}>
        <Ellipsis size={17} color={c.muted} />
      </ButtonSurface>
    );
    return (
      <ButtonSurface key={file.id} accessibilityLabel={file.name} accessibilityState={{ selected }}
        onPress={() => open(file)} onLongPress={() => longPress(file)}
        style={[
          { backgroundColor: selected ? c.tint : c.card, overflow: "hidden" },
          masonry && [styles.card, { borderColor: c.line }],
          list && styles.list,
          grid && styles.grid,
        ]}>
        <View style={[
          styles.preview,
          list ? styles.small : grid ? styles.basicPreview : { width: "100%", aspectRatio: aspect },
          { backgroundColor: masonry && !media ? c.bg : "transparent" },
        ]}>
          {media && owner ? (
            <GalleryThumbnail square allowVideoGeneration={false} contain={grid}
              file={file} owner={owner} edge={list ? 128 : 256} icon={icon}
              overlay={file.kind === "video" && (
                <View pointerEvents="none" style={[styles.play, list && styles.smallPlay]}>
                  <Play size={list ? 10 : 15} color="white" fill="white" />
                </View>
              )} />
          ) : icon}
          {(file.kind === "image" || file.kind === "video") && <ThumbnailAnchor id={file.id} />}
          {file.favorite && !list && <View style={styles.favorite}>
            <Heart size={12} color="#c82147" fill="#c82147" />
          </View>}
        </View>
        <View style={[styles.caption, list && { flex: 1 }, masonry && styles.cardCaption]}>
          <Label size={13} center={grid} strong lines={list ? 1 : 2}><Match name={file.name}/></Label>
          <Label size={11} center={grid} muted lines={1}>
            {list ? kindNames[file.kind] + (timestamp != null && Number.isFinite(timestamp) ? " · " + formatDate(timestamp) : "") : detail}
          </Label>
          {file.sharingSummary && <Label muted size={11} lines={2}>{file.sharingSummary}</Label>}
          {status && !choosing && <FileViewers status={status} />}
        </View>
        {list && <Label size={11} muted lines={1}>{detail}</Label>}
        {list ? menu : <View style={styles.corner}>{menu}</View>}
      </ButtonSurface>
    );
  }

  if (masonry) {
    const tiles = waterfall(items, true);
    return (
      <View style={styles.waterfall}>
        {[0, 1].map(side => (
          <View key={side} style={styles.column}>
            {tiles.map(({ column, aspect }, i) => column === side ? cell(items[i], aspect) : null)}
          </View>
        ))}
      </View>
    );
  }
  return (
    <View style={[
      styles.joined, { borderColor: c.line, backgroundColor: c.line },
      first && styles.first, last && styles.last,
    ]}>
      {list ? <SwipeFileCard joined disabled={choosing} actions={() => actions(items[0])}
        select={() => longPress(items[0])}>{cell(items[0])}</SwipeFileCard> : (
        <View style={{ flexDirection: "row", gap: 1 }}>
          <View style={{ flex: 1 }}>{cell(items[0])}</View>
          <View style={{ flex: 1 }}>{items[1] && cell(items[1])}</View>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  joined: { overflow: "hidden", borderWidth: 1, borderTopWidth: 0 },
  first: { borderTopWidth: 1, borderTopLeftRadius: 11, borderTopRightRadius: 11 },
  last: { borderBottomLeftRadius: 11, borderBottomRightRadius: 11 },
  list: { ...layout.row, gap: 8, paddingLeft: 12, minHeight: 68, paddingVertical: 8 },
  grid: { flexGrow: 1, paddingTop: 14, paddingBottom: 10, gap: 6 },
  waterfall: { flexDirection: "row", gap: 10, marginBottom: 10 },
  column: { flex: 1, gap: 10 },
  card: { borderWidth: 1, borderRadius: 11 },
  preview: { alignItems: "center", justifyContent: "center", overflow: "hidden" },
  basicPreview: { alignSelf: "center", width: "68%", aspectRatio: 1.12, maxWidth: 150 },
  small: { width: 36, height: 36, borderRadius: 4 },
  caption: { paddingHorizontal: 8, gap: 4 },
  cardCaption: { paddingHorizontal: 11, paddingVertical: 10 },
  corner: { position: "absolute", right: 0, top: 0 },
  control: { width: 40, height: 40, borderRadius: 10, alignItems: "center", justifyContent: "center" },
  circle: { width: 20, height: 20, borderWidth: 1.3, borderRadius: 10, alignItems: "center", justifyContent: "center" },
  favorite: { position: "absolute", left: 6, top: 6, padding: 4, borderRadius: 6, backgroundColor: "#fffffff0" },
  play: {
    position: "absolute", width: 32, height: 32, borderRadius: 16, paddingLeft: 2,
    alignItems: "center", justifyContent: "center", backgroundColor: "#0c1739b3",
    borderWidth: 1, borderColor: "#ffffff94",
  },
  smallPlay: { width: 20, height: 20, borderRadius: 10 },
});
