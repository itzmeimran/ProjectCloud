import React from "react";
import { Animated, StyleSheet, View } from "react-native";
import { KeyRound } from "lucide-react-native";
import Svg, { Path } from "react-native-svg";
import { useColors } from "../ui";
import { useIllustrationLoop } from "./useIllustrationLoop";

export function RecoveryIllustration() {
  const c = useColors();
  const track = useIllustrationLoop();
  return (
    <View style={styles.stage} pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <View style={[styles.halo, { backgroundColor: c.tint }]} />
      <Svg width={76} height={64} style={styles.envelope} viewBox="0 0 76 64">
        <Path fill="#4844B9" d="M2 26Q2 23 6 20L33 3Q38 0 43 3L70 20Q74 23 74 26V54Q74 62 66 62H10Q2 62 2 54Z" />
      </Svg>
      <Animated.View style={[styles.letter, {
        backgroundColor: c.card, borderColor: c.line,
        transform: [{ translateY: track([0, 0.12, 0.36, 0.43, 0.8, 0.96, 1], [21, 21, -2, 0, 0, 21, 21]) }],
      }]}>
        <KeyRound size={22} color={c.accent} strokeWidth={2.2} />
        <View style={styles.code}>
          {Array.from({ length: 6 }, (_, i) => (
            <View key={i} style={[styles.dot, { backgroundColor: c.accent }]} />
          ))}
        </View>
      </Animated.View>
      <Svg width={76} height={64} style={styles.envelope} viewBox="0 0 76 64">
        <Path fill="#8989F7" d="M2 24L38 46L74 24V54Q74 62 66 62H10Q2 62 2 54Z" />
        <Path fill="#605AE2" d="M4 60L33 41Q38 38 43 41L72 60Q70 62 66 62H10Q6 62 4 60Z" />
      </Svg>
    </View>
  );
}

const styles = StyleSheet.create({
  stage: { alignSelf: "center", width: 100, height: 92, alignItems: "center", justifyContent: "center" },
  halo: { width: 90, height: 90, borderRadius: 45 },
  envelope: { position: "absolute", top: 17 },
  letter: { position: "absolute", top: 9, width: 52, height: 46, borderWidth: 1, borderRadius: 8,
    alignItems: "center", paddingTop: 6, gap: 5 },
  code: { flexDirection: "row", gap: 3 },
  dot: { width: 3, height: 3, borderRadius: 2 },
});
