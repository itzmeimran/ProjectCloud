import React, { useEffect, useState } from "react";
import {
  AccessibilityInfo,
  Animated,
  Easing,
  Platform,
  View,
  StyleSheet,
} from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { useIsFocused } from "@react-navigation/native";
import { useWorkspace } from "../services/workspace";

// Lane, period and elapsed time at mount, matching storage-packet-fall.
const streams = [
  [5, 3800, 800],
  [8, 4200, 2300],
  [10, 3400, 1400],
  [13, 4600, 3200],
] as const;
export const gridStep = 22;
function Packet({
  lane,
  period,
  elapsed,
  height,
}: {
  lane: number;
  period: number;
  elapsed: number;
  height: number;
}) {
  const [clock] = useState(() => new Animated.Value(0));
  useEffect(() => {
    const loop = Animated.loop(
      Animated.timing(clock, {
        toValue: 1,
        duration: period,
        easing: Easing.linear,
        useNativeDriver: Platform.OS !== "web",
        isInteraction: false,
      }),
    );
    loop.start();
    return () => loop.stop();
  }, [clock, period]);
  const translateY = Animated.modulo(
    Animated.add(clock, elapsed / period),
    1,
  ).interpolate({
    inputRange: [0, 0.78, 1],
    outputRange: [-24, height, height],
  });
  return (
    <Animated.View
      style={{
        position: "absolute",
        left: lane * gridStep,
        width: 2,
        height: 24,
        transform: [{ translateY }],
      }}
    >
      <LinearGradient
        style={{ flex: 1 }}
        colors={["#a3d9ff00", "rgba(163,217,255,.55)", "#e3f6ff"]}
        locations={[0, 0.78, 0.94]}
      />
    </Animated.View>
  );
}
export function StorageRain() {
  const [height, measure] = useState(0);
  const reduce = useReducedMotion();
  const enabled = useWorkspace((s) => s.prefs["Animated background"] !== false),
    focused = useIsFocused();
  if (!enabled || !focused || reduce) return null;
  return (
    <View
      pointerEvents="none"
      accessible={false}
      testID="storage-rain"
      style={[StyleSheet.absoluteFill, { overflow: "hidden" }]}
      onLayout={(e) => measure(e.nativeEvent.layout.height)}
    >
      {height > 0 &&
        streams.map(([lane, period, elapsed]) => (
          <Packet
            key={lane}
            lane={lane}
            period={period}
            elapsed={elapsed}
            height={height}
          />
        ))}
    </View>
  );
}

export function useReducedMotion() {
  return useMotionPreference() ?? true;
}

export function useMotionPreference() {
  const [reduce, set] = useState<boolean>();
  useEffect(() => {
    if (Platform.OS === "web") {
      const media = window.matchMedia("(prefers-reduced-motion: reduce)");
      const update = () => set(media.matches);
      update();
      media.addEventListener("change", update);
      return () => media.removeEventListener("change", update);
    }
    let alive = true;
    const subscription = AccessibilityInfo.addEventListener(
      "reduceMotionChanged",
      set,
    );
    AccessibilityInfo.isReduceMotionEnabled()
      .then((v) => {
        if (alive) set(v);
      })
      .catch(() => { if (alive) set(true); });
    return () => {
      alive = false;
      subscription.remove();
    };
  }, []);
  return reduce;
}
