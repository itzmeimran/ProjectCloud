import React from "react";
import { Animated, StyleSheet, View } from "react-native";
import Svg, { Path } from "react-native-svg";
import { Eye, Pencil, UserRound } from "lucide-react-native";
import { BrandMark } from "../BrandMark";
import { useColors } from "../ui";
import { useIllustrationLoop } from "./useIllustrationLoop";

const recipients = [
  { x: 38, start: 0.08, background: "#D7E8FF", ink: "#4267C8", Permission: Eye },
  { x: 158, start: 0.32, background: "#D0F2E8", ink: "#197967", Permission: Pencil },
];

export function SharingIllustration() {
  const c = useColors();
  const track = useIllustrationLoop();
  return (
    <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
      style={{ width: 196, height: 172, alignItems: "center", justifyContent: "center" }}>
      <View style={{ width: 150, height: 150, borderRadius: 75, backgroundColor: c.tint }} />
      <Svg width={196} height={172} style={StyleSheet.absoluteFill}>
        <Path d="M38 128L98 56L158 128" stroke={c.accent} strokeOpacity={0.35}
          strokeWidth={2} strokeDasharray="3 5" strokeLinecap="round" fill="none" />
      </Svg>
      {recipients.map(({ x, start, background, ink, Permission }) => {
        const arrive = start + 0.22;
        return (
          <React.Fragment key={x}>
            <Animated.View style={[styles.dot, { backgroundColor: c.accent,
              opacity: track([start, start + 0.04, arrive, arrive + 0.02], [0, 1, 1, 0]),
              transform: [
                { translateX: track([start, arrive], [0, x - 98]) },
                { translateY: track([start, arrive], [0, 72]) },
              ],
            }]} />
            <Animated.View style={[styles.avatar, { left: x - 26, backgroundColor: background, borderColor: c.card,
              transform: [{ scale: track([arrive - 0.06, arrive, arrive + 0.06], [1, 1.09, 1]) }],
            }]}>
              <UserRound size={26} color={ink} strokeWidth={2} />
              <Animated.View style={[styles.badge, { backgroundColor: ink, borderColor: c.card,
                opacity: track([arrive, arrive + 0.05, 0.9, 0.98], [0, 1, 1, 0]),
                transform: [{ scale: track([arrive, arrive + 0.06, arrive + 0.1, 0.9, 0.98], [0.5, 1.12, 1, 1, 0.5]) }],
              }]}>
                <Permission size={14} color="white" strokeWidth={2.3} />
              </Animated.View>
            </Animated.View>
          </React.Fragment>
        );
      })}
      <Animated.View style={[styles.file, { backgroundColor: c.card, borderColor: c.line,
        transform: [{ translateY: track([0, 0.08, 0.17, 0.32, 0.41], [0, -4, 0, -4, 0]) }],
      }]}>
        <BrandMark size={34} centered />
        {[36, 24].map(width => (
          <View key={width} style={{ width, height: 4, borderRadius: 2, backgroundColor: c.line }} />
        ))}
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  file: { position: "absolute", top: 9, width: 64, height: 74, alignItems: "center", justifyContent: "center",
    gap: 5, borderRadius: 14, borderWidth: 1, shadowColor: "#18215B", shadowOpacity: 0.13,
    shadowRadius: 8, shadowOffset: { width: 0, height: 4 }, elevation: 3 },
  dot: { position: "absolute", left: 94, top: 52, width: 8, height: 8, borderRadius: 4 },
  avatar: { position: "absolute", top: 102, width: 52, height: 52, borderRadius: 26,
    borderWidth: 3, alignItems: "center", justifyContent: "center" },
  badge: { position: "absolute", right: -8, bottom: -6, width: 26, height: 26, borderRadius: 13,
    borderWidth: 2, alignItems: "center", justifyContent: "center" },
});
