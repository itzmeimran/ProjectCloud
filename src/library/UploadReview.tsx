import React, { useEffect, useState } from "react";
import { Modal, ScrollView, StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import {
  Check, ChevronLeft, ChevronRight, Copy, File, Maximize2, Minimize2, SkipForward, X,
} from "lucide-react-native";
import { FileIcon } from "./FileIcon";
import { GalleryThumbnail } from "../media/GalleryThumbnail";
import { uploadConflictFile } from "../services/library";
import { Action, ButtonSurface, Label, layout, useColors } from "../ui";
import { formatSize, type Entry } from "./model";
import type { Decision, Match } from "./uploadMatches";

const source = {
  cloud: "In destination folder",
  device: "Already on device",
  queue: "Already queued",
  selection: "Earlier in this selection",
};

function Preview({ file, name, title, owner, loading = false }: {
  file?: Entry; name: string; title: string; owner: string; loading?: boolean;
}) {
  const c = useColors();
  const [large, setLarge] = useState(false);
  const expand = file && (file.kind === "image" || file.kind === "video");
  const Zoom = large ? Minimize2 : Maximize2;
  const fallback = file ? <FileIcon file={file} /> : <File size={34} color={c.muted} />;
  return (
    <ButtonSurface
      disabled={!expand}
      accessibilityLabel={title + ", " + name + (expand ? (large ? ", shrink preview" : ", enlarge preview") : "")}
      onPress={() => setLarge(value => !value)}
      style={[styles.card, { backgroundColor: c.card, borderColor: c.line }, large && { flexDirection: "column" }]}
    >
      <View style={[styles.thumbnail, { backgroundColor: c.tint }, large && { width: "100%", height: 266 }]}>
        {expand ? <GalleryThumbnail owner={owner} file={file} edge={large ? 512 : 256}
          contain icon={fallback} allowVideoGeneration={false} /> : fallback}
        {expand && <View style={[styles.zoom, { backgroundColor: c.card }]}>
          <Zoom size={14} color={c.ink} />
        </View>}
      </View>
      <View style={[{ gap: 5 }, large ? { width: "100%" } : { flex: 1 }]}>
        <Label muted size={12}>{title}</Label>
        <Label strong size={15}>{name}</Label>
        <Label muted size={13}>{loading ? "Loading preview…" : !file ? "Preview unavailable" :
          file.kind === "folder" ? "Folder" : file.size ? formatSize(file.size) : "Size unavailable"}</Label>
      </View>
    </ButtonSurface>
  );
}

type ReviewProps = {
  matches: Match[];
  index: number;
  owner: string;
  target: string | null;
  show: (index: number) => void;
  decide: (choice: Decision, applyToRemaining: boolean) => void;
  close: () => void;
};

export function UploadReview(props: ReviewProps) {
  return (
    <Modal visible animationType="fade" onRequestClose={props.close}>
      <Comparison key={props.matches[props.index].key} {...props} />
    </Modal>
  );
}

function Comparison({ matches, index, owner, target, show, decide, close }: ReviewProps) {
  const c = useColors();
  const { reason, incoming, peer, proposed, decision } = matches[index];
  const [all, setAll] = useState(false);
  const [remote, setRemote] = useState<{ file?: Entry }>();
  const remaining = matches.filter(m => !m.decision && m.reason === reason).length;
  const bulk = !decision && reason !== "folder" && remaining > 1;
  useEffect(() => {
    if (peer.origin !== "cloud" || peer.photoId) return;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10000);
    void uploadConflictFile(owner, target, peer.name, controller.signal)
      .catch(() => undefined)
      .then(file => setRemote({ file }))
      .finally(() => clearTimeout(timer));
    return () => { clearTimeout(timer); controller.abort(); };
  }, [owner, target, peer.name, peer.origin, peer.photoId]);
  return (
      <SafeAreaView style={{ flex: 1, backgroundColor: c.bg }}>
        <View style={[layout.row, { paddingHorizontal: 16, paddingVertical: 6 }]}>
          <View style={{ flex: 1 }}><Label strong size={21}>Review matches</Label></View>
          <Action icon={X} iconOnly plain title="Return to upload summary" onPress={close} />
        </View>
        <ScrollView contentContainerStyle={{ gap: 12, paddingHorizontal: 16, paddingBottom: 18 }}>
          <View style={[layout.row, { justifyContent: "space-between" }]}>
            <Action outline iconOnly icon={ChevronLeft} title="Previous match" disabled={!index} onPress={() => show(index - 1)} />
            <Label strong size={14}>{index + 1} of {matches.length}{decision ? decision === "skip" ? " · Skip" : " · Keep both" : ""}</Label>
            <Action outline iconOnly icon={ChevronRight} title="Next match" disabled={index + 1 === matches.length} onPress={() => show(index + 1)} />
          </View>
          <View style={{ gap: 4 }}>
            <Label strong size={18}>{reason === "identical" ? "Identical files" :
              reason === "folder" ? "Folder name in use" : "Same file name"}</Label>
            <Label muted size={14}>{reason === "identical" ? "Both files have the same contents." :
              reason === "folder" ? "Skipping this folder also skips everything inside it." :
              "These files share a name. Their contents may differ."}</Label>
          </View>
          <Preview owner={owner} file={peer.file ?? remote?.file} name={peer.name}
            title={peer.photoId ? "Already in your library" : source[peer.origin]} loading={peer.origin === "cloud" && !peer.photoId && !remote} />
          <Preview owner={owner} file={incoming} name={incoming.name} title="New selection" />
          <Label muted size={14}>{proposed === incoming.name
            ? "Choose Keep both to upload a second copy, or Skip to leave out the new file."
            : "If you keep both, the new name will be “" + proposed + "”."}</Label>
        </ScrollView>
        <View style={{ padding: 16, gap: 10, backgroundColor: c.card, borderTopWidth: 1, borderColor: c.line }}>
          {bulk && <ButtonSurface accessibilityRole="checkbox" accessibilityState={{ checked: all }}
            onPress={() => setAll(value => !value)} style={[layout.row, { minHeight: 44 }]}>
            <View style={[styles.checkbox, { borderColor: all ? c.accent : c.muted, backgroundColor: all ? c.accent : c.card }]}>
              {all && <Check size={16} color={c.card} />}
            </View>
            <View style={{ flex: 1 }}><Label size={14}>
              Apply to all {remaining} undecided {reason === "identical" ? "identical files" : "name conflicts"}
            </Label></View>
          </ButtonSurface>}
          <View style={layout.row}>
            <Action outline icon={SkipForward} title={bulk && all ? "Skip " + remaining : "Skip"}
              style={{ flex: 1 }} onPress={() => decide("skip", bulk && all)} />
            <Action primary icon={Copy} title={bulk && all ? "Keep all " + remaining : "Keep both"}
              style={{ flex: 1 }} onPress={() => decide("keep", bulk && all)} />
          </View>
        </View>
      </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: 18, borderWidth: 1, padding: 10, flexDirection: "row", alignItems: "center", gap: 14 },
  thumbnail: { width: "40%", height: 124, borderRadius: 12, alignItems: "center", justifyContent: "center", overflow: "hidden" },
  zoom: { position: "absolute", right: 4, bottom: 4, padding: 5, borderRadius: 8 },
  checkbox: { width: 21, height: 21, borderWidth: 1.5, borderRadius: 6, alignItems: "center", justifyContent: "center" },
});
