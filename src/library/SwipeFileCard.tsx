import React, { useMemo, useState } from "react";
import { Animated, Easing, PanResponder, Platform, StyleSheet, View } from "react-native";
import { Ellipsis, SquareCheck } from "lucide-react-native";
import { Label, tapFeedback, useColors } from "../ui";
import { useReducedMotion } from "../useMotionPreference";

export function SwipeFileCard({ actions, select, children, disabled, joined }: React.PropsWithChildren<{
  joined?: boolean;
  actions: () => void; select?: () => void; disabled: boolean;
}>) {
  const c = useColors();
  const reduced = useReducedMotion();
  const [x] = useState(() => new Animated.Value(0));
  const responder = useMemo(() => {
    const reset = () => Animated.timing(x, {
      toValue: 0, duration: reduced ? 0 : 170, easing: Easing.out(Easing.cubic),
      useNativeDriver: Platform.OS !== "web",
    }).start();
    return PanResponder.create({
      onMoveShouldSetPanResponderCapture: (event, g) => !disabled && g.numberActiveTouches === 1 &&
        event.nativeEvent.pageX - g.dx > 32 && (g.dx < -14 || (!!select && g.dx > 14)) &&
        Math.abs(g.dx) > Math.abs(g.dy) * 1.8,
      onPanResponderMove: (_, g) => x.setValue(Math.max(-84, Math.min(select ? 84 : 0, g.dx))),
      onPanResponderTerminate: reset,
      onPanResponderRelease: (_, g) => {
        reset();
        const action = g.dx <= -64 ? actions : g.dx >= 64 ? select : undefined;
        if (action && !disabled) { tapFeedback(); action(); }
      },
    });
  }, [disabled, select, actions, reduced, x]);
  return (
    <View style={[styles.wrap, joined && { borderRadius: 0 }]} {...responder.panHandlers}>
      <Animated.View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
        style={[styles.tools, joined && { bottom: 0, borderRadius: 0 }, { backgroundColor: c.tint,
          opacity: x.interpolate({ inputRange: [-64, -20, 0, 20, 64], outputRange: [1, .4, 0, .4, 1], extrapolate: "clamp" }) }]}>
        <Animated.View style={[styles.hint, { opacity: x.interpolate({ inputRange: [0, 12], outputRange: [0, 1], extrapolate: "clamp" }) }]}>
          <SquareCheck color={c.accent} size={22} />
          <Label strong size={11}>Select</Label>
        </Animated.View>
        <Animated.View style={[styles.hint, { opacity: x.interpolate({ inputRange: [-12, 0], outputRange: [1, 0], extrapolate: "clamp" }) }]}>
          <Ellipsis color={c.accent} size={24} />
          <Label strong size={11}>Actions</Label>
        </Animated.View>
      </Animated.View>
      <Animated.View style={{ transform: [{ translateX: x }] }}>{children}</Animated.View>
    </View>
  );
}
const styles = StyleSheet.create({
  wrap: { overflow: "hidden", borderRadius: 18 },
  tools: { ...StyleSheet.absoluteFill, bottom: 10, borderRadius: 18, flexDirection: "row",
    justifyContent: "space-between", alignItems: "center" },
  hint: { width: 64, gap: 2, alignItems: "center" },
});
