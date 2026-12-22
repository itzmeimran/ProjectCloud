import React, { useEffect, useState } from "react";
import { Animated, Easing, Platform, StyleSheet, View } from "react-native";
import { useReducedMotion } from "../useMotionPreference";
import { useColors } from "../ui";
import type { FileLayout } from "./browseLayouts";

export function FileSkeleton({ mode = "List", rows = mode === "List" ? 7 : 3 }: {
  mode?: FileLayout;
  rows?: number;
}) {
  const c = useColors();
  const reduced = useReducedMotion();
  const [pulse] = useState(() => new Animated.Value(0));
  useEffect(() => {
    if (reduced) return;
    const loop = Animated.loop(Animated.timing(pulse, {
      toValue: 1, duration: 1500, easing: Easing.linear,
      useNativeDriver: Platform.OS !== "web", isInteraction: false,
    }));
    loop.start();
    return () => loop.stop();
  }, [pulse, reduced]);
  const opacity = reduced ? 0.2 : pulse.interpolate({
    inputRange: [0, 0.5, 1], outputRange: [0.12, 0.28, 0.12],
  });
  const block = { backgroundColor: c.muted, borderRadius: 6 };
  const list = mode === "List";
  return (
    <Animated.View accessible accessibilityRole="progressbar" accessibilityState={{ busy: true }}
      accessibilityLabel="Loading files" pointerEvents="none" style={[styles.wrap, { opacity }]}>
      {Array.from({ length: list ? 1 : 2 }, (_, column) => (
        <View key={column} style={styles.column}>
          {Array.from({ length: rows }, (_, row) => {
            const alternate = (column + row) % 2 === 0;
            return (
              <View key={row} style={list ? styles.row : styles.card}>
                <View style={[block, list ? styles.icon : mode === "Basic grid" ? styles.tile :
                  { aspectRatio: alternate ? 0.85 : 1.35 }]} />
                <View style={[styles.caption, list && styles.grow]}>
                  <View style={[block, { height: 11, width: alternate ? "72%" : "54%" }]} />
                  <View style={[block, { height: 8, width: "34%", opacity: 0.68 }]} />
                </View>
                {list && <View style={[block, styles.dot]} />}
              </View>
            );
          })}
        </View>
      ))}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  wrap: { flexDirection: "row", gap: 14, paddingVertical: 12 },
  column: { flex: 1, gap: 18 },
  row: { flexDirection: "row", alignItems: "center", gap: 14, height: 48 },
  card: { gap: 12, padding: 6 },
  caption: { gap: 8 },
  grow: { flex: 1 },
  icon: { width: 36, height: 36 },
  dot: { width: 18, height: 5 },
  tile: { width: "68%", alignSelf: "center", aspectRatio: 1.12, maxWidth: 150 },
});
