import React, { useEffect, useState } from "react";
import { Animated, Easing, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { WifiOff } from "lucide-react-native";
import { useOffline } from "./services/connection";
import { useMotionPreference } from "./library/StorageRain";
import { fonts, useColors } from "./ui";

export function ConnectionBanner() {
  const offline = useOffline();
  const reduce = useMotionPreference();
  const { top } = useSafeAreaInsets();
  const colors = useColors();
  const [visibility] = useState(() => new Animated.Value(0));
  useEffect(() => {
    if (reduce === undefined) return;
    const toValue = offline ? 1 : 0;
    if (reduce) {
      visibility.setValue(toValue);
      return;
    }
    // Suppress short network handoffs and reverse from the current position.
    const transition = Animated.timing(visibility, {
      toValue, duration: offline ? 260 : 210, delay: offline ? 350 : 0,
      easing: Easing.inOut(Easing.cubic), useNativeDriver: false, isInteraction: false,
    });
    transition.start();
    return () => transition.stop();
  }, [offline, reduce, visibility]);
  return (
    <Animated.View pointerEvents="none" accessibilityElementsHidden={!offline}
      importantForAccessibility={offline ? "auto" : "no-hide-descendants"}
      style={{ zIndex: 2, height: Animated.multiply(visibility, 30), opacity: visibility }}>
      <Animated.View style={[styles.position, { top: top + 3, transform: [
        { translateY: visibility.interpolate({ inputRange: [0, 1], outputRange: [-10, 0] }) },
      ] }]}>
        <View style={[styles.pill, { backgroundColor: colors.card, borderColor: colors.line }]}>
          <WifiOff size={12} color={colors.muted} strokeWidth={1.8} />
          <Text accessibilityLiveRegion="polite" maxFontSizeMultiplier={1.3}
            style={[styles.label, { color: colors.ink }]}>No internet connection</Text>
        </View>
      </Animated.View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  position: { position: "absolute", left: 0, right: 0, alignItems: "center" },
  pill: { alignSelf: "center", flexDirection: "row", alignItems: "center", justifyContent: "center",
    gap: 6, paddingHorizontal: 12,
    paddingVertical: 4, borderRadius: 24, borderWidth: 1 },
  label: { textAlign: "center", fontSize: 11, lineHeight: 14, fontFamily: fonts.bold, letterSpacing: -0.15, includeFontPadding: false },
});
