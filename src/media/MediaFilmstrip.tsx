import { Scrubbing } from "./MediaChrome";
import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Animated, Easing, Platform, ScrollView, StyleSheet } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { ChevronLeft, ChevronRight } from "lucide-react-native";
import { FileIcon } from "../library/FileIcon";
import type { Entry } from "../library/model";
import { useWorkspace } from "../services/workspace";
import { Action, ButtonSurface } from "../ui";
import { useReducedMotion } from "../useMotionPreference";
import { GalleryThumbnail } from "./GalleryThumbnail";
import type { PagerControls } from "./MediaPager";

const slot = 64;

function Thumbnail({ file, selected, reduced, onPress }: {
  file: Entry; selected: boolean; reduced: boolean; onPress: () => void;
}) {
  const account = useWorkspace(s => s.mediaAccount);
  const [progress] = useState(() => new Animated.Value(selected ? 1 : 0));
  useEffect(() => {
    const toValue = selected ? 1 : 0;
    if (reduced) {
      progress.setValue(toValue);
      return;
    }
    const animation = Animated.timing(progress, {
      toValue, duration: 200, easing: Easing.out(Easing.cubic), useNativeDriver: Platform.OS !== "web",
    });
    animation.start();
    return () => animation.stop();
  }, [progress, selected, reduced]);
  const scale = progress.interpolate({ inputRange: [0, 1], outputRange: [52 / slot, 1] });
  const icon = <FileIcon file={file} size={28} />;
  return (
    <ButtonSurface accessibilityRole="button" accessibilityLabel={"Preview " + file.name}
      accessibilityState={{ selected }} onPress={onPress}>
      <Animated.View style={[styles.tile, { transform: [{ scale }] }]}>
        {account ? <GalleryThumbnail owner={account} file={file} edge={128} square icon={icon} /> : icon}
        <Animated.View pointerEvents="none" style={[styles.ring, { opacity: progress }]} />
      </Animated.View>
    </ButtonSurface>
  );
}

export function MediaFilmstrip({ items, index, pager }: {
  items: Entry[]; index: number; pager: PagerControls;
}) {
  const reduced = useReducedMotion();
  const insets = useSafeAreaInsets();
  const [dragging] = React.useContext(Scrubbing);
  const [opacity] = useState(() => new Animated.Value(1));
  useEffect(() => {
    const fade = Animated.timing(opacity, {
      toValue: dragging ? 0 : 1, duration: reduced ? 0 : 120, useNativeDriver: Platform.OS !== "web",
    });
    fade.start();
    return () => fade.stop();
  }, [dragging, opacity, reduced]);
  const [width, measure] = useState(0);
  const strip = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const lastWidth = useRef(0);
  useLayoutEffect(() => {
    if (!width) return;
    strip.current?.scrollTo({ x: index * slot, animated: !reduced && lastWidth.current === width });
    lastWidth.current = width;
  }, [index, width, reduced]);
  return (
    <Animated.View pointerEvents={dragging ? "none" : "auto"} style={[styles.row, { opacity, bottom: insets.bottom + 56, paddingLeft: insets.left + 12, paddingRight: insets.right + 12 }]}>
      <Action overlay iconOnly title="Previous item" icon={ChevronLeft} onPress={() => pager.go(index - 1)} />
      <ScrollView horizontal showsHorizontalScrollIndicator={false} ref={strip}
        onTouchStart={pager.protectTouch} onLayout={e => measure(e.nativeEvent.layout.width)}
        style={{ flex: 1 }} contentContainerStyle={{ paddingHorizontal: Math.max(0, (width - slot) / 2) }}>
        {items.map((file, i) => (
          <Thumbnail key={file.id} file={file} selected={i === index} reduced={reduced} onPress={() => pager.go(i)} />
        ))}
      </ScrollView>
      <Action overlay iconOnly title="Next item" icon={ChevronRight} onPress={() => pager.go(index + 1)} />
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  row: {
    position: "absolute", left: 0, right: 0, height: 80, flexDirection: "row",
    alignItems: "center", gap: 8, backgroundColor: "rgba(10,12,16,0.78)",
  },
  tile: {
    width: slot, height: slot, borderRadius: 10, overflow: "hidden",
    alignItems: "center", justifyContent: "center", backgroundColor: "#222733",
  },
  ring: { ...StyleSheet.absoluteFill, borderRadius: 10, borderWidth: 2, borderColor: "#c8ceff" },
});
