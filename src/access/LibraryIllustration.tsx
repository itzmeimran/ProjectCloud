import React, { useContext, useEffect, useState } from "react";
import { Animated, Easing, Platform, StyleSheet, View } from "react-native";
import { FileText, Play } from "lucide-react-native";
import { useIsFocused } from "@react-navigation/native";
import Svg, { Circle, Path, Rect } from "react-native-svg";
import { BrandMark } from "../BrandMark";
import { useColors } from "../ui";
import { useMotionPreference } from "../useMotionPreference";

export const SplashFinished = React.createContext(true);

export function LibraryIllustration() {
  const ready = useContext(SplashFinished);
  const focused = useIsFocused();
  const reduced = useMotionPreference();
  return <LibraryCards key={String(focused) + String(reduced)} ready={ready} focused={focused} reduced={reduced} />;
}

function LibraryCards({ ready, focused, reduced }: { ready: boolean; focused: boolean; reduced?: boolean }) {
  const c = useColors();
  const [progress] = useState(() => new Animated.Value(0));
  const [turn] = useState(() => new Animated.Value(0));
  const [phase, setPhase] = useState(0);
  const [opening, setOpening] = useState(true);

  useEffect(() => {
    if (reduced || !focused) {
      progress.setValue(1);
      return;
    }
    if (!ready || reduced === undefined) return;
    const animation = Animated.timing(progress, {
      toValue: 1, duration: 950, easing: Easing.inOut(Easing.quad),
      useNativeDriver: Platform.OS !== "web",
    });
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    let motion = animation;
    function advance(index: number) {
      if (stopped) return;
      setOpening(false);
      setPhase(index);
      timer = setTimeout(() => {
        const move = (toValue: number, easing: (t: number) => number) =>
          Animated.timing(turn, { toValue, duration: 420, easing, useNativeDriver: Platform.OS !== "web" });
        motion = move(index + 0.5, Easing.in(Easing.quad));
        motion.start(({ finished }) => {
          if (!finished || stopped) return;
          // Swap depth while the two foreground cards are farthest apart.
          const next = (index + 1) % 3;
          setPhase(index + 0.5);
          motion = move(index + 1, Easing.out(Easing.quad));
          motion.start(({ finished }) => {
            if (!finished || stopped) return;
            if (next === 0) turn.setValue(0);
            advance(next);
          });
        });
      }, 1900);
    }
    animation.start(({ finished }) => { if (finished) advance(0); });
    return () => {
      stopped = true;
      clearTimeout(timer);
      motion.stop();
    };
  }, [ready, focused, reduced, progress, turn]);

  function fan(side: number) {
    const inputRange = [0, 0.75, 1];
    return [
      { translateX: progress.interpolate({ inputRange, outputRange: [side * 15, side * 68, side * 64] }) },
      { translateY: progress.interpolate({ inputRange, outputRange: [8, -4, 0] }) },
      { rotate: progress.interpolate({ inputRange, outputRange: ["0deg", side * 16 + "deg", side * 13 + "deg"] }) },
    ];
  }

  function position(index: number) {
    if (opening) {
      return index === 0
        ? { zIndex: 3, elevation: 4, shadowOpacity: 0.15, transform: [
            { translateY: progress.interpolate({ inputRange: [0, 0.6, 1], outputRange: [0, -18, -12] }) },
          ] }
        : { zIndex: index === 1 ? 2 : 1, shadowOpacity: 0, transform: fan(index === 1 ? 1 : -1) };
    }
    // Each card follows the same path, offset by one turn. The last pose
    // matches the first so resetting the cycle is invisible.
    function path(values: number[]) {
      return turn.interpolate({
        inputRange: [0, 0.5, 1, 1.5, 2, 2.5, 3],
        outputRange: Array.from({ length: 7 }, (_, i) => values[(i + 6 - index * 2) % 6]),
      });
    }
    const active = index === Math.ceil(phase) % 3;
    const behind = (Math.floor(phase) + 2) % 3;
    const angle = path([0, -9, -13, 0, 13, 9]);
    return {
      zIndex: active ? 3 : index === behind ? 1 : 2,
      elevation: active ? 4 : 0,
      shadowOpacity: active ? 0.15 : 0,
      transform: [
        { translateX: path([0, -53, -64, 0, 64, 57]) },
        { translateY: path([-12, -2, 0, 9, 0, -20]) },
        { rotate: angle.interpolate({ inputRange: [-13, 13], outputRange: ["-13deg", "13deg"] }) },
        { scale: path(index === 0 ? [1, 0.91, 0.85, 0.76, 0.85, 0.95] : [1.1, 1.04, 1, 0.85, 1, 1.05]) },
      ],
    };
  }

  return (
    <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
      style={{ height: 172, alignItems: "center", justifyContent: "center" }}>
      <View style={{ width: 150, height: 150, borderRadius: 75, backgroundColor: c.tint }} />
      <Animated.View style={[styles.card, styles.shadow, position(2), { backgroundColor: c.card, borderColor: c.line }]}>
        <FileText size={26} color={c.accent} strokeWidth={1.7} />
        {[44, 35, 26].map(width => (
          <View key={width} style={{ width, height: 4, marginTop: 6, borderRadius: 2, backgroundColor: c.line }} />
        ))}
      </Animated.View>
      <Animated.View style={[styles.card, styles.shadow, position(1), { backgroundColor: "#655AE6", borderColor: "#8077EF" }]}>
        <View style={{ alignSelf: "center", borderRadius: 20, padding: 10, backgroundColor: "#ffffff30" }}>
          <Play size={18} color="white" fill="white" />
        </View>
      </Animated.View>
      <Animated.View style={[styles.photo, styles.shadow, position(0), { backgroundColor: c.card, borderColor: c.line }]}>
        <Svg width={88} height={80} viewBox="0 0 88 80">
          <Rect width={88} height={80} fill="#CDE6FF" />
          <Circle cx={63} cy={21} r={10} fill="#FFF3C8" />
          <Path d="M0 54L27 24L60 61L88 40V80H0Z" fill="#94AEF6" />
          <Path d="M0 68L23 48L38 58L66 33L88 55V80H0Z" fill="#5463CF" />
          <Path d="M0 66Q24 52 49 67T88 61V80H0Z" fill="#343F9C" />
        </Svg>
      </Animated.View>
      <Animated.View style={[styles.badge, { backgroundColor: c.card, borderColor: c.line,
        transform: [{ scale: progress.interpolate({ inputRange: [0, 0.55, 0.87, 1], outputRange: [0, 0, 1.06, 1] }) }],
      }]}>
        <BrandMark size={32} centered />
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { position: "absolute", width: 78, height: 94, padding: 13, justifyContent: "center",
    borderWidth: 1, borderRadius: 15 },
  photo: { position: "absolute", padding: 6, borderWidth: 1, borderRadius: 17 },
  shadow: { shadowColor: "#18215B", shadowRadius: 10, shadowOffset: { width: 0, height: 5 } },
  badge: { position: "absolute", zIndex: 4, bottom: 15, width: 46, height: 46, borderRadius: 23, borderWidth: 1,
    alignItems: "center", justifyContent: "center", elevation: 5 },
});
