import { formatDate } from "../dates";
import React from "react";
import { View, StyleSheet } from "react-native";
import { useVideoPlayer, VideoView } from "expo-video";
import { Check } from "lucide-react-native";
import { useRemoteOriginal } from "../media/useRemoteOriginal";
import { useLocalOriginal } from "../media/useLocalOriginal";
import { playback } from "./media";
import { GalleryThumbnail } from "../media/GalleryThumbnail";
import { personalize, useWorkspace } from "../services/workspace";
import { Action, Label, Sheet, layout, report, useColors } from "../ui";
import { FileIcon } from "./FileIcon";
import { formatSize, type Entry } from "./model";

export function HoldPreview({ file,automatic }: { file: Entry;automatic?:boolean }) {
  const local=useLocalOriginal(file);
  const remote = useRemoteOriginal(automatic?undefined:local);
  const uri = automatic?local?.uri:remote.file?.uri;
  const source = React.useMemo(() => (uri ? playback({ ...file, uri }) : playback(file)), [file, uri]);
  const player = useVideoPlayer(source, (p) => {
    p.muted = true;
    p.loop = true;
    p.audioMixingMode = "mixWithOthers";
    p.play();
  });
  if (!source) return null;
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      <VideoView
        player={player}
        style={{ flex: 1 }}
        contentFit="cover"
        nativeControls={false}
        surfaceType="textureView"
      />
    </View>
  );
}

export function GalleryHint() {
  const hidden = useWorkspace((s) => s.personal.hinted);
  const c = useColors();
  if (hidden) return null;
  return (
    <View style={[layout.row, { backgroundColor: c.tint, padding: 10, borderRadius: 14 }]}>
      <View style={{ flex: 1 }}>
        <Label size={12}>
          Pinch to resize. Hold a photo or video to select it. Select two photos to compare.
        </Label>
      </View>
      <Action
        small
        plain
        icon={Check}
        title="Got it"
        onPress={() => personalize((p) => ({ ...p, hinted: true })).catch(report)}
      />
    </View>
  );
}

export function Compare({ files, close }: { files: Entry[]; close: () => void }) {
  const owner = useWorkspace((s) => s.mediaAccount);
  return (
    <Sheet title="Compare files" close={close}>
      <View style={[layout.row, { alignItems: "flex-start" }]}>
        {files.map((f) => (
          <View key={f.id} style={{ flex: 1, gap: 8 }}>
            <View style={{ aspectRatio: 0.8, overflow: "hidden", borderRadius: 14 }}>
              {owner && f.owner === owner ? (
                <GalleryThumbnail
                  file={f}
                  owner={owner}
                  contain
                  square
                  edge={512}
                  icon={<FileIcon file={f} size={44} />}
                />
              ) : (
                <FileIcon file={f} size={44} />
              )}
            </View>
            <Label strong size={13}>
              {f.name}
            </Label>
            <Label muted size={12}>
              {formatSize(f.size)} · {formatDate(f.capturedAt ?? f.created ?? f.modified)}
            </Label>
          </View>
        ))}
      </View>
    </Sheet>
  );
}
