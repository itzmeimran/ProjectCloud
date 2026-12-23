import React, { useRef, useState } from "react";
import { Animated, Easing, Platform, StyleSheet, View, type GestureResponderEvent } from "react-native";
import { Check, ChevronRight, History } from "lucide-react-native";
import { measureTiles } from "../media/ThumbnailZoom";
import { useReducedMotion } from "../useMotionPreference";
import { ButtonSurface, Label, layout, useColors } from "../ui";
import { selectRange } from "./galleryTimeline";
import type { Entry } from "./model";

type Tile = { id: string; x: number; y: number; width: number; height: number };

export function useGallerySelection(route: string, files: Entry[], selected: string[], change: (ids: string[]) => void) {
  const [dragging, setDragging] = useState(false);
  const drag = useRef<{ start: string; end: string; initial: string[]; tiles: Tile[] } | null>(null);
  function finish() {
    if (!drag.current) return;
    drag.current = null;
    setDragging(false);
  }
  function start(file: Entry) {
    const tiles: Tile[] = [];
    drag.current = { start: file.id, end: file.id, initial: selected, tiles };
    setDragging(true);
    change(selectRange(files, selected, file.id, file.id));
    measureTiles(route, (id, frame) => tiles.push({ id, ...frame }));
  }
  function move(event: GestureResponderEvent) {
    const state = drag.current;
    if (!state) return;
    const { touches } = event.nativeEvent;
    if (touches.length !== 1) return finish();
    const { pageX, pageY } = touches[0];
    const hit = state.tiles.find(t => pageX >= t.x && pageX <= t.x + t.width &&
      pageY >= t.y && pageY <= t.y + t.height);
    if (!hit || hit.id === state.end) return;
    state.end = hit.id;
    change(selectRange(files, state.initial, state.start, hit.id));
  }
  return { start, dragging, handlers: { onTouchMove: move, onTouchEnd: finish, onTouchCancel: finish } };
}

export function SelectionMark() {
  const reduced = useReducedMotion();
  const c = useColors();
  const [progress] = useState(() => new Animated.Value(reduced ? 1 : 0));
  React.useEffect(() => {
    const animation = Animated.timing(progress, { toValue: 1, duration: reduced ? 0 : 160,
      easing: Easing.out(Easing.cubic), useNativeDriver: Platform.OS !== "web" });
    animation.start();
    return () => animation.stop();
  }, [reduced, progress]);
  return <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { opacity: progress, backgroundColor: c.accent + "59" }]}>
    <View style={{ position: "absolute", top: 5, right: 5, backgroundColor: c.accent, borderRadius: 12, padding: 3 }}>
      <Check size={14} color="white" strokeWidth={3} />
    </View>
  </Animated.View>;
}

export function Memories({ files, open }: { files: Entry[]; open: () => void }) {
  const c = useColors();
  if (!files.length) return null;
  const date = new Date(files[0].capturedAt!);
  return <ButtonSurface accessibilityLabel="View memories" onPress={open}
    style={[layout.row, { padding: 14, borderRadius: 16, backgroundColor: c.tint }]}>
    <History size={22} color={c.accent} />
    <View style={{ flex: 1, gap: 3 }}>
      <Label strong size={14}>This month in past years</Label>
      <Label muted size={12}>{files.length} {files.length === 1 ? "photo" : "photos"} from {date.toLocaleString(undefined, { month: "long" })}</Label>
    </View>
    <ChevronRight size={18} color={c.muted} />
  </ButtonSurface>;
}
